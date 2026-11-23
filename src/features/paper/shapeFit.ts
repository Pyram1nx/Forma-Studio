// Simplify for Trace: turn traced polylines into real geometry.
//
// Every traced contour goes through a small shape recogniser. Each candidate
// model is fitted by least squares and kept only if it explains the trace to
// within a tolerance that scales with the contour's size (hand-drawn lines
// wobble; a big shape may wobble more in mm than a small one):
//
//   closed loops:  circle -> ellipse -> rectangle / square
//   anything else: split into straight lines and circular arcs, joined at
//                  true intersections where they meet at a corner
//
// The simplest model that fits wins, so a wobbly circle becomes one circle,
// a box becomes four straight edges with sharp corners, and a slot becomes
// two lines and two arcs. Lines within a couple of degrees of horizontal or
// vertical are squared up. The result is a pen contour (lines + cubic arcs),
// so it imports as true curves; its flattening replaces the traced points.
// When nothing fits (or the result strays from the trace), the contour is
// left exactly as traced.
import type { Contour, PenContour, PenNode, Pt } from '../../model/types'
import { arcSegs, segsToPen, type Seg } from '../../geometry/curves'
import { flattenPen } from '../../geometry/pen'
import { signedArea } from '../../geometry/offset'

export type FitKind = 'line' | 'arc' | 'circle' | 'ellipse' | 'rectangle' | 'square' | 'triangle' | 'polygon' | 'path'

export interface FitResult {
  kind: FitKind
  pen: PenContour
  /** The pen flattened: what replaces the traced points. */
  contour: Contour
}

export interface SimplifyOptions {
  /** Fit tolerance as a fraction of each contour's size (bbox diagonal). */
  rel?: number
  /** Tolerance floor and ceiling in mm. */
  minMm?: number
  maxMm?: number
}

const TAU = Math.PI * 2
const DEG = Math.PI / 180
/** Lines and axes this close to horizontal / vertical are squared up. */
const SNAP_RAD = 2 * DEG
/** A turn this sharp over the corner span is a corner (a split point, and no circle). */
const CORNER_RAD = 40 * DEG
const STRONG_CORNER_RAD = 55 * DEG
/** Line / arc pieces fit to this fraction of the whole-shape tolerance. */
const SEG_TOL = 0.85

/* ------------------------------------------------------------------ */
/* Small vector helpers                                                */
/* ------------------------------------------------------------------ */

const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y })
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y)
const cross = (a: Pt, b: Pt) => a.x * b.y - a.y * b.x
const dot = (a: Pt, b: Pt) => a.x * b.x + a.y * b.y
const unit = (a: Pt): Pt => {
  const L = Math.hypot(a.x, a.y)
  return L > 1e-12 ? { x: a.x / L, y: a.y / L } : { x: 1, y: 0 }
}
const wrapPi = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

function bboxDiag(pts: Pt[]): number {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const p of pts) {
    if (p.x < x0) x0 = p.x
    if (p.y < y0) y0 = p.y
    if (p.x > x1) x1 = p.x
    if (p.y > y1) y1 = p.y
  }
  return Math.hypot(x1 - x0, y1 - y0)
}

/** Points re-spaced evenly `step` mm apart along the polyline (a closed loop does not repeat its start). */
export function resampleEven(pts: Pt[], closed: boolean, step: number): Pt[] {
  const n = pts.length
  if (n < 2) return pts.slice()
  const out: Pt[] = [pts[0]]
  const segs = closed ? n : n - 1
  let carry = 0
  for (let i = 0; i < segs; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % n]
    const L = dist(a, b)
    let t = step - carry
    while (t <= L) {
      out.push({ x: a.x + ((b.x - a.x) * t) / L, y: a.y + ((b.y - a.y) * t) / L })
      t += step
    }
    carry = L - (t - step)
  }
  if (closed) {
    // The last sample may sit on top of the first.
    if (out.length > 2 && dist(out[out.length - 1], out[0]) < step * 0.5) out.pop()
  } else if (dist(out[out.length - 1], pts[n - 1]) > 1e-9) out.push(pts[n - 1])
  return out
}

/** Accept a fit when nearly every point is within tol and none is far off (a speck of grain may poke out). */
function within(errs: ArrayLike<number>, tol: number): boolean {
  const n = errs.length
  if (!n) return false
  let over = 0
  for (let i = 0; i < n; i++) {
    const e = errs[i]
    if (e > 2 * tol) return false
    if (e > tol) over++
  }
  return over <= Math.floor(0.05 * n)
}

function rms(errs: ArrayLike<number>): number {
  let s = 0
  for (let i = 0; i < errs.length; i++) s += errs[i] * errs[i]
  return Math.sqrt(s / Math.max(1, errs.length))
}

/** Snap an angle to the nearest multiple of 90 degrees when within SNAP_RAD. */
function snapAxis(a: number): number {
  const q = Math.round(a / (Math.PI / 2)) * (Math.PI / 2)
  return Math.abs(wrapPi(a - q)) < SNAP_RAD ? q : a
}

