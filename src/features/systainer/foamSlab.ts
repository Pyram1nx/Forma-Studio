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

/** The region's contours wound as ExtrudeGeometry winds them, and its cap triangulation. */
function capFaces(region: Contour[]): { outer: THREE.Vector2[]; holes: THREE.Vector2[][]; faces: number[][] } {
  let outer = dedupe(region[0].pts)
  const holes = region.slice(1).map((h) => dedupe(h.pts))
  // ExtrudeGeometry winds the outer contour clockwise, and then any clockwise hole the other way.
  if (!THREE.ShapeUtils.isClockWise(outer)) {
    outer = outer.reverse()
    for (let h = 0; h < holes.length; h++) if (THREE.ShapeUtils.isClockWise(holes[h])) holes[h] = holes[h].reverse()
  }
  return { outer, holes, faces: THREE.ShapeUtils.triangulateShape(outer, holes) }
}

/** The region's flat face at height z, facing up (as extrudeSlab's top cap): 9 floats a triangle. */
export function capFace(region: Contour[], z: number): Float32Array {
  const { outer, holes, faces } = capFaces(region)
  const verts = outer.concat(...holes)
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
  const { outer, holes, faces } = capFaces(region)
  const verts = outer.concat(...holes)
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
  for (const c of [outer, ...holes]) {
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
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, o), 3))
  g.setAttribute('normal', new THREE.BufferAttribute(nrm.subarray(0, o), 3))
  g.addGroup(0, capVerts, 0)
  g.addGroup(capVerts, o / 3 - capVerts, 1)
  return g
}
