// Procedural modifiers: a non-destructive stack on a shape. The shape's own contours stay as they
// are; the stack is run over them whenever its world geometry is needed. It works in the shape's
// frame after scale and before rotation, so distances are true mm and the result turns with the shape.
import type { Contour, CurveRef, Modifier, ModifierType, Pt, Shape } from '../model/types'
import { uid } from '../model/ids'
import { curveTrack, followCurve, spreadAlong } from './alongCurve'
import { joinLayers, layersOf } from './layers'
import { boolean, offsetContours, unionNonZero } from './offset'

export const MAX_COPIES = 100
/** Stacked arrays multiply: a step that would pass this many points is left out. */
const MAX_POINTS = 200_000

export const MODIFIERS: { type: ModifierType; label: string; hint: string }[] = [
  { type: 'array', label: 'Array', hint: 'Repeat in a line or along a curve' },
  { type: 'radial', label: 'Circular Array', hint: 'Repeat around a circle' },
  { type: 'mirror', label: 'Mirror', hint: 'Add a reflected copy' },
  { type: 'offset', label: 'Offset', hint: 'Grow or shrink the outline' },
  { type: 'curve', label: 'Curve', hint: 'Make text follow a curve' },
]

export const modifierLabel = (type: ModifierType) => MODIFIERS.find((m) => m.type === type)!.label

/** A new modifier sized to suit a shape `w` × `h` mm, so its effect is visible at once. */
export function createModifier(type: ModifierType, w: number, h: number): Modifier {
  const id = uid('m')
  const size = Math.max(w, h, 1)
  switch (type) {
    case 'array':
      return { id, type, count: 3, dx: w + Math.max(size * 0.25, 1), dy: 0, merge: true, along: 'line', rotate: true, rise: 0, shift: 0, flip: false }
    case 'radial':
      return { id, type, count: 6, radius: size * 1.5, start: -90, sweep: 360, rotate: true, merge: true }
    case 'mirror':
      return { id, type, angles: [0], gap: 0, merge: true }
    case 'offset':
      return { id, type, distance: 3.175, join: 'round', result: 'layered' }
    case 'curve':
      return { id, type, spacing: 0, align: 'center', seat: 'above', rise: 0, shift: 0, flip: false, bend: false, merge: true }
  }
}

export const hasModifiers = (s: Pick<Shape, 'modifiers'>): boolean => !!s.modifiers?.some((m) => !m.off)

const bounds = (cs: Contour[]) => {
  const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
  for (const c of cs)
    for (const p of c.pts) {
      b.minX = Math.min(b.minX, p.x)
      b.minY = Math.min(b.minY, p.y)
      b.maxX = Math.max(b.maxX, p.x)
      b.maxY = Math.max(b.maxY, p.y)
    }
  return b
}

const mapPts = (cs: Contour[], f: (p: Pt) => Pt): Contour[] => cs.map((c) => ({ closed: c.closed, pts: c.pts.map(f) }))

/** Join copies into one set of contours, welding closed outlines where copies overlap. */
function combine(copies: Contour[][], merge: boolean): Contour[] {
  const all = copies.flat()
  if (!merge) return all
  const boxes = copies.map(bounds)
  const overlap = boxes.some((a, i) =>
    boxes.some((b, j) => j > i && a.minX <= b.maxX && b.minX <= a.maxX && a.minY <= b.maxY && b.minY <= a.maxY),
  )
  if (!overlap) return all
  // Each copy is resolved on its own first (holes stay holes), then the copies are welded together.
  const closed = copies.flatMap((cs) => boolean('union', cs.filter((c) => c.closed), []))
  return [...unionNonZero(closed), ...all.filter((c) => !c.closed)]
}

const unit = (deg: number): Pt => {
  const a = (deg * Math.PI) / 180
  // Snap the right angles, so copies along an axis don't pick up 1e-15 noise.
  const snap = (v: number) => (Math.abs(v) < 1e-12 ? 0 : v)
  return { x: snap(Math.cos(a)), y: snap(Math.sin(a)) }
}

const copyCount = (n: number) => Math.max(1, Math.min(MAX_COPIES, Math.round(n) || 1))