/* ------------------------------------------------------------------ */
/* Primitive fits                                                      */
/* ------------------------------------------------------------------ */

interface LinePrim {
  type: 'line'
  /** A point on the line and its unit direction. */
  c: Pt
  d: Pt
}
interface ArcPrim {
  type: 'arc'
  c: Pt
  r: number
  /** Signed sweep the points travel around c (radians). */
  sweep: number
}
type Prim = LinePrim | ArcPrim

/** Total least squares line. */
function fitLine(pts: Pt[]): { prim: LinePrim; errs: Float64Array } {
  const n = pts.length
  let mx = 0, my = 0
  for (const p of pts) {
    mx += p.x
    my += p.y
  }
  mx /= n
  my /= n
  let sxx = 0, sxy = 0, syy = 0
  for (const p of pts) {
    const u = p.x - mx, v = p.y - my
    sxx += u * u
    sxy += u * v
    syy += v * v
  }
  let ang = 0.5 * Math.atan2(2 * sxy, sxx - syy)
  // Degenerate spread: fall back to the chord's direction.
  if (sxx + syy < 1e-18) ang = Math.atan2(pts[n - 1].y - pts[0].y, pts[n - 1].x - pts[0].x)
  ang = snapAxis(ang)
  const d = { x: Math.cos(ang), y: Math.sin(ang) }
  const c = { x: mx, y: my }
  const errs = new Float64Array(n)
  for (let i = 0; i < n; i++) errs[i] = Math.abs(cross(d, sub(pts[i], c)))
  return { prim: { type: 'line', c, d }, errs }
}

/** Solve a 3x3 linear system (Cramer); null when singular. */
function solve3(m: number[], b: number[]): number[] | null {
  const [a, b1, c, d, e, f, g, h, i] = m
  const det = a * (e * i - f * h) - b1 * (d * i - f * g) + c * (d * h - e * g)
  if (Math.abs(det) < 1e-18) return null
  const dx = b[0] * (e * i - f * h) - b1 * (b[1] * i - f * b[2]) + c * (b[1] * h - e * b[2])
  const dy = a * (b[1] * i - f * b[2]) - b[0] * (d * i - f * g) + c * (d * b[2] - b[1] * g)
  const dz = a * (e * b[2] - b[1] * h) - b1 * (d * b[2] - b[1] * g) + b[0] * (d * h - e * g)
  return [dx / det, dy / det, dz / det]
}

/** Geometric circle fit: Kåsa's algebraic fit, refined by Gauss-Newton on true distances. */
function fitCircle(pts: Pt[]): { c: Pt; r: number } | null {
  const n = pts.length
  if (n < 3) return null
  let mx = 0, my = 0
  for (const p of pts) {
    mx += p.x
    my += p.y
  }
  mx /= n
  my /= n
  let suu = 0, suv = 0, svv = 0, suuu = 0, svvv = 0, suvv = 0, svuu = 0
  for (const p of pts) {
    const u = p.x - mx, v = p.y - my
    suu += u * u
    suv += u * v
    svv += v * v
    suuu += u * u * u
    svvv += v * v * v
    suvv += u * v * v
    svuu += v * u * u
  }
  const det = suu * svv - suv * suv
  if (Math.abs(det) < 1e-18) return null
  const bu = 0.5 * (suuu + suvv)
  const bv = 0.5 * (svvv + svuu)
  const uc = (bu * svv - bv * suv) / det
  const vc = (suu * bv - suv * bu) / det
  let cx = uc + mx
  let cy = vc + my
  let r = Math.sqrt(uc * uc + vc * vc + (suu + svv) / n)
  if (!Number.isFinite(r)) return null
  for (let it = 0; it < 12; it++) {
    const JTJ = [0, 0, 0, 0, 0, 0, 0, 0, 0]
    const JTr = [0, 0, 0]
    for (const p of pts) {
      const dx = p.x - cx, dy = p.y - cy
      const di = Math.hypot(dx, dy)
      if (di < 1e-12) continue
      const j = [-dx / di, -dy / di, -1]
      const res = di - r
      for (let a = 0; a < 3; a++) {
        JTr[a] += j[a] * res
        for (let b = 0; b < 3; b++) JTJ[a * 3 + b] += j[a] * j[b]
      }
    }
    const step = solve3(JTJ, JTr)
    if (!step) break
    cx -= step[0]
    cy -= step[1]
    r -= step[2]
    if (Math.abs(step[0]) + Math.abs(step[1]) + Math.abs(step[2]) < 1e-9) break
  }
  if (!(r > 0) || !Number.isFinite(cx) || !Number.isFinite(cy)) return null
  return { c: { x: cx, y: cy }, r }
}

