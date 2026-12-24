// Tool route for the carving animation: the bit centre's path in world space (mm, Z up). It follows
// the cuts that go into the files, in the order they are cut, and nothing else (see planCuts).
import type { Contour, Pt } from '../../model/types'
import { offsetContours } from '../../geometry/offset'
import { passDepths, type CarvePlan } from './carvePlan'

export interface RoutePoint {
  x: number
  y: number
  z: number
  /** The move INTO this point is a non-cutting travel. */
  rapid: boolean
}

/** Upper bound on clearing rings per pocket; keeps the build time bounded on large stock. */
const MAX_RINGS = 300
const MIN_STEPOVER = 0.25
const SAFE_CLEARANCE = 5
/** The bit drops to this height above the cut in one rapid, then feeds in. */
const APPROACH = 1
/** How far Auto Pass goes down per time round, mm: the depth per pass Origin users commonly set. */
export const AUTO_PASS_PITCH = 3

/** One pass along one contour (design space, y down). */
export interface RouteCut {
  contour: Contour
  /** Tip height, world z (mm). */
  tipZ: number
  /** The pass that reaches the cut's own depth; the others only step down to it. */
  final: boolean
  /** Auto Pass: height of the wood the bit winds down through to `tipZ`, world z. Default: straight in. */
  woodZ?: number
}

/** Paths that clear a pocket: its edge first set in by the bit's radius, then on inwards. */
function clearingRings(region: Contour[], r: number): Contour[][] {
  const rings: Contour[][] = []
  // Half-overlapping rings: no spot between two of them, or in the middle, is out of reach.
  const step = Math.max(MIN_STEPOVER, r)
  for (let k = 0; k < MAX_RINGS; k++) {
    const ring = offsetContours(region, -(r + k * step)).filter((c) => c.pts.length >= 3)
    if (!ring.length) break
    rings.push(ring)
  }
  return rings.reverse()
}

/**
 * Every pass of a plan in the order it is cut, exactly what goes into the files: the pockets
 * (shallow first), the on-line toolpaths, then the through-cut between the bridges and the bridges
 * at their own depth. A cut is one pass at its full depth, as it is one shape in the files (Auto
 * Pass steps down to it by itself); with manual passes it is the same stack of depths as there. Pockets narrower than the
 * bit are skipped: the bit does not fit, and the toolpath along them takes that wood.
 */
export function planCuts(plan: CarvePlan): RouteCut[] {
  const out: RouteCut[] = []
  let at: Pt | null = null
  /** One pass over a set of contours, always on to the one starting nearest the bit. */
  const pass = (contours: Contour[], depth: number, final: boolean) => {
    const todo = contours.filter((c) => c.pts.length >= (c.closed ? 3 : 2))
    while (todo.length) {
      let pick = 0
      if (at) {
        let best = Infinity
        for (let i = 0; i < todo.length; i++) {
          const p = todo[i].pts[0]
          const d = (p.x - at.x) ** 2 + (p.y - at.y) ** 2
          if (d < best) {
            best = d
            pick = i
          }
        }
      }
      const c = todo.splice(pick, 1)[0]
      out.push({ contour: c, tipZ: plan.modelH - depth, final })
      at = c.closed ? c.pts[0] : c.pts[c.pts.length - 1]
    }
  }

  /** One cut: a pass per shape it has in the files. */
  const cut = (contours: Contour[][], depth: number, from: number) => {
    if (depth <= 0.01) return
    const ds = passDepths(from, depth, plan.passStep)
    ds.forEach((d, k) => contours.forEach((c) => pass(c, d, k === ds.length - 1)))
  }

  for (const p of plan.pockets ?? []) {
    const rings = clearingRings(p.region, plan.layers[p.layer - 1].sideOffset)
    if (rings.length) cut(rings, p.depth, p.from)
  }
  if (plan.online !== false)
    for (const c of plan.cuts ?? []) {
      if (!plan.passStep) cut([c.contours], c.depth, 0)
      else for (const from of [...new Set(c.from)].sort((a, b) => a - b)) cut([c.contours.filter((_, k) => c.from[k] === from)], c.depth, from)
    }

  if (plan.throughCut && plan.tabs) {
    const { through, bridges, bridgeDepths, bridgeDepth } = plan.tabs
    cut([through], plan.throughDepth, 0)
    bridges.forEach((b, k) => cut([[b]], bridgeDepths[k] ?? bridgeDepth, 0))
  }
  return out
}

/**
 * One contour at tip height tipZ: approach from safe height, feed around, retract. Through more wood
 * than one pass takes, Auto Pass winds down first: a helix round a closed path, a ramp there and
 * back along an open one (its slot in the files is a loop too), then once along at full depth.
 */
function cutLoop(out: RoutePoint[], c: Contour, tipZ: number, safeZ: number, woodZ = tipZ): void {
  const pts = c.pts
  let n = pts.length
  // Closed contours often repeat their first point; the closing move is added below.
  const first = pts[0]
  const last = pts[n - 1]
  if (n > 1 && Math.abs(last.x - first.x) < 1e-9 && Math.abs(last.y - first.y) < 1e-9) n--
  if (n < (c.closed ? 3 : 2)) return
  // Design space y points down; world y points up.
  const x0 = first.x
  const y0 = -first.y
  out.push({ x: x0, y: y0, z: safeZ, rapid: true })
  // One time round, back at the start: along the loop, or out along the path and back.
  const lap: Pt[] = pts.slice(0, n)
  if (c.closed) lap.push(first)
  else for (let i = n - 2; i >= 0; i--) lap.push(pts[i])
  const drop = woodZ - tipZ
  const laps = drop > AUTO_PASS_PITCH + 1e-6 ? Math.ceil(drop / AUTO_PASS_PITCH - 1e-6) : 0
  const startZ = laps ? woodZ : tipZ
  out.push({ x: x0, y: y0, z: startZ + APPROACH, rapid: true })
  out.push({ x: x0, y: y0, z: startZ, rapid: false })
  if (laps) {
    const at = [0]
    for (let i = 1; i < lap.length; i++) at.push(at[i - 1] + Math.hypot(lap[i].x - lap[i - 1].x, lap[i].y - lap[i - 1].y))
    const total = at[at.length - 1] || 1
    for (let k = 0; k < laps; k++)
      for (let i = 1; i < lap.length; i++) out.push({ x: lap[i].x, y: -lap[i].y, z: woodZ - (drop * (k + at[i] / total)) / laps, rapid: false })
  }
  // Once along at full depth: a loop all the way round, an open path to its far end.
  for (let i = 1; i < (c.closed ? lap.length : n); i++) out.push({ x: lap[i].x, y: -lap[i].y, z: tipZ, rapid: false })
  const end = out[out.length - 1]
  out.push({ x: end.x, y: end.y, z: safeZ, rapid: true })
}

/** The bit centre's path along the given passes. Horizontal travel only at the safe height. */
export function routeOf(cuts: RouteCut[], modelH: number): RoutePoint[] {
  const out: RoutePoint[] = []
  for (const c of cuts) cutLoop(out, c.contour, c.tipZ, modelH + SAFE_CLEARANCE, c.woodZ)
  return out
}

/** Bit-centre route for the whole plan, on uncut stock. */
export const buildRoute = (plan: CarvePlan): RoutePoint[] => routeOf(planCuts(plan), plan.modelH)

/** Total path length, mm (cutting and rapid). */
export function routeLength(route: RoutePoint[]): number {
  let len = 0
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1]
    const b = route[i]
    len += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z)
  }
  return len
}
