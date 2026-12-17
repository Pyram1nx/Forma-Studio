import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { defaultLayout, evaluate, posed, type Layout, type Placed } from '../src/features/systainer/layout'
import { ITEMS, itemParams } from '../src/features/systainer/catalog'
import { silhouette, silhouetteAt } from '../src/features/systainer/silhouette'
import { capFace, extrudeSlab, foamBands } from '../src/features/systainer/foamSlab'
import { boolean, signedArea, splitRegions, unionNonZero } from '../src/geometry/offset'
import type { Contour } from '../src/model/types'

const place = (item: string, x: number, y: number, extra: Partial<Placed> = {}): Placed => ({ uid: `${item}@${x},${y}`, item, x, y, rot: 0, pose: 0, depth: null, ...extra })
const layout = (items: Placed[], patch: Partial<Layout> = {}): Layout => ({ ...defaultLayout(), ...patch, items })

/** Foam slab regions of an evaluation, as the viewer cuts them: [region, bottom, top]. */
function slabRegions(l: Layout): [Contour[], number, number][] {
  const ev = evaluate(l)
  const out: [Contour[], number, number][] = []
  for (const { top, bottom, through } of foamBands(ev.pockets, ev.thickness)) {
    const holes = unionNonZero(through.flatMap((p) => p.contours))
    const region = holes.length ? boolean('difference', [ev.outline], holes) : [ev.outline]
    for (const r of splitRegions(region)) out.push([r, ev.foamTop - bottom, ev.foamTop - top])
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
      // Walls as ExtrudeGeometry has them; caps exactly down, then up (its per-triangle normals are
      // noise on a near-degenerate cap sliver).
      const [na, nb] = [got.attributes.normal.array, ref.attributes.normal.array]
      const caps = got.groups[0].count * 3
      for (let i = caps; i < na.length; i++) expect(Math.abs(na[i] - nb[i])).toBeLessThan(1e-5)
      for (let i = 0; i < caps; i += 3) expect([na[i], na[i + 1], na[i + 2]]).toEqual([0, 0, i < caps / 2 ? -1 : 1])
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

  /** For each pocket, the deepest band of foam the view cuts it out of (0: none). */
  const cutReach = (l: Layout) => {
    const ev = evaluate(l)
    const bands = foamBands(ev.pockets, ev.thickness)
    return ev.pockets.map((p) => ({ p, reach: Math.max(0, ...bands.filter((b) => b.through.includes(p)).map((b) => b.bottom)) }))
  }

  it('cuts every pocket in the view to its own depth, never on through the foam below it', () => {
    // The lying support arm's auto depth (24.24 mm) once rounded to a 24.2 mm band but still counted
    // as reaching past it, so the view cut it right through the insert; so did 6.35, 19.05, 14.14...
    for (const def of ITEMS)
      def.poses.forEach((_, pose) => {
        for (const { p, reach } of cutReach(layout([place(def.id, 0, 0, { pose })]))) {
          expect(Math.abs(reach - p.depth), `${def.id}/${pose} step ${p.step} at ${p.depth}`).toBeLessThan(0.01)
        }
      })
  }, 60000)

  it('cuts the support arm to the depth set, whatever its hundredths, and only a through-cut reaches the bottom', () => {
    for (const pose of [0, 1])
      for (const depth of [24.24, 24.2, 24.26, 12.31, 20.049]) {
        const [{ p, reach }] = cutReach(layout([place('ws-support-arm', 0, 0, { pose, depth })]))
        expect(Math.abs(reach - p.depth), `pose ${pose} @ ${depth}`).toBeLessThan(0.01)
      }
    const ev = evaluate(layout([place('ws-support-arm', 0, 0, { depth: 1000 })]))
    const [{ reach }] = cutReach(layout([place('ws-support-arm', 0, 0, { depth: 1000 })]))
    expect(reach).toBe(ev.thickness)
  })

  it('triangulates foam floors without slivers thrown across them where a finger cutout grazes a pocket', () => {
    // Placements where a finger cutout's edge grazes or runs along a pocket's (the standing support
    // arm's bar, the clamp on its side), leaving a booleaned floor with a zero-width spike or strip:
    // the triangulator once threw long triangles across the floor, seen in X-ray as stray lines.
    const cases: [string, number, string, number, number, number][] = [
      ['ws-support-arm', 2, 'finger-slot', 105, -24, 0],
      ['ws-support-arm', 2, 'thumb-notch', 96, -24, 33],
      ['ws-support-arm', 2, 'finger-slot', -51, 9, 90],
      ['ws-clamp', 1, 'finger-slot', -13.614997863769531, -6.999999046325684, 33],
    ]
    const triArea = (f: Float32Array) => {
      let a = 0
      for (let i = 0; i < f.length; i += 9) a += Math.abs((f[i + 3] - f[i]) * (f[i + 7] - f[i + 1]) - (f[i + 6] - f[i]) * (f[i + 4] - f[i + 1])) / 2
      return a
    }
    for (const [item, pose, notch, x, y, rot] of cases) {
      const ev = evaluate(layout([place(item, 0, 0, { pose }), place(notch, x, y, { rot })]))
      const regions = foamBands(ev.pockets, ev.thickness).map(({ through }) => {
        const holes = unionNonZero(through.flatMap((p) => p.contours))
        return holes.length ? boolean('difference', [ev.outline], holes) : [ev.outline]
      })
      regions.forEach((region, i) => {
        const parts = [...splitRegions(region), ...(i ? splitRegions(boolean('difference', region, regions[i - 1])) : [])]
        for (const r of parts) {
          const want = Math.abs(signedArea(r[0].pts)) - r.slice(1).reduce((s, h) => s + Math.abs(signedArea(h.pts)), 0)
          const got = triArea(capFace(r, 0))
          // Within a hairline of the region: a triangle thrown across it added 5–12 mm².
          expect(got, `${item}/${pose} + ${notch} @ ${x},${y} r${rot}, band ${i}`).toBeLessThan(want + 0.1)
          expect(got).toBeGreaterThan(want - 0.1)
        }
      })
    }
  })

  it('draws X-ray creases only on pocket outlines, never across the foam between pockets', () => {
    // Two layouts that drew a stray diagonal: the cap triangulation has a long, near-degenerate
    // sliver between two pockets, and EdgesGeometry took its noisy normal for a crease.
    const arms = (extra: Placed[]) => [place('ws-support-arm', 36, 90), place('ws-support-arm', 71, 99.5, { rot: 180 }), ...extra]
    const layouts = [
      layout(arms([place('ws-support-arm', 53.5, 16, { pose: 2, depth: 48.5 }), place('ws-support-arm', 53.5, -14, { pose: 2, depth: 48.5 }), place('finger-slot', 62.5, -1, { params: { len: 23.5, w: 107 } })])),
      layout(arms([place('ws-support-arm', 71, 20, { pose: 2 })])),
      mixed,
    ]
    const dist = (x: number, y: number, a: { x: number; y: number }, b: { x: number; y: number }) => {
      const dx = b.x - a.x
      const dy = b.y - a.y
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)))
      return Math.hypot(x - a.x - t * dx, y - a.y - t * dy)
    }
    for (const l of layouts)
      for (const [r, z0, z1] of slabRegions(l)) {
        const e = extrudeSlab(r, z0, z1).userData.creases as Float32Array
        expect(e.length).toBeGreaterThan(0)
        for (let k = 0; k < e.length; k += 6) {
          if (e[k] === e[k + 3] && e[k + 1] === e[k + 4]) continue // upright, at a contour point
          const mx = (e[k] + e[k + 3]) / 2
          const my = (e[k + 1] + e[k + 4]) / 2
          const on = r.some((c) => c.pts.some((p, i) => dist(mx, my, p, c.pts[(i + 1) % c.pts.length]) < 1e-3))
          expect(on, `crease through (${mx.toFixed(2)}, ${my.toFixed(2)}) at z ${e[k + 2]}`).toBe(true)
        }
      }
  })

  it('gives a pocket its own depth when a near sink (same 0.1 mm) was evaluated first', () => {
    const depthAt = (depth: number) => evaluate(layout([place('pencil', 0, 0, { depth })])).items[0].pockets[0].depth
    expect(depthAt(8.24)).toBeCloseTo(8.24, 6)
    expect(depthAt(8.2)).toBeCloseTo(8.2, 6)
    expect(depthAt(8.24)).toBeCloseTo(8.24, 6)
  })
})