/** Fit an arc to points that run around a circle in one direction. */
function fitArc(pts: Pt[], size: number): { prim: ArcPrim; errs: Float64Array } | null {
  const f = fitCircle(pts)
  if (!f || f.r > 20 * size + 50) return null
  const n = pts.length
  let sweep = 0
  let back = 0
  let prev = Math.atan2(pts[0].y - f.c.y, pts[0].x - f.c.x)
  const deltas: number[] = []
  for (let i = 1; i < n; i++) {
    const a = Math.atan2(pts[i].y - f.c.y, pts[i].x - f.c.x)
    const d = wrapPi(a - prev)
    deltas.push(d)
    sweep += d
    prev = a
  }
  if (Math.abs(sweep) < 4 * DEG || Math.abs(sweep) > TAU + 0.2) return null
  for (const d of deltas) if (Math.sign(d) !== Math.sign(sweep)) back += Math.abs(d)
  if (back > 0.05 * Math.abs(sweep)) return null
  if (!evenTurning(pts, sweep)) return null
  const errs = new Float64Array(n)
  for (let i = 0; i < n; i++) errs[i] = Math.abs(dist(pts[i], f.c) - f.r)
  return { prim: { type: 'arc', c: f.c, r: f.r, sweep }, errs }
}

/**
 * An arc turns at the same rate all along. A straight run plus a rounded
 * corner can sit inside a loose tolerance of one big arc, but its turning is
 * all bunched at the corner: each third of a real arc carries about a third
 * of the turn. Arcs turning under 15 degrees are not judged (wobble swamps them).
 */
function evenTurning(pts: Pt[], sweep: number): boolean {
  const n = pts.length
  if (n < 12) return true
  const k = Math.max(1, Math.round(n / 24))
  const heading = (i: number) => {
    const a = pts[Math.max(0, i - k)]
    const b = pts[Math.min(n - 1, i + k)]
    return Math.atan2(b.y - a.y, b.x - a.x)
  }
  const cuts = [0, Math.round(n / 3), Math.round((2 * n) / 3), n - 1]
  const h = cuts.map(heading)
  const sg = Math.sign(sweep)
  const parts = [0, 1, 2].map((i) => wrapPi(h[i + 1] - h[i]) * sg)
  // The heading's own total turn: a huge, shallow fitted circle can hide a bend at one end.
  const total = parts[0] + parts[1] + parts[2]
  if (Math.max(Math.abs(sweep), total) < 15 * DEG) return true
  return parts.every((p) => p >= 0.12 * Math.max(total, Math.abs(sweep)))
}

/** Area moments of a closed polygon: area (signed), centroid and central second moments. */
function moments(pts: Pt[]) {
  const n = pts.length
  let A = 0, cx = 0, cy = 0, ixx = 0, iyy = 0, ixy = 0
  // Shift to the first point for numerical stability.
  const o = pts[0]
  for (let i = 0; i < n; i++) {
    const p = sub(pts[i], o)
    const q = sub(pts[(i + 1) % n], o)
    const k = p.x * q.y - q.x * p.y
    A += k
    cx += (p.x + q.x) * k
    cy += (p.y + q.y) * k
    ixx += (p.x * p.x + p.x * q.x + q.x * q.x) * k
    iyy += (p.y * p.y + p.y * q.y + q.y * q.y) * k
    ixy += (p.x * q.y + 2 * p.x * p.y + 2 * q.x * q.y + q.x * p.y) * k
  }
  A /= 2
  if (Math.abs(A) < 1e-12) return null
  cx /= 6 * A
  cy /= 6 * A
  const mxx = ixx / (12 * A) - cx * cx
  const myy = iyy / (12 * A) - cy * cy
  const mxy = ixy / (24 * A) - cx * cy
  return { A, c: { x: cx + o.x, y: cy + o.y }, mxx, myy, mxy }
}

/** Distance from p to the ellipse (centre c, semi-axes a >= b, rotation th), by Newton on the foot angle. */
function ellipseDist(p: Pt, c: Pt, a: number, b: number, th: number): number {
  const cs = Math.cos(th), sn = Math.sin(th)
  const dx = p.x - c.x, dy = p.y - c.y
  const x = Math.abs(cs * dx + sn * dy)
  const y = Math.abs(-sn * dx + cs * dy)
  let t = Math.atan2(a * y, b * x)
  for (let i = 0; i < 6; i++) {
    const ct = Math.cos(t), st = Math.sin(t)
    const f = (a * a - b * b) * st * ct - x * a * st + y * b * ct
    const df = (a * a - b * b) * (ct * ct - st * st) - x * a * ct - y * b * st
    if (Math.abs(df) < 1e-12) break
    t -= f / df
  }
  return Math.hypot(x - a * Math.cos(t), y - b * Math.sin(t))
}

/* ------------------------------------------------------------------ */
/* Corners                                                             */
/* ------------------------------------------------------------------ */

/** Turning angle at each point over a span of k points either side. */
function turns(P: Pt[], closed: boolean, k: number): Float64Array {
  const n = P.length
  const t = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    if (!closed && (i < k || i >= n - k)) continue
    const a = P[(i - k + n) % n]
    const b = P[i]
    const c = P[(i + k) % n]
    const u = sub(b, a), v = sub(c, b)
    const lu = Math.hypot(u.x, u.y), lv = Math.hypot(v.x, v.y)
    if (lu < 1e-12 || lv < 1e-12) continue
    t[i] = Math.acos(Math.max(-1, Math.min(1, dot(u, v) / (lu * lv))))
  }
  return t
}

