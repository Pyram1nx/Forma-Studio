// Pen tool geometry: Bézier nodes -> flattened contours and SVG path data, plus the editing
// operations of the node editor (split a segment, delete a node, toggle smooth / corner).
// Pen paths live in `Shape.pen`, in the same local frame as `Shape.contours`, which are
// always regenerated from them so cutting, hit testing and export keep working on polylines.
import type { Contour, PenContour, PenNode, Pt, Shape, ShapeMeta, SvgSource } from '../model/types'
import { cubic } from './svgPath'

/** Max chord deviation when flattening pen curves, in mm (the same as SVG import). */
const PEN_TOL = 0.05

const at = (n: PenNode): Pt => ({ x: n.x, y: n.y })
const lerp = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })

/** Number of segments of a pen contour (a closed one also runs from the last node back to the first). */
export const segmentCount = (pc: PenContour) => (pc.nodes.length < 2 ? 0 : pc.closed ? pc.nodes.length : pc.nodes.length - 1)

/** Segment i as cubic control points; a side without a handle has its control point on the anchor. */
export function segment(pc: PenContour, i: number): [Pt, Pt, Pt, Pt] {
  const a = pc.nodes[i]
  const b = pc.nodes[(i + 1) % pc.nodes.length]
  return [at(a), a.out ?? at(a), b.in ?? at(b), at(b)]
}

const straight = (pc: PenContour, i: number) => !pc.nodes[i].out && !pc.nodes[(i + 1) % pc.nodes.length].in

/** A point on a cubic. */
export function cubicAt([p0, p1, p2, p3]: [Pt, Pt, Pt, Pt], t: number): Pt {
  const u = 1 - t
  return {
    x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
    y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
  }
}

/** Flatten a pen contour to a polyline contour (straight segments stay single edges). */
export function flattenPen(pc: PenContour, tol = PEN_TOL): Contour {
  const n = pc.nodes
  if (!n.length) return { pts: [], closed: false }
  const pts: Pt[] = [at(n[0])]
  for (let i = 0; i < segmentCount(pc); i++) {
    if (straight(pc, i)) pts.push(at(n[(i + 1) % n.length]))
    else {
      const [p0, p1, p2, p3] = segment(pc, i)
      cubic(pts, p0, p1, p2, p3, tol)
    }
  }
  // A closed contour does not repeat its first point.
  if (pc.closed && pts.length > 1) pts.pop()
  return { pts, closed: pc.closed && pts.length >= 3 }
}

const num = (v: number) => String(Math.round(v * 1000) / 1000)

/** SVG path data with real curves, optionally mapped (e.g. local -> world). */
export function penToD(pens: PenContour[], map: (p: Pt) => Pt = (p) => p): string {
  let d = ''
  for (const pc of pens) {
    if (!pc.nodes.length) continue
    const m = (p: Pt) => {
      const q = map(p)
      return num(q.x) + ' ' + num(q.y)
    }
    d += 'M' + m(pc.nodes[0])
    for (let i = 0; i < segmentCount(pc); i++) {
      const [, c1, c2, p3] = segment(pc, i)
      d += straight(pc, i) ? 'L' + m(p3) : 'C' + m(c1) + ' ' + m(c2) + ' ' + m(p3)
    }
    if (pc.closed) d += 'Z'
  }
  return d
}

/** Every anchor and handle of the paths run through `f` (an affine map keeps the curves exact). */
export function mapPen(pens: PenContour[], f: (p: Pt) => Pt): PenContour[] {
  return pens.map((pc) => ({
    closed: pc.closed,
    nodes: pc.nodes.map((n) => {
      const q: PenNode = { ...f(n) }
      if (n.in) q.in = f(n.in)
      if (n.out) q.out = f(n.out)
      if (n.smooth) q.smooth = true
      if (n.mirrored) q.mirrored = true
      return q
    }),
  }))
}

