// Freehand strokes (the Pencil and the Scribble pad): a dense run of pointer samples becomes a
// pen contour of a few smooth Bézier nodes. Smoothness (0–100) decides how much of the hand's
// wobble is kept: 0 follows the stroke closely and keeps sharp turns as corners (up to about
// 40), 100 relaxes it into long, flowing curves. Tolerances scale with the stroke's own size, so the same setting
// behaves alike whether the stroke is drawn in mm on the canvas or in pixels on the pad.
import type { PenContour, PenNode, Pt } from '../model/types'

export const DEFAULT_SMOOTHNESS = 50

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y)

/** Length of the stroke's bounding-box diagonal (0 for a single point). */
function diagonal(pts: Pt[]): number {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const p of pts) {
    if (p.x < minX) minX = p.x
    if (p.y < minY) minY = p.y
    if (p.x > maxX) maxX = p.x
    if (p.y > maxY) maxY = p.y
  }
  return pts.length ? Math.hypot(maxX - minX, maxY - minY) : 0
}

/** Total length along the samples. */
export function strokeLength(pts: Pt[]): number {
  let l = 0
  for (let i = 1; i < pts.length; i++) l += dist(pts[i - 1], pts[i])
  return l
}

/** Laplacian relaxation: each pass pulls every point toward its neighbours. Open ends stay put. */
function relax(pts: Pt[], passes: number, closed: boolean): Pt[] {
  let cur = pts
  const n = pts.length
  for (let k = 0; k < passes; k++) {
    const next = cur.slice()
    for (let i = 0; i < n; i++) {
      if (!closed && (i === 0 || i === n - 1)) continue
      const a = cur[(i - 1 + n) % n]
      const b = cur[(i + 1) % n]
      next[i] = { x: 0.25 * a.x + 0.5 * cur[i].x + 0.25 * b.x, y: 0.25 * a.y + 0.5 * cur[i].y + 0.25 * b.y }
    }
    cur = next
  }
  return cur
}

/** Ramer–Douglas–Peucker: the points that keep the polyline within `tol` of the original. */
function simplify(pts: Pt[], tol: number): Pt[] {
  if (pts.length < 3) return pts.slice()
  const keep = new Uint8Array(pts.length)
  keep[0] = keep[pts.length - 1] = 1
  const stack: [number, number][] = [[0, pts.length - 1]]
  while (stack.length) {
    const [a, b] = stack.pop()!
    const A = pts[a]
    const B = pts[b]
    const len = dist(A, B)
    let worst = -1
    let wd = 0
    for (let i = a + 1; i < b; i++) {
      const P = pts[i]
      const d = len < 1e-12 ? dist(P, A) : Math.abs((B.x - A.x) * (A.y - P.y) - (A.x - P.x) * (B.y - A.y)) / len
      if (d > wd) {
        wd = d
        worst = i
      }
    }
    if (worst >= 0 && wd > tol) {
      keep[worst] = 1
      stack.push([a, worst], [worst, b])
    }
  }
  return pts.filter((_, i) => keep[i])
}

/** Turning angle (radians, 0 = straight on) at b, going a → b → c. */
function turn(a: Pt, b: Pt, c: Pt): number {
  const a1 = Math.atan2(b.y - a.y, b.x - a.x)
  const a2 = Math.atan2(c.y - b.y, c.x - b.x)
  let d = Math.abs(a2 - a1)
  if (d > Math.PI) d = 2 * Math.PI - d
  return d
}

/**
 * A smooth pen contour through freehand samples. `smoothness` is 0–100. Closed strokes wrap
 * around (their last sample need not repeat the first). Null when there is too little to draw.
 */