/** Indices of corner peaks: turns above CORNER_RAD that are the sharpest within ±k. */
function cornerPeaks(t: Float64Array, closed: boolean, k: number): number[] {
  const n = t.length
  const out: number[] = []
  for (let i = 0; i < n; i++) {
    if (t[i] < CORNER_RAD) continue
    let peak = true
    for (let d = -k; d <= k && peak; d++) {
      if (!d) continue
      const j = closed ? (i + d + n) % n : i + d
      if (j < 0 || j >= n) continue
      if (t[j] > t[i] || (t[j] === t[i] && d < 0)) peak = false
    }
    if (peak) out.push(i)
  }
  return out
}

/* ------------------------------------------------------------------ */
/* Pen output helpers                                                  */
/* ------------------------------------------------------------------ */

function reversePen(pc: PenContour): PenContour {
  const nodes: PenNode[] = pc.nodes
    .slice()
    .reverse()
    .map((n) => {
      const out: PenNode = { x: n.x, y: n.y }
      if (n.out) out.in = { ...n.out }
      if (n.in) out.out = { ...n.in }
      if (n.smooth) out.smooth = true
      return out
    })
  return { nodes, closed: pc.closed }
}

/** Build the result, keeping a closed loop's winding (outer vs hole direction) as traced. */
function finish(kind: FitKind, pen: PenContour, wantArea: number): FitResult {
  let contour = flattenPen(pen)
  if (pen.closed && wantArea !== 0 && Math.sign(signedArea(contour.pts)) !== Math.sign(wantArea)) {
    pen = reversePen(pen)
    contour = flattenPen(pen)
  }
  return { kind, pen, contour }
}

const lineSeg = (a: Pt, b: Pt): Seg => ({ p0: a, p3: b })

/** An ellipse (or circle) pen rotated by th about c. */
function ellipsePenAt(c: Pt, rx: number, ry: number, th: number): PenContour {
  const segs = arcSegs({ x: 0, y: 0 }, rx, ry, 0, TAU)
  const cs = Math.cos(th), sn = Math.sin(th)
  const m = (p: Pt): Pt => ({ x: c.x + cs * p.x - sn * p.y, y: c.y + sn * p.x + cs * p.y })
  return segsToPen(
    segs.map((s) => ({ p0: m(s.p0), c1: s.c1 && m(s.c1), c2: s.c2 && m(s.c2), p3: m(s.p3) })),
    true,
  )
}

/* ------------------------------------------------------------------ */
/* Whole-loop recognisers                                              */
/* ------------------------------------------------------------------ */

function tryCircle(P: Pt[], tol: number, area: number): FitResult | null {
  const f = fitCircle(P)
  if (!f || f.r < tol) return null
  const errs = P.map((p) => Math.abs(dist(p, f.c) - f.r))
  if (!within(errs, tol)) return null
  return finish('circle', ellipsePenAt(f.c, f.r, f.r, 0), area)
}

function tryEllipse(P: Pt[], tol: number, area: number): FitResult | null {
  const m = moments(P)
  if (!m) return null
  const tr = m.mxx + m.myy
  const disc = Math.sqrt(Math.max(0, ((m.mxx - m.myy) / 2) ** 2 + m.mxy * m.mxy))
  const l1 = tr / 2 + disc
  const l2 = tr / 2 - disc
  if (!(l2 > 0)) return null
  // A filled ellipse with semi-axes a, b has central moments a^2/4 and b^2/4.
  const a = 2 * Math.sqrt(l1)
  const b = 2 * Math.sqrt(l2)
  if (b < tol) return null
  const th = snapAxis(0.5 * Math.atan2(2 * m.mxy, m.mxx - m.myy))
  const errs = P.map((p) => ellipseDist(p, m.c, a, b, th))
  if (!within(errs, tol)) return null
  return finish('ellipse', ellipsePenAt(m.c, a, b, th), area)
}

function convexHull(pts: Pt[]): Pt[] {
  const p = pts.slice().sort((a, b) => a.x - b.x || a.y - b.y)
  if (p.length < 3) return p
  const lower: Pt[] = []
  for (const q of p) {
    while (lower.length >= 2 && cross(sub(lower[lower.length - 1], lower[lower.length - 2]), sub(q, lower[lower.length - 2])) <= 0) lower.pop()
    lower.push(q)
  }
  const upper: Pt[] = []
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i]
    while (upper.length >= 2 && cross(sub(upper[upper.length - 1], upper[upper.length - 2]), sub(q, upper[upper.length - 2])) <= 0) upper.pop()
    upper.push(q)
  }
  upper.pop()
  lower.pop()
  return lower.concat(upper)
}

/** Distance from (u, v) to the outline of the box [u0,u1] x [v0,v1]. */
function boxEdgeDist(u: number, v: number, u0: number, u1: number, v0: number, v1: number): number {
  if (u >= u0 && u <= u1 && v >= v0 && v <= v1) return Math.min(u - u0, u1 - u, v - v0, v1 - v)
  const du = u < u0 ? u0 - u : u > u1 ? u - u1 : 0
  const dv = v < v0 ? v0 - v : v > v1 ? v - v1 : 0
  return Math.hypot(du, dv)
}

