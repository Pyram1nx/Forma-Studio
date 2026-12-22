// The Scribble pad's geometry: freehand strokes drawn on the pad (pad pixels) become one pen
// shape in the design, each stroke a smoothed contour of it.
import type { PenContour, Pt, Shape } from '../model/types'
import { uid } from '../model/ids'
import { endsAtStart, smoothStroke } from '../geometry/freehand'
import { flattenPen } from '../geometry/pen'
import { recenter } from '../geometry/transform'
import { newShapeCut } from '../state/prefs'

/** Pad pixels per design mm: a scribble across 400 px of pad is 100 mm (about 4 in) wide. */
export const PAD_PX_PER_MM = 4
/** A stroke ending within this many pad pixels of its start closes. */
export const PAD_CLOSE_PX = 12

/** A pad stroke smoothed into a pen contour (pad pixels), or null if it is too small to keep. */
export function padContour(stroke: Pt[], smoothness: number): PenContour | null {
  return smoothStroke(stroke, smoothness, endsAtStart(stroke, PAD_CLOSE_PX))
}

/** The pad's strokes as one shape centred on `at` (world mm), or null when nothing was drawn. */
export function scribbleShape(strokes: Pt[][], smoothness: number, at: Pt): Shape | null {
  const k = 1 / PAD_PX_PER_MM
  const pen: PenContour[] = []
  for (const st of strokes) {
    const c = padContour(st, smoothness)
    if (c) pen.push({ closed: c.closed, nodes: c.nodes.map((n) => scaleNode(n, k)) })
  }
  if (!pen.length) return null
  const contours = pen.map((pc) => flattenPen(pc))
  // flattenPen knows when a contour cannot enclose anything; the pen follows it.
  pen.forEach((pc, i) => (pc.closed = contours[i].closed))
  const allClosed = pen.every((pc) => pc.closed)
  const s = recenter({
    id: uid(),
    name: 'Scribble',
    kind: 'path',
    pen,
    contours,
    x: 0,
    y: 0,
    rotation: 0,
    sx: 1,
    sy: 1,
    cut: allClosed ? newShapeCut() : newShapeCut('online'),
  })
  return { ...s, x: at.x, y: at.y }
}

const sc = (p: Pt, k: number): Pt => ({ x: p.x * k, y: p.y * k })
function scaleNode<N extends Pt & { in?: Pt; out?: Pt }>(n: N, k: number): N {
  const out: N = { ...n, x: n.x * k, y: n.y * k }
  if (n.in) out.in = sc(n.in, k)
  if (n.out) out.out = sc(n.out, k)
  return out
}
