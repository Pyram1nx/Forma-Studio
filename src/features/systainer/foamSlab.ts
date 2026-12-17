// One foam slab as a mesh: a region (outer contour + holes) extruded between two heights.
//
// The geometry is exactly what THREE.ExtrudeGeometry builds for the region with
// { bevelEnabled: false, curveSegments: 1 } — the same cap triangulation (ShapeUtils.triangulateShape),
// the same wall quads in the same order and winding, the same flat face normals and the same two
// material groups (0 = caps: top and pocket floors, 1 = walls) — without its per-point vector work,
// bevel maths and UVs (the foam has no texture). That made up most of the time it took to re-cut
// the foam while an item is dragged; the result is unchanged.
import * as THREE from 'three'
import type { Contour, Pt } from '../../model/types'
import { cleanContours, splitRegions } from '../../geometry/offset'

/** A pocket depth snapped to the cut file's resolution (0.01 mm), as the foam's bands use it. */
const bandDepth = (d: number) => Math.round(d * 100) / 100

/**
 * The foam's depth bands, top down: a band between each pair of successive pocket depths (and the
 * foam's top and bottom faces), with the pockets that reach right through it, which are the ones
 * at least as deep as its bottom. Band boundaries and that test use the same snapped depths: a
 * boundary rounded one way while the test used the raw depth once counted a 24.24 mm pocket as
 * reaching below its own 24.2 mm floor, so the view cut it through the rest of the foam.
 */
export function foamBands<P extends { depth: number }>(pockets: readonly P[], thickness: number): { top: number; bottom: number; through: P[] }[] {
  const depths = [...new Set(pockets.map((p) => bandDepth(p.depth)))].filter((d) => d > 0 && d < thickness).sort((a, b) => a - b)
  const bounds = [0, ...depths, thickness]
  return bounds.slice(1).map((bottom, i) => ({ top: bounds[i], bottom, through: pockets.filter((p) => bandDepth(p.depth) >= bottom - 1e-9) }))
}

/** Consecutive duplicate points dropped, the closing repeat included (as ExtrudeGeometry's Path does). */
function dedupe(pts: Pt[]): THREE.Vector2[] {
  const out: THREE.Vector2[] = []
  for (const p of pts) {
    const last = out[out.length - 1]
    if (last && last.x === p.x && last.y === p.y) continue
    out.push(new THREE.Vector2(p.x, p.y))
  }
  if (out.length > 2 && out[0].equals(out[out.length - 1])) out.pop()
  return out
}

/** One region's contours wound as ExtrudeGeometry winds them (outer first), and its cap triangulation. */
function triangulate(region: Contour[]): { rings: THREE.Vector2[][]; faces: number[][] } {
  let outer = dedupe(region[0].pts)
  const holes = region.slice(1).map((h) => dedupe(h.pts))
  // ExtrudeGeometry winds the outer contour clockwise, and then any clockwise hole the other way.
  if (!THREE.ShapeUtils.isClockWise(outer)) {
    outer = outer.reverse()
    for (let h = 0; h < holes.length; h++) if (THREE.ShapeUtils.isClockWise(holes[h])) holes[h] = holes[h].reverse()
  }
  return { rings: [outer, ...holes], faces: THREE.ShapeUtils.triangulateShape(outer, holes) }
}

/** Whether a triangulation covers exactly its region: its triangles' area against the contours'. */
function covers({ rings, faces }: { rings: THREE.Vector2[][]; faces: number[][] }): boolean {
  const verts = rings.flat()
  let tri = 0
  for (const [a, b, c] of faces) tri += Math.abs((verts[b].x - verts[a].x) * (verts[c].y - verts[a].y) - (verts[c].x - verts[a].x) * (verts[b].y - verts[a].y)) / 2
  const want = rings.reduce((s, r, i) => s + (i ? -1 : 1) * Math.abs(THREE.ShapeUtils.area(r)), 0)
  return Math.abs(tri - want) <= 0.01 + want * 1e-6
}

/**
 * The region's contours (outer first, each wound as ExtrudeGeometry winds it) and its cap triangles,
 * indexing the contours' points end to end. Normally exactly ExtrudeGeometry's. But pockets whose
 * edges cross at a grazing angle or share a stretch of edge (a finger cutout along a pocket's side)
 * can leave a booleaned region with a part of no width — a hairline spike, a hole run along the
 * outer edge — and the triangulator can't cope with an outline that touches itself: it throws long
 * triangles across the region, which X-ray shows as stray lines. When the triangles don't cover the
 * region exactly, its zero-width parts are cleaned off (cleanContours, a few microns) and each
 * piece left is triangulated on its own.
 */
function capFaces(region: Contour[]): { rings: THREE.Vector2[][]; faces: number[][] } {
  const first = triangulate(region)
  if (covers(first)) return first
  const rings: THREE.Vector2[][] = []
  const faces: number[][] = []
  let base = 0
  for (const piece of splitRegions(cleanContours(region))) {
    const t = triangulate(piece)
    for (const f of t.faces) faces.push(f.map((i) => i + base))
    for (const r of t.rings) {
      rings.push(r)
      base += r.length
    }
  }
  return { rings, faces }
}

