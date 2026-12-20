// Modifiers that follow another shape keep a copy of its outline in their own shape's frame, so the
// geometry code only ever needs the one shape. This keeps those copies in step with the curves.
import type { Contour, CurveRef, Modifier, Shape } from '../model/types'
import { worldContours } from '../geometry/transform'
import { readingOrder } from '../geometry/alongCurve'

export const curveOf = (m: Modifier): CurveRef | undefined => (m.type === 'array' || m.type === 'curve' ? m.curve : undefined)

/**
 * Point duplicated shapes at the duplicated curves. A copy whose curve was not duplicated lets go of it,
 * so it can be moved off the original rather than landing on top of it.
 */
export function relinkCurves(originals: Shape[], copies: Shape[]) {
  const ids = new Map(originals.map((s, i) => [s.id, copies[i].id]))
  for (const c of copies)
    for (const m of c.modifiers ?? []) {
      const curve = curveOf(m)
      if (curve) curve.id = ids.get(curve.id) ?? ''
    }
}

/** Whether `id` follows `other`, directly or through further curves. */
export function follows(shapes: Shape[], id: string, other: string, seen = new Set<string>()): boolean {
  if (seen.has(id)) return false
  seen.add(id)
  const s = shapes.find((x) => x.id === id)
  return !!s?.modifiers?.some((m) => {
    const c = curveOf(m)
    return !!c && (c.id === other || follows(shapes, c.id, other, seen))
  })
}

const length = (c: Contour) => c.pts.reduce((n, p, i) => (i ? n + Math.hypot(p.x - c.pts[i - 1].x, p.y - c.pts[i - 1].y) : 0), 0)

/** The source's longest outline, seen from the following shape's frame. */
function localCurve(source: Shape, s: Shape, id: string): CurveRef | null {
  let best: Contour | undefined
  for (const c of worldContours(source)) if (!best || length(c) > length(best)) best = c
  if (!best || best.pts.length < 2) return null
  const a = (-s.rotation * Math.PI) / 180
  const cos = Math.cos(a)
  const sin = Math.sin(a)
  const pts = readingOrder(best.pts, best.closed).map((p) => ({ x: (p.x - s.x) * cos - (p.y - s.y) * sin, y: (p.x - s.x) * sin + (p.y - s.y) * cos }))
  return { id, pts, closed: best.closed }
}

const same = (a: CurveRef, b: CurveRef) =>
  a.closed === b.closed && a.pts.length === b.pts.length && a.pts.every((p, i) => Math.abs(p.x - b.pts[i].x) < 1e-6 && Math.abs(p.y - b.pts[i].y) < 1e-6)

/** The shapes with every followed curve brought up to date; the same array when nothing moved. */
export function syncCurves(shapes: Shape[]): Shape[] {
  if (!shapes.some((s) => s.modifiers?.some(curveOf))) return shapes
  let out = shapes
  // A curve may itself follow a curve: go round until it settles (picking refuses loops).
  for (let pass = 0; pass < 4; pass++) {
    const byId = new Map(out.map((s) => [s.id, s]))
    let changed = false
    out = out.map((s) => {
      let touched = false
      const modifiers = s.modifiers?.map((m): Modifier => {
        const cur = curveOf(m)
        const source = cur && cur.id !== s.id ? byId.get(cur.id) : undefined
        const next = source && localCurve(source, s, source.id)
        if (!next || same(cur!, next)) return m
        touched = true
        return { ...m, curve: next } as Modifier
      })
      if (!touched) return s
      changed = true
      return { ...s, modifiers }
    })
    if (!changed) break
  }
  return out.every((s, i) => s === shapes[i]) ? shapes : out
}
