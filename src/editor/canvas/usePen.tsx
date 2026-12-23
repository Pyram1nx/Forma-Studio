// The Pen tool and the pen-path node editor of the Design canvas.
//
// Drawing: click places a corner, click-drag pulls out smooth Bézier handles (Alt breaks them,
// Shift snaps angles to 45°). Clicking the first node closes the path; clicking the last node
// drops its outgoing handle; a double click, Enter or Escape finishes an open path. Undo takes back
// the points one at a time; with none left, it undoes the design and puts the pen away.
//
// Pencil (the pen's other mode, switched in the bar under the canvas): press and drag draws one
// continuous stroke; on release it is smoothed into a few Bézier nodes by the Smoothness setting.
// A stroke that ends on its start closes. The pencil stays out for the next stroke, and moving the
// Smoothness slider re-smooths the stroke just drawn until it is moved or edited. Undo takes back the
// strokes one at a time with the pencil still out; with none left, it puts the pencil away as above.
//
// Editing (a just-finished path opens in it; later visits: double-click a pen path or Edit Points
// in the panel): drag anchors and handles, click a segment to add a node, Alt-click or double-click
// a node to toggle smooth / corner, drag a box or Shift-click to select several, Delete removes the
// selected nodes, arrows nudge them, Escape / Enter or a click away leaves the editor.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { PenContour, PenNode, Pt, Shape } from '../../model/types'
import { MM_PER_IN } from '../../model/types'
import { useStore } from '../../state/store'
import { alignOffsets, type AlignTo } from '../ops'
import { getPrefs, newShapeCut, usePrefs } from '../../state/prefs'
import { endsAtStart, smoothStroke } from '../../geometry/freehand'
import { uid } from '../../model/ids'
import { bake, recenter, toWorld as shapeToWorld } from '../../geometry/transform'
import { deleteNodes, flattenPen, mapPen, moveHandle, moveNode, nearestOnPen, nodesInBox, penOf, penToD, splitSegment, toggleSmooth, withPen, pointType, setPointType, stationaryPaths, type NodeRef, type PointType } from '../../geometry/pen'

/** Screen px within which a click lands on a node or handle (mouse / touch). */
const HIT_MOUSE = 8
const HIT_TOUCH = 16
/** Screen px of drag before a placed node starts growing handles. */
const DRAG_PX = 3
const DOUBLE_CLICK_MS = 350

type PtrEvent = { clientX: number; clientY: number; shiftKey: boolean; altKey: boolean; ctrlKey: boolean; pointerType?: string }

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y)
const mirror = (anchor: Pt, h: Pt): Pt => ({ x: 2 * anchor.x - h.x, y: 2 * anchor.y - h.y })

/** p constrained to the nearest 45° direction from `from`. */
export function snapAngle(from: Pt, p: Pt): Pt {
  const dx = p.x - from.x
  const dy = p.y - from.y
  const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4)
  const len = Math.hypot(dx, dy)
  return { x: from.x + Math.cos(a) * len, y: from.y + Math.sin(a) * len }
}

/** World -> a shape's local frame (inverse of transform.toWorld). */
function toLocal(s: Pick<Shape, 'x' | 'y' | 'rotation' | 'sx' | 'sy'>, p: Pt): Pt {
  const a = (-s.rotation * Math.PI) / 180
  const dx = p.x - s.x
  const dy = p.y - s.y
  return { x: (dx * Math.cos(a) - dy * Math.sin(a)) / (s.sx || 1), y: (dx * Math.sin(a) + dy * Math.cos(a)) / (s.sy || 1) }
}

/** A new pen shape from drawn nodes (world mm), or null if there is not enough to make one. */
export function penShapeFrom(nodes: PenNode[], close: boolean): Shape | null {
  if (nodes.length < 2) return null
  const pc: PenContour = { nodes, closed: close }
  const flat = flattenPen(pc)
  // Two straight nodes cannot enclose anything: such a path stays open.
  pc.closed = flat.closed
  return recenter({
    id: uid(),
    name: pc.closed ? 'Closed Pen Path' : 'Pen Path',
    kind: 'path',
    pen: [pc],
    contours: [flat],
    x: 0,
    y: 0,
    rotation: 0,
    sx: 1,
    sy: 1,
    cut: pc.closed ? newShapeCut() : newShapeCut('online'),
  })
}

/** The last pencil stroke: its samples (world mm) and the geometry it was given, so Smoothness can redo it. */
let lastStroke: { id: string; samples: Pt[]; closed: boolean; placed: Pick<Shape, 'pen' | 'x' | 'y' | 'rotation' | 'sx' | 'sy'> } | null = null
let lastResmooth = 0