/** Whether each contour is exactly what its pen contour flattens to, cached per contours array. */
const checked = new WeakMap<Contour[], { pen: PenContour[]; ok: boolean }>()

/**
 * The shape's pen paths, if they still describe its contours. Operations that rewrite contours
 * without knowing about pen data leave it stale; such a shape draws, exports and edits as its polylines.
 * Contours made from pen data (`withPen`, `penGeometry`) are always its flattening, so the check is exact.
 */
export function penOf(s: Pick<Shape, 'pen' | 'contours'>): PenContour[] | null {
  const p = s.pen
  if (!p || p.length !== s.contours.length) return null
  const hit = checked.get(s.contours)
  if (hit && hit.pen === p) return hit.ok ? p : null
  let ok = true
  for (let i = 0; i < p.length && ok; i++) {
    const c = s.contours[i]
    if (p[i].closed !== c.closed || p[i].nodes.length < 2) ok = false
    else {
      const f = flattenPen(p[i])
      if (f.pts.length !== c.pts.length) ok = false
      else for (let k = 0; k < f.pts.length; k++) if (Math.abs(f.pts[k].x - c.pts[k].x) > 1e-6 || Math.abs(f.pts[k].y - c.pts[k].y) > 1e-6) { ok = false; break }
    }
  }
  checked.set(s.contours, { pen: p, ok })
  return ok ? p : null
}

/** Pen paths and the contours flattened from them, known to agree. */
export function penGeometry(pen: PenContour[]): { pen: PenContour[]; contours: Contour[] } {
  const contours = pen.map((pc) => flattenPen(pc))
  checked.set(contours, { pen, ok: true })
  return { pen, contours }
}

/** The shape with new pen paths and the contours flattened from them. */
export function withPen<S extends Shape>(s: S, pen: PenContour[]): S {
  return { ...s, ...penGeometry(pen) }
}

/** The closest point on any segment of the paths, by sampling and then refining t. */
export function nearestOnPen(pens: PenContour[], p: Pt): { contour: number; seg: number; t: number; pt: Pt; d: number } | null {
  let best: { contour: number; seg: number; t: number; pt: Pt; d: number } | null = null
  pens.forEach((pc, ci) => {
    for (let i = 0; i < segmentCount(pc); i++) {
      const c = segment(pc, i)
      const N = 32
      let bt = 0
      let bd = Infinity
      for (let k = 0; k <= N; k++) {
        const q = cubicAt(c, k / N)
        const d = Math.hypot(q.x - p.x, q.y - p.y)
        if (d < bd) {
          bd = d
          bt = k / N
        }
      }
      // Narrow in around the best sample.
      let step = 1 / N
      for (let r = 0; r < 12; r++) {
        step /= 2
        for (const t of [bt - step, bt + step]) {
          if (t < 0 || t > 1) continue
          const q = cubicAt(c, t)
          const d = Math.hypot(q.x - p.x, q.y - p.y)
          if (d < bd) {
            bd = d
            bt = t
          }
        }
      }
      if (!best || bd < best.d) best = { contour: ci, seg: i, t: bt, pt: cubicAt(c, bt), d: bd }
    }
  })
  return best
}

/** Insert a node at t on segment i without changing the curve's shape (de Casteljau). */
export function splitSegment(pc: PenContour, i: number, t: number): PenContour {
  const nodes = pc.nodes.map((n) => ({ ...n }))
  const j = (i + 1) % nodes.length
  const a = nodes[i]
  const b = nodes[j]
  let mid: PenNode
  if (straight(pc, i)) {
    mid = { ...lerp(a, b, t) }
  } else {
    const [p0, p1, p2, p3] = segment(pc, i)
    const q0 = lerp(p0, p1, t)
    const q1 = lerp(p1, p2, t)
    const q2 = lerp(p2, p3, t)
    const r0 = lerp(q0, q1, t)
    const r1 = lerp(q1, q2, t)
    mid = { ...lerp(r0, r1, t), in: r0, out: r1, smooth: true }
    if (a.out) a.out = q0
    if (b.in) b.in = q2
    // Their handles on this side just got shorter, so the two are no longer equal.
    delete a.mirrored
    delete b.mirrored
  }
  nodes.splice(i + 1, 0, mid)
  return { closed: pc.closed, nodes }
}

