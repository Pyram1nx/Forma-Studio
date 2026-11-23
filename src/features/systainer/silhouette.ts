// Top-view silhouettes of triangle soups, for pockets (layout.ts) and for items whose traced
// pockets come from their own mesh (catalog.ts). Kept apart from layout.ts so the catalogue can use
// it without a circular import.
import type { Contour, Pt } from '../../model/types'
import { signedArea, simplify, unionNonZero } from '../../geometry/offset'
import { marchingLoops, smoothTrace } from '../paper/trace'

/** Triangles clipped to z <= zMax (Sutherland–Hodgman against one plane) and seen from above. */
function clippedPolys(tris: Float32Array, zMax: number, each: (pts: Pt[]) => void): void {
  const P: [number, number, number][] = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ]
  for (let i = 0; i < tris.length; i += 9) {
    for (let k = 0; k < 3; k++) P[k] = [tris[i + k * 3], tris[i + k * 3 + 1], tris[i + k * 3 + 2]]
    if (P[0][2] >= zMax && P[1][2] >= zMax && P[2][2] >= zMax) continue
    // Clip to z <= zMax (Sutherland–Hodgman against one plane).
    let pts: Pt[]
    if (P[0][2] <= zMax && P[1][2] <= zMax && P[2][2] <= zMax) pts = P.map(([x, y]) => ({ x, y }))
    else {
      pts = []
      for (let k = 0; k < 3; k++) {
        const a = P[k]
        const b = P[(k + 1) % 3]
        const ain = a[2] <= zMax
        const bin = b[2] <= zMax
        if (ain) pts.push({ x: a[0], y: a[1] })
        if (ain !== bin) {
          const t = (zMax - a[2]) / (b[2] - a[2])
          pts.push({ x: a[0] + t * (b[0] - a[0]), y: a[1] + t * (b[1] - a[1]) })
        }
      }
    }
    if (pts.length >= 3) each(pts)
  }
}

/** Outline, seen from above, of the part of the posed model below height `zMax`. */
export function silhouette(tris: Float32Array, zMax: number): Contour[] {
  const polys: Contour[] = []
  clippedPolys(tris, zMax, (pts) => {
    const area = signedArea(pts)
    if (Math.abs(area) < 1e-4) return
    polys.push({ closed: true, pts: area < 0 ? pts.reverse() : pts })
  })
  return unionNonZero(polys).map((c) => ({ closed: true, pts: simplify(c.pts, 0.05, true) }))
}

// ---------- Silhouettes at any height, fast (pocket depths) ----------
//
// `silhouette` unions every triangle below the cut each time, and that union (thousands of
// overlapping triangles) is nearly all of its cost: 30–250 ms for the detailed models, paid again
// on every step of the depth slider. But a step only changes the triangles the cut passes through
// — the ones wholly below it are the same set as before, give or take a few. So the triangles are
// sorted by their top once, unions of the lowest k are kept (every CHUNK triangles, and recent
// ones), and a cut at any height unions the nearest kept one with just the few triangles above it
// plus the clipped ones the cut crosses. The same triangles go in, clipped the same way, and come
// out with the same simplification: the outline is the one `silhouette` draws (to Clipper's 1 µm
// grid). An identical set of inputs hands back the very same contour array, so everything keyed on
// it downstream (placed pockets, foam slabs) is reused too.

interface SilIndex {
  tris: Float32Array
  /** Triangle offsets into `tris`, by their highest z. */
  order: Int32Array
  /** Highest and lowest z of each triangle, in `order`. */
  hi: Float64Array
  lo: Float64Array
  /** Each triangle seen from above, wound positive; null when edge-on (no area). In `order`. */
  proj: (Pt[] | null)[]
  /** Unions (unsimplified) of the first k triangles in `order`. */
  prefix: Map<number, Contour[]>
  /** Finished silhouettes, by what went into them. */
  done: Map<string, Contour[]>
}

const CHUNK = 128
/** Kept non-checkpoint prefix unions and finished silhouettes per model. */
const KEEP = 48
const silIndexes = new WeakMap<Float32Array, SilIndex>()

function silIndex(tris: Float32Array): SilIndex {
  let ix = silIndexes.get(tris)
  if (ix) return ix
  const n = tris.length / 9
  const hiOf = (i: number) => Math.max(tris[i * 9 + 2], tris[i * 9 + 5], tris[i * 9 + 8])
  const idx = Array.from({ length: n }, (_, i) => i).sort((a, b) => hiOf(a) - hiOf(b))
  const order = new Int32Array(n)
  const hi = new Float64Array(n)
  const lo = new Float64Array(n)
  const proj: (Pt[] | null)[] = []
  idx.forEach((t, j) => {
    const o = t * 9
    order[j] = o
    hi[j] = hiOf(t)
    lo[j] = Math.min(tris[o + 2], tris[o + 5], tris[o + 8])
    const pts = [
      { x: tris[o], y: tris[o + 1] },
      { x: tris[o + 3], y: tris[o + 4] },
      { x: tris[o + 6], y: tris[o + 7] },
    ]
    const a = signedArea(pts)
    proj.push(Math.abs(a) < 1e-4 ? null : a < 0 ? pts.reverse() : pts)
  })
  ix = { tris, order, hi, lo, proj, prefix: new Map(), done: new Map() }
  silIndexes.set(tris, ix)
  return ix
}