/** A step that repeats the outlines. `all` is the whole shape, so every layer is placed alike. */
function applyCopies(cs: Contour[], m: Exclude<Modifier, { type: 'offset' }>, all: Contour[]): Contour[] {
  if (!cs.length) return cs
  const points = cs.reduce((n, c) => n + c.pts.length, 0)
  switch (m.type) {
    case 'array': {
      const n = copyCount(m.count)
      if (n * points > MAX_POINTS) return cs
      if (m.along === 'curve') {
        // Until a curve is picked the shape stays as it is.
        const track = m.curve && curveTrack(m.curve, m.flip)
        return track ? combine(spreadAlong(cs, all, track, n, m), m.merge) : cs
      }
      const copies = Array.from({ length: n }, (_, i) => (i ? mapPts(cs, (p) => ({ x: p.x + m.dx * i, y: p.y + m.dy * i })) : cs))
      return combine(copies, m.merge)
    }
    case 'radial': {
      const n = copyCount(m.count)
      if (n * points > MAX_POINTS) return cs
      const b = bounds(all)
      const c = { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 }
      // A full turn leaves a gap before the first copy comes round again; an arc ends on its last one.
      const step = Math.abs(m.sweep) >= 360 ? m.sweep / n : m.sweep / Math.max(n - 1, 1)
      const u0 = unit(m.start)
      const copies = Array.from({ length: n }, (_, i) => {
        if (!i) return cs
        const u = unit(m.start + step * i)
        const t = m.rotate ? unit(step * i) : { x: 1, y: 0 }
        return mapPts(cs, (p) => {
          const x = p.x - c.x
          const y = p.y - c.y
          return { x: c.x + x * t.x - y * t.y + m.radius * (u.x - u0.x), y: c.y + x * t.y + y * t.x + m.radius * (u.y - u0.y) }
        })
      })
      return combine(copies, m.merge)
    }
    case 'mirror': {
      // Sides on the same axis each add one reflection of the shape; sides on the two axes also
      // fill the corners between them, so Right + Down makes a 2 × 2 block.
      const axes: ((p: Pt) => Pt)[][] = [[], []]
      const first = unit(m.angles[0] ?? 0)
      for (const angle of m.angles) {
        const d = unit(angle)
        let edge = -Infinity
        for (const c of all) for (const p of c.pts) edge = Math.max(edge, p.x * d.x + p.y * d.y)
        const line = edge + m.gap / 2
        axes[Math.abs(d.x * first.x + d.y * first.y) > 0.5 ? 0 : 1].push((p) => {
          const k = 2 * (p.x * d.x + p.y * d.y - line)
          return { x: p.x - k * d.x, y: p.y - k * d.y }
        })
      }
      const same = (p: Pt) => p
      const copies = [same, ...axes[1]].flatMap((v) => [same, ...axes[0]].map((h) => (h === same && v === same ? cs : mapPts(cs, (p) => v(h(p))))))
      if (copies.length * points > MAX_POINTS) return cs
      return combine(copies, m.merge)
    }
    case 'curve': {
      const track = m.curve && curveTrack(m.curve, m.flip)
      if (!track) return cs
      const out = combine(followCurve(cs, all, track, m), m.merge)
      return out.reduce((n, c) => n + c.pts.length, 0) > MAX_POINTS ? cs : out
    }
  }
}

/** Offset works on the outermost layer when growing, and the innermost when shrinking. */
function applyOffset(layers: Contour[][], m: Extract<Modifier, { type: 'offset' }>): Contour[][] {
  const grow = m.distance > 0
  const out = offsetContours(layers[grow ? 0 : layers.length - 1], m.distance, m.join)
  // Shrunk away to nothing: keep the shape, so it can still be seen and selected.
  if (!out.length || !m.distance) return layers
  if (m.result === 'offset') return [out]
  if (m.result === 'cutout') return [[...layers.flat(), ...out]]
  // Layered: the smaller outline lies on top of the bigger one.
  return grow ? [out, ...layers] : [...layers, out]
}

export function applyModifiers(contours: Contour[], modifiers: readonly Modifier[]): Contour[] {
  const on = modifiers.filter((m) => !m.off)
  if (!on.length) return contours
  const layers = on.reduce((ls, m) => {
    if (m.type === 'offset') return applyOffset(ls, m)
    const all = ls.flat()
    return ls.map((cs) => applyCopies(cs, m, all))
  }, layersOf(contours))
  return joinLayers(layers)
}

const cache = new WeakMap<Contour[], { mods: Modifier[]; sx: number; sy: number; out: Contour[] }>()

/** The shape's scaled geometry with its stack applied: not yet rotated or placed. Cached, so moving is cheap. */
export function modifiedLocal(s: Pick<Shape, 'contours' | 'modifiers' | 'sx' | 'sy'>): Contour[] {
  const mods = s.modifiers ?? []
  const hit = cache.get(s.contours)
  if (hit && hit.mods === mods && hit.sx === s.sx && hit.sy === s.sy) return hit.out
  const out = applyModifiers(mapPts(s.contours, (p) => ({ x: p.x * s.sx, y: p.y * s.sy })), mods)
  cache.set(s.contours, { mods, sx: s.sx, sy: s.sy, out })
  return out
}

const mapCurve = (curve: CurveRef | undefined, f: (p: Pt) => Pt): CurveRef | undefined => curve && { ...curve, pts: curve.pts.map(f) }

