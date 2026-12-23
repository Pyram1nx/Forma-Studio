import { beforeEach, describe, expect, it } from 'vitest'
import { activeOrigin, useStore } from '../src/state/store'
import { holdOrigin, originWorld, resizeSelection, roundAngle, rotateSelection, turnBox, turnShape } from '../src/editor/ops'
import { hullOf, selectionFrame, toFrame, turnFrame } from '../src/editor/boxFrame'
import { createBasic } from '../src/editor/shapeFactory'
import { parseDoc, serialize } from '../src/io/projectFile'
import { scrubMove, scrubStep } from '../src/ui/scrub'
import { bboxOfPts, worldContours } from '../src/geometry/transform'

const st = () => useStore.getState()
const shapes = () => st().doc.shapes
const size = () => {
  const { b } = selectionFrame(shapes())!
  return [b.maxX - b.minX, b.maxY - b.minY]
}

describe('a turned selection box', () => {
  let id = ''
  beforeEach(() => {
    useStore.setState((s) => ({ doc: { ...s.doc, shapes: [], groups: [], settings: { ...s.doc.settings, originPoint: 'mc' } }, selection: [] }))
    const r = createBasic('rect', 20, 10)
    id = r.id
    st().addShapes([r])
    resizeSelection([id], 40, 20, 'mc')
  })

  it('turns with the shape, so the size stays the same', () => {
    rotateSelection([id], 30, 'mc', true)
    expect(selectionFrame(shapes())!.angle).toBeCloseTo(30)
    expect(size()[0]).toBeCloseTo(40)
    expect(size()[1]).toBeCloseTo(20)
  })

  it('resizes along the box and keeps a rotated rectangle a rectangle', () => {
    rotateSelection([id], 30, 'mc', true)
    resizeSelection([id], 80, null, 'ml')
    const s = shapes()[0]
    expect(s.kind).toBe('rect')
    expect(s.rotation).toBeCloseTo(30)
    expect(size()[0]).toBeCloseTo(80)
    expect(size()[1]).toBeCloseTo(20)
    // Its left edge stayed put: the middle moved 20 mm along the turned width.
    expect(s.x).toBeCloseTo(20 + 20 * Math.cos(Math.PI / 6))
    expect(s.y).toBeCloseTo(10 + 20 * Math.sin(Math.PI / 6))
  })

  it('turns alone without touching the geometry, and undoes in one step', () => {
    const before = worldContours(shapes()[0])
    turnBox([id], 90)
    expect(worldContours(shapes()[0])).toEqual(before)
    expect(size()[0]).toBeCloseTo(20)
    expect(size()[1]).toBeCloseTo(40)
    st().undo()
    expect(size()[0]).toBeCloseTo(40)
  })

  it('leans the other way when mirrored', () => {
    rotateSelection([id], 30, 'mc', true)
    st().mirrorSelected('h')
    expect(selectionFrame(shapes())!.angle).toBeCloseTo(330)
    expect(size()[0]).toBeCloseTo(40)
    expect(size()[1]).toBeCloseTo(20)
  })

  it('is saved with the design', () => {
    turnBox([id], 25)
    expect(parseDoc(serialize(st().doc)).shapes[0].boxAngle).toBe(25)
  })

  it('is upright around shapes whose boxes differ', () => {
    turnBox([id], 25)
    st().addShapes([createBasic('rect', 100, 0)])
    expect(selectionFrame(shapes())!.angle).toBe(0)
  })

  it('keeps a free anchor where it is while the box turns', () => {
    st().setOriginPoint({ fx: 0.25, fy: 0.1 })
    const at = () => originWorld(shapes(), activeOrigin(st().doc, st().selection)!, selectionFrame(shapes())!)
    const p = at()
    turnBox([id], 40)
    holdOrigin(p)
    expect(at().x).toBeCloseTo(p.x)
    expect(at().y).toBeCloseTo(p.y)
  })

  it('previews a turn exactly where it lands', () => {
    const piv = { x: -7, y: 31 }
    const preview = turnFrame(selectionFrame(shapes())!, piv, 50)
    st().patchShapes([id], (s) => turnShape(s, piv, 50))
    const real = selectionFrame(shapes())!
    expect(preview.angle).toBeCloseTo(real.angle)
    for (const k of ['minX', 'minY', 'maxX', 'maxY'] as const) expect(preview.b[k]).toBeCloseTo(real.b[k])
  })

  it('measures the box from the hull as from every point', () => {
    const pts = Array.from({ length: 400 }, (_, i) => ({ x: Math.sin(i * 12.9) * 40 + (i % 7), y: Math.cos(i * 78.2) * 15 }))
    const hull = hullOf(pts)
    expect(hull.length).toBeLessThan(100)
    for (const a of [0, 17, 90, 203]) {
      const all = bboxOfPts(pts.map((p) => toFrame(p, a)))
      const few = bboxOfPts(hull.map((p) => toFrame(p, a)))
      for (const k of ['minX', 'minY', 'maxX', 'maxY'] as const) expect(few[k]).toBeCloseTo(all[k])
    }
    const line = [0, 1, 2, 3, 4].map((x) => ({ x, y: x }))
    expect(bboxOfPts(hullOf(line))).toEqual(bboxOfPts(line))
    const same = Array.from({ length: 5 }, () => ({ x: 2, y: 3 }))
    expect(bboxOfPts(hullOf(same))).toEqual(bboxOfPts(same))
  })

  it('snaps to 5 degrees', () => {
    expect(roundAngle(32.6, true)).toBe(35)
    expect(roundAngle(32.64, false)).toBe(32.6)
    expect(scrubMove(31, 2, false, scrubStep('angle'), true).value).toBe(35)
    expect(scrubMove(31, 2, false, scrubStep('angle')).value).toBe(33)
    // Fields without a snap ignore the key.
    expect(scrubMove(10, 4, false, scrubStep('mm'), true).value).toBe(12)
  })
})
