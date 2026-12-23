// The Scribble pad's geometry: freehand strokes drawn on the pad (pad pixels) become pen
// shapes in the design, one smoothed shape per stroke, grouped together.
import type { Group, PenContour, Pt, Shape } from '../model/types'
import { uid } from '../model/ids'
import { endsAtStart, smoothStroke } from '../geometry/freehand'
import { flattenPen } from '../geometry/pen'
import { bboxCenter, recenter, shapesBBox } from '../geometry/transform'
import { newShapeCut } from '../state/prefs'
import { useStore } from '../state/store'

/** Pad pixels per design mm: a scribble across 400 px of pad is 100 mm (about 4 in) wide. */
export const PAD_PX_PER_MM = 4
/** A stroke ending within this many pad pixels of its start closes. */
export const PAD_CLOSE_PX = 12

/** A pad stroke smoothed into a pen contour (pad pixels), or null if it is too small to keep. */
export function padContour(stroke: Pt[], smoothness: number): PenContour | null {
  return smoothStroke(stroke, smoothness, endsAtStart(stroke, PAD_CLOSE_PX))
}

/** The pad's strokes as shapes, one per stroke, placed as drawn with their middle on `at` (world mm). */
export function scribbleShapes(strokes: Pt[][], smoothness: number, at: Pt): Shape[] {
  const k = 1 / PAD_PX_PER_MM
  const shapes: Shape[] = []
  for (const st of strokes) {
    const c = padContour(st, smoothness)
    if (!c) continue
    const pc: PenContour = { closed: c.closed, nodes: c.nodes.map((n) => scaleNode(n, k)) }
    const flat = flattenPen(pc)
    // flattenPen knows when a contour cannot enclose anything; the pen follows it.
    pc.closed = flat.closed
    shapes.push(
      recenter({
        id: uid(),
        name: 'Scribble',
        kind: 'path',
        pen: [pc],
        contours: [flat],
        x: 0,
        y: 0,
        rotation: 0,
        sx: 1,
        sy: 1,
        cut: pc.closed ? newShapeCut() : newShapeCut('online'),
      }),
    )
  }
  if (!shapes.length) return []
  const mid = bboxCenter(shapesBBox(shapes))
  return shapes.map((s) => ({ ...s, x: s.x - mid.x + at.x, y: s.y - mid.y + at.y }))
}

/** Add the scribble to the design, selected, in one undo step: several strokes come as a group. */
export function placeScribble(shapes: Shape[]) {
  const st = useStore.getState()
  if (shapes.length < 2) return st.addShapes(shapes)
  const group: Group = { id: uid('g'), name: 'Scribble', source: 'user' }
  st.addGroupShapes(group, shapes.map((s) => ({ ...s, groupId: group.id })))
}

const sc = (p: Pt, k: number): Pt => ({ x: p.x * k, y: p.y * k })
function scaleNode<N extends Pt & { in?: Pt; out?: Pt }>(n: N, k: number): N {
  const out: N = { ...n, x: n.x * k, y: n.y * k }
  if (n.in) out.in = sc(n.in, k)
  if (n.out) out.out = sc(n.out, k)
  return out
}
