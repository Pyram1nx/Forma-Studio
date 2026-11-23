// Traced drawings as Systainer insert cutouts (src/features/systainer/traced.ts).
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import type { Contour } from '../src/model/types'
import { signedArea } from '../src/geometry/offset'
import { getItem } from '../src/features/systainer/catalog'
import { defaultLayout, evaluate } from '../src/features/systainer/layout'
import { registerTraced, tracedFromResult } from '../src/features/systainer/traced'

const rect = (x: number, y: number, w: number, h: number, closed = true): Contour => ({
  closed,
  pts: [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ],
})
const reversed = (c: Contour): Contour => ({ ...c, pts: c.pts.slice().reverse() })

let n = 0
const newId = () => `t${++n}`

describe('traced cutouts', () => {
  it('is a see-through cutout that others may sit in', () => {
    const [m] = tracedFromResult({ mode: 'outline', wMm: 210, hMm: 297, groups: [[rect(0, 0, 100, 40)]] }, 1, newId)
    registerTraced([m.shape])
    const def = getItem(m.shape.id)!
    const looks: boolean[] = []
    def.build({ h: 20 }).traverse((o) => {
      const mesh = o as THREE.Mesh
      if (mesh.isMesh) looks.push((mesh.material as THREE.Material).transparent)
    })
    expect(looks).toEqual([true])
    const items = [
      { uid: 'a', item: def.id, x: 0, y: 0, rot: 0, pose: 0, depth: null },
      { uid: 'b', item: 'custom-box', x: 10, y: 0, rot: 0, pose: 0, depth: null, params: { w: 30, d: 20, h: 10 } },
    ]
    expect(evaluate({ ...defaultLayout(), traced: [m.shape], items }).items.flatMap((e) => e.problems)).toEqual([])
  })

  it('fills an outline trace (outer loop + hole) into one solid footprint', () => {
    // A pen-drawn 80 × 40 outline traced as "Shape shifted": the stroke's outer edge and inner edge.
    const r = { mode: 'outline' as const, wMm: 210, hMm: 297, groups: [[rect(20, 30, 80, 40), reversed(rect(21, 31, 78, 38))]] }
    const made = tracedFromResult(r, 1, newId)
    expect(made).toHaveLength(1)
    expect(made[0].shape.name).toBe('Traced 1')
    expect(made[0].shape.contours).toHaveLength(1)
    expect(Math.abs(signedArea(made[0].shape.contours[0].pts))).toBeCloseTo(80 * 40, 0)
    expect(made[0].at).toEqual({ x: 0, y: 0 })
  })

  it('makes each separate outline its own item, laid out as drawn and mirrored into the insert', () => {
    // Two closed centerlines: a big one on the left, a small one lower right on the sheet (y down).
    const r = { mode: 'centerline' as const, wMm: 210, hMm: 297, groups: [[rect(0, 0, 100, 50)], [rect(150, 100, 20, 20)]] }
    const made = tracedFromResult(r, 3, newId)
    expect(made.map((m) => m.shape.name)).toEqual(['Traced 3', 'Traced 4'])
    // Whole drawing spans x 0..170, y 0..120: centre (85, 60). The small one sits right of and,
    // being lower on the sheet, in front of (negative y) the big one.
    expect(made[0].at.x).toBeCloseTo(50 - 85)
    expect(made[1].at.x).toBeCloseTo(160 - 85)
    expect(made[1].at.y).toBeLessThan(made[0].at.y)
  })

  it('closes a hand-drawn line whose ends nearly meet, and ignores open strokes', () => {
    const gap: Contour = { closed: false, pts: [...rect(0, 0, 60, 60).pts, { x: 0, y: 3 }] }
    const scribble: Contour = { closed: false, pts: [{ x: 100, y: 0 }, { x: 140, y: 30 }, { x: 180, y: 0 }] }
    const made = tracedFromResult({ mode: 'centerline', wMm: 210, hMm: 297, groups: [[gap], [scribble]] }, 1, newId)
    expect(made).toHaveLength(1)
    expect(tracedFromResult({ mode: 'centerline', wMm: 210, hMm: 297, groups: [[scribble]] }, 1, newId)).toEqual([])
  })

  it('pockets like any item once registered', () => {
    const [m] = tracedFromResult({ mode: 'outline', wMm: 210, hMm: 297, groups: [[rect(0, 0, 90, 30)]] }, 1, newId)
    registerTraced([m.shape])
    const def = getItem(m.shape.id)!
    expect(def).toBeTruthy()
    const layout = { ...defaultLayout(), traced: [m.shape], items: [{ uid: 'a', item: def.id, x: 0, y: 0, rot: 0, pose: 0, depth: null, params: { h: 15 } }] }
    const ev = evaluate(layout)
    const e = ev.items[0]
    expect(def.cutout).toBe(true)
    expect(e.problems).toEqual([])
    expect(e.sink).toBeCloseTo(15)
    expect(e.pockets).toHaveLength(1)
    expect(Math.abs(signedArea(e.pockets[0].contours[0].pts))).toBeCloseTo(90 * 30, -1)
  })
})