/** A pencil shape from freehand samples (world mm), smoothed; null when the stroke is too small. */
export function pencilShapeFrom(samples: Pt[], smoothness: number, closed: boolean): Shape | null {
  const c = smoothStroke(samples, smoothness, closed)
  const s = c && penShapeFrom(c.nodes, c.closed)
  if (!s) return null
  return { ...s, name: s.pen![0].closed ? 'Closed Pencil Path' : 'Pencil Path' }
}

/** Whether the last pencil stroke is still in the design, untouched since it was drawn (or re-smoothed). */
export function canResmooth(): boolean {
  if (!lastStroke) return false
  const s = useStore.getState().doc.shapes.find((x) => x.id === lastStroke!.id)
  const p = lastStroke.placed
  return !!s && s.pen === p.pen && s.x === p.x && s.y === p.y && s.rotation === p.rotation && s.sx === p.sx && s.sy === p.sy
}

/** Redo the last pencil stroke at a new smoothness. A run of quick changes (a slider drag) is one undo step. */
export function resmoothLastStroke(smoothness: number) {
  if (!canResmooth()) return
  const ls = lastStroke!
  const next = pencilShapeFrom(ls.samples, smoothness, ls.closed)
  if (!next) return
  const st = useStore.getState()
  const now = performance.now()
  if (now - lastResmooth > 700) st.checkpoint()
  lastResmooth = now
  const geom = { pen: next.pen, contours: next.contours, x: next.x, y: next.y, rotation: 0, sx: 1, sy: 1 }
  st.patchShapes([ls.id], (x) => ({ ...x, ...geom, name: next.name }))
  ls.placed = { pen: geom.pen, x: geom.x, y: geom.y, rotation: 0, sx: 1, sy: 1 }
}

/** Kinds that keep their curves but are not edited node by node: parametric shapes, text, and imported SVG (kept as in its file). */
const PARAM_KINDS = new Set(['circle', 'ellipse', 'rect', 'polygon', 'triangle', 'template', 'text', 'import'])

/** Whether this shape is an editable pen path. */
export const isPenShape = (s: Shape | undefined): s is Shape => !!s && !s.locked && !PARAM_KINDS.has(s.kind) && !!penOf(s)

/** Open the node editor on a pen path: select it and bake its transform (no visible change, no undo step). */
export function openPenEdit(id: string) {
  const st = useStore.getState()
  st.select([id])
  st.patchShapes([id], bake)
  st.setPenEdit(id)
}

/** The picked points of the path open in Edit Points (none when the editor is closed). */
export function pickedPoints(st: { doc: { shapes: Shape[] }; penEditId: string | null; penPicked: NodeRef[] }): NodeRef[] {
  const s = st.penEditId ? st.doc.shapes.find((x) => x.id === st.penEditId) : undefined
  return isPenShape(s) ? alive(penOf(s)!, st.penPicked) : []
}

/** Line the picked points up with each other; their handles go with them. One undo step. */
export function alignPickedPoints(to: AlignTo) {
  const st = useStore.getState()
  const refs = pickedPoints(st)
  if (refs.length < 2) return
  const s = st.doc.shapes.find((x) => x.id === st.penEditId)!
  const pens = penOf(s)!
  const at = refs.map((r) => shapeToWorld(s, pens[r.c].nodes[r.i]))
  const moves = alignOffsets(at.map((p) => ({ minX: p.x, minY: p.y, maxX: p.x, maxY: p.y })), to)
  if (moves.every((d) => Math.abs(d.x) < 1e-9 && Math.abs(d.y) < 1e-9)) return
  const next = pens.map((pc) => ({ closed: pc.closed, nodes: pc.nodes.slice() }))
  refs.forEach((r, k) => {
    next[r.c].nodes[r.i] = moveNode(pens[r.c].nodes[r.i], toLocal(s, { x: at[k].x + moves[k].x, y: at[k].y + moves[k].y }))
  })
  st.checkpoint()
  st.patchShapes([s.id], (x) => withPen(x, next))
}

/** The type every picked point has, or null when none is picked or they differ. */
export function pickedType(st: Parameters<typeof pickedPoints>[0]): PointType | null {
  const refs = pickedPoints(st)
  if (!refs.length) return null
  const pens = penOf(st.doc.shapes.find((x) => x.id === st.penEditId)!)!
  const types = new Set(refs.map((r) => pointType(pens[r.c].nodes[r.i])))
  return types.size === 1 ? [...types][0] : null
}