/** The stack after the shape is resized or mirrored by (fx, fy): spacings scale with it, offsets don't. */
export function scaleModifiers(mods: Modifier[] | undefined, fx: number, fy: number): Modifier[] | undefined {
  if (!mods?.length || (fx === 1 && fy === 1)) return mods
  const flipX = fx < 0
  const flipY = fy < 0
  return mods.map((m): Modifier => {
    switch (m.type) {
      case 'array':
      case 'curve': {
        const k = Math.sqrt(Math.abs(fx * fy))
        const curve = mapCurve(m.curve, (p) => ({ x: p.x * fx, y: p.y * fy }))
        if (m.type === 'curve') return { ...m, curve, spacing: m.spacing * k, rise: m.rise * k, shift: m.shift * k }
        return { ...m, curve, dx: m.dx * fx, dy: m.dy * fy, rise: m.rise * k, shift: m.shift * k }
      }
      case 'radial': {
        let { start, sweep } = m
        if (flipX) [start, sweep] = [180 - start, -sweep]
        if (flipY) [start, sweep] = [-start, -sweep]
        return { ...m, start, sweep, radius: m.radius * Math.sqrt(Math.abs(fx * fy)) }
      }
      case 'mirror': {
        const angles = m.angles.map((a) => {
          const d = unit(a)
          return (Math.atan2(flipY ? -d.y : d.y, flipX ? -d.x : d.x) * 180) / Math.PI
        })
        const d = unit(m.angles[0] ?? 0)
        return { ...m, angles, gap: m.gap * Math.hypot(d.x * fx, d.y * fy) }
      }
      case 'offset':
        return m
    }
  })
}

/** The stack after the shape's rotation is baked into its geometry. */
export function rotateModifiers(mods: Modifier[] | undefined, deg: number): Modifier[] | undefined {
  if (!mods?.length || !(deg % 360)) return mods
  const r = unit(deg)
  return mods.map((m): Modifier => {
    switch (m.type) {
      case 'array':
      case 'curve': {
        const turn = (p: Pt) => ({ x: p.x * r.x - p.y * r.y, y: p.x * r.y + p.y * r.x })
        const curve = mapCurve(m.curve, turn)
        if (m.type === 'curve') return { ...m, curve }
        const d = turn({ x: m.dx, y: m.dy })
        return { ...m, curve, dx: d.x, dy: d.y }
      }
      case 'radial':
        return { ...m, start: m.start + deg }
      case 'mirror':
        return { ...m, angles: m.angles.map((a) => a + deg) }
      case 'offset':
        return m
    }
  })
}

function parseCurve(raw: unknown): CurveRef | undefined {
  const c = raw as Partial<CurveRef> | null | undefined
  if (!c || typeof c.id !== 'string' || !Array.isArray(c.pts)) return undefined
  const pts = c.pts.filter((p) => Number.isFinite(p?.x) && Number.isFinite(p?.y)).map((p) => ({ x: p.x, y: p.y }))
  return { id: c.id, pts, closed: c.closed === true }
}

/** Modifiers from untrusted JSON; unusable entries are dropped. */
export function parseModifiers(raw: unknown): Modifier[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const out: Modifier[] = []
  for (const r of raw) {
    if (!r || typeof r !== 'object' || !MODIFIERS.some((m) => m.type === r.type)) continue
    const base = createModifier(r.type as ModifierType, 10, 10) as unknown as Record<string, unknown>
    // Offsets saved with the old "Keep original" switch: on is now Layered, off is the offset alone.
    if (r.type === 'offset' && (r as { keep?: unknown }).keep === false) base.result = 'offset'
    for (const [k, v] of Object.entries(base)) {
      const got = (r as Record<string, unknown>)[k]
      if (!Array.isArray(v) && typeof got === typeof v && (typeof got !== 'number' || Number.isFinite(got))) base[k] = got
    }
    if (!['round', 'miter', 'square'].includes((base.join ?? 'round') as string)) base.join = 'round'
    if (r.type === 'mirror') {
      // Mirrors saved when there was one side to pick carry `angle`.
      const { angles, angle } = r as { angles?: unknown; angle?: unknown }
      const got = Array.isArray(angles) ? angles : [angle]
      base.angles = got.filter((a): a is number => typeof a === 'number' && Number.isFinite(a)).slice(0, 4)
      if (!Array.isArray(angles) && !(base.angles as number[]).length) base.angles = [0]
    }
    if (r.type === 'offset' && !['offset', 'cutout', 'layered'].includes(base.result as string)) base.result = 'layered'
    if (r.type === 'array' && base.along !== 'curve') base.along = 'line'
    if (r.type === 'curve' && !['start', 'center', 'end'].includes(base.align as string)) base.align = 'center'
    if (r.type === 'curve' && !['above', 'middle', 'below'].includes(base.seat as string)) base.seat = 'above'
    if (r.type === 'array' || r.type === 'curve') {
      const curve = parseCurve((r as { curve?: unknown }).curve)
      if (curve) base.curve = curve
    }
    if ((r as { off?: unknown }).off === true) base.off = true
    out.push(base as unknown as Modifier)
  }
  return out.length ? out : undefined
}
