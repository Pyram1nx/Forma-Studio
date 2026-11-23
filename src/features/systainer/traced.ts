// Traced cutouts: a drawing scanned with the shared Trace flow (paper/TraceMode.tsx) becomes
// insert items, one per separate outline on the sheet. Draw round a tool on paper (or trace it on
// the Shaper Trace frame), scan it, and its outline is a pocket like any catalogue item's: it can
// be moved, turned, sunk and checked against the walls. Like the Cutouts tab's shapes it is a
// cutout: a see-through blue ghost of the hole, which other items may sit in without an overlap
// warning.
//
// A traced item is an ordinary ItemDef (registered with the catalogue so getItem finds it) whose
// model is the outline extruded to the thickness the user sets. The outline itself lives in the
// layout (Layout.traced), so it is saved and undone with the rest of the insert.
import type { Contour, Pt } from '../../model/types'
import { signedArea, simplify, splitRegions } from '../../geometry/offset'
import type { TraceResult } from '../paper/TraceMode'
import { registerItem, type ItemDef } from './catalog'
import { boundsOf, extrudeOutline, G, M } from './models'

export interface TracedShape {
  /** Item id, `traced:…`. */
  id: string
  name: string
  /** Footprint, mm, in the Systainer frame (y toward the back), centred on its bounds. */
  contours: Contour[]
}

export const TRACED_PREFIX = 'traced:'
export const isTraced = (itemId: string) => itemId.startsWith(TRACED_PREFIX)

/** An open line whose ends are this close (mm) was meant to go all the way round. */
const CLOSE_GAP_MM = 4
/** Outlines smaller than this (mm²) are specks, not things to pocket. */
const MIN_AREA_MM2 = 20
/** How thick a traced object is until the user says otherwise, mm. */
const DEFAULT_THICKNESS = 20

function tracedDef(t: TracedShape): ItemDef {
  return {
    id: t.id,
    name: t.name,
    short: t.name,
    cats: [],
    note: 'Traced from your drawing, cut as its outline. Set how thick the object is.',
    cutout: true,
    params: [{ key: 'h', label: 'Thickness', def: DEFAULT_THICKNESS, min: 1, max: 200 }],
    poses: [{ id: 'flat', label: 'Flat', rot: [0, 0, 0] }],
    // A see-through ghost like the other cutouts; it is also the footprint the pocket is traced from.
    build: (p) => G(M(extrudeOutline(t.contours, p.h, Math.min(0.4, p.h / 6)), 'ghost')),
  }
}

/** The catalogue's "Trace a drawing" tile: it opens Trace rather than placing a model (shown as the Trace icon). */
export const TRACE_TILE: ItemDef = {
  id: 'trace-a-drawing',
  name: 'Trace a drawing',
  short: 'Trace a drawing',
  cats: [],
  poses: [{ id: 'flat', label: 'Flat', rot: [0, 0, 0] }],
  build: () => G(),
}

/** Make traced shapes known to the catalogue (on load, and as they are traced). */
export function registerTraced(shapes: readonly TracedShape[]): void {
  for (const t of shapes) registerItem(tracedDef(t))
}

const pathLength = (pts: Pt[]) => pts.reduce((s, p, i) => (i ? s + Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y) : s), 0)

/** The loops in a trace that can bound a pocket: closed ones, and open lines that nearly close. */
function loopsOf(r: TraceResult): Pt[][] {
  const out: Pt[][] = []
  for (const g of r.groups)
    for (const c of g) {
      if (c.pts.length < 3) continue
      const a = c.pts[0]
      const b = c.pts[c.pts.length - 1]
      const nearlyClosed = Math.hypot(b.x - a.x, b.y - a.y) <= CLOSE_GAP_MM && pathLength(c.pts) > 4 * CLOSE_GAP_MM
      if (!c.closed && !nearlyClosed) continue
      // Sheet y runs down, the Systainer's toward the back: mirror into the insert's frame.
      out.push(c.pts.map((p) => ({ x: p.x, y: -p.y })))
    }
  return out
}

/**
 * A trace as insert items: every loop filled (so a drawn outline's inside, and the holes of an
 * outline trace, become one solid footprint), overlapping ones merged, and each separate outline
 * its own item. `at` is where each goes, keeping the drawing's layout centred on the insert.
 * Empty when nothing in the trace is a closed outline.
 */
export function tracedFromResult(r: TraceResult, firstNumber: number, newId: () => string): { shape: TracedShape; at: Pt }[] {
  // One winding for every loop, so the non-zero union fills each one solid.
  const loops: Contour[] = loopsOf(r).map((pts) => ({ closed: true, pts: signedArea(pts) < 0 ? pts.slice().reverse() : pts }))
  const outers = splitRegions(loops)
    .map((region) => region[0])
    .filter((c) => c && Math.abs(signedArea(c.pts)) >= MIN_AREA_MM2)
    .map((c) => ({ closed: true, pts: simplify(c.pts, 0.05, true) }))
  if (!outers.length) return []
  const all = boundsOf(outers)
  // Biggest first, so the numbering reads as a list of the main pieces.
  outers.sort((a, b) => Math.abs(signedArea(b.pts)) - Math.abs(signedArea(a.pts)))
  return outers.map((c, i) => {
    const b = boundsOf([c])
    const n = firstNumber + i
    return {
      shape: { id: TRACED_PREFIX + newId(), name: `Traced ${n}`, contours: [{ closed: true, pts: c.pts.map((p) => ({ x: p.x - b.cx, y: p.y - b.cy })) }] },
      at: { x: b.cx - all.cx, y: b.cy - all.cy },
    }
  })
}
