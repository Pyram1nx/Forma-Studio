// SVG files imported into the Systainer insert, with the cut types and depths they carry
// (src/features/systainer/svgItems.ts).
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import type { Contour } from '../src/model/types'
import { signedArea } from '../src/geometry/offset'
import { shapeFromWorld } from '../src/model/factory'
import { getItem } from '../src/features/systainer/catalog'
import { defaultLayout, evaluate, insertCuts, lineCutKey } from '../src/features/systainer/layout'
import { registerSvg, svgItemsFromImport } from '../src/features/systainer/svgItems'

const rect = (x: number, y: number, w: number, h: number): Contour => ({
  closed: true,
  pts: [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ],
})

/** An import payload with one studio shape per contour set, cut type and depth as given. */
function payloadOf(parts: { contours: Contour[]; type?: string; depth?: number | null; bitDia?: number }[]): ReturnType<typeof svgItemsFromImport> {
  return svgItemsFromImport(
    {
      shapes: parts.map((p, i) =>
        shapeFromWorld('import', `shape ${i + 1}`, p.contours, {
          cut: { type: (p.type ?? 'pocket') as 'pocket', depth: p.depth ?? null, offset: 0, bitDia: p.bitDia ?? 3.175 },
        }),
      ),
    },
    () => `s${++n}`,
  )
}

let n = 0

