// The studio's use of a Trace result (TraceMode.tsx): each kept piece becomes
// its own ungrouped sketch shape, so it can be selected and moved on its own.
// The sheet itself is not imported. Other hosts of the shared Trace flow do
// their own conversion (Systainer Insert: systainer/traced.ts).
import type { ImportPayload, Shape } from '../../model/types'
import { shapeFromWorld } from '../../model/factory'
import { newShapeCut } from '../../state/prefs'
import { penGeometry } from '../../geometry/pen'
import type { TraceResult } from './TraceMode'
import type { FitKind } from './shapeFit'

/** Shape objects in ImportPayload carry no id. */
function withoutId(s: Shape): Omit<Shape, 'id'> {
  const out: Partial<Shape> = { ...s }
  delete out.id
  return out as Omit<Shape, 'id'>
}

/** Centerlines are open paths and stay On Line; outlines are closed and take the preset cut type. */
const cutFor = (type: 'online' | 'outside') => (type === 'online' ? newShapeCut('online') : newShapeCut())

const KIND_NAME: Record<FitKind, string> = {
  line: 'Line',
  arc: 'Arc',
  circle: 'Circle',
  ellipse: 'Ellipse',
  rectangle: 'Rectangle',
  square: 'Square',
  triangle: 'Triangle',
  polygon: 'Polygon',
  path: 'Path',
}

export function traceToPayload(r: TraceResult): ImportPayload {
  const cutType = r.mode === 'centerline' ? 'online' : 'outside'
  const meta = { source: 'paper' as const, role: 'outline' as const }
  const count = new Map<string, number>()
  const shapes = r.groups.map((g, i) => {
    const fallback = r.mode === 'centerline' ? 'Line' : r.mode === 'layered' ? 'Piece' : 'Outline'
    const kind = r.kinds?.[i]
    const base = kind ? KIND_NAME[kind] : fallback
    const n = (count.get(base) ?? 0) + 1
    count.set(base, n)
    // Simplified pieces carry true curves: the contours are flattened from them, so the two agree.
    const pen = r.pens?.[i]
    const geom = pen ? penGeometry(pen) : { contours: g }
    return withoutId(shapeFromWorld('sketch', `${base} ${n}`, geom.contours, { cut: cutFor(cutType), meta, ...(pen && { pen }) }))
  })
  return { shapes }
}