/** Remove node i. A closed path left with two nodes opens; fewer than two nodes leaves nothing (null). */
export function deleteNode(pc: PenContour, i: number): PenContour | null {
  const nodes = pc.nodes.filter((_, k) => k !== i)
  if (nodes.length < 2) return null
  return { closed: pc.closed && nodes.length >= 3, nodes }
}

/** One node of a pen path: contour and node index. */
export type NodeRef = { c: number; i: number }

/** The nodes whose anchors lie inside the box spanned by two points (either way round). */
export function nodesInBox(pens: PenContour[], a: Pt, b: Pt): NodeRef[] {
  const inside = (v: number, p: number, q: number) => v >= Math.min(p, q) && v <= Math.max(p, q)
  return pens.flatMap((pc, c) => pc.nodes.flatMap((n, i) => (inside(n.x, a.x, b.x) && inside(n.y, a.y, b.y) ? [{ c, i }] : [])))
}

/** Remove several nodes at once; a contour left with fewer than two nodes goes. */
export function deleteNodes(pens: PenContour[], refs: NodeRef[]): PenContour[] {
  return pens.flatMap((pc, c) => {
    const gone = new Set(refs.filter((r) => r.c === c).map((r) => r.i))
    if (!gone.size) return [pc]
    const nodes = pc.nodes.filter((_, i) => !gone.has(i))
    return nodes.length < 2 ? [] : [{ closed: pc.closed && nodes.length >= 3, nodes }]
  })
}

/**
 * Corner <-> smooth. A node with handles loses them; a corner gets handles along the line between
 * its neighbours, a third of the way to each (the usual auto-smooth).
 */
export function toggleSmooth(pc: PenContour, i: number): PenContour {
  const nodes = pc.nodes.map((n) => ({ ...n }))
  const n = nodes[i]
  if (n.in || n.out) {
    delete n.in
    delete n.out
    delete n.smooth
    delete n.mirrored
    return { closed: pc.closed, nodes }
  }
  const len = nodes.length
  const prev = i > 0 ? nodes[i - 1] : pc.closed ? nodes[len - 1] : null
  const next = i < len - 1 ? nodes[i + 1] : pc.closed ? nodes[0] : null
  const from = prev ?? n
  const to = next ?? n
  let dx = to.x - from.x
  let dy = to.y - from.y
  const dl = Math.hypot(dx, dy)
  if (dl < 1e-9) return { closed: pc.closed, nodes }
  dx /= dl
  dy /= dl
  if (prev) {
    const l = Math.hypot(n.x - prev.x, n.y - prev.y) / 3
    n.in = { x: n.x - dx * l, y: n.y - dy * l }
  }
  if (next) {
    const l = Math.hypot(next.x - n.x, next.y - n.y) / 3
    n.out = { x: n.x + dx * l, y: n.y + dy * l }
  }
  n.smooth = !!(prev && next)
  return { closed: pc.closed, nodes }
}

/**
 * Move one handle of a node. A smooth node turns its other handle to stay collinear (keeping that
 * handle's length); `breakIt` (Alt) frees the handle and makes the node a corner.
 */
