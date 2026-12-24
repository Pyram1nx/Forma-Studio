// The Review sheet: the design's cuts taken out of one board, each to its own depth, as a mesh.
// The board is a stack of slabs between the cut floors (the joint engine's layers), so every
// pocket floor and wall is exact.
import * as THREE from 'three'
import type { Contour, Units } from '../../model/types'
import { boolean, cleanContours, simplify } from '../../geometry/offset'
import { boardGeometry } from '../../features/dovetail/boardGeometry'
import type { BoardSolid } from '../../features/dovetail/joints'
import * as R from '../../features/dovetail/region'

export interface SheetCut {
  /** What the bit clears, design space (y down). */
  swept: Contour[]
  /** null = not set yet. */
  depth: number | null
}

/** A cut with no depth yet shows as a light mark this deep, mm. */
export const MARK_DEPTH = 1
/** Cut floors closer than this are one floor, mm. */
const SAME = 0.001
/** Outline detail finer than this can't be seen here, mm. */
const DETAIL = 0.02

export const depthSet = (depth: number | null | undefined): depth is number => depth != null && Number.isFinite(depth) && depth > 0

/** The sheet a design gets until one is chosen: 3/4 in or 18 mm, or thicker for a deeper cut. */
export function autoThickness(cuts: SheetCut[], units: Units): number {
  return cuts.reduce((t, c) => (depthSet(c.depth) ? Math.max(t, c.depth) : t), units === 'in' ? 19.05 : 18)
}

const ringsOf = (cs: Contour[]): R.Region => cs.filter((c) => c.closed).map((c) => c.pts)

/** The board, `b` running up from its underside. A design with no cuts gets a plain board. */
export function sheetSolid(cuts: SheetCut[], thickness: number): { solid: BoardSolid; bounds: R.Bounds } {
  const cleared = cuts.map((c) => ({
    // Cut geometry is even-odd; the region engine wants wound rings.
    region: ringsOf(boolean('union', c.swept, [])).map((r) => simplify(r, DETAIL, true)).filter((r) => r.length >= 3),
    floor: Math.max(0, thickness - (depthSet(c.depth) ? c.depth : Math.min(MARK_DEPTH, thickness / 2))),
  })).filter((c) => c.region.length)
  cleared.sort((a, b) => a.floor - b.floor)

  const all = R.bounds(cleared.flatMap((c) => c.region))
  const b = cleared.length ? all : { minX: -100, minY: -75, maxX: 100, maxY: 75 }
  const margin = cleared.length ? Math.max(15, 0.12 * Math.max(b.maxX - b.minX, b.maxY - b.minY)) : 0
  const bounds = { minX: b.minX - margin, minY: b.minY - margin, maxX: b.maxX + margin, maxY: b.maxY + margin }
  const sheet = R.rect(bounds.minX, bounds.minY, bounds.maxX, bounds.maxY)

  const layers: BoardSolid['layers'] = []
  let gone: R.Region = []
  let b0 = 0
  let i = 0
  while (b0 < thickness - SAME) {
    const here: R.Region[] = []
    while (i < cleared.length && cleared[i].floor <= b0 + SAME) here.push(cleared[i++].region)
    if (here.length) gone = R.union(gone, ...here)
    const b1 = i < cleared.length ? Math.min(thickness, cleared[i].floor) : thickness
    // Hairlines between cuts that share an edge would break the triangulation.
    const region = gone.length ? ringsOf(cleanContours(R.toContours(R.diff(sheet, gone)))) : sheet
    layers.push({ b0, b1, region })
    b0 = b1
  }
  return { solid: { grain: 'c', layers }, bounds }
}

/** Mesh and crease lines, centred on the origin and lying flat: X right, Y up the screen, Z out of the board. */
export function sheetGeometry(cuts: SheetCut[], thickness: number) {
  const { solid, bounds } = sheetSolid(cuts, thickness)
  const { mesh, edges } = boardGeometry(solid)
  const cx = (bounds.minX + bounds.maxX) / 2
  const cy = (bounds.minY + bounds.maxY) / 2
  // boardGeometry gives (b, c, a) = (height, design y, design x).
  const lay = new THREE.Matrix4().set(0, 0, 1, -cx, 0, -1, 0, cy, 1, 0, 0, 0, 0, 0, 0, 1)
  mesh.applyMatrix4(lay)
  edges.applyMatrix4(lay)
  return { mesh, edges, size: new THREE.Vector3(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY, thickness) }
}
