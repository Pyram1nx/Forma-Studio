// Tool route for the carving animation: the bit centre's path, layer by layer, in world space
// (mm, Z up). Clearing is contour-parallel. Each ring keeps the bit centre a fixed distance
// outside the layer's forbidden region, so waste is eaten from the outside in and the finishing
// pass hugs the model last, where the bit has the least material to chew through.
import type { Contour, Pt } from '../../model/types'
import { boolean, offsetContours, signedArea } from '../../geometry/offset'
import type { Bit } from './bits'
import type { CarvePlan } from './carvePlan'

export interface RoutePoint {
  x: number
  y: number
  z: number
  /** The move INTO this point is a non-cutting travel. */
  rapid: boolean
}

/** Upper bound on clearing rings per layer; keeps the build time bounded on large stock. */
const MAX_RINGS = 300
const MIN_STEPOVER = 0.25
const SAFE_CLEARANCE = 5
/** The bit drops to this height above the cut in one rapid, then feeds in. */
const APPROACH = 1
const THROUGH_PASSES = 3

/** Area of closed contours with holes subtracted. */
function netArea(cs: Contour[]): number {
  let a = 0
  for (const c of cs) if (c.closed) a += signedArea(c.pts)
  return Math.abs(a)
}

interface Rect {
  x0: number
  x1: number
  y0: number
  y1: number
}

const rectOf = (cs: Contour[]): Rect => {
  const r = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity }
  for (const c of cs)
    for (const p of c.pts) {
      r.x0 = Math.min(r.x0, p.x)
      r.x1 = Math.max(r.x1, p.x)
      r.y0 = Math.min(r.y0, p.y)
      r.y1 = Math.max(r.y1, p.y)
    }
  return r
}

/** Part of segment a→b inside the rectangle as parameters [t0, t1] (Liang–Barsky), or null. */
function clipSegment(a: Pt, b: Pt, r: Rect): [number, number] | null {
  const dx = b.x - a.x
  const dy = b.y - a.y
  let t0 = 0
  let t1 = 1
  for (const [p, q] of [
    [-dx, a.x - r.x0],
    [dx, r.x1 - a.x],
    [-dy, a.y - r.y0],
    [dy, r.y1 - a.y],
  ]) {
    if (Math.abs(p) < 1e-12) {
      if (q < 0) return null
      continue
    }
    const t = q / p
    if (p < 0) t0 = Math.max(t0, t)
    else t1 = Math.min(t1, t)
    if (t0 > t1) return null
  }
  return [t0, t1]
}

/**
 * The runs of a closed loop that lie over the stock rectangle. A loop wholly inside comes back
 * whole (closed); one that leaves the stock comes back as open runs, so the bit never travels
 * the part of a ring that is out in the air beside the block.
 */
export function clipLoopToRect(c: Contour, r: Rect): Contour[] {
  const n = c.pts.length
  if (n < 2) return []
  if (c.pts.every((p) => p.x >= r.x0 && p.x <= r.x1 && p.y >= r.y0 && p.y <= r.y1)) return [c]
  const lerp = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
  const runs: Pt[][] = []
  let cur: Pt[] | null = null
  const segs = c.closed ? n : n - 1
  for (let i = 0; i < segs; i++) {
    const a = c.pts[i]
    const b = c.pts[(i + 1) % n]
    const t = clipSegment(a, b, r)
    if (!t) {
      cur = null
      continue
    }
    const p = lerp(a, b, t[0])
    const q = lerp(a, b, t[1])
    if (!cur || t[0] > 1e-9) {
      cur = [p]
      runs.push(cur)
    }
    cur.push(q)
    if (t[1] < 1 - 1e-9) cur = null
  }
  // A closed loop whose first run starts at its first point continues its last run.
  if (c.closed && runs.length > 1) {
    const first = runs[0]
    const last = runs[runs.length - 1]
    const a = last[last.length - 1]
    if (Math.hypot(a.x - first[0].x, a.y - first[0].y) < 1e-9) {
      runs.pop()
      runs[0] = [...last, ...first.slice(1)]
    }
  }
  return runs.filter((pts) => pts.length >= 2).map((pts) => ({ closed: false, pts }))
}

/**
 * Contour-parallel rings around a layer's forbidden region F, outermost first. Ring k is the
 * boundary of F grown by k·step, cut back to the stock (`stockRect`): what lies beside the block
 * is air. The first k whose growth covers the whole (bit-grown) stock gives nothing new, so it
 * ends the sequence.
 */
