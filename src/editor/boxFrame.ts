// The selection box can be turned: each shape keeps the angle of its own box (`boxAngle`), and a selection
// uses that angle when all its shapes agree on it. Everything measured against the box (handles, sizes,
// anchors) works in the box's frame: world coordinates turned back by its angle, where the box is upright.
import type { Pt, Shape } from '../model/types'
import { bboxOfPts, bboxValid, emptyBBox, type BBox } from '../geometry/transform'
import { wbbox, world } from './geomCache'

export interface BoxFrame {
  /** Degrees clockwise, 0 to 360. */
  angle: number
  /** Bounds in the frame's own coordinates. */
  b: BBox
}

/** An angle in 0..360, with the leftovers of floating point sums dropped. */
export function normAngle(a: number): number {
  const n = ((a % 360) + 360) % 360
  return n < 1e-9 || 360 - n < 1e-9 ? 0 : n
}

/** Turn a point about the world origin (clockwise on screen). */
function turn(p: Pt, deg: number): Pt {
  if (!deg) return { x: p.x, y: p.y }
  const a = (deg * Math.PI) / 180
  const cos = Math.cos(a)
  const sin = Math.sin(a)
  return { x: p.x * cos - p.y * sin, y: p.x * sin + p.y * cos }
}

export const toFrame = (p: Pt, angle: number) => turn(p, -angle)
export const fromFrame = (p: Pt, angle: number) => turn(p, angle)

/** The shape as it stands in a frame, so code written for upright boxes can work on it; `shapeFromFrame` puts it back. */
export const shapeToFrame = (s: Shape, angle: number): Shape =>
  angle ? { ...s, ...toFrame(s, angle), rotation: normAngle(s.rotation - angle) } : s
export const shapeFromFrame = (s: Shape, angle: number): Shape =>
  angle ? { ...s, ...fromFrame(s, angle), rotation: normAngle(s.rotation + angle) } : s

/** The shape with its box at `angle`; upright boxes are not stored. */
export const withBoxAngle = (s: Shape, angle: number): Shape => ({ ...s, boxAngle: normAngle(angle) || undefined })

/** The angle the shapes' boxes share, or 0 (upright) when they differ. */
export function boxAngleOf(shapes: readonly Shape[]): number {
  const a = shapes[0]?.boxAngle ?? 0
  return shapes.every((s) => Math.abs(normAngle((s.boxAngle ?? 0) - a)) < 1e-6) ? a : 0
}

/** Convex hull (Andrew's monotone chain): the only points that can touch a box at any angle. */
export function hullOf(pts: Pt[]): Pt[] {
  if (pts.length < 4) return pts
  const s = [...pts].sort((a, b) => a.x - b.x || a.y - b.y)
  const half = (list: Pt[]) => {
    const out: Pt[] = []
    for (const p of list) {
      while (out.length > 1) {
        const a = out[out.length - 2]
        const b = out[out.length - 1]
        if ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) > 0) break
        out.pop()
      }
      out.push(p)
    }
    out.pop()
    return out
  }
  const lower = half(s)
  return [...lower, ...half(s.reverse())]
}

const hullCache = new WeakMap<Shape, Pt[]>()
const frameCache = new WeakMap<Shape, BoxFrame>()

function boundsAt(s: Shape, angle: number): BBox {
  if (!angle) return wbbox(s)
  const hit = frameCache.get(s)
  if (hit?.angle === angle) return hit.b
  let hull = hullCache.get(s)
  if (!hull) hullCache.set(s, (hull = hullOf(world(s).flatMap((c) => c.pts))))
  const b = bboxOfPts(hull.map((p) => toFrame(p, angle)))
  frameCache.set(s, { angle, b })
  return b
}

/** The box around the shapes, at their shared angle unless one is given. Null when there is nothing to bound. */
export function selectionFrame(shapes: readonly Shape[], angle = boxAngleOf(shapes)): BoxFrame | null {
  const b = emptyBBox()
  for (const s of shapes) {
    const sb = boundsAt(s, angle)
    b.minX = Math.min(b.minX, sb.minX)
    b.minY = Math.min(b.minY, sb.minY)
    b.maxX = Math.max(b.maxX, sb.maxX)
    b.maxY = Math.max(b.maxY, sb.maxY)
  }
  return bboxValid(b) ? { angle, b } : null
}

/** The box carried along as its shapes turn by `delta` degrees about `piv`. */
export function turnFrame({ angle, b }: BoxFrame, piv: Pt, delta: number): BoxFrame {
  const to = normAngle(angle + delta)
  const mid = fromFrame({ x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 }, angle)
  const off = turn({ x: mid.x - piv.x, y: mid.y - piv.y }, delta)
  const c = toFrame({ x: piv.x + off.x, y: piv.y + off.y }, to)
  const hw = (b.maxX - b.minX) / 2
  const hh = (b.maxY - b.minY) / 2
  return { angle: to, b: { minX: c.x - hw, maxX: c.x + hw, minY: c.y - hh, maxY: c.y + hh } }
}

/** World position of a point given as fractions of the box. */
export const framePoint = ({ angle, b }: BoxFrame, f: { fx: number; fy: number }): Pt =>
  fromFrame({ x: b.minX + f.fx * (b.maxX - b.minX), y: b.minY + f.fy * (b.maxY - b.minY) }, angle)