/** Union of the first k triangles in height order, built on the checkpoint below it. */
function prefixUnion(ix: SilIndex, k: number): Contour[] {
  if (k <= 0) return []
  const hit = ix.prefix.get(k)
  if (hit) return hit
  const c = Math.floor((k - 1) / CHUNK) * CHUNK
  const polys: Contour[] = [...prefixUnion(ix, c)]
  for (let j = c; j < k; j++) {
    const p = ix.proj[j]
    if (p) polys.push({ closed: true, pts: p })
  }
  const u = unionNonZero(polys)
  ix.prefix.set(k, u)
  // Checkpoints stay; other prefixes (recent slider positions) are dropped oldest first.
  if (k % CHUNK && ix.prefix.size > ix.order.length / CHUNK + KEEP)
    for (const key of ix.prefix.keys())
      if (key % CHUNK) {
        ix.prefix.delete(key)
        break
      }
  return u
}

/** The same outline as `silhouette(tris, zMax)`, worked out incrementally (see above). */
export function silhouetteAt(tris: Float32Array, zMax: number): Contour[] {
  const ix = silIndex(tris)
  const n = ix.order.length
  // Triangles wholly below the cut: those whose top is under it.
  let a = 0
  let b = n
  while (a < b) {
    const m = (a + b) >> 1
    if (ix.hi[m] < zMax) a = m + 1
    else b = m
  }
  const k = a
  // The rest that reach below the cut: clipped to it, as `silhouette` does.
  const extra: Contour[] = []
  const t = ix.tris
  for (let j = k; j < n; j++) {
    if (ix.lo[j] >= zMax) continue
    clippedPolys(t.subarray(ix.order[j], ix.order[j] + 9), zMax, (pts) => {
      const ar = signedArea(pts)
      if (Math.abs(ar) < 1e-4) return
      extra.push({ closed: true, pts: ar < 0 ? pts.reverse() : pts })
    })
  }
  const key = `${k}|${extra.map((c) => c.pts.map((p) => `${p.x},${p.y}`).join(' ')).join(';')}`
  const hit = ix.done.get(key)
  if (hit) return hit
  const base = prefixUnion(ix, k)
  const u = extra.length ? unionNonZero([...base, ...extra]) : base
  const out = u.map((c) => ({ closed: true, pts: simplify(c.pts, 0.05, true) }))
  ix.done.set(key, out)
  if (ix.done.size > KEEP) ix.done.delete(ix.done.keys().next().value!)
  return out
}

/** Largest bitmap silhouetteRaster draws (pixels); a bigger model is drawn coarser. */
const MAX_RASTER_PX = 16_000_000

const insidePoly = (x: number, y: number, pts: Pt[]) => {
  let inside = false
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i]
    const b = pts[j]
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

/**
 * The same outline as `silhouette`, drawn on a bitmap of `px` mm pixels and traced back to
 * contours with Trace's outline vectoriser (paper/trace.ts). Its time grows with the triangle
 * count only linearly, so it suits dense meshes (uploaded models, scans) that would take the
 * polygon union minutes; edges come out within about half a pixel. Holes wind opposite to their
 * outer loop, like `silhouette`'s.
 */
export function silhouetteRaster(tris: Float32Array, zMax: number, px: number): Contour[] {
  const polys: Pt[][] = []
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  clippedPolys(tris, zMax, (pts) => {
    polys.push(pts)
    for (const p of pts) {
      x0 = Math.min(x0, p.x)
      y0 = Math.min(y0, p.y)
      x1 = Math.max(x1, p.x)
      y1 = Math.max(y1, p.y)
    }
  })
  if (!polys.length) return []
  const cell = Math.max(px, Math.sqrt(((x1 - x0) * (y1 - y0)) / MAX_RASTER_PX))
  const w = Math.ceil((x1 - x0) / cell) + 2
  const h = Math.ceil((y1 - y0) / cell) + 2
  const ox = x0 - cell
  const oy = y0 - cell
  const mask = new Uint8Array(w * h)
  // Fill every pixel whose centre lies in a triangle (clipped triangles stay convex): scanlines.
  for (const pts of polys) {
    let py0 = Infinity
    let py1 = -Infinity
    for (const p of pts) {
      py0 = Math.min(py0, p.y)
      py1 = Math.max(py1, p.y)
    }
    const r0 = Math.max(0, Math.ceil((py0 - oy) / cell - 0.5))
    const r1 = Math.min(h - 1, Math.floor((py1 - oy) / cell - 0.5))
    for (let r = r0; r <= r1; r++) {
      const y = oy + (r + 0.5) * cell
      let a = Infinity
      let b = -Infinity
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const p = pts[i]
        const q = pts[j]
        if (p.y > y === q.y > y) continue
        const x = p.x + ((y - p.y) * (q.x - p.x)) / (q.y - p.y)
        a = Math.min(a, x)
        b = Math.max(b, x)
      }
      if (!(b >= a)) continue
      const c0 = Math.max(0, Math.ceil((a - ox) / cell - 0.5))
      const c1 = Math.min(w - 1, Math.floor((b - ox) / cell - 0.5))
      if (c1 >= c0) mask.fill(1, r * w + c0, r * w + c1 + 1)
    }
  }
  const loops = marchingLoops(mask, w, h)
    .map((l) => simplify(smoothTrace(l.map((p) => ({ x: ox + p.x * cell, y: oy + p.y * cell })), true, cell), 0.05, true))
    .filter((l) => l.length >= 3 && Math.abs(signedArea(l)) > cell * cell)
  // Wind each loop by how deep it is nested: outers one way, holes the other.
  return loops.map((l) => {
    const depth = loops.reduce((d, o) => (o !== l && insidePoly(l[0].x, l[0].y, o) ? d + 1 : d), 0)
    const pos = signedArea(l) > 0
    return { closed: true, pts: pos === (depth % 2 === 0) ? l : l.slice().reverse() }
  })
}