const median = (a: number[]) => {
  if (!a.length) return NaN
  const s = a.slice().sort((x, y) => x - y)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : 0.5 * (s[m - 1] + s[m])
}

function tryRect(P: Pt[], tol: number, area: number): FitResult | null {
  const hull = convexHull(P)
  if (hull.length < 3) return null
  // Orientation of the minimum-area bounding box: one of its sides lies along a hull edge.
  let best = Infinity
  let bestTh = 0
  for (let i = 0; i < hull.length; i++) {
    const e = sub(hull[(i + 1) % hull.length], hull[i])
    const th = Math.atan2(e.y, e.x)
    const cs = Math.cos(th), sn = Math.sin(th)
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity
    for (const p of hull) {
      const u = cs * p.x + sn * p.y
      const v = -sn * p.x + cs * p.y
      if (u < u0) u0 = u
      if (u > u1) u1 = u
      if (v < v0) v0 = v
      if (v > v1) v1 = v
    }
    const A = (u1 - u0) * (v1 - v0)
    if (A < best) {
      best = A
      bestTh = th
    }
  }
  // Fold to [-45°, 45°) so the snap to the paper's axes sees the smallest rotation.
  let th = bestTh - Math.round(bestTh / (Math.PI / 2)) * (Math.PI / 2)
  th = snapAxis(th)
  const cs = Math.cos(th), sn = Math.sin(th)
  const U = P.map((p) => cs * p.x + sn * p.y)
  const V = P.map((p) => -sn * p.x + cs * p.y)
  let u0 = Math.min(...U), u1 = Math.max(...U), v0 = Math.min(...V), v1 = Math.max(...V)
  if (u1 - u0 < 3 * tol || v1 - v0 < 3 * tol) return null
  // Each side sits at the median of the points nearest to it (the bounding box is the wobble's outer envelope).
  for (let pass = 0; pass < 2; pass++) {
    const side: number[][] = [[], [], [], []]
    for (let i = 0; i < P.length; i++) {
      const d = [Math.abs(U[i] - u0), Math.abs(U[i] - u1), Math.abs(V[i] - v0), Math.abs(V[i] - v1)]
      let k = 0
      for (let j = 1; j < 4; j++) if (d[j] < d[k]) k = j
      side[k].push(k < 2 ? U[i] : V[i])
    }
    if (side.some((s) => s.length < 3)) return null
    u0 = median(side[0])
    u1 = median(side[1])
    v0 = median(side[2])
    v1 = median(side[3])
  }
  const errs = P.map((_, i) => boxEdgeDist(U[i], V[i], u0, u1, v0, v1))
  if (!within(errs, tol)) return null
  let w = u1 - u0
  let h = v1 - v0
  const cu = (u0 + u1) / 2
  const cv = (v0 + v1) / 2
  let kind: FitKind = 'rectangle'
  if (Math.abs(w - h) <= Math.max(tol, 0.03 * Math.max(w, h))) {
    w = h = (w + h) / 2
    kind = 'square'
  }
  // The trace must reach into every corner: a rounded box is not a rectangle.
  const cornersUV = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]
  for (const [cu0, cv0] of cornersUV) {
    let bd = Infinity
    for (let i = 0; i < P.length; i++) bd = Math.min(bd, Math.hypot(U[i] - cu0, V[i] - cv0))
    if (bd > 1.5 * tol) return null
  }
  const toXY = (u: number, v: number): Pt => ({ x: cs * u - sn * v, y: sn * u + cs * v })
  const c = [toXY(cu - w / 2, cv - h / 2), toXY(cu + w / 2, cv - h / 2), toXY(cu + w / 2, cv + h / 2), toXY(cu - w / 2, cv + h / 2)]
  const segs = c.map((p, i) => lineSeg(p, c[(i + 1) % 4]))
  return finish(kind, segsToPen(segs, true), area)
}

/* ------------------------------------------------------------------ */
/* Line / arc segmentation                                             */
/* ------------------------------------------------------------------ */

interface Piece {
  /** Index range into the (cyclic, for closed loops) point list; b may exceed n on a loop. */
  a: number
  b: number
  prim: Prim
}