/** The region's flat face at height z, facing up (as extrudeSlab's top cap): 9 floats a triangle. */
export function capFace(region: Contour[], z: number): Float32Array {
  const { rings, faces } = capFaces(region)
  const verts = rings.flat()
  const pos = new Float32Array(faces.length * 9)
  let o = 0
  for (const f of faces) {
    for (const i of f) {
      pos[o++] = verts[i].x
      pos[o++] = verts[i].y
      pos[o++] = z
    }
  }
  return pos
}

/** The region extruded from z0 up to z1 (ExtrudeGeometry's output, translated to z0). */
export function extrudeSlab(region: Contour[], z0: number, z1: number): THREE.BufferGeometry {
  const { rings, faces } = capFaces(region)
  const verts = rings.flat()
  const vlen = verts.length
  const tris = faces.length * 2 + vlen * 2
  const pos = new Float32Array(tris * 9)
  let o = 0
  // Vertex index i is layer 0 (z0) for i < vlen, layer 1 (z1) above.
  const put = (i: number) => {
    const v = verts[i % vlen]
    pos[o++] = v.x
    pos[o++] = v.y
    pos[o++] = i < vlen ? z0 : z1
  }
  // Caps: the bottom faces reversed, then the top faces.
  for (const f of faces) {
    put(f[2])
    put(f[1])
    put(f[0])
  }
  for (const f of faces) {
    put(f[0] + vlen)
    put(f[1] + vlen)
    put(f[2] + vlen)
  }
  const capVerts = o / 3
  // Walls: each contour walked backwards, one quad (two triangles) per edge.
  let off = 0
  for (const c of rings) {
    for (let i = c.length - 1; i >= 0; i--) {
      const k = i - 1 < 0 ? c.length - 1 : i - 1
      const a = off + i
      const b = off + k
      const cc = off + k + vlen
      const d = off + i + vlen
      put(a)
      put(b)
      put(d)
      put(b)
      put(cc)
      put(d)
    }
    off += c.length
  }
  // Flat normals: each triangle's face normal on all three corners (computeVertexNormals on a
  // non-indexed geometry).
  const nrm = new Float32Array(pos.length)
  for (let t = 0; t < pos.length; t += 9) {
    const abx = pos[t] - pos[t + 3]
    const aby = pos[t + 1] - pos[t + 4]
    const abz = pos[t + 2] - pos[t + 5]
    const cbx = pos[t + 6] - pos[t + 3]
    const cby = pos[t + 7] - pos[t + 4]
    const cbz = pos[t + 8] - pos[t + 5]
    let nx = cby * abz - cbz * aby
    let ny = cbz * abx - cbx * abz
    let nz = cbx * aby - cby * abx
    const len = Math.hypot(nx, ny, nz)
    if (len > 0) {
      nx /= len
      ny /= len
      nz /= len
    }
    for (let k = 0; k < 9; k += 3) {
      nrm[t + k] = nx
      nrm[t + k + 1] = ny
      nrm[t + k + 2] = nz
    }
  }
  // The caps are flat, so their normals are exactly down and up. Worked out per triangle, a
  // near-degenerate sliver of the triangulation (a long one between two pockets) can get any
  // normal at all, and X-ray's ghost, which brightens faces seen edge-on, drew it as a streak.
  for (let k = 0; k < capVerts * 3; k += 3) {
    nrm[k] = 0
    nrm[k + 1] = 0
    nrm[k + 2] = k < (capVerts * 3) / 2 ? -1 : 1
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, o), 3))
  g.setAttribute('normal', new THREE.BufferAttribute(nrm.subarray(0, o), 3))
  g.addGroup(0, capVerts, 0)
  g.addGroup(capVerts, o / 3 - capVerts, 1)
  g.userData.creases = slabCreases(rings, z0, z1)
  return g
}

/** cos 30°: walls meeting at a sharper turn than this have a crease between them (as THREE.EdgesGeometry's default). */
const CREASE_COS = Math.cos(Math.PI / 6)

/**
 * The crease lines of a slab (6 floats a segment), from its contours rather than its triangles:
 * every contour edge at the top and the bottom (where a cap meets a wall), and an upright line at
 * every contour point where the wall turns by more than 30°. That is what THREE.EdgesGeometry
 * finds on a well-made slab. But it judges each edge by the normals of the triangles either side,
 * and a near-degenerate sliver of the cap triangulation (a long one between two pockets that
 * nearly line up) has a normal that's numerical noise: it found a "crease" there and X-ray drew a
 * stray line across the foam.
 */
export function slabCreases(rings: Pt[][], z0: number, z1: number): Float32Array {
  const out: number[] = []
  for (const c of rings) {
    const n = c.length
    for (let i = 0; i < n; i++) {
      const p = c[i]
      const q = c[(i + 1) % n]
      out.push(p.x, p.y, z0, q.x, q.y, z0, p.x, p.y, z1, q.x, q.y, z1)
      const r = c[(i + n - 1) % n]
      const ax = p.x - r.x
      const ay = p.y - r.y
      const bx = q.x - p.x
      const by = q.y - p.y
      const la = Math.hypot(ax, ay)
      const lb = Math.hypot(bx, by)
      if (la > 0 && lb > 0 && (ax * bx + ay * by) / (la * lb) < CREASE_COS) out.push(p.x, p.y, z0, p.x, p.y, z1)
    }
  }
  return new Float32Array(out)
}