describe('imported SVG shapes', () => {
  it('keeps each shape’s cut type and depth, and skips guides and short strokes', () => {
    const { made, note } = payloadOf([
      { contours: [rect(0, 0, 40, 30)], type: 'pocket', depth: 12 },
      { contours: [rect(50, 0, 10, 10)], type: 'guide', depth: 5 },
      // A letter-sized stroke, not a slot.
      { contours: [{ closed: false, pts: [{ x: 70, y: 0 }, { x: 73, y: 0 }, { x: 73, y: 5 }] }], type: 'online' },
    ])
    expect(made).toHaveLength(1)
    expect(made[0].shape.cutType).toBe('pocket')
    expect(made[0].shape.depth).toBe(12)
    expect(note).toContain('guide')
    expect(note).toContain('short stroke')
  })

  it('brings a single line in as an on-line cut, its kerf as wide as the file’s bit, round at the ends', () => {
    // A hex key's shaft: one 110 mm line, ½" deep, cut with a ⅛" bit.
    const { made, note } = payloadOf([{ contours: [{ closed: false, pts: [{ x: 0, y: 50 }, { x: 110, y: 50 }] }], type: 'online', depth: 12.7, bitDia: 3.175 }])
    expect(made).toHaveLength(1)
    const [shape] = made.map((m) => m.shape)
    expect(shape.slot).toBeCloseTo(3.175)
    expect(shape.depth).toBeCloseTo(12.7)
    expect(note).toContain('on-line cut')
    // The centreline itself is kept, for Plan to cut on line.
    expect(shape.lines).toHaveLength(1)
    expect(shape.lines![0].closed).toBe(false)
    expect(shape.regions).toEqual([])
    const xs = shape.contours[0].pts.map((p) => p.x)
    const ys = shape.contours[0].pts.map((p) => p.y)
    // 110 mm plus a bit radius at each end, one bit wide.
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(110 + 3.175, 1)
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(3.175, 1)
    expect(signedArea(shape.contours[0].pts)).toBeGreaterThan(0)
    registerSvg([shape])
    expect(getItem(shape.id)!.note).toContain('cut on line')
    const e = evaluate({ ...defaultLayout(), svgShapes: [shape], items: [{ uid: 'a', item: shape.id, x: 0, y: 0, rot: 0, pose: 0, depth: null }] }).items[0]
    expect(e.sink).toBeCloseTo(12.7)
    expect(Math.abs(signedArea(e.pockets[0].contours[0].pts))).toBeCloseTo(110 * 3.175 + Math.PI * 1.5875 ** 2, -1)
    // Its own bit cuts it: no complaint that the insert's (wider) cutter won't fit.
    expect(e.onLine?.bitDia).toBeCloseTo(3.175)
    expect(e.problems).toEqual([])
  })

  it('shows the kerf of the bit picked for a line, and cuts it on line with that bit in Plan', () => {
    const { made } = payloadOf([{ contours: [{ closed: false, pts: [{ x: 0, y: 50 }, { x: 110, y: 50 }] }], type: 'online', depth: 12.7, bitDia: 3.175 }])
    const [shape] = made.map((m) => m.shape)
    registerSvg([shape])
    const layout = { ...defaultLayout(), svgShapes: [shape], items: [{ uid: 'a', item: shape.id, x: 10, y: -20, rot: 90, pose: 0, depth: null, params: { h: 12.7, bit: 6.35 }, lineBit: 'some-bit' }] }
    const ev = evaluate(layout)
    const e = ev.items[0]
    // A ¼" bit: the kerf is twice as wide, its ends round at the new radius. Turned 90°, it runs along y.
    const xs = e.pockets[0].contours.flatMap((c) => c.pts.map((p) => p.x))
    const ys = e.pockets[0].contours.flatMap((c) => c.pts.map((p) => p.y))
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(6.35, 1)
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(110 + 6.35, 1)
    expect((Math.max(...xs) + Math.min(...xs)) / 2).toBeCloseTo(10, 1)
    expect((Math.max(...ys) + Math.min(...ys)) / 2).toBeCloseTo(-20, 1)
    // Plan: one on-line cut along the open centreline, at the item's depth, with the picked bit.
    const cuts = insertCuts(ev, layout, 'mm')
    expect(cuts.map((c) => c.key)).toEqual(['outline', lineCutKey('a')])
    const line = cuts[1]
    expect(line.shape.cut.type).toBe('online')
    expect(line.shape.cut.bitDia).toBeCloseTo(6.35)
    expect(line.shape.cut.depth).toBeCloseTo(12.7)
    expect(line.shape.contours.every((c) => !c.closed)).toBe(true)
    expect(line.line).toEqual({ bitDia: 6.35, bitId: 'some-bit' })
    expect(line.shape.meta?.bitId).toBe('some-bit')
  })

  it('pockets the area a line runs out of, and cuts the line itself on line', () => {
    const { made } = payloadOf([
      { contours: [rect(0, 0, 30, 20), { closed: false, pts: [{ x: 30, y: 10 }, { x: 90, y: 10 }] }], type: 'pocket', depth: 10 },
    ])
    const [shape] = made.map((m) => m.shape)
    registerSvg([shape])
    const layout = { ...defaultLayout(), svgShapes: [shape], items: [{ uid: 'b', item: shape.id, x: 0, y: 0, rot: 0, pose: 0, depth: null }] }
    const ev = evaluate(layout)
    const cuts = insertCuts(ev, layout, 'mm')
    expect(cuts.slice(1).map((c) => c.shape.cut.type)).toEqual(['pocket', 'online'])
    expect(Math.abs(signedArea(cuts[1].shape.contours[0].pts))).toBeCloseTo(30 * 20, 0)
  })

  it('reads a closed path with no area as the line it traces, and widens slots to the bit', () => {
    // Drawn there and back, then closed: zero area, so it used to vanish as a speck.
    const there = { closed: true, pts: [{ x: 0, y: 0 }, { x: 80, y: 0 }, { x: 0, y: 0.01 }] }
    const { made } = payloadOf([{ contours: [there], type: 'online', depth: 6, bitDia: 8 }])
    expect(made).toHaveLength(1)
    const ys = made[0].shape.contours[0].pts.map((p) => p.y)
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(8, 0)
  })

  it('joins a line to the area its shape closes', () => {
    const { made } = payloadOf([
      { contours: [rect(0, 0, 30, 20), { closed: false, pts: [{ x: 30, y: 10 }, { x: 90, y: 10 }] }], type: 'online', depth: 10 },
    ])
    expect(made).toHaveLength(1)
    // One outline: the box with the slot running out of it.
    expect(made[0].shape.contours).toHaveLength(1)
    const xs = made[0].shape.contours[0].pts.map((p) => p.x)
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(90 + 3.175 / 2, 1)
  })

  it('mirrors the sheet into the insert and lays shapes out as drawn', () => {
    // Sheet y runs down: the small shape lower on the sheet sits in front (negative y) of the big one.
    const { made } = payloadOf([
      { contours: [rect(0, 0, 60, 40)], depth: 10 },
      { contours: [rect(80, 100, 20, 20)], depth: 10 },
    ])
    expect(made).toHaveLength(2)
    // Whole file spans x 0..100, y 0..120 (sheet y down), so its flipped centre is (50, -60). The
    // big one sits at the sheet's top: toward the back (+y). The small one, lower on the sheet,
    // toward the front (−y), and both keep their drawn offsets.
    expect(made[0].at.x).toBeCloseTo(30 - 50)
    expect(made[0].at.y).toBeCloseTo(-20 + 60)
    expect(made[1].at.x).toBeCloseTo(90 - 50)
    expect(made[1].at.y).toBeCloseTo(-110 + 60)
  })

  it('pockets at the depth the file gave, like any item', () => {
    const { made } = payloadOf([{ contours: [rect(0, 0, 40, 30)], type: 'inside', depth: 12 }])
    registerSvg(made.map((m) => m.shape))
    const def = getItem(made[0].shape.id)!
    const looks: boolean[] = []
    def.build({ h: 12 }).traverse((o) => {
      const mesh = o as THREE.Mesh
      if (mesh.isMesh) looks.push((mesh.material as THREE.Material).transparent)
    })
    // A see-through cutout, like the traced ones.
    expect(looks).toEqual([true])
    const e = evaluate({ ...defaultLayout(), svgShapes: made.map((m) => m.shape), items: [{ uid: 'a', item: def.id, x: 0, y: 0, rot: 0, pose: 0, depth: null }] }).items[0]
    expect(e.problems).toEqual([])
    expect(e.sink).toBeCloseTo(12)
    expect(Math.abs(signedArea(e.pockets[0].contours[0].pts))).toBeCloseTo(40 * 30, 0)
  })

  it('is the cut itself: a new depth stretches it from the foam’s face, never lifts or sinks it', () => {
    const { made } = payloadOf([{ contours: [rect(0, 0, 40, 30)], type: 'pocket', depth: 12 }])
    registerSvg(made.map((m) => m.shape))
    const def = getItem(made[0].shape.id)!
    expect(def.fillsCut).toBe(true)
    for (const depth of [5, 12, 30]) {
      const e = evaluate({ ...defaultLayout(), svgShapes: made.map((m) => m.shape), items: [{ uid: 'a', item: def.id, x: 0, y: 0, rot: 0, pose: 0, depth }] }).items[0]
      expect(e.sink).toBeCloseTo(depth)
      expect(e.pockets[0].depth).toBeCloseTo(depth)
      // Nothing of it stands above the foam, whether it is cut shallower or deeper than the file said.
      expect(e.above).toBe(0)
      expect(e.problems).toEqual([])
    }
  })

  it('leaves the foam inside a hole standing, even when the file winds it like its outline', () => {
    // fill-rule evenodd lets a hole wind the same way as the shape around it.
    const { made } = payloadOf([{ contours: [rect(0, 0, 60, 60), rect(10, 10, 40, 40)], depth: 10 }])
    const [shape] = made.map((m) => m.shape)
    expect(shape.contours).toHaveLength(2)
    // Outlines positive, holes negative: non-zero fill reads the hole as a hole.
    expect(signedArea(shape.contours[0].pts)).toBeGreaterThan(0)
    expect(signedArea(shape.contours[1].pts)).toBeLessThan(0)
    registerSvg([shape])
    const e = evaluate({ ...defaultLayout(), svgShapes: [shape], items: [{ uid: 'a', item: shape.id, x: 0, y: 0, rot: 0, pose: 0, depth: null }] }).items[0]
    expect(e.problems).toEqual([])
    // The 40 × 40 island is well over the 300 mm² kept, so the pocket keeps it.
    expect(e.pockets[0].contours).toHaveLength(2)
  })

  it('defaults the depth when the file doesn’t say, and closes a line that nearly closes', () => {
    const { made, note } = payloadOf([
      { contours: [rect(0, 0, 40, 30)] },
      { contours: [{ closed: false, pts: [{ x: 60, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 25 }, { x: 60.5, y: 1 }] }] },
    ])
    expect(made).toHaveLength(2)
    expect(made[0].shape.depth).toBeNull()
    expect(made[1].shape.contours[0].closed).toBe(true)
    expect(note).toContain('20 mm')
    registerSvg(made.map((m) => m.shape))
    const e = evaluate({ ...defaultLayout(), svgShapes: made.map((m) => m.shape), items: made.map((m, i) => ({ uid: `u${i}`, item: m.shape.id, x: 0, y: 0, rot: 0, pose: 0, depth: null })) }).items[0]
    expect(e.sink).toBeCloseTo(20)
  })

  it('brings a closed on-line cut in as the pocket of the area it closes', () => {
    const { made, note } = payloadOf([{ contours: [rect(0, 0, 30, 30)], type: 'online', depth: 8 }])
    expect(made).toHaveLength(1)
    expect(made[0].shape.cutType).toBe('online')
    expect(note).toContain('on-line')
  })

  it('says so when nothing in the file can be cut', () => {
    const { made, note } = payloadOf([{ contours: [rect(0, 0, 30, 30)], type: 'guide' }])
    expect(made).toHaveLength(0)
    expect(note).toContain('guide')
  })
})
