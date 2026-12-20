// Laying outlines out along a curve: the Curve modifier (each letter or separate part follows it)
// and the Array modifier's "along a curve" (whole copies are spread over it).
import type { Contour, CurveRef, Pt } from '../model/types'

/** Longest edge (mm) of an outline before it is bent, so straight strokes can curve too. */
const BEND_STEP = 0.5
/** Half the span (mm) the curve's direction is read over, which smooths out its facets. */
const TANGENT_SPAN = 0.5

export type CurveAlign = 'start' | 'center' | 'end'
/** Where the outlines sit: on top of the curve (by their baseline), centred on it, or hanging below. */
export type CurveSeat = 'above' | 'middle' | 'below'

export interface CurveTrack {
  length: number
  closed: boolean
  /** Distance along a closed curve that "center" means: its top, or its bottom when flipped. */
  anchor: number
  /** Point and unit direction at a distance; closed curves wrap, open ones carry straight on. */
  at: (s: number) => { p: Pt; t: Pt }
}

/**
 * The points in the order text reads upright: open curves left to right, closed ones clockwise
 * (outside, along the top) starting from their top.
 */
export function readingOrder(pts: Pt[], closed: boolean): Pt[] {
  if (pts.length < 2) return pts
  if (!closed) {
    const a = pts[0]
    const b = pts[pts.length - 1]
    return b.x < a.x - 1e-6 || (Math.abs(b.x - a.x) <= 1e-6 && b.y > a.y) ? [...pts].reverse() : pts
  }
  // With y pointing down, a positive shoelace sum is clockwise on screen.
  const area = pts.reduce((a, p, i) => a + p.x * pts[(i + 1) % pts.length].y - pts[(i + 1) % pts.length].x * p.y, 0)
  const run = area < 0 ? [...pts].reverse() : pts
  // The top: where a vertical line through the middle of the curve first meets it.
  const xs = run.map((p) => p.x)
  const mid = (Math.min(...xs) + Math.max(...xs)) / 2
  let top: { after: number; p: Pt } | null = null
  for (let i = 0; i < run.length; i++) {
    const a = run[i]
    const b = run[(i + 1) % run.length]
    if (a.x === b.x || (a.x - mid) * (b.x - mid) > 0) continue
    const y = a.y + (b.y - a.y) * ((mid - a.x) / (b.x - a.x))
    if (!top || y < top.p.y) top = { after: i, p: { x: mid, y } }
  }
  if (!top) return run
  const rest = [...run.slice(top.after + 1), ...run.slice(0, top.after + 1)]
  const same = (p: Pt) => Math.hypot(p.x - top.p.x, p.y - top.p.y) < 1e-9
  return [top.p, ...rest.filter((p) => !same(p))]
}

/** A curve (in reading order) ready to be walked. `flip` runs it the other way, for the other side. */
export function curveTrack(curve: CurveRef, flip: boolean): CurveTrack | null {
  let pts = curve.pts
  if (pts.length < 2) return null
  const closed = curve.closed && pts.length > 2
  // A closed curve still starts at its top when reversed.
  if (flip) pts = closed ? [pts[0], ...pts.slice(1).reverse()] : [...pts].reverse()
  if (closed) pts = [...pts, pts[0]]

  const acc = [0]
  for (let i = 1; i < pts.length; i++) acc.push(acc[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y))
  const length = acc[acc.length - 1]
  if (!(length > 1e-9)) return null

  const point = (s: number): Pt => {
    if (closed) s = ((s % length) + length) % length
    // The segment holding s; past either end of an open curve the end segment is extended.
    let lo = 0
    let hi = pts.length - 2
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (acc[mid] <= s) lo = mid
      else hi = mid - 1
    }
    const k = (s - acc[lo]) / (acc[lo + 1] - acc[lo] || 1)
    return { x: pts[lo].x + (pts[lo + 1].x - pts[lo].x) * k, y: pts[lo].y + (pts[lo + 1].y - pts[lo].y) * k }
  }
  const at = (s: number) => {
    const a = point(s - TANGENT_SPAN)
    const b = point(s + TANGENT_SPAN)
    const d = Math.hypot(b.x - a.x, b.y - a.y) || 1
    return { p: point(s), t: { x: (b.x - a.x) / d, y: (b.y - a.y) / d } }
  }

  // The bottom of a closed curve is taken as half way round from its top.
  return { length, closed, anchor: closed && flip ? length / 2 : 0, at }
}

const span = (c: Contour) => {
  const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
  for (const p of c.pts) {
    b.minX = Math.min(b.minX, p.x)
    b.minY = Math.min(b.minY, p.y)
    b.maxX = Math.max(b.maxX, p.x)
    b.maxY = Math.max(b.maxY, p.y)
  }
  return b
}

type Box = ReturnType<typeof span>

/**
 * The separate parts of an outline from left to right, as lists of contour indices: contours that share
 * most of their width belong together (a letter and its holes, an i and its dot).
 */