/** Give every picked point this kind of curve. One undo step; nothing to change adds none. */
export function setPickedPointType(type: PointType) {
  const st = useStore.getState()
  const refs = pickedPoints(st)
  if (!refs.length) return
  const s = st.doc.shapes.find((x) => x.id === st.penEditId)!
  const pens = penOf(s)!
  const next = pens.slice()
  for (const r of refs) next[r.c] = setPointType(next[r.c], r.i, type)
  if (JSON.stringify(next) === JSON.stringify(pens)) return
  st.checkpoint()
  st.patchShapes([s.id], (x) => withPen(x, next))
}

interface Opts {
  /** Client -> world mm. */
  toWorld: (cx: number, cy: number) => Pt
  /** Smart Alignment / grid snapping for an anchor (world mm); `own` is the resting part of the pen path, `exclude` the shape being edited. */
  snap: (p: Pt, e: PtrEvent, own: PenContour[], exclude?: string) => Pt
  /** Remove any snap guides. */
  clearGuides: () => void
}

type DraftDrag =
  | { kind: 'place'; start: Pt; moved: boolean }
  | { kind: 'close'; start: Pt; moved: boolean }
  | { kind: 'lastOut'; start: Pt; moved: boolean }

type EditDrag =
  /** `nodes` all move by the grabbed node's delta, from where they (`from`, local) started. */
  | { kind: 'node'; c: number; i: number; nodes: NodeRef[]; from: PenNode[]; start: Pt; origin: Pt; moved: boolean }
  | { kind: 'handle'; c: number; i: number; side: 'in' | 'out'; moved: boolean }

const sameNode = (a: NodeRef) => (b: NodeRef) => a.c === b.c && a.i === b.i
/** The picked nodes that still exist (undo can take some away). */
const alive = (pens: PenContour[], refs: NodeRef[]) => refs.filter((r) => pens[r.c]?.nodes[r.i])

/** Window event that asks the pen tool to finish up and put itself away. */
export const PEN_DONE = 'ss:pen-done'