export function moveHandle(n: PenNode, side: 'in' | 'out', p: Pt, breakIt: boolean): PenNode {
  const q: PenNode = { ...n, [side]: p }
  const other = side === 'in' ? 'out' : 'in'
  if (breakIt) {
    q.smooth = false
    delete q.mirrored
    return q
  }
  if (n.smooth && n.mirrored && n[other]) q[other] = { x: 2 * n.x - p.x, y: 2 * n.y - p.y }
  else if (n.smooth && n[other]) {
    const o = n[other]!
    const ol = Math.hypot(o.x - n.x, o.y - n.y)
    const dl = Math.hypot(p.x - n.x, p.y - n.y)
    if (dl > 1e-9) q[other] = { x: n.x - ((p.x - n.x) / dl) * ol, y: n.y - ((p.y - n.y) / dl) * ol }
  }
  return q
}

/** How a node's handles behave: none, collinear and equal, collinear, or independent. */
export type PointType = 'corner' | 'mirrored' | 'aligned' | 'free'

export function pointType(n: PenNode): PointType {
  if (!n.in && !n.out) return 'corner'
  if (!n.smooth) return 'free'
  return n.mirrored ? 'mirrored' : 'aligned'
}

/**
 * Give node i the handles of a point type. Handles it already has are kept as far as the type allows; missing ones
 * are made along the line between its neighbours (an end of an open path has only the side with a segment).
 */
export function setPointType(pc: PenContour, i: number, type: PointType): PenContour {
  const nodes = pc.nodes.map((n) => ({ ...n }))
  let n = nodes[i]
  delete n.smooth
  delete n.mirrored
  if (type === 'corner') {
    delete n.in
    delete n.out
    return { closed: pc.closed, nodes }
  }
  const len = nodes.length
  const prev = i > 0 ? nodes[i - 1] : pc.closed ? nodes[len - 1] : null
  const next = i < len - 1 ? nodes[i + 1] : pc.closed ? nodes[0] : null
  if (!n.in && !n.out) {
    const made = toggleSmooth({ closed: pc.closed, nodes }, i).nodes[i]
    n = nodes[i] = { ...made }
    delete n.smooth
  }
  // One handle only, with a segment on the other side too: continue it through the node.
  const other = (h: Pt, to: PenNode) => {
    const hl = Math.hypot(h.x - n.x, h.y - n.y)
    const l = Math.hypot(to.x - n.x, to.y - n.y) / 3
    return hl < 1e-9 ? undefined : { x: n.x - ((h.x - n.x) / hl) * l, y: n.y - ((h.y - n.y) / hl) * l }
  }
  if (!n.in && n.out && prev) n.in = other(n.out, prev)
  if (!n.out && n.in && next) n.out = other(n.in, next)
  if (type === 'free' || (!n.in && !n.out)) return { closed: pc.closed, nodes }
  n.smooth = true
  if (type === 'mirrored') n.mirrored = true
  if (n.in && n.out) {
    const unit = (h: Pt) => {
      const l = Math.hypot(h.x - n.x, h.y - n.y)
      return { x: l ? (h.x - n.x) / l : 0, y: l ? (h.y - n.y) / l : 0, l }
    }
    const a = unit(n.in)
    const b = unit(n.out)
    // The tangent halfway between the two arms; arms folded onto each other keep the outgoing one.
    let dx = b.x - a.x
    let dy = b.y - a.y
    const d = Math.hypot(dx, dy)
    if (d < 1e-9) {
      dx = b.x
      dy = b.y
    } else {
      dx /= d
      dy /= d
    }
    const la = type === 'mirrored' ? (a.l + b.l) / 2 : a.l
    const lb = type === 'mirrored' ? la : b.l
    n.in = { x: n.x - dx * la, y: n.y - dy * la }
    n.out = { x: n.x + dx * lb, y: n.y + dy * lb }
  }
  return { closed: pc.closed, nodes }
}

/**
 * The parts of the paths that stay put while the `moving` nodes are dragged: runs of the other nodes, with the
 * segments between them. They are what a dragged point can snap to on its own path.
 */