function parts(cs: Contour[]): { box: Box; of: number[] }[] {
  const out: { box: Box; of: number[] }[] = []
  cs.map((c, i) => ({ box: span(c), i }))
    .sort((a, b) => a.box.minX - b.box.minX)
    .forEach(({ box, i }) => {
      const last = out[out.length - 1]
      const shared = last ? Math.min(last.box.maxX, box.maxX) - box.minX : -1
      if (last && shared > 0.5 * Math.min(last.box.maxX - last.box.minX, box.maxX - box.minX)) {
        last.of.push(i)
        last.box = {
          minX: last.box.minX,
          minY: Math.min(last.box.minY, box.minY),
          maxX: Math.max(last.box.maxX, box.maxX),
          maxY: Math.max(last.box.maxY, box.maxY),
        }
      } else out.push({ box, of: [i] })
    })
  return out
}

const median = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)]

/** Extra points along every edge longer than BEND_STEP. */
function densify(c: Contour): Contour {
  const pts: Pt[] = []
  const n = c.pts.length
  for (let i = 0; i < n; i++) {
    const a = c.pts[i]
    pts.push(a)
    if (i === n - 1 && !c.closed) break
    const b = c.pts[(i + 1) % n]
    const steps = Math.min(2000, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / BEND_STEP))
    for (let k = 1; k < steps; k++) pts.push({ x: a.x + ((b.x - a.x) * k) / steps, y: a.y + ((b.y - a.y) * k) / steps })
  }
  return { ...c, pts }
}

/** `p` put on the curve: `u` along from the anchor distance `s`, `v` down from the curve. */
const onCurve = (track: CurveTrack, s: number, u: number, v: number): Pt => {
  const { p, t } = track.at(s)
  return { x: p.x + t.x * u - t.y * v, y: p.y + t.y * u + t.x * v }
}

export interface FollowOptions {
  spacing: number
  align: CurveAlign
  seat: CurveSeat
  rise: number
  shift: number
  bend: boolean
}

/**
 * Each part of `cs` moved onto the curve, returned part by part. `all` is the whole shape, so that
 * every layer of it is measured and placed alike.
 */
export function followCurve(cs: Contour[], all: Contour[], track: CurveTrack, o: FollowOptions): Contour[][] {
  const whole = parts(all)
  if (!whole.length) return [cs]
  const minX = Math.min(...whole.map((p) => p.box.minX))
  const maxX = Math.max(...whole.map((p) => p.box.maxX))
  const width = maxX - minX + o.spacing * (whole.length - 1)
  // The baseline and x-height are what most parts share, so descenders and accents don't move them.
  const base = median(whole.map((p) => p.box.maxY))
  const ref = o.seat === 'above' ? base : o.seat === 'below' ? Math.min(...whole.map((p) => p.box.minY)) : (median(whole.map((p) => p.box.minY)) + base) / 2
  const anchor = track.closed ? track.anchor : o.align === 'start' ? 0 : o.align === 'end' ? track.length : track.length / 2
  const start = anchor + o.shift - (o.align === 'start' ? 0 : o.align === 'end' ? width : width / 2)

  const out: Contour[][] = whole.map(() => [])
  for (const c of cs) {
    const b = span(c)
    const x = (b.minX + b.maxX) / 2
    // The part this contour belongs to: the one it lies in, else the nearest.
    const gap = (i: number) => Math.max(whole[i].box.minX - x, x - whole[i].box.maxX, 0)
    let i = 0
    for (let k = 1; k < whole.length; k++) if (gap(k) < gap(i)) i = k
    const cx = (whole[i].box.minX + whole[i].box.maxX) / 2
    const s = start + cx - minX + o.spacing * i
    const move = o.bend
      ? (p: Pt) => onCurve(track, s + p.x - cx, 0, p.y - ref - o.rise)
      : (p: Pt) => onCurve(track, s, p.x - cx, p.y - ref - o.rise)
    const src = o.bend ? densify(c) : c
    out[i].push({ ...src, pts: src.pts.map(move) })
  }
  return out.filter((p) => p.length)
}

/** `n` copies of `cs` spread evenly over the whole curve, each centred on it. */
export function spreadAlong(cs: Contour[], all: Contour[], track: CurveTrack, n: number, o: { rotate: boolean; rise: number; shift: number }): Contour[][] {
  const boxes = all.map(span)
  const cx = (Math.min(...boxes.map((b) => b.minX)) + Math.max(...boxes.map((b) => b.maxX))) / 2
  const cy = (Math.min(...boxes.map((b) => b.minY)) + Math.max(...boxes.map((b) => b.maxY))) / 2
  return Array.from({ length: n }, (_, i) => {
    // A closed curve leaves a gap before the first copy comes round; an open one ends on its last.
    const s = o.shift + (track.closed ? track.anchor + (track.length * i) / n : n > 1 ? (track.length * i) / (n - 1) : track.length / 2)
    const at = track.at(s)
    const t = o.rotate ? at.t : { x: 1, y: 0 }
    return cs.map((c) => ({
      ...c,
      pts: c.pts.map((p) => {
        const u = p.x - cx
        const v = p.y - cy - o.rise
        return { x: at.p.x + t.x * u - t.y * v, y: at.p.y + t.y * u + t.x * v }
      }),
    }))
  })
}
