import { beforeEach, describe, expect, it } from 'vitest'
import { newDoc, useStore } from '../src/state/store'
import { createBasic } from '../src/editor/shapeFactory'
import { addModifier, applyModifierStacks, moveModifier, removeModifier, updateModifier } from '../src/editor/modifierOps'
import { resizeSelection, rotateSelection } from '../src/editor/ops'
import { applyModifiers, createModifier } from '../src/geometry/modifiers'
import { bake, bboxOfContours, shapeBBox, worldContours } from '../src/geometry/transform'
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
    expect(box(applyModifiers(square, [make('mirror', { angle: 0, gap: 4 })])).maxX).toBeCloseTo(24)
    expect(box(applyModifiers(square, [make('mirror', { angle: 180, gap: 4 })])).minX).toBeCloseTo(-14)
    expect(box(applyModifiers(square, [make('mirror', { angle: 270, gap: 4 })])).minY).toBeCloseTo(-14)
  })

  it('offsets, with or without the original, and survives shrinking to nothing', () => {
    expect(applyModifiers(square, [make('offset', { distance: 2, keep: true })])).toHaveLength(2)
    expect(box(applyModifiers(square, [make('offset', { distance: 2, keep: false })])).minX).toBeCloseTo(-2)
    expect(applyModifiers(square, [make('offset', { distance: -20 })])).toEqual(square)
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

  it('is saved with the design and exported as real outlines', () => {
    const back = parseDoc(serialize(st().doc))
    expect(back.shapes[0].modifiers).toEqual(shape().modifiers)
    expect(exportSVG(st().doc).match(/M/g)!.length).toBeGreaterThanOrEqual(3)
  })
})
