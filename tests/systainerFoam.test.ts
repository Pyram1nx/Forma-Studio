import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { defaultLayout, evaluate, posed, type Layout, type Placed } from '../src/features/systainer/layout'
import { ITEMS, itemParams } from '../src/features/systainer/catalog'
import { silhouette, silhouetteAt } from '../src/features/systainer/silhouette'
import { extrudeSlab } from '../src/features/systainer/foamSlab'
import { boolean, signedArea, splitRegions, unionNonZero } from '../src/geometry/offset'
import type { Contour } from '../src/model/types'

const place = (item: string, x: number, y: number, extra: Partial<Placed> = {}): Placed => ({ uid: `${item}@${x},${y}`, item, x, y, rot: 0, pose: 0, depth: null, ...extra })
const layout = (items: Placed[], patch: Partial<Layout> = {}): Layout => ({ ...defaultLayout(), ...patch, items })

/** Foam slab regions of an evaluation, as the viewer cuts them: [region, bottom, top]. */
function slabRegions(l: Layout): [Contour[], number, number][] {
  const ev = evaluate(l)
  const depths = [...new Set(ev.pockets.map((p) => Math.round(p.depth * 10) / 10))].filter((d) => d > 0 && d < ev.thickness).sort((a, b) => a - b)
  const bounds = [0, ...depths, ev.thickness]
  const out: [Contour[], number, number][] = []
  for (let i = 0; i + 1 < bounds.length; i++) {
    const holes = unionNonZero(ev.pockets.filter((p) => p.depth > bounds[i] + 0.01).flatMap((p) => p.contours))
    const region = holes.length ? boolean('difference', [ev.outline], holes) : [ev.outline]
    for (const r of splitRegions(region)) out.push([r, ev.foamTop - bounds[i + 1], ev.foamTop - bounds[i]])
  }
  return out
}

const mixed = layout([
  place('shapertape', -120, 40),
  place('shapertape-pair', 0, 40),
  place('ws-t-wrench', 0, -90, { rot: 17 }),
  place('collet', 120, 40),
  place('connected-caliper', 0, 100),
  place('custom-cylinder', 140, -60),
])

describe('systainer foam', () => {
  it('extrudes a slab exactly as THREE.ExtrudeGeometry does', () => {
    const regions = slabRegions(mixed)
    expect(regions.length).toBeGreaterThan(3)
    for (const [r, z0, z1] of regions) {
      const s = new THREE.Shape(r[0].pts.map((p) => new THREE.Vector2(p.x, p.y)))
      for (const h of r.slice(1)) s.holes.push(new THREE.Path(h.pts.map((p) => new THREE.Vector2(p.x, p.y))))
      const ref = new THREE.ExtrudeGeometry(s, { depth: z1 - z0, bevelEnabled: false, curveSegments: 1 })
      ref.translate(0, 0, z0)
      const got = extrudeSlab(r, z0, z1)
      expect(got.groups).toEqual(ref.groups)
      const [a, b] = [got.attributes.position.array, ref.attributes.position.array]
      expect(a.length).toBe(b.length)
      for (let i = 0; i < a.length; i++) expect(Math.abs(a[i] - b[i])).toBeLessThan(1e-4)
      const [na, nb] = [got.attributes.normal.array, ref.attributes.normal.array]
      for (let i = 0; i < na.length; i++) expect(Math.abs(na[i] - nb[i])).toBeLessThan(1e-5)
    }
  })

  it('reuses unchanged items’ pockets and gives the same evaluation as from scratch', () => {
    const a = evaluate(mixed)
    // Move one item: every other item hands back the very same contours (the viewer reuses slabs on that).
    const moved = { ...mixed, items: mixed.items.map((p, i) => (i === 0 ? { ...p, x: p.x + 3.5 } : p)) }
    const b = evaluate(moved)
    expect(b.items[0].pockets[0].contours).not.toBe(a.items[0].pockets[0].contours)
    for (let i = 1; i < a.items.length; i++) expect(b.items[i].pockets.map((p) => p.contours)).toEqual(a.items[i].pockets.map((p) => p.contours))
    for (let i = 1; i < a.items.length; i++) b.items[i].pockets.forEach((p, j) => expect(p.contours).toBe(a.items[i].pockets[j].contours))
    // Raising a traced item keeps its outline (only the depth changes).
    const raised = evaluate({ ...mixed, items: mixed.items.map((p) => (p.item === 'ws-t-wrench' ? { ...p, depth: 12 } : p)) })
    const w = (ev: typeof a) => ev.items.find((e) => e.def.id === 'ws-t-wrench')!
    expect(w(raised).pockets.at(-1)!.contours).toBe(w(a).pockets.at(-1)!.contours)
    // Moving back gives the original result, problems included.
    const back = evaluate(mixed)
    expect(back.items.map((e) => [e.uid, e.sink, e.problems, e.pockets.map((p) => [p.depth, p.contours])])).toEqual(a.items.map((e) => [e.uid, e.sink, e.problems, e.pockets.map((p) => [p.depth, p.contours])]))
  })

  it('still reports overlaps and walls after cached evaluations', () => {
    const clash = layout([place('shapertape', 0, 0), place('shapertape', 30, 0, { uid: 'b' })])
    evaluate(clash)
    const ev = evaluate(clash)
    expect(ev.items[0].problems.some((p) => p.startsWith('Overlaps'))).toBe(true)
    const wall = evaluate(layout([place('shapertape', 190, 0)]))
    expect(wall.items[0].problems).toContain('Runs into the Systainer wall.')
  })

  it('draws depth silhouettes incrementally as the full union draws them, for every model', () => {
    const area = (cs: Contour[]) => Math.abs(cs.reduce((a, c) => a + signedArea(c.pts), 0))
    const perimeter = (cs: Contour[]) => cs.reduce((t, c) => t + c.pts.reduce((u, q, i) => u + Math.hypot(c.pts[(i + 1) % c.pts.length].x - q.x, c.pts[(i + 1) % c.pts.length].y - q.y), 0), 0)
    for (const def of ITEMS)
      for (let pi = 0; pi < def.poses.length; pi++) {
        const p = posed(def, pi, itemParams(def))
        // A fresh copy, so the incremental index is built here rather than reused from evaluate().
        const tris = new Float32Array(p.tris)
        for (const h of [p.height * 0.37, p.height * 0.75, p.height, Infinity]) {
          const want = silhouette(p.tris, h)
          const got = silhouetteAt(tris, h)
          // Both are the exact union simplified to 0.05 mm, from different starting points: the
          // band between them averages well under that tolerance.
          const per = perimeter(want)
          if (per) expect(area(boolean('xor', want, got)) / per, `${def.id}/${pi} @ ${h}`).toBeLessThan(0.05)
          // The same cut gives back the very same outline (downstream caches key on it).
          expect(silhouetteAt(tris, h)).toBe(got)
        }
      }
  }, 60000)

  it('leaves an unchanged outline untouched when only the depth changes', () => {
    // Standing, the hex key's shaft looks the same from above at these depths.
    const at = (depth: number) => evaluate(layout([place('ws-t-wrench', 0, 0, { pose: 2, depth })])).items[0].pockets.at(-1)!.contours
    expect(at(40)).toBe(at(40.5))
  })
})