function segmentPath(P: Pt[], closed: boolean, tol: number, size: number, corners: number[]): FitResult | null {
  const n = P.length
  const at = (i: number) => P[closed ? ((i % n) + n) % n : i]
  const range = (a: number, b: number) => {
    const out: Pt[] = []
    for (let i = a; i <= b; i++) out.push(at(i))
    return out
  }
  // Pieces fit tighter than whole shapes: a loose line or arc can paper over a rounded corner.
  const segTol = SEG_TOL * tol
  const fitRange = (a: number, b: number): Prim | null => {
    const pts = range(a, b)
    if (pts.length < 2) return null
    const L = fitLine(pts)
    const lineOk = within(L.errs, segTol)
    if (pts.length < 5) return lineOk ? L.prim : null
    const A = fitArc(pts, size)
    const arcOk = !!A && within(A.errs, segTol)
    // A line is the simpler answer, unless it is really a slice of a bend: the arc clearly turns and fits far better.
    if (lineOk && arcOk && Math.abs(A!.prim.sweep) > 15 * DEG && rms(A!.errs) < 0.5 * rms(L.errs)) return A!.prim
    if (lineOk) return L.prim
    return arcOk ? A!.prim : null
  }

  const pieces: Piece[] = []
  const split = (a: number, b: number, depth: number) => {
    const f = fitRange(a, b)
    if (f || b - a < 8 || depth > 40) {
      pieces.push({ a, b, prim: f ?? fitLine(range(a, b)).prim })
      return
    }
    const pa = at(a), pb = at(b)
    const chord = sub(pb, pa)
    const cl = Math.hypot(chord.x, chord.y)
    let m = -1
    let md = -1
    for (let i = a + 3; i <= b - 3; i++) {
      const q = sub(at(i), pa)
      const d = cl > tol ? Math.abs(cross(chord, q)) / cl : Math.hypot(q.x, q.y)
      if (d > md) {
        md = d
        m = i
      }
    }
    if (m < 0) m = (a + b) >> 1
    split(a, m, depth + 1)
    split(m, b, depth + 1)
  }

  // Breaks: the corners; a loop starts at its first corner so no piece straddles the seam.
  let start = 0
  let breaks: number[]
  if (closed) {
    start = corners.length ? corners[0] : 0
    breaks = corners.length ? corners.map((c) => (c < start ? c + n : c)) : [start]
    breaks.push(start + n)
  } else {
    breaks = [0, ...corners.filter((c) => c > 2 && c < n - 3), n - 1]
  }
  for (let i = 0; i + 1 < breaks.length; i++) split(breaks[i], breaks[i + 1], 0)

  // Merge neighbours whose union still fits one primitive, until nothing changes.
  let changed = true
  while (changed && pieces.length > 1) {
    changed = false
    for (let i = 0; i + 1 < pieces.length; i++) {
      const f = fitRange(pieces[i].a, pieces[i + 1].b)
      if (f) {
        pieces.splice(i, 2, { a: pieces[i].a, b: pieces[i + 1].b, prim: f })
        changed = true
      }
    }
    if (closed && pieces.length > 2) {
      const last = pieces[pieces.length - 1]
      const first = pieces[0]
      const f = fitRange(last.a, first.b + n)
      if (f) {
        const rest = pieces.slice(1, -1).map((p) => ({ ...p, a: p.a + n, b: p.b + n }))
        pieces.length = 0
        pieces.push({ a: last.a, b: first.b + n, prim: f }, ...rest)
        changed = true
      }
    }
  }
  if (closed && pieces.length < 2) return null

  // Joints between pieces: a true intersection where they meet at an angle, else the mean of the two feet.
  const project = (p: Pt, q: Prim): Pt =>
    q.type === 'line'
      ? { x: q.c.x + q.d.x * dot(sub(p, q.c), q.d), y: q.c.y + q.d.y * dot(sub(p, q.c), q.d) }
      : (() => {
          const u = unit(sub(p, q.c))
          return { x: q.c.x + u.x * q.r, y: q.c.y + u.y * q.r }
        })()
  const tangent = (p: Pt, q: Prim): Pt => (q.type === 'line' ? q.d : (() => {
    const u = unit(sub(p, q.c))
    return { x: -u.y, y: u.x }
  })())
  const joint = (p: Prim, q: Prim, x: Pt): Pt => {
    const sinA = Math.abs(cross(tangent(x, p), tangent(x, q)))
    if (sinA > Math.sin(12 * DEG)) {
      const hits = intersect(p, q)
      let bestP: Pt | null = null
      let bd = 3 * tol
      for (const h of hits) {
        const d = dist(h, x)
        if (d < bd) {
          bd = d
          bestP = h
        }
      }
      if (bestP) return bestP
    }
    // Meeting smoothly. A line and an arc touch where the arc's centre drops onto the line,
    // which keeps the line exactly on its (possibly squared-up) fit.
    const line = p.type === 'line' ? p : q.type === 'line' ? q : null
    const arc = p.type === 'arc' ? p : q.type === 'arc' ? q : null
    if (line && arc) {
      const foot = project(arc.c, line)
      return dist(foot, x) < 3 * tol + arc.r * 0.2 ? foot : project(x, line)
    }
    const a = project(x, p)
    const b = project(x, q)
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
  }

  const m = pieces.length
  const J: Pt[] = []
  for (let i = 0; i < m; i++) {
    if (i === 0 && !closed) J.push(project(at(pieces[0].a), pieces[0].prim))
    else {
      const prev = pieces[(i - 1 + m) % m]
      J.push(joint(prev.prim, pieces[i].prim, at(pieces[i].a)))
    }
  }
  J.push(closed ? J[0] : project(at(pieces[m - 1].b), pieces[m - 1].prim))

  const segs: Seg[] = []
  let lines = 0
  let arcs = 0
  for (let i = 0; i < m; i++) {
    const p0 = J[i]
    const p1 = J[i + 1]
    if (dist(p0, p1) < 1e-6) continue
    const prim = pieces[i].prim
    if (prim.type === 'line') {
      segs.push(lineSeg(p0, p1))
      lines++
      continue
    }
    const s = arcThrough(p0, p1, prim, range(pieces[i].a, pieces[i].b))
    if (!s) {
      segs.push(lineSeg(p0, p1))
      lines++
      continue
    }
    const as = arcSegs(s.c, s.r, s.r, s.a0, s.sweep)
    as[0].p0 = p0
    as[as.length - 1].p3 = p1
    segs.push(...as)
    arcs++
  }
  if (!segs.length) return null
  const pen = segsToPen(segs, closed)
  if (pen.nodes.length < (closed ? 3 : 2)) return null
  let kind: FitKind = 'path'
  if (!closed && m === 1) kind = arcs ? 'arc' : 'line'
  else if (closed && !arcs) kind = lines === 3 ? 'triangle' : 'polygon'
  return finish(kind, pen, closed ? signedArea(P) : 0)
}