export function usePen({ toWorld, snap, clearGuides }: Opts) {
  const tool = useStore((s) => s.tool)
  const mode = useStore((s) => s.mode)
  const selection = useStore((s) => s.selection)
  const penEditId = useStore((s) => s.penEditId)
  // The edited shape: only while it is the one selected pen path in Design with the select tool.
  const editShape = useStore((s) => {
    if (!s.penEditId || s.tool !== 'select' || s.mode !== 'design' || s.selection.length !== 1 || s.selection[0] !== s.penEditId) return undefined
    const sh = s.doc.shapes.find((x) => x.id === s.penEditId)
    return isPenShape(sh) ? sh : undefined
  })

  // ---------- drawing ----------
  const [draft, setDraftState] = useState<PenNode[]>([])
  const draftRef = useRef<PenNode[]>([])
  const setDraft = (n: PenNode[]) => {
    draftRef.current = n
    setDraftState(n)
  }
  const [cursor, setCursor] = useState<Pt | null>(null)
  const draftDrag = useRef<DraftDrag | null>(null)
  const penMode = usePrefs((s) => s.penMode)
  /** The pencil stroke being drawn (world mm), or null between strokes. */
  const [stroke, setStrokeState] = useState<Pt[] | null>(null)
  const strokeRef = useRef<Pt[] | null>(null)
  const setStroke = (p: Pt[] | null) => {
    strokeRef.current = p
    setStrokeState(p)
  }
  const lastClick = useRef<{ t: number; x: number; y: number } | null>(null)

  /** Earlier and undone states of the draft, published to the store so Undo reaches them first. */
  const past = useRef<PenNode[][]>([])
  const future = useRef<PenNode[][]>([])
  const publish = () => {
    const canUndo = past.current.length > 0
    const canRedo = future.current.length > 0
    useStore.setState({ draftHistory: canUndo || canRedo ? { canUndo, canRedo, undo: () => step(past, future), redo: () => step(future, past) } : null })
  }
  /** Call before changing the draft. */
  const record = () => {
    past.current.push(draftRef.current)
    future.current = []
    publish()
  }
  const step = (from: typeof past, to: typeof past) => {
    const nodes = from.current.pop()
    if (!nodes) return
    to.current.push(draftRef.current)
    setDraft(nodes)
    draftDrag.current = null
    lastClick.current = null
    clearGuides()
    publish()
  }
  const forget = () => {
    past.current = []
    future.current = []
    publish()
  }

  // ---------- editing ----------
  // In the store so the bottom toolbar can act on them (Align).
  const picked = useStore((s) => s.penPicked)
  const setPicked = (refs: NodeRef[]) => useStore.setState({ penPicked: refs })
  const editDrag = useRef<EditDrag | null>(null)
  const [editHover, setEditHover] = useState<'node' | 'handle' | 'segment' | null>(null)
  const editShapeRef = useRef(editShape)
  editShapeRef.current = editShape
  /** The edited shape as it is in the store now (pointer events can arrive before the next render). */
  const liveEdit = (): Shape | undefined => {
    const id = editShapeRef.current?.id
    const sh = id ? useStore.getState().doc.shapes.find((x) => x.id === id) : undefined
    return isPenShape(sh) ? sh : undefined
  }

  const hitPx = (e?: PtrEvent) => (e?.pointerType === 'touch' ? HIT_TOUCH : HIT_MOUSE)
  const zoom = () => useStore.getState().view.zoom

  useEffect(() => {
    if (tool !== 'pen') {
      setDraft([])
      setCursor(null)
      setStroke(null)
      draftDrag.current = null
      forget()
    }
  }, [tool])
  // Switching between Pen and Pencil drops whatever was half drawn.
  useEffect(() => {
    setDraft([])
    setStroke(null)
    draftDrag.current = null
    lastClick.current = null
    forget()
    clearGuides()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [penMode])
  // Leaving the canvas drops the draft, and its history with it.
  useEffect(() => () => useStore.setState({ draftHistory: null }), [])

  // The editor closes itself once its shape is no longer the selected pen path.
  useEffect(() => {
    if (penEditId && !editShape) useStore.getState().setPenEdit(null)
  }, [penEditId, editShape, selection, tool, mode])
  useEffect(() => {
    setPicked([])
    editDrag.current = null
  }, [penEditId])

  const finish = (close: boolean) => {
    const nodes = draftRef.current
    setDraft([])
    setCursor(null)
    draftDrag.current = null
    clearGuides()
    forget()
    const s = penShapeFrom(nodes, close)
    const st = useStore.getState()
    if (s) {
      st.addShapes([s])
      st.setTool('select')
      // Straight into node editing, so the shape can be tuned while it is fresh.
      openPenEdit(s.id)
    } else {
      st.setTool('select')
    }
  }

  /** Put the tool away (Enter, Escape, the mobile checkmark), keeping a path that has enough points. */
  const leave = () => {
    if (draftRef.current.length >= 2) finish(false)
    else {
      setDraft([])
      useStore.getState().setTool('select')
    }
  }
  const leaveRef = useRef(leave)
  leaveRef.current = leave
  useEffect(() => {
    const done = () => leaveRef.current()
    window.addEventListener(PEN_DONE, done)
    return () => window.removeEventListener(PEN_DONE, done)
  }, [])

  const snapDraft = (p: Pt, e: PtrEvent) => snap(p, e, draftRef.current.length ? [{ nodes: draftRef.current, closed: false }] : [])

  const pencil = () => getPrefs().penMode === 'pencil'

  /** Release of a pencil stroke: smooth it into a shape and keep the pencil out for the next one. */
  const finishStroke = () => {
    const samples = strokeRef.current
    setStroke(null)
    if (!samples || samples.length < 2) return
    const z = zoom()
    // Too short to be meant as a line (a click or a tremble).
    if (Math.hypot(samples[samples.length - 1].x - samples[0].x, samples[samples.length - 1].y - samples[0].y) * z < 3 && samples.length < 4) return
    const closed = endsAtStart(samples, HIT_MOUSE * 1.5 / z)
    const s = pencilShapeFrom(samples, getPrefs().smoothness, closed)
    if (!s) return
    useStore.getState().addShapes([s], false)
    lastStroke = { id: s.id, samples, closed, placed: { pen: s.pen, x: s.x, y: s.y, rotation: s.rotation, sx: s.sx, sy: s.sy } }
    lastResmooth = 0
  }

  const draftDown = (e: PtrEvent) => {
    const raw = toWorld(e.clientX, e.clientY)
    if (pencil()) {
      setCursor(null)
      setStroke([raw])
      return
    }
    const nodes = draftRef.current
    const z = zoom()
    const tol = hitPx(e)
    const last = nodes[nodes.length - 1]
    const now = performance.now()
    const prev = lastClick.current
    lastClick.current = { t: now, x: e.clientX, y: e.clientY }
    const dbl = !!prev && now - prev.t < DOUBLE_CLICK_MS && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 8
    if (nodes.length >= 2 && dist(nodes[0], raw) * z < tol) {
      draftDrag.current = { kind: 'close', start: { x: nodes[0].x, y: nodes[0].y }, moved: false }
      return
    }
    if (last && dist(last, raw) * z < tol) {
      if (dbl && nodes.length >= 2) {
        lastClick.current = null
        finish(false)
        return
      }
      draftDrag.current = { kind: 'lastOut', start: { x: last.x, y: last.y }, moved: false }
      return
    }
    const q = last && e.shiftKey ? snapAngle(last, raw) : snapDraft(raw, e)
    // Snapped onto an end of the path: the same as clicking it, never a second point on top.
    if (nodes.length >= 2 && dist(nodes[0], q) < 1e-6) {
      draftDrag.current = { kind: 'close', start: { x: nodes[0].x, y: nodes[0].y }, moved: false }
      return
    }
    if (last && dist(last, q) < 1e-6) {
      draftDrag.current = { kind: 'lastOut', start: { x: last.x, y: last.y }, moved: false }
      return
    }
    record()
    setDraft([...nodes, { x: q.x, y: q.y }])
    draftDrag.current = { kind: 'place', start: q, moved: false }
  }

  const draftMove = (e: PtrEvent) => {
    const raw = toWorld(e.clientX, e.clientY)
    if (pencil()) {
      const cur = strokeRef.current
      if (!cur) {
        setCursor(raw)
        return
      }
      const last = cur[cur.length - 1]
      // Samples at least a screen pixel apart; the smoothing thins them out afterwards.
      if (dist(last, raw) * zoom() >= 1) setStroke([...cur, raw])
      return
    }
    const d = draftDrag.current
    const nodes = draftRef.current
    if (!d) {
      const last = nodes[nodes.length - 1]
      setCursor(last && e.shiftKey ? snapAngle(last, raw) : snapDraft(raw, e))
      return
    }
    if (!d.moved && dist(d.start, raw) * zoom() < DRAG_PX) return
    // Placing a node already recorded its step; pulling a new handle from the last one is its own.
    if (!d.moved && d.kind === 'lastOut') record()
    d.moved = true
    const h = e.shiftKey ? snapAngle(d.start, raw) : raw
    const next = nodes.slice()
    if (d.kind === 'place') {
      const n = next[next.length - 1]
      // Alt drags only the outgoing handle (a cusp); otherwise both handles mirror.
      next[next.length - 1] = e.altKey ? { ...n, out: h, smooth: false } : { x: n.x, y: n.y, out: h, in: mirror(n, h), smooth: true }
    } else if (d.kind === 'close') {
      const n = next[0]
      // The handle pulled is the direction of travel through the first node; its incoming side mirrors it.
      next[0] = e.altKey ? { ...n, in: mirror(n, h), smooth: false } : { ...n, out: h, in: mirror(n, h), smooth: true }
    } else {
      const n = next[next.length - 1]
      next[next.length - 1] = { ...n, out: h, smooth: false }
    }
    setDraft(next)
    setCursor(null)
  }

  const draftUp = () => {
    if (strokeRef.current) {
      finishStroke()
      return
    }
    const d = draftDrag.current
    draftDrag.current = null
    if (!d) return
    if (d.kind === 'close') finish(true)
    else if (d.kind === 'lastOut' && !d.moved) {
      // A click on the last node turns it into a corner going forward.
      const next = draftRef.current.slice()
      const n = { ...next[next.length - 1] }
      if (!n.out && !n.smooth) return
      record()
      delete n.out
      n.smooth = false
      next[next.length - 1] = n
      setDraft(next)
    }
  }

  // ---------- editor helpers ----------
  const worldPen = (s: Shape) => mapPen(penOf(s)!, (p) => shapeToWorld(s, p))
  const commit = (s: Shape, pen: PenContour[] | null) => {
    const st = useStore.getState()
    if (!pen || !pen.length) {
      st.setPenEdit(null)
      st.deleteSelected()
      return
    }
    st.patchShapes([s.id], (x) => withPen(x, pen))
  }

  /** The handles the editor shows: a single picked node's and the facing ones of its neighbours. */
  const visibleHandles = (pens: PenContour[], refs: NodeRef[]): { c: number; i: number; side: 'in' | 'out' }[] => {
    const live = alive(pens, refs)
    if (live.length !== 1) return []
    const pk = live[0]
    const pc = pens[pk.c]
    const len = pc.nodes.length
    const out: { c: number; i: number; side: 'in' | 'out' }[] = [
      { c: pk.c, i: pk.i, side: 'in' },
      { c: pk.c, i: pk.i, side: 'out' },
    ]
    const prev = pk.i > 0 ? pk.i - 1 : pc.closed ? len - 1 : -1
    const next = pk.i < len - 1 ? pk.i + 1 : pc.closed ? 0 : -1
    if (prev >= 0) out.push({ c: pk.c, i: prev, side: 'out' })
    if (next >= 0) out.push({ c: pk.c, i: next, side: 'in' })
    return out.filter((h) => pc.nodes[h.i][h.side])
  }

  /** What is under a client point in the editor. */
  const editHit = (s: Shape, e: PtrEvent) => {
    const p = toWorld(e.clientX, e.clientY)
    const z = zoom()
    const tol = hitPx(e) / z
    const pens = worldPen(s)
    for (const h of visibleHandles(pens, useStore.getState().penPicked)) {
      if (dist(pens[h.c].nodes[h.i][h.side]!, p) <= tol) return { kind: 'handle' as const, ...h }
    }
    let bestNode: (NodeRef & { d: number }) | null = null
    pens.forEach((pc, c) =>
      pc.nodes.forEach((n, i) => {
        const d = dist(n, p)
        if (d <= tol && (!bestNode || d < bestNode.d)) bestNode = { c, i, d }
      }),
    )
    if (bestNode) return { kind: 'node' as const, c: (bestNode as NodeRef).c, i: (bestNode as NodeRef).i }
    const seg = nearestOnPen(pens, p)
    if (seg && seg.d <= tol) return { kind: 'segment' as const, ...seg }
    return null
  }

  const startNodeDrag = (s: Shape, grabbed: NodeRef, nodes: NodeRef[], e: PtrEvent, origin: Pt, moved: boolean) => {
    const pens = penOf(s)!
    editDrag.current = { kind: 'node', ...grabbed, nodes, from: nodes.map((r) => pens[r.c].nodes[r.i]), start: toWorld(e.clientX, e.clientY), origin, moved }
  }

  /** Box selection: pick the nodes inside the box (world mm); `additive` keeps those already picked. */
  const selectBox = (a: Pt, b: Pt, additive: boolean) => {
    const s = liveEdit()
    if (!s) return
    const pens = worldPen(s)
    const inside = nodesInBox(pens, a, b)
    const kept = additive ? alive(pens, useStore.getState().penPicked).filter((r) => !inside.some(sameNode(r))) : []
    setPicked([...kept, ...inside])
  }

  /** Pointer down in the editor. False when it missed the path, so the caller treats it as a normal click. */
  const editDown = (e: PtrEvent): boolean => {
    const s = liveEdit()
    if (!s) return false
    const hit = editHit(s, e)
    if (!hit) return false
    const st = useStore.getState()
    const now = performance.now()
    const prev = lastClick.current
    lastClick.current = { t: now, x: e.clientX, y: e.clientY }
    const dbl = !!prev && now - prev.t < DOUBLE_CLICK_MS && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 8
    if (hit.kind === 'handle') {
      editDrag.current = { kind: 'handle', c: hit.c, i: hit.i, side: hit.side, moved: false }
      return true
    }
    if (hit.kind === 'node') {
      const ref = { c: hit.c, i: hit.i }
      const cur = alive(penOf(s)!, useStore.getState().penPicked)
      const has = cur.some(sameNode(ref))
      if (e.shiftKey && !e.altKey) {
        // Shift-click adds the node to the selection, or takes it out.
        lastClick.current = null
        setPicked(has ? cur.filter((r) => !sameNode(ref)(r)) : [...cur, ref])
        return true
      }
      // Grabbing one of several picked nodes drags them all.
      const nodes = has ? cur : [ref]
      setPicked(nodes)
      if (e.altKey || dbl) {
        setPicked([ref])
        lastClick.current = null
        const pens = penOf(s)!.slice()
        pens[hit.c] = toggleSmooth(pens[hit.c], hit.i)
        st.checkpoint()
        commit(s, pens)
        return true
      }
      const n = penOf(s)![hit.c].nodes[hit.i]
      const w = shapeToWorld(s, n)
      startNodeDrag(s, ref, nodes, e, w, false)
      return true
    }
    // On a segment: a new node there, which can be dragged right away.
    const pens = penOf(s)!.slice()
    pens[hit.contour] = splitSegment(pens[hit.contour], hit.seg, hit.t)
    st.checkpoint()
    commit(s, pens)
    const i = hit.seg + 1
    const ref = { c: hit.contour, i }
    setPicked([ref])
    startNodeDrag(liveEdit()!, ref, [ref], e, hit.pt, true)
    return true
  }

  /** Pointer move in the editor; true when the editor used it. */
  const editMove = (e: PtrEvent): boolean => {
    const s = liveEdit()
    if (!s) return false
    const d = editDrag.current
    if (!d) {
      const h = editHit(s, e)
      setEditHover(h ? h.kind : null)
      return false
    }
    const raw = toWorld(e.clientX, e.clientY)
    const st = useStore.getState()
    const pens = penOf(s)!.slice()
    const pc = pens[d.c]
    if (!pc || !pc.nodes[d.i]) return true
    const nodes = pc.nodes.slice()
    if (d.kind === 'node') {
      if (!d.moved && dist(d.start, raw) * zoom() < DRAG_PX) return true
      if (!d.moved) st.checkpoint()
      d.moved = true
      const target = { x: d.origin.x + raw.x - d.start.x, y: d.origin.y + raw.y - d.start.y }
      const w = e.shiftKey ? snapAngle(d.origin, target) : snap(target, e, stationaryPaths(worldPen(s), d.nodes), s.id)
      const to = toLocal(s, w)
      const at = d.nodes.findIndex(sameNode(d))
      const dx = to.x - d.from[at].x
      const dy = to.y - d.from[at].y
      d.nodes.forEach((r, k) => {
        const n = d.from[k]
        const next = pens[r.c].nodes.slice()
        next[r.i] = moveNode(n, { x: n.x + dx, y: n.y + dy })
        pens[r.c] = { closed: pens[r.c].closed, nodes: next }
      })
      commit(s, pens)
      return true
    }
    {
      if (!d.moved) st.checkpoint()
      d.moved = true
      const anchor = shapeToWorld(s, nodes[d.i])
      const w = e.shiftKey ? snapAngle(anchor, raw) : raw
      nodes[d.i] = moveHandle(nodes[d.i], d.side, toLocal(s, w), e.altKey)
    }
    pens[d.c] = { closed: pc.closed, nodes }
    commit(s, pens)
    return true
  }

  const editUp = () => {
    const d = editDrag.current
    // A click (no drag) on one of several picked nodes leaves just that one picked.
    if (d?.kind === 'node' && !d.moved && d.nodes.length > 1) setPicked([{ c: d.c, i: d.i }])
    if (d) clearGuides()
    editDrag.current = null
  }

  // ---------- keyboard ----------
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {})
  keyRef.current = (e: KeyboardEvent) => {
    if (e.defaultPrevented) return
    const t = e.target as HTMLElement | null
    if (t?.closest?.('input, textarea, select, [contenteditable]')) return
    const st = useStore.getState()
    if (st.mode !== 'design' || st.dialog || st.menuOpen || st.popover || e.metaKey || e.ctrlKey) return
    if (st.tool === 'pen') {
      const nodes = draftRef.current
      if (e.key === 'Escape' || e.key === 'Enter') {
        e.preventDefault()
        leave()
      } else if ((e.key === 'Backspace' || e.key === 'Delete') && nodes.length) {
        e.preventDefault()
        record()
        setDraft(nodes.slice(0, -1))
      }
      return
    }
    const s = liveEdit()
    if (!s) return
    if (e.key === 'Escape' || e.key === 'Enter') {
      e.preventDefault()
      st.setPenEdit(null)
      return
    }
    const pens = penOf(s)!
    const refs = alive(pens, useStore.getState().penPicked)
    if (!refs.length) return
    if (e.key === 'Backspace' || e.key === 'Delete') {
      e.preventDefault()
      st.checkpoint()
      commit(s, deleteNodes(pens, refs))
      setPicked([])
    } else if (e.key.startsWith('Arrow')) {
      e.preventDefault()
      const step = (st.doc.units === 'in' ? MM_PER_IN / 16 : 1) * (e.shiftKey ? 10 : 1)
      const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0
      const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0
      const next = pens.map((pc, c) => ({
        closed: pc.closed,
        nodes: pc.nodes.map((n, i) => {
          if (!refs.some(sameNode({ c, i }))) return n
          const w = shapeToWorld(s, n)
          return moveNode(n, toLocal(s, { x: w.x + dx, y: w.y + dy }))
        }),
      }))
      st.checkpoint()
      commit(s, next)
    }
  }
  useEffect(() => {
    const down = (e: KeyboardEvent) => keyRef.current(e)
    window.addEventListener('keydown', down)
    return () => window.removeEventListener('keydown', down)
  }, [])

  // ---------- rendering (screen space) ----------
  const render = (sx: (x: number) => number, sy: (y: number) => number): ReactNode => {
    const scr = (p: Pt) => ({ x: sx(p.x), y: sy(p.y) })
    const square = (p: Pt, key: string | number, cls = '') => {
      const q = scr(p)
      return <rect key={key} x={q.x - 4} y={q.y - 4} width={8} height={8} rx={1.5} className={cls} />
    }
    const handleEls = (n: PenNode, key: string, sides: ('in' | 'out')[] = ['in', 'out']) => {
      const a = scr(n)
      return sides.map((side) => {
        const h = n[side]
        if (!h) return null
        const q = scr(h)
        return (
          <g key={key + side} className="cv-pen-handle">
            <line x1={a.x} y1={a.y} x2={q.x} y2={q.y} />
            <circle cx={q.x} cy={q.y} r={3.5} />
          </g>
        )
      })
    }

    const vp = useStore.getState().viewport
    const hint = (text: string) => (
      <text className="cv-pen-hint" x={vp.w / 2} y={vp.h - (tool === 'pen' ? 80 : 62)}>
        {text}
      </text>
    )

    if (tool === 'pen' && mode === 'design' && penMode === 'pencil') {
      const z = zoom()
      const pts = stroke ?? []
      const nearStart = pts.length > 3 && endsAtStart(pts, (HIT_MOUSE * 1.5) / z)
      return (
        <g className="cv-draft cv-pen cv-pencil">
          {!stroke && hint('Press and drag to draw · release to smooth it · end on the start to close · Enter or Esc to finish')}
          {pts.length > 1 && <polyline points={pts.map((p) => `${sx(p.x)},${sy(p.y)}`).join(' ')} className="cv-pencil-stroke" />}
          {pts.length > 3 && <circle cx={sx(pts[0].x)} cy={sy(pts[0].y)} r={5} className={'cv-pencil-start' + (nearStart ? ' is-close' : '')} />}
          {cursor && !stroke && <circle cx={sx(cursor.x)} cy={sy(cursor.y)} r={3} className="cv-pencil-cursor" />}
        </g>
      )
    }

    if (tool === 'pen' && mode === 'design' && (draft.length || cursor)) {
      const last = draft[draft.length - 1]
      const z = zoom()
      const nearStart = draft.length >= 2 && cursor && dist(draft[0], cursor) * z < HIT_MOUSE
      let rubber = ''
      if (last && cursor && !nearStart) {
        const a = scr(last)
        const c1 = scr(last.out ?? last)
        const b = scr(cursor)
        rubber = `M${a.x} ${a.y}C${c1.x} ${c1.y} ${b.x} ${b.y} ${b.x} ${b.y}`
      } else if (last && nearStart) {
        // Preview of the closing segment.
        const a = scr(last)
        const c1 = scr(last.out ?? last)
        const c2 = scr(draft[0].in ?? draft[0])
        const b = scr(draft[0])
        rubber = `M${a.x} ${a.y}C${c1.x} ${c1.y} ${c2.x} ${c2.y} ${b.x} ${b.y}`
      }
      return (
        <g className="cv-draft cv-pen">
          {hint('Click for a corner, drag for a curve (⌥ breaks handles) · click the first point to close · Enter or Esc to finish')}
          {draft.length > 1 && <path d={penToD([{ nodes: draft, closed: false }], scr)} />}
          {rubber && <path d={rubber} className="cv-pen-rubber" />}
          {last && handleEls(last, 'last')}
          {draft.length > 1 && draft[0] && handleEls(draft[0], 'first', ['out'])}
          {draft.map((n, i) => square(n, i, i === 0 && nearStart ? 'is-close' : ''))}
          {cursor && <circle cx={sx(cursor.x)} cy={sy(cursor.y)} r={10} className="cv-draft-cursor" />}
        </g>
      )
    }

    if (editShape) {
      const pens = worldPen(editShape)
      return (
        <g className="cv-draft cv-pen cv-pen-edit">
          {hint('Drag points and handles · drag a box or ⇧ click to select several · click the path to add · ⌥ click for smooth / corner · Enter or Esc to finish')}
          {visibleHandles(pens, picked).map((h) => handleEls(pens[h.c].nodes[h.i], `${h.c}-${h.i}`, [h.side]))}
          {pens.map((pc, c) =>
            pc.nodes.map((n, i) => square(n, `${c}-${i}`, picked.some(sameNode({ c, i })) ? 'is-picked' : n.in || n.out ? 'is-smooth' : '')),
          )}
        </g>
      )
    }
    return null
  }

  const cursorStyle = editShape ? (editHover === 'segment' ? 'copy' : editHover ? 'pointer' : null) : null

  return {
    draftDown,
    draftMove,
    draftUp,
    editDown,
    editMove,
    editUp,
    selectBox,
    editing: !!editShape,
    clearCursor: () => setCursor(null),
    cursorStyle,
    render,
  }
}