export function smoothStroke(samples: Pt[], smoothness: number, closed = false): PenContour | null {
  const s = Math.min(1, Math.max(0, smoothness / 100))
  const diag = diagonal(samples)
  if (samples.length < 2 || diag < 1e-9) return null
  // Drop samples that sit on top of each other (a paused pointer), and a closing repeat of the start.
  const minStep = diag * 0.002
  const pts: Pt[] = [samples[0]]
  for (const p of samples) if (dist(p, pts[pts.length - 1]) > minStep) pts.push(p)
  // An open stroke ends exactly where the pointer let go.
  if (!closed && pts.length > 1) pts[pts.length - 1] = samples[samples.length - 1]
  if (closed) while (pts.length > 3 && dist(pts[0], pts[pts.length - 1]) <= minStep * 4) pts.pop()
  if (pts.length < 2) return null
  if (closed && pts.length < 3) closed = false

  const relaxed = relax(pts, Math.round(s * s * 24), closed)
  const tol = diag * (0.003 + 0.04 * s * s)
  let key: Pt[]
  if (closed) {
    // Split the loop at its far point so RDP has two open halves to work with.
    let far = 1
    for (let i = 1; i < relaxed.length; i++) if (dist(relaxed[0], relaxed[i]) > dist(relaxed[0], relaxed[far])) far = i
    const h1 = simplify(relaxed.slice(0, far + 1), tol)
    const h2 = simplify([...relaxed.slice(far), relaxed[0]], tol)
    key = [...h1, ...h2.slice(1, -1)]
    if (key.length < 3) key = [relaxed[0], relaxed[Math.floor(relaxed.length / 3)], relaxed[Math.floor((2 * relaxed.length) / 3)]]
  } else {
    key = simplify(relaxed, tol)
  }

  // Key points crowded together (RDP keeps both sides of a tight turn) would split one turn
  // between two nodes: keep the first of each crowd, and always the open stroke's last point.
  const crowd = diag * 0.015
  const merged: Pt[] = [key[0]]
  for (let i = 1; i < key.length; i++) {
    const isEnd = !closed && i === key.length - 1
    if (dist(key[i], merged[merged.length - 1]) >= crowd) merged.push(key[i])
    else if (isEnd) merged[merged.length - 1 > 0 ? merged.length - 1 : 1] = key[i]
  }
  if (merged.length >= (closed ? 3 : 2)) key = merged

  // Sharper than this stays a corner: only at low smoothness (from about 40 up, nothing does).
  const cornerAt = ((60 + 300 * s) * Math.PI) / 180
  const n = key.length
  const nodes: PenNode[] = key.map((p, i) => {
    const hasPrev = closed || i > 0
    const hasNext = closed || i < n - 1
    const prev = key[(i - 1 + n) % n]
    const next = key[(i + 1) % n]
    if (hasPrev && hasNext && turn(prev, p, next) > cornerAt) {
      // A corner: each handle aims a third of the way along its own segment.
      return { x: p.x, y: p.y, in: lerp(p, prev, 1 / 3), out: lerp(p, next, 1 / 3), smooth: false }
    }
    const node: PenNode = { x: p.x, y: p.y, smooth: hasPrev && hasNext }
    if (hasPrev && hasNext) {
      // Catmull–Rom tangent, scaled per side so uneven spacing does not overshoot.
      const tx = next.x - prev.x
      const ty = next.y - prev.y
      const tl = Math.hypot(tx, ty) || 1
      const dIn = dist(p, prev) / 3
      const dOut = dist(p, next) / 3
      node.in = { x: p.x - (tx / tl) * dIn, y: p.y - (ty / tl) * dIn }
      node.out = { x: p.x + (tx / tl) * dOut, y: p.y + (ty / tl) * dOut }
    }
    return node
  })
  // Open ends: the end handle aims at the neighbour's handle, so the curve leaves the end along it.
  if (!closed && n >= 2) {
    if (n === 2) {
      nodes[0].out = lerp(key[0], key[1], 1 / 3)
      nodes[1].in = lerp(key[1], key[0], 1 / 3)
    } else {
      nodes[0].out = lerp(key[0], nodes[1].in ?? key[1], 0.5)
      nodes[n - 1].in = lerp(key[n - 1], nodes[n - 2].out ?? key[n - 2], 0.5)
    }
  }
  return { nodes, closed }
}

const lerp = (a: Pt, b: Pt, t: number): Pt => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })

/** Whether a stroke ends back where it started: within `tol` of its start, and long enough to enclose something. */
export function endsAtStart(samples: Pt[], tol: number): boolean {
  if (samples.length < 4) return false
  return dist(samples[0], samples[samples.length - 1]) <= tol && strokeLength(samples) > tol * 4
}
