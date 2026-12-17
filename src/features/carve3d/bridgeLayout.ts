// Where the bridges go on the cut-out.
//
// The cut-out's bit-centre path is a loop around the part; a bridge is a stretch of it the bit
// leaves standing. Its place is an arc length along the loop's MAIN outer contour (the largest),
// measured from the loop's first point the way splitTabs measures it. Positions come from one of
// three sources:
// - auto: the number of bridges from the loop's length (BRIDGE_SPACING), placed by bestPlaces;
// - a set count, placed by bestPlaces;
// - spots the user slid into place (model-frame x/y), projected onto the loop.
// bestPlaces spreads the bridges evenly and slides each one to the straightest stretch nearby:
// a bridge on a straight edge is easy to cut off and sand flush, one on a tight curve is not.
import type { Contour, Pt } from '../../model/types'
import { signedArea } from '../../geometry/offset'

/** Auto mode: about one bridge per this much cut-out path, mm. */
export const BRIDGE_SPACING = 200
export const MIN_AUTO_BRIDGES = 2
export const MAX_AUTO_BRIDGES = 12

/** The loop's points, closed (first point repeated at the end), and the arc length at each. */
export interface Loop {
  pts: Pt[]
  cum: number[]
  length: number
}

export function toLoop(c: Contour): Loop {
  const pts = [...c.pts, c.pts[0]]
  const cum = [0]
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y))
  return { pts, cum, length: cum[cum.length - 1] }
}

/** Index of the main outer contour: the largest closed one (null if there is none). */
export function mainLoopIndex(contours: Contour[]): number | null {
  let best: number | null = null
  let area = 0
  contours.forEach((c, i) => {
    if (!c.closed || c.pts.length < 3) return
    const a = Math.abs(signedArea(c.pts))
    if (a > area) {
      area = a
      best = i
    }
  })
  return best
}

const wrap = (s: number, P: number) => ((s % P) + P) % P

/** Point at arc length s (wrapped onto the loop). */
export function pointAt(loop: Loop, s: number): Pt {
  const { pts, cum, length } = loop
  if (length <= 0) return pts[0]
  const t = wrap(s, length)
  let lo = 0
  let hi = cum.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (cum[mid] <= t) lo = mid
    else hi = mid
  }
  const seg = cum[lo + 1] - cum[lo] || 1
  const f = (t - cum[lo]) / seg
  return { x: pts[lo].x + f * (pts[lo + 1].x - pts[lo].x), y: pts[lo].y + f * (pts[lo + 1].y - pts[lo].y) }
}

/** Arc length of the loop point nearest p. */
export function project(loop: Loop, p: Pt): number {
  const { pts, cum } = loop
  let best = Infinity
  let at = 0
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i]
    const b = pts[i + 1]
    const ex = b.x - a.x
    const ey = b.y - a.y
    const L2 = ex * ex + ey * ey
    const t = L2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.y - a.y) * ey) / L2)) : 0
    const d = Math.hypot(p.x - (a.x + t * ex), p.y - (a.y + t * ey))
    if (d < best) {
      best = d
      at = cum[i] + t * Math.sqrt(L2)
    }
  }
  return at
}

/** The stretch of the loop from s0 to s1 (s1 > s0, wrapping), as points. */
export function stretch(loop: Loop, s0: number, s1: number): Pt[] {
  const out: Pt[] = [pointAt(loop, s0)]
  const P = loop.length
  for (let lap = 0; lap < 2; lap++)
    for (let i = 1; i + 1 < loop.pts.length; i++) {
      const s = loop.cum[i] + lap * P
      if (s > s0 + 1e-9 && s < s1 - 1e-9) out.push(loop.pts[i])
    }
  out.push(pointAt(loop, s1))
  return out
}

/** Bridges auto mode puts on a loop this long. */
export function autoCount(length: number): number {
  return Math.max(MIN_AUTO_BRIDGES, Math.min(MAX_AUTO_BRIDGES, Math.round(length / BRIDGE_SPACING)))
}

/**
 * Arc-length centres for `count` bridges, each `span` long on the loop: evenly spread, every one
 * slid (within a quarter of the spacing) to where the loop turns least over the span and a bit
 * either side. The spread's start is tried at several offsets; the straightest set wins.
 */
export function bestPlaces(loop: Loop, count: number, span: number): number[] {
  const P = loop.length
  if (count <= 0 || P <= 0) return []
  // Resample at an even step, then the turning at each sample: prefix sums give any window's
  // total turn in O(1).
  const h = Math.max(0.25, P / 3000)
  const N = Math.max(8, Math.round(P / h))
  const step = P / N
  const sp = Array.from({ length: N }, (_, i) => pointAt(loop, i * step))
  const turn = new Float64Array(N)
  for (let i = 0; i < N; i++) {
    const a = sp[(i - 1 + N) % N]
    const b = sp[i]
    const c = sp[(i + 1) % N]
    const t = Math.atan2((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x), (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y))
    turn[i] = Math.abs(t)
  }
  const pre = new Float64Array(2 * N + 1)
  for (let i = 0; i < 2 * N; i++) pre[i + 1] = pre[i] + turn[i % N]
  const half = Math.min(N / 2 - 1, Math.ceil((span / 2 + span / 4) / step))
  const cost = (s: number) => {
    const c = Math.round(wrap(s, P) / step) + N
    const lo = c - half
    const hi = c + half
    // pre covers indices 0..2N; c ± half stays inside [0, 2N] after the +N shift.
    return pre[Math.min(2 * N, hi + 1)] - pre[Math.max(0, lo)]
  }
  const D = P / count
  const slide = D / 4
  const probe = Math.max(step, slide / 24)
  let best: number[] = []
  let bestCost = Infinity
  const tries = Math.min(48, Math.max(8, Math.round(D / probe)))
  for (let j = 0; j < tries; j++) {
    const s0 = (j * D) / tries
    const at: number[] = []
    let total = 0
    for (let k = 0; k < count; k++) {
      const base = s0 + k * D
      let pick = base
      let pc = Infinity
      for (let d = -slide; d <= slide + 1e-9; d += probe) {
        // A slight pull towards the even spread breaks ties between equally straight stretches.
        const c = cost(base + d) + (0.02 * Math.abs(d)) / Math.max(slide, 1e-9)
        if (c < pc) {
          pc = c
          pick = base + d
        }
      }
      at.push(wrap(pick, P))
      total += pc
    }
    if (total < bestCost - 1e-9) {
      bestCost = total
      best = at
    }
  }
  return best.sort((a, b) => a - b)
}
