import { beforeEach, describe, expect, it } from 'vitest'
import { newDoc, useStore } from '../src/state/store'
import { createBasic } from '../src/editor/shapeFactory'
import { addModifier, applyModifierStacks, moveModifier, removeModifier, updateModifier } from '../src/editor/modifierOps'
import { resizeSelection, rotateSelection } from '../src/editor/ops'
import { applyModifiers, createModifier, parseModifiers } from '../src/geometry/modifiers'
import { computeCutGeometry } from '../src/editor/canvas/canvasMath'
import { bake, bboxOfContours, pointInContours, shapeBBox, worldContours } from '../src/geometry/transform'
import { parseDoc, serialize } from '../src/io/projectFile'
import { exportSVG } from '../src/io/svgExport'
import type { Contour, Modifier } from '../src/model/types'

const square: Contour[] = [{ closed: true, pts: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }] }]
const make = <T extends Modifier['type']>(type: T, patch: object = {}) => ({ ...createModifier(type, 10, 10), ...patch }) as Modifier
const box = (cs: Contour[]) => bboxOfContours(cs)

const st = () => useStore.getState()
const shape = () => st().doc.shapes[0]
const size = () => {
  const b = shapeBBox(shape())
  return [b.maxX - b.minX, b.maxY - b.minY]
}

describe('modifier geometry', () => {
  it('repeats in a line and welds copies that overlap', () => {
    const apart = applyModifiers(square, [make('array', { count: 3, dx: 20, dy: 0 })])
    expect(apart).toHaveLength(3)
    expect(box(apart).maxX).toBe(50)
    expect(applyModifiers(square, [make('array', { count: 3, dx: 5, dy: 0 })])).toHaveLength(1)
    expect(applyModifiers(square, [make('array', { count: 3, dx: 5, dy: 0, merge: false })])).toHaveLength(3)
  })

  it('places a full circle of copies without doubling the first', () => {
    const out = applyModifiers(square, [make('radial', { count: 4, radius: 40 })])
    expect(out).toHaveLength(4)
    const b = box(out)
    expect(b.maxX - b.minX).toBeCloseTo(90)
    expect(b.maxY - b.minY).toBeCloseTo(90)
  })

  it('mirrors to the chosen side with a gap', () => {
    expect(box(applyModifiers(square, [make('mirror', { angles: [0], gap: 4 })])).maxX).toBeCloseTo(24)
    expect(box(applyModifiers(square, [make('mirror', { angles: [180], gap: 4 })])).minX).toBeCloseTo(-14)
    expect(box(applyModifiers(square, [make('mirror', { angles: [270], gap: 4 })])).minY).toBeCloseTo(-14)
  })

  it('mirrors to several sides at once, touching by default', () => {
    const welded = applyModifiers(square, [make('mirror', { angles: [0] })])
    expect(welded).toHaveLength(1)
    expect(box(welded)).toMatchObject({ minX: 0, maxX: 20 })
    const out = (angles: number[]) => applyModifiers(square, [make('mirror', { angles, gap: 2 })])
    expect(out([180, 0])).toHaveLength(3)
    expect(out([0, 90])).toHaveLength(4)
    expect(out([180, 0, 270, 90])).toHaveLength(9)
    expect(box(out([180, 0, 270, 90]))).toMatchObject({ minX: -12, minY: -12, maxX: 22, maxY: 22 })
    expect(out([])).toHaveLength(1)
  })

  it('reads mirrors saved with a single side', () => {
    expect(parseModifiers([{ type: 'mirror', angle: 90, gap: 3, merge: true }])![0]).toMatchObject({ angles: [90], gap: 3 })
    expect(parseModifiers([{ type: 'mirror', angles: [], gap: 0, merge: true }])![0]).toMatchObject({ angles: [] })
  })

  it('offsets, with or without the original, and survives shrinking to nothing', () => {
    expect(applyModifiers(square, [make('offset', { distance: 2 })])).toHaveLength(2)
    expect(box(applyModifiers(square, [make('offset', { distance: 2, result: 'offset' })])).minX).toBeCloseTo(-2)
    expect(applyModifiers(square, [make('offset', { distance: -20 })])).toEqual(square)
  })

  it('layers the offset under the original, or cuts the original out of it', () => {
    const layered = applyModifiers(square, [make('offset', { distance: 2 })])
    expect(layered.map((c) => c.layer)).toEqual([0, 1])
    expect(layered[1].pts).toEqual(square[0].pts)
    expect(pointInContours({ x: 5, y: 5 }, layered)).toBe(true)
    const cutout = applyModifiers(square, [make('offset', { distance: 2, result: 'cutout' })])
    expect(cutout.some((c) => c.layer)).toBe(false)
    expect(pointInContours({ x: 5, y: 5 }, cutout)).toBe(false)
  })

  it('keeps the layers through later steps, and cuts them without a hole', () => {
    const out = applyModifiers(square, [make('offset', { distance: 2 }), make('array', { count: 2, dx: 40, dy: 0 })])
    expect(out.map((c) => c.layer)).toEqual([0, 0, 1, 1])
    const layered = applyModifiers(square, [make('offset', { distance: 2 })])
    const pocket = computeCutGeometry(layered, { ...createBasic('rect', 0, 0).cut, type: 'pocket', bitDia: 1, offset: 0 })
    expect(pointInContours({ x: 5, y: 5 }, pocket.swept)).toBe(true)
  })

  it('reads offsets saved with the old Keep original switch', () => {
    const old = (keep: boolean) => parseModifiers([{ type: 'offset', distance: 2, join: 'round', keep }])![0]
    expect(old(true)).toMatchObject({ result: 'layered' })
    expect(old(false)).toMatchObject({ result: 'offset' })
  })

  it('skips modifiers that are switched off', () => {
    expect(applyModifiers(square, [make('array', { off: true })])).toBe(square)
  })
})