/** Line/line, line/circle or circle/circle intersection points. */
function intersect(p: Prim, q: Prim): Pt[] {
  if (p.type === 'line' && q.type === 'line') {
    const den = cross(p.d, q.d)
    if (Math.abs(den) < 1e-9) return []
    const t = cross(sub(q.c, p.c), q.d) / den
    return [{ x: p.c.x + p.d.x * t, y: p.c.y + p.d.y * t }]
  }
  if (p.type === 'arc' && q.type === 'line') return intersect(q, p)
  if (p.type === 'line' && q.type === 'arc') {
    const f = sub(p.c, q.c)
    const b = dot(f, p.d)
    const c = dot(f, f) - q.r * q.r
    const disc = b * b - c
    if (disc < 0) return []
    const s = Math.sqrt(disc)
    return [-b - s, -b + s].map((t) => ({ x: p.c.x + p.d.x * t, y: p.c.y + p.d.y * t }))
  }
  const a = p as ArcPrim
  const b = q as ArcPrim
  const d = dist(a.c, b.c)
  if (d < 1e-9 || d > a.r + b.r || d < Math.abs(a.r - b.r)) return []
  const l = (a.r * a.r - b.r * b.r + d * d) / (2 * d)
  const h = Math.sqrt(Math.max(0, a.r * a.r - l * l))
  const u = unit(sub(b.c, a.c))
  const mx = a.c.x + u.x * l
  const my = a.c.y + u.y * l
  return [
    { x: mx - u.y * h, y: my + u.x * h },
    { x: mx + u.y * h, y: my - u.x * h },
  ]
}

/**
 * The arc from p0 to p1 that best fits the piece's points, bending the way the fit does. Joints
 * move the ends a little, so the fitted circle no longer runs through them: the centre slides
 * along the chord's bisector (one free parameter) to the circle through both ends that hugs the trace.
 */
function arcThrough(p0: Pt, p1: Pt, f: ArcPrim, pts: Pt[]): { c: Pt; r: number; a0: number; sweep: number } | null {
  const chord = sub(p1, p0)
  const d = Math.hypot(chord.x, chord.y)
  if (d < 1e-9) return null
  const h = d / 2
  const mid = { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 }
  const nrm = { x: -chord.y / d, y: chord.x / d }
  const centre = (q: number): Pt => ({ x: mid.x + nrm.x * q, y: mid.y + nrm.y * q })
  const cost = (q: number) => {
    const c = centre(q)
    const r = Math.hypot(q, h)
    let e = 0
    for (const p of pts) {
      const v = dist(p, c) - r
      e += v * v
    }
    return e
  }
  // Start from the fitted centre's offset and search a generous bracket around it.
  const q0 = dot(sub(f.c, mid), nrm)
  const span = 2 * Math.max(f.r, h)
  let lo = q0 - span
  let hi = q0 + span
  const g = (Math.sqrt(5) - 1) / 2
  let x1 = hi - g * (hi - lo)
  let x2 = lo + g * (hi - lo)
  let f1 = cost(x1)
  let f2 = cost(x2)
  for (let it = 0; it < 60 && hi - lo > 1e-6; it++) {
    if (f1 < f2) {
      hi = x2
      x2 = x1
      f2 = f1
      x1 = hi - g * (hi - lo)
      f1 = cost(x1)
    } else {
      lo = x1
      x1 = x2
      f1 = f2
      x2 = lo + g * (hi - lo)
      f2 = cost(x2)
    }
  }
  const q = (lo + hi) / 2
  const c = centre(q)
  const r = Math.hypot(q, h)
  const a0 = Math.atan2(p0.y - c.y, p0.x - c.x)
  const a1 = Math.atan2(p1.y - c.y, p1.x - c.x)
  let sweep = a1 - a0
  if (f.sweep > 0) while (sweep <= 0) sweep += TAU
  else while (sweep >= 0) sweep -= TAU
  return { c, r, a0, sweep }
}