export function stationaryPaths(pens: PenContour[], moving: NodeRef[]): PenContour[] {
  return pens.flatMap((pc, c) => {
    const gone = new Set(moving.filter((r) => r.c === c).map((r) => r.i))
    if (!gone.size) return [pc]
    // A closed path is read from just past a moving node, so a run over its start stays in one piece.
    const from = pc.closed ? Math.min(...gone) + 1 : 0
    const runs: PenNode[][] = [[]]
    for (let k = 0; k < pc.nodes.length; k++) {
      const i = (from + k) % pc.nodes.length
      if (gone.has(i)) runs.push([])
      else runs[runs.length - 1].push(pc.nodes[i])
    }
    return runs.filter((r) => r.length).map((nodes) => ({ nodes, closed: false }))
  })
}

/** Move an anchor and carry its handles with it. */
export function moveNode(n: PenNode, p: Pt): PenNode {
  const dx = p.x - n.x
  const dy = p.y - n.y
  const q: PenNode = { ...n, x: p.x, y: p.y }
  if (n.in) q.in = { x: n.in.x + dx, y: n.in.y + dy }
  if (n.out) q.out = { x: n.out.x + dx, y: n.out.y + dy }
  return q
}

/** Validate untrusted pen data from a file; null when unusable. */
export function parsePen(raw: unknown): PenContour[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const ok = (v: unknown): v is Pt => !!v && typeof v === 'object' && Number.isFinite((v as Pt).x) && Number.isFinite((v as Pt).y)
  const out: PenContour[] = []
  for (const c of raw) {
    if (!c || typeof c !== 'object' || !Array.isArray((c as PenContour).nodes)) return undefined
    const nodes: PenNode[] = []
    for (const n of (c as PenContour).nodes) {
      if (!ok(n)) return undefined
      const q: PenNode = { x: n.x, y: n.y }
      if (ok(n.in)) q.in = { x: n.in.x, y: n.in.y }
      if (ok(n.out)) q.out = { x: n.out.x, y: n.out.y }
      if (n.smooth === true) q.smooth = true
      if (n.smooth === true && n.mirrored === true) q.mirrored = true
      nodes.push(q)
    }
    out.push({ nodes, closed: (c as PenContour).closed === true })
  }
  return out.length ? out : undefined
}

// ---- affine maps -------------------------------------------------------------------------------

export type Affine = [number, number, number, number, number, number]

/** The matrix of an affine point map (read off where it sends the origin and the unit axes). */
export function affineOf(f: (p: Pt) => Pt): Affine {
  const o = f({ x: 0, y: 0 })
  const ex = f({ x: 1, y: 0 })
  const ey = f({ x: 0, y: 1 })
  return [ex.x - o.x, ex.y - o.y, ey.x - o.x, ey.y - o.y, o.x, o.y]
}

/** f ∘ g as matrices (apply g first). */
export function composeAffine(f: Affine, g: Affine): Affine {
  return [
    f[0] * g[0] + f[2] * g[1],
    f[1] * g[0] + f[3] * g[1],
    f[0] * g[2] + f[2] * g[3],
    f[1] * g[2] + f[3] * g[3],
    f[0] * g[4] + f[2] * g[5] + f[4],
    f[1] * g[4] + f[3] * g[5] + f[5],
  ]
}

export const applyAffine = (m: Affine, p: Pt): Pt => ({ x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] })

/**
 * The shape's curves taken through an affine map `f`, with contours flattened again and an imported
 * element's source matrix moved along, so the element still describes the shape exactly.
 */
export function mapCurves(s: Shape, pen: PenContour[], f: (p: Pt) => Pt): Pick<Shape, 'pen' | 'contours' | 'meta'> {
  const g = penGeometry(mapPen(pen, f))
  const src = s.meta?.svgSource
  if (!src) return { ...g, meta: s.meta }
  const moved: SvgSource = { ...src, m: composeAffine(affineOf(f), src.m) }
  const meta: ShapeMeta = { ...s.meta, svgSource: moved }
  return { ...g, meta }
}