describe('modifiers on a design', () => {
  beforeEach(() => {
    st().setDoc(newDoc())
    st().addShapes([createBasic('rect', 0, 0)])
    addModifier('array')
    updateModifier(shape().modifiers![0].id, { count: 3, dx: 40, dy: 0 })
  })

  it('leaves the shape itself alone, and undoes', () => {
    expect(shape().kind).toBe('rect')
    expect(size()[0]).toBeCloseTo(105.4)
    st().undo()
    st().undo()
    expect(shape().modifiers).toBeUndefined()
  })

  it('reorders, removes and applies', () => {
    addModifier('offset')
    const [a, o] = shape().modifiers!
    moveModifier(o.id, -1)
    expect(shape().modifiers![0].id).toBe(o.id)
    removeModifier(o.id)
    expect(shape().modifiers!.map((m) => m.id)).toEqual([a.id])
    const before = shapeBBox(shape())
    applyModifierStacks()
    expect(shape().modifiers).toBeUndefined()
    expect(shape().kind).toBe('path')
    expect(shapeBBox(shape()).minX).toBeCloseTo(before.minX)
    expect(shapeBBox(shape()).maxX).toBeCloseTo(before.maxX)
  })

  it('resizes exactly, spacing included', () => {
    resizeSelection([shape().id], 210.8, null, 'mc')
    expect(size()[0]).toBeCloseTo(210.8)
  })

  it('keeps its look through rotation, baking and mirroring', () => {
    rotateSelection([shape().id], 30, 'mc', true)
    const before = box(worldContours(shape()))
    const baked = box(worldContours(bake(shape())))
    for (const k of ['minX', 'minY', 'maxX', 'maxY'] as const) expect(baked[k]).toBeCloseTo(before[k], 3)
    st().mirrorSelected('h')
    const after = box(worldContours(shape()))
    expect(after.maxX - after.minX).toBeCloseTo(before.maxX - before.minX, 2)
    expect(after.minY).toBeCloseTo(before.minY, 2)
  })

  it('saves, applies and exports a layered offset as two paths', () => {
    removeModifier(shape().modifiers![0].id)
    addModifier('offset')
    expect(parseDoc(serialize(st().doc)).shapes[0].modifiers).toEqual(shape().modifiers)
    expect(exportSVG(st().doc).match(/<path /g)).toHaveLength(2)
    applyModifierStacks()
    expect(parseDoc(serialize(st().doc)).shapes[0].contours.map((c) => c.layer ?? 0)).toEqual([0, 1])
    st().mirrorSelected('h')
    expect(exportSVG(st().doc).match(/<path /g)).toHaveLength(2)
  })

  it('is saved with the design and exported as real outlines', () => {
    const back = parseDoc(serialize(st().doc))
    expect(back.shapes[0].modifiers).toEqual(shape().modifiers)
    expect(exportSVG(st().doc).match(/M/g)!.length).toBeGreaterThanOrEqual(3)
  })
})