/* ------------------------------------------------------------------ */
/* Entry points                                                        */
/* ------------------------------------------------------------------ */

/** Largest distance (sampled) from the traced points to the simplified contour. */
function strayFrom(P: Pt[], c: Contour): number {
  const Q = c.pts
  const m = Q.length
  const segs = c.closed ? m : m - 1
  let worst = 0
  const stride = Math.max(1, Math.floor(P.length / 300))
  for (let i = 0; i < P.length; i += stride) {
    const p = P[i]
    let bd = Infinity
    for (let k = 0; k < segs; k++) {
      const a = Q[k]
      const b = Q[(k + 1) % m]
      const ab = sub(b, a)
      const L2 = dot(ab, ab)
      const t = L2 > 0 ? Math.max(0, Math.min(1, dot(sub(p, a), ab) / L2)) : 0
      const d = Math.hypot(p.x - a.x - ab.x * t, p.y - a.y - ab.y * t)
      if (d < bd) bd = d
    }
    if (bd > worst) worst = bd
  }
  return worst
}

/** Recognise one traced contour as clean geometry, or null to keep it as traced. */
export function fitContour(c: Contour, opts: SimplifyOptions = {}): FitResult | null {
  const { rel = 0.015, minMm = 0.2, maxMm = 1.2 } = opts
  const closed = c.closed && c.pts.length >= 3
  if (c.pts.length < 2) return null
  const size = bboxDiag(c.pts)
  if (!(size > 0.5)) return null
  let tol = Math.min(maxMm, Math.max(minMm, rel * size))
  const step = Math.min(0.5, Math.max(0.05, size / 300))
  const P = resampleEven(c.pts, closed, step)
  if (P.length < (closed ? 8 : 2)) return null
  const area = closed ? signedArea(P) : 0
  if (closed) {
    // The outline of a thin stroke is only a stroke width across (2 x area / perimeter):
    // a tolerance near that would fold its caps and corners flat.
    let per = 0
    for (let i = 0; i < P.length; i++) per += dist(P[i], P[(i + 1) % P.length])
    const thick = per > 0 ? (2 * Math.abs(area)) / per : 0
    tol = Math.max(Math.min(minMm, 0.1 * thick), Math.min(tol, 0.2 * thick))
  }

  const k = Math.max(2, Math.round(Math.min(3, Math.max(0.5, 0.03 * size)) / step))
  const t = turns(P, closed, Math.min(k, Math.floor(P.length / 4) || 1))
  const corners = cornerPeaks(t, closed, k)

  let r: FitResult | null = null
  if (closed) {
    let maxTurn = 0
    for (let i = 0; i < t.length; i++) if (t[i] > maxTurn) maxTurn = t[i]
    if (maxTurn < STRONG_CORNER_RAD) r = tryCircle(P, tol, area) ?? tryEllipse(P, tol, area)
    r ??= tryRect(P, tol, area)
  }
  r ??= segmentPath(P, closed, tol, size, corners)
  if (!r) return null
  // A safety net: never hand back something that wandered off the trace.
  if (strayFrom(P, r.contour) > 2.5 * tol) return null
  if (strayFrom(resampleEven(r.contour.pts, r.contour.closed, step), { pts: P, closed }) > 2.5 * tol) return null
  return r
}

export interface SimplifiedGroups {
  groups: Contour[][]
  /** Pen paths per group, aligned with its contours; null where any contour stayed as traced. */
  pens: (PenContour[] | null)[]
  /** What each group's first (outer) contour was recognised as; null when it stayed as traced. */
  kinds: (FitKind | null)[]
}

/** Simplify every contour of every group; indexes match the input. */
export function simplifyGroups(groups: Contour[][], opts?: SimplifyOptions): SimplifiedGroups {
  const out: SimplifiedGroups = { groups: [], pens: [], kinds: [] }
  for (const g of groups) {
    const fits = g.map((c) => fitContour(c, opts))
    out.groups.push(g.map((c, i) => fits[i]?.contour ?? c))
    out.pens.push(fits.every((f) => f) ? fits.map((f) => f!.pen) : null)
    out.kinds.push(fits[0]?.kind ?? null)
  }
  return out
}

/** Plain-language counts for the panel: "2 circles · 1 rectangle". */
export function describeKinds(kinds: (FitKind | null)[]): string {
  const label: Record<FitKind, [string, string]> = {
    line: ['line', 'lines'],
    arc: ['arc', 'arcs'],
    circle: ['circle', 'circles'],
    ellipse: ['ellipse', 'ellipses'],
    rectangle: ['rectangle', 'rectangles'],
    square: ['square', 'squares'],
    triangle: ['triangle', 'triangles'],
    polygon: ['polygon', 'polygons'],
    path: ['path', 'paths'],
  }
  const count = new Map<FitKind, number>()
  for (const k of kinds) if (k) count.set(k, (count.get(k) ?? 0) + 1)
  return [...count.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([k, n]) => `${n} ${label[k][n === 1 ? 0 : 1]}`)
    .join(' · ')
}