function clearingRings(toolpath: Contour[], stock: Contour[], stockRect: Rect, step: number): Contour[][] {
  if (!toolpath.length) return []
  const stockArea = netArea(stock)
  const rings: Contour[][] = []
  for (let k = 1; k <= MAX_RINGS; k++) {
    const grown = offsetContours(toolpath, k * step)
    if (netArea(boolean('intersection', grown, stock)) >= stockArea - 1e-3) break
    const ring = grown.filter((c) => c.pts.length >= 3).flatMap((c) => clipLoopToRect(c, stockRect))
    if (ring.length) rings.push(ring)
  }
  return rings.reverse()
}

/** One closed loop at tip height tipZ: approach from safe height, feed around, retract. */
function cutLoop(out: RoutePoint[], c: Contour, tipZ: number, safeZ: number): void {
  const pts = c.pts
  let n = pts.length
  // Closed contours often repeat their first point; the closing move is added below.
  const first = pts[0]
  const last = pts[n - 1]
  if (n > 1 && Math.abs(last.x - first.x) < 1e-9 && Math.abs(last.y - first.y) < 1e-9) n--
  if (n < 3) return
  // Design space y points down; world y points up.
  const x0 = first.x
  const y0 = -first.y
  out.push({ x: x0, y: y0, z: safeZ, rapid: true })
  out.push({ x: x0, y: y0, z: tipZ + APPROACH, rapid: true })
  out.push({ x: x0, y: y0, z: tipZ, rapid: false })
  for (let i = 1; i < n; i++) out.push({ x: pts[i].x, y: -pts[i].y, z: tipZ, rapid: false })
  if (c.closed) out.push({ x: x0, y: y0, z: tipZ, rapid: false })
  const end = out[out.length - 1]
  out.push({ x: end.x, y: end.y, z: safeZ, rapid: true })
}

/**
 * One pass over a set of design-space contours at tip height tipZ. The next loop is the one
 * whose start is nearest the bit, which keeps the rapid travel short.
 */
function cutContours(out: RoutePoint[], contours: Contour[], tipZ: number, safeZ: number): void {
  const todo = contours.filter((c) => c.pts.length >= (c.closed ? 3 : 2))
  while (todo.length) {
    let pick = 0
    if (out.length) {
      const at = out[out.length - 1]
      let best = Infinity
      for (let i = 0; i < todo.length; i++) {
        const p = todo[i].pts[0]
        const d = (p.x - at.x) ** 2 + (-p.y - at.y) ** 2
        if (d < best) {
          best = d
          pick = i
        }
      }
    }
    cutLoop(out, todo.splice(pick, 1)[0], tipZ, safeZ)
  }
}

/**
 * Bit-centre route for the whole carve: every layer shallow to deep (clearing rings outside in,
 * then the finishing pass), then the through-cut passes if requested. Horizontal travel only
 * happens at the safe height, so the bit never sweeps across the stock below the model top.
 * Outline-only plans (plan.rings === false, multi-sided jobs without pocket output) skip the
 * clearing rings and just follow the outlines around the mesh.
 */
export function buildRoute(plan: CarvePlan, bit: Bit): RoutePoint[] {
  const R = bit.diameter / 2
  const safeZ = plan.modelH + SAFE_CLEARANCE
  const out: RoutePoint[] = []
  const grownStock = offsetContours(plan.stock, R)
  const stockRect = rectOf(plan.stock)
  const rings = plan.rings !== false

  for (const layer of plan.layers) {
    const tipZ = plan.modelH - layer.depth
    const step = Math.max(MIN_STEPOVER, 1.4 * layer.sideOffset)
    if (rings) for (const ring of clearingRings(layer.toolpath, grownStock, stockRect, step)) cutContours(out, ring, tipZ, safeZ)
    cutContours(out, layer.path, tipZ, safeZ)
  }

  if (plan.throughCut && plan.outline.length) {
    const outer = offsetContours(plan.outline, R)
    const from = plan.layers.length ? plan.layers[plan.layers.length - 1].depth : 0
    const to = plan.throughDepth
    const passes = to - from > 1e-6 ? THROUGH_PASSES : 1
    for (let p = 1; p <= passes; p++) {
      const depth = from + ((to - from) * p) / passes
      cutContours(out, outer, plan.modelH - depth, safeZ)
    }
  }
  return out
}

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
