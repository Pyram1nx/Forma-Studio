import { useEffect, useMemo, useReducer, useRef, useState, type JSX } from 'react'
import type { OriginPoint, OriginRef, Pt, Shape, PenContour } from '../model/types'
import { activeOrigin, groupOutlineFor, isFeatureGroup, unitKey, useStore } from '../state/store'
import { requestCut, subscribeCut, wbbox, world } from './geomCache'
import { bake, bboxValid, distToContours, emptyBBox, pointInContours, type BBox } from '../geometry/transform'
import { scaleModifiers } from '../geometry/modifiers'
import { pickCurve } from './modifierOps'
import { anchorPoint, holdOrigin, originWorld, ownAnchorPoint, roundAngle, turnShape } from './ops'
import { fromFrame, normAngle, selectionFrame, shapeFromFrame, shapeToFrame, toFrame, turnFrame, withBoxAngle } from './boxFrame'
import { clearTurnLive, setTurnLive } from './turnLive'
import { curveOf } from './curveLink'
import { gridShown, gridSizeMm, gridSnaps, labelsShown } from './grid'
import { GRID_SNAP_PX, OBJECT_SNAP_PX, alignLines, guideFor, orthoDelta, snapAxis, snapKindsOn, snapPoint, penTarget } from './snapTargets'
import { fmtLen } from '../model/factory'
import { getPrefs } from '../state/prefs'
import { disallowedHandles, normalizeParametric } from './shapeFactory'
import { IconArrowDown } from '../ui/icons'
import { boxJointForSelection, boxJointPartsOf, scaleBoxJoint, setBoxJointAnchor, stockAnchorOf, stockAnchorWorld, syncBoxJointGuides } from './boxJointGuides'
import { STOCK_ANCHORS, type StockAnchor } from '../geometry/boxJoints'
import { DesignShape, PlanShape, ReviewShape } from './canvas/ShapeViews'
import { isPenShape, openPenEdit, usePen } from './canvas/usePen'
import { MarqueeSign, type MarqueeSignAt } from './canvas/MarqueeSign'
import {
  cornerFactor,
  edgeFactor,
  handleUsable,
  clampRange,
  depthLevel,
  isMouseWheelDelta,
  textPillWidth,
  visibleWorldRect,
  wheelZoomFactor,
} from './canvas/canvasMath'

/** Review sheet grain: a 1200 mm tile of seeded, gently wandering streaks (Studio tiles its own at 300 units). */
const GRAIN_TILE = 1200
const GRAIN_LINES = (() => {
  let seed = 7
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  const lines: { d: string; w: number }[] = []
  for (let y = 18; y < GRAIN_TILE - 18; y += 10 + rnd() * 26) {
    const pts = 12
    const ys = Array.from({ length: pts }, (_, i) => (i === 0 ? y : y + (rnd() - 0.5) * 34))
    ys.push(ys[0]) // the streak meets itself at the tile edge
    let d = `M0 ${ys[0]}`
    for (let i = 1; i <= pts; i++) {
      const x0 = ((i - 1) / pts) * GRAIN_TILE
      const x1 = (i / pts) * GRAIN_TILE
      d += ` C${x0 + (x1 - x0) / 2} ${ys[i - 1]} ${x0 + (x1 - x0) / 2} ${ys[i]} ${x1} ${ys[i]}`
    }
    lines.push({ d, w: 1.2 + rnd() * 2.4 })
  }
  return lines
})()

type Handle = 'tl' | 'tm' | 'tr' | 'rm' | 'br' | 'bm' | 'bl' | 'lm'

type Drag =
  | { kind: 'pan'; sx: number; sy: number; px: number; py: number; moved: boolean; tap: boolean }
  | { kind: 'move'; start: Pt; orig: Map<string, Pt>; bbox: BBox; moved: boolean }
  /** `away` is set in the pen's point editor: the box picks points, and a press that never drags is a click away. */
  /** `toggles` (touch): a box over nothing but selected shapes takes them out of the selection. */
  | { kind: 'marquee'; start: Pt; cur: Pt; additive: boolean; toggles?: boolean; away?: Press }
  /** `anchor`, `ref`, `start`, `bbox` and the shapes in `orig` are in the frame of the box, turned by `angle` (editor/boxFrame). */
  | { kind: 'scale'; handle: Handle; anchor: Pt; ref: Pt; start: Pt; orig: Map<string, Shape>; bbox: BBox; angle: number; moved: boolean }
  /**
   * The round handle turns the shapes about `pivot` (their anchor), the square one only their box, about its centre.
   * `base` is the angle it started from (0 for several shapes, which turn by an amount) and `value` where it is now.
   * The document is only written on release: until then the canvas previews the turn, which stays smooth however
   * much there is to recompute (text on a curve, modifiers).
   */
  | { kind: 'turn'; what: 'shape' | 'box'; start: Pt; last: Pt; pivot: Pt; origin: Pt; orig: Map<string, Shape>; angle: number; base: number; value: number; moved: boolean }
  | { kind: 'pinch'; dist: number; zoom: number; anchor: Pt }
  /** Mouse Nav 'pan' preset: middle-button drag zooms about its anchor point, like a pinch. */
  | { kind: 'zoom'; sy: number; zoom: number; anchor: Pt }

/** What a press on the canvas needs from its pointer event. */
type Press = Pick<React.PointerEvent, 'clientX' | 'clientY' | 'shiftKey' | 'metaKey' | 'altKey' | 'pointerType'>

/** Screen px a box must span to count as a drag rather than a click. */
const MARQUEE_PX = 3

/** Touch: a finger held still this long arms the marquee, so its next drag selects instead of panning or moving. */
const HOLD_MS = 1000
/** How far (screen px) a finger may drift and still count as held; an armed one starts the marquee past this. */
const HOLD_SLOP = 8

interface Guide {
  axis: 'x' | 'y'
  at: number
  /** A grid line (dashed) rather than an object alignment guide. */
  grid?: boolean
  /** World extent along the line; an object guide spans the moved thing and its target, as in Studio. */
  from?: number
  to?: number
}

/** Screen size of one pocket tick tile (Studio shows sparse short diagonal ticks). */
const TICK_PX = 24
/** How far the turn handles stick out past the resize handles, and further on touch, clear of the larger targets. */
const STEM_PX = 24
const STEM_TOUCH = 34
const HANDLE_MOUSE = 18
const HANDLE_TOUCH = 28
/** Gap (screen px) between an open group and the dashed box around it: clear of the selection brackets. */
const GROUP_BOX_PAD = 16
const DOUBLE_CLICK_MS = 350
/** Extra world-space margin (screen px) when deciding whether a shape needs its band. */
const CULL_PX = 40

/** The resize cursor nearest to the way a handle pulls once its box is turned. */
function resizeCursor(h: Handle, angle: number): string {
  const from = { lm: 0, rm: 0, tl: 45, br: 45, tm: 90, bm: 90, tr: 135, bl: 135 }[h]
  return ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][Math.round((from + angle) / 45) % 4]
}

/** How many separate objects a selection reads as. In Design a group counts once, as in Studio, unless it is open. */
function selectionUnitCount(shapes: Shape[], design: boolean, enteredGroup: string | null): number {
  return new Set(shapes.map((s) => (design ? unitKey(s, enteredGroup) : s.id))).size
}

function unionBBox(shapes: Shape[]): BBox {
  const b = emptyBBox()
  for (const s of shapes) {
    const sb = wbbox(s)
    b.minX = Math.min(b.minX, sb.minX)
    b.minY = Math.min(b.minY, sb.minY)
    b.maxX = Math.max(b.maxX, sb.maxX)
    b.maxY = Math.max(b.maxY, sb.maxY)
  }
  return b
}

const ANCHOR_POINTS: OriginPoint[] = ['tl', 'tc', 'tr', 'ml', 'mc', 'mr', 'bl', 'bc', 'br']
/** A click this close (screen px) to a bounds point snaps the origin to that point; anywhere else it is a free point. */
const ANCHOR_SNAP_PX = 10
/** Studio's anchor squares: 8.5px with 1.25px corners; the picker's points sit 0.875px outside the bounds; hover rings are 15px. */
const ANCHOR_SIZE = 8.5
const ANCHOR_RX = 1.25
const ANCHOR_PICK_OUT = 0.875
const ANCHOR_RING_R = 15

/** The origin for a click at world point p: the nearest bounds point within the snap distance, else a free point. */
function originAt(p: Pt, b: BBox, zoom: number): OriginRef {
  const xs = { l: b.minX, c: (b.minX + b.maxX) / 2, r: b.maxX }
  const ys = { t: b.minY, m: (b.minY + b.maxY) / 2, b: b.maxY }
  let best: OriginPoint | null = null
  let bestD = ANCHOR_SNAP_PX / zoom
  for (const k of ANCHOR_POINTS) {
    const d = Math.hypot(p.x - xs[k[1] as 'l' | 'c' | 'r'], p.y - ys[k[0] as 't' | 'm' | 'b'])
    if (d <= bestD) {
      best = k
      bestD = d
    }
  }
  if (best) return best
  return { fx: (p.x - b.minX) / (b.maxX - b.minX || 1), fy: (p.y - b.minY) / (b.maxY - b.minY || 1) }
}

/** A box joint's stock anchor for a click at world point p: the nearest of its five, if close enough. */
function stockAnchorAt(outline: Shape, p: Pt, zoom: number): StockAnchor | null {
  let best: StockAnchor | null = null
  let bestD = (ANCHOR_SNAP_PX * 1.5) / zoom
  for (const a of STOCK_ANCHORS) {
    const q = stockAnchorWorld(outline, a)
    const d = Math.hypot(p.x - q.x, p.y - q.y)
    if (d <= bestD) {
      best = a
      bestD = d
    }
  }
  return best
}

/**
 * Shape Anchor mode (Studio's): the selection bounds show their nine points and the hint. A click on the
 * canvas picks the origin (snapping to a nearby point); Escape, the close button, or the pick leaves the mode.
 * Box joints offer their five stock anchors (`points`, screen space) instead of the bounds points.
 */
function AnchorPickOverlay({
  x0,
  y0,
  x1,
  y1,
  value,
  hasCustom,
  w,
  h,
  points,
  angle,
}: {
  x0: number
  y0: number
  x1: number
  y1: number
  value: OriginRef
  hasCustom: boolean
  w: number
  h: number
  points?: { key: string; x: number; y: number; active: boolean }[]
  /** Angle of the box, drawn turned about its middle. */
  angle: number
}) {
  const xs = { l: x0 - ANCHOR_PICK_OUT, c: (x0 + x1) / 2, r: x1 + ANCHOR_PICK_OUT }
  const ys = { t: y0 - ANCHOR_PICK_OUT, m: (y0 + y1) / 2, b: y1 + ANCHOR_PICK_OUT }
  const pts =
    points ??
    ANCHOR_POINTS.map((p) => ({ key: p, x: xs[p[1] as 'l' | 'c' | 'r'], y: ys[p[0] as 't' | 'm' | 'b'], active: p === value }))
  const turned = angle ? `rotate(${angle} ${(x0 + x1) / 2} ${(y0 + y1) / 2})` : undefined
  return (
    <g className="cv-anchor-pick">
      <rect x={x0} y={y0} width={x1 - x0} height={y1 - y0} className="cv-bbox" transform={turned} />
      <g transform={points ? undefined : turned}>
        {pts.map(({ key, x, y, active }) => (
          <g key={key} className="cv-anchor-point" data-anchor={key}>
            <circle cx={x} cy={y} r={ANCHOR_SNAP_PX} className="cv-anchor-point__hit" />
            <circle cx={x} cy={y} r={ANCHOR_RING_R} className="cv-anchor-point__ring" />
            <rect
              x={x - ANCHOR_SIZE / 2}
              y={y - ANCHOR_SIZE / 2}
              width={ANCHOR_SIZE}
              height={ANCHOR_SIZE}
              rx={ANCHOR_RX}
              className={'cv-anchor-point__dot' + (active ? ' is-active' : '')}
            />
          </g>
        ))}
      </g>
      <g className="cv-anchor-title" transform={`translate(${w / 2} 40)`}>
        <text textAnchor="middle" x={10}>
          Shape Anchor
        </text>
      </g>
      <g className="cv-anchor-hint">
        <text textAnchor="middle" x={w / 2} y={h - 62}>
          {hasCustom ? 'Tap to choose a reference anchor' : 'Add or tap to choose a reference anchor'}
        </text>
        {hasCustom && (
          <g
            className="cv-anchor-clear"
            transform={`translate(${w / 2 - 29} ${h - 28})`}
            onPointerDown={(e) => {
              e.stopPropagation()
              useStore.getState().clearCustomAnchor()
            }}
          >
            <rect x={-83} y={-17} width={166} height={34} rx={17} />
            <text textAnchor="middle" y={4}>
              Clear Custom Anchor
            </text>
          </g>
        )}
        <g
          className="cv-anchor-hint__close"
          transform={`translate(${hasCustom ? w / 2 + 92 : w / 2} ${h - 28})`}
          onPointerDown={(e) => {
            e.stopPropagation()
            useStore.getState().setAnchorPicking(false)
          }}
        >
          <circle r={14} />
          <path d="M-4 -4L4 4M4 -4L-4 4" />
        </g>
      </g>
    </g>
  )
}

export default function Canvas() {
  const svgRef = useRef<SVGSVGElement>(null)
  const doc = useStore((s) => s.doc)
  const mode = useStore((s) => s.mode)
  const enteredGroup = useStore((s) => s.enteredGroup)
  const tool = useStore((s) => s.tool)
  const view = useStore((s) => s.view)
  const selection = useStore((s) => s.selection)
  // Plan: the shape lit while its Manage Selection tile is held.
  const planHighlight = useStore((s) => s.planHighlight)
  const viewport = useStore((s) => s.viewport)
  const anchorPicking = useStore((s) => s.anchorPicking)
  const curvePicking = useStore((s) => s.curvePick !== null)

  const [drag, setDrag] = useState<Drag | null>(null)
  const dragRef = useRef<Drag | null>(null)
  const [hover, setHover] = useState<string | null>(null)
  const [guides, setGuides] = useState<Guide[]>([])
  /** Shape Anchor mode: where a free pick would land (snapped), or null over the nine stock points. */
  const [anchorHover, setAnchorHover] = useState<Pt | null>(null)
  const [spaceDown, setSpaceDown] = useState(false)
  /** Re-renders when lazily computed cut geometry arrives. */
  const [, bumpCut] = useReducer((n: number) => n + 1, 0)

  const touches = useRef(new Map<number, { x: number; y: number }>())
  /** Selection before the first finger went down, so a pinch can undo what that finger picked. */
  const selectionAtTouch = useRef<{ selection: string[]; enteredGroup: string | null } | null>(null)
  /** Plain click on a member of a multi-selection: released without a drag, it takes just that object out. */
  const toggleOnUp = useRef<string[] | null>(null)
  const lastPtrType = useRef(typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches ? 'touch' : 'mouse')
  /** The finger that may be holding for a marquee: where it went down, where it is, and whether the hold is complete. */
  const hold = useRef<{ x0: number; y0: number; x: number; y: number; armed: boolean; timer: number } | null>(null)
  const [sign, setSign] = useState<(MarqueeSignAt & { leaving: boolean }) | null>(null)
  const lastClick = useRef<{ t: number; x: number; y: number } | null>(null)
  const hoverRaf = useRef(0)
  const hoverPt = useRef<Pt | null>(null)

  useEffect(() => {
    if (anchorPicking) return
    setAnchorHover(null)
    setGuides((prev) => (prev.length ? [] : prev))
  }, [anchorPicking])
  // The pen tool's snap guides go with it.
  useEffect(() => {
    if (tool !== 'pen') setGuides((prev) => (prev.length ? [] : prev))
  }, [tool])

  const setDragBoth = (d: Drag | null) => {
    dragRef.current = d
    if (d?.kind !== 'turn') clearTurnLive()
    setDrag(d)
  }

  // References (locked shapes) exist only in Design: Plan and Review neither draw nor hit them.
  // Reference images are Design-only too, and always sit underneath the shapes (drawn first, hit last).
  const visible = useMemo(() => {
    const shown = doc.shapes.filter((s) => !s.hidden && (mode === 'design' || (!s.locked && s.kind !== 'image')))
    return shown.some((s) => s.kind === 'image') ? [...shown.filter((s) => s.kind === 'image'), ...shown.filter((s) => s.kind !== 'image')] : shown
  }, [doc.shapes, mode])
  const selSet = useMemo(() => new Set(selection), [selection])
  const selShapes = useMemo(() => visible.filter((s) => selSet.has(s.id)), [visible, selSet])
  // The selection box, in its own frame (upright there). A turn in progress is previewed on it.
  const turn = drag?.kind === 'turn' ? drag : null
  const heldAngle = turn?.what === 'box' ? normAngle(turn.value) : undefined
  const restFrame = useMemo(() => selectionFrame(selShapes, heldAngle), [selShapes, heldAngle])
  const selFrame = turn?.what === 'shape' && restFrame ? turnFrame(restFrame, turn.pivot, turn.value - turn.base) : restFrame
  const selBBox = selFrame?.b ?? null
  const boxAngle = selFrame?.angle ?? 0

  // ---------- viewport size ----------
  useEffect(() => {
    const el = svgRef.current!
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect()
      useStore.getState().setViewport(r.width, r.height)
    })
    ro.observe(el)
    const r = el.getBoundingClientRect()
    useStore.getState().setViewport(r.width, r.height)
    useStore.getState().zoomToFit()
    return () => ro.disconnect()
  }, [])

  // ---------- lazy cut geometry ----------
  useEffect(() => subscribeCut(bumpCut), [])

  // Latest callbacks for window-level listeners that are registered once.
  const latest = useRef({ endDrag: () => {} })

  // ---------- keyboard: space-to-pan, window blur ----------
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return
      const t = e.target as HTMLElement | null
      if (t?.closest?.('input, textarea, select, [contenteditable]')) return
      if (e.code === 'Space' && !t?.closest?.('button, a, [role="button"]')) {
        setSpaceDown(true)
        e.preventDefault()
      }
    }
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpaceDown(false)
    }
    const blur = () => {
      setSpaceDown(false)
      latest.current.endDrag()
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', blur)
      cancelAnimationFrame(hoverRaf.current)
    }
  }, [])

  // ---------- coordinate helpers ----------
  const toWorld = (cx: number, cy: number): Pt => {
    const r = svgRef.current!.getBoundingClientRect()
    const v = useStore.getState().view
    return { x: (cx - r.left - v.panX) / v.zoom, y: (cy - r.top - v.panY) / v.zoom }
  }
  const sx = (x: number) => x * view.zoom + view.panX
  const sy = (y: number) => y * view.zoom + view.panY

  /** Pen anchors snap to target lines and the grid; the node editor leaves the edited path out of the targets. */
  const snapPen = (raw: Pt, e: { ctrlKey: boolean; altKey: boolean }, own: PenContour[], exclude?: string): Pt => {
    const st = useStore.getState()
    const snap = snapSetup(st, e, (q) => q.id !== exclude)
    // The path's own resting points count like any other shape's.
    const targets = snap?.smart && own.length ? [...snap.targets, penTarget(own)] : snap?.targets
    const hit = snap?.smart ? snapPoint(raw, targets!, snap.on, snap.tol, { grid: snap.grid }) : snapFreePoint(raw, st, e)
    setGuides((prev) => (hit.guides.length || prev.length ? hit.guides : prev))
    return hit.pt
  }
  const pen = usePen({ toWorld, snap: snapPen, clearGuides: () => setGuides((prev) => (prev.length ? [] : prev)) })
  // Double-click on a pen path opens its node editor (shared with the panel's Edit Points button).
  const enterPenEdit = openPenEdit

  const hitTest = (p: Pt, skip?: (s: Shape) => boolean): Shape | null => {
    // Members of the open group come first, even under something else.
    const open = skip ? null : useStore.getState().enteredGroup
    return (open && hitAmong(p, (s) => s.groupId !== open)) || hitAmong(p, skip)
  }
  const hitAmong = (p: Pt, skip?: (s: Shape) => boolean): Shape | null => {
    if (mode === 'review') return null // review shapes are display-only
    const tol = 6 / useStore.getState().view.zoom
    for (let i = visible.length - 1; i >= 0; i--) {
      const s = visible[i]
      if (skip?.(s)) continue
      const b = wbbox(s)
      if (p.x < b.minX - tol || p.x > b.maxX + tol || p.y < b.minY - tol || p.y > b.maxY + tol) continue
      const w = world(s)
      const closed = w.some((c) => c.closed)
      // A reference has no fill: it is picked only by its edge.
      if (closed && mode === 'design' && !s.locked && pointInContours(p, w)) return s
      if (distToContours(p, w) <= tol) return s
      if (mode === 'plan' && closed && pointInContours(p, w)) return s
    }
    return null
  }
  // Pointer handlers and the rAF hover callback always see the latest hit test.
  const hitRef = useRef(hitTest)
  hitRef.current = hitTest

  /** One hover hit-test per animation frame; setHover bails out when unchanged. */
  const scheduleHover = (p: Pt) => {
    hoverPt.current = p
    if (hoverRaf.current) return
    hoverRaf.current = requestAnimationFrame(() => {
      hoverRaf.current = 0
      const q = hoverPt.current
      if (!q) return
      const h = hitRef.current(q)
      setHover(h ? h.id : null)
    })
  }

  // ---------- wheel: pan / zoom ----------
  useEffect(() => {
    const el = svgRef.current!
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      const st = useStore.getState()
      const ctrl = e.ctrlKey || e.metaKey
      // Mouse Nav preset: 'pan' has the wheel pan instead; ctrl/cmd stays zoom either way (trackpad pinch).
      if (ctrl || (isMouseWheelDelta(e) && getPrefs().mouseNav === 'zoom')) {
        st.zoomBy(wheelZoomFactor(e.deltaY, e.deltaMode, ctrl), e.clientX - r.left, e.clientY - r.top)
      } else {
        st.setView({ panX: st.view.panX - e.deltaX, panY: st.view.panY - e.deltaY })
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  /**
   * What a drag snaps to, as in Studio: the lines of the targets on screen while Smart Alignment is on, and the grid
   * while Snap to grid is on. Ctrl (as in Studio) or Alt holds snapping off. Null when nothing snaps.
   */
  const snapSetup = (st: ReturnType<typeof useStore.getState>, e: { ctrlKey: boolean; altKey: boolean }, keep: (s: Shape) => boolean = () => true) => {
    if (e.ctrlKey || e.altKey) return null
    const smart = st.doc.settings.smartAlignment
    const onGrid = gridSnaps(st.doc)
    if (!smart && !onGrid) return null
    const z = st.view.zoom
    const minX = -st.view.panX / z
    const minY = -st.view.panY / z
    const maxX = minX + st.viewport.w / z
    const maxY = minY + st.viewport.h / z
    const targets = smart
      ? visible.filter((s) => {
          if (!keep(s)) return false
          const b = wbbox(s)
          return b.maxX >= minX && b.minX <= maxX && b.maxY >= minY && b.minY <= maxY
        })
      : []
    const on = snapKindsOn(st.doc.settings)
    const { xs, ys } = smart ? alignLines(targets, on) : { xs: [], ys: [] }
    return { xs, ys, targets, on, smart, tol: OBJECT_SNAP_PX / z, grid: onGrid ? { size: gridSizeMm(st.doc), tol: GRID_SNAP_PX / z } : null }
  }

  /** A free point (pen tool, anchor pick) snapped to what `snapSetup` allows. */
  const snapFreePoint = (p: Pt, st: ReturnType<typeof useStore.getState>, e: { ctrlKey: boolean; altKey: boolean }): { pt: Pt; guides: Guide[] } => {
    const snap = snapSetup(st, e)
    if (!snap) return { pt: p, guides: [] }
    if (snap.smart) return snapPoint(p, snap.targets, snap.on, snap.tol, { grid: snap.grid })
    const hx = snapAxis([p.x], 0, [], snap.tol, snap.grid)
    const hy = snapAxis([p.y], 0, [], snap.tol, snap.grid)
    const pt = { x: p.x + (hx?.shift ?? 0), y: p.y + (hy?.shift ?? 0) }
    return { pt, guides: [...(hx ? [guideFor('x', hx, pt.y, pt.y)] : []), ...(hy ? [guideFor('y', hy, pt.x, pt.x)] : [])] }
  }

  /**
   * Whether a click on empty canvas at this screen point clears the selection. With several objects selected,
   * the gray box around them is the selection's edge: only a click outside it clears.
   */
  const clearsSelectionAt = (clientX: number, clientY: number) => {
    const st = useStore.getState()
    const sel = st.doc.shapes.filter((s) => st.selection.includes(s.id))
    if (st.mode !== 'design' || selectionUnitCount(sel, true, st.enteredGroup) < 2) return true
    const box = selectionFrame(sel)
    if (!box) return true
    const { b } = box
    const p = toFrame(toWorld(clientX, clientY), box.angle)
    return p.x < b.minX || p.x > b.maxX || p.y < b.minY || p.y > b.maxY
  }

  const leaveGroup = () => {
    if (useStore.getState().enteredGroup) useStore.setState({ enteredGroup: null })
  }

  // ---------- touch hold: marquee ----------
  const cancelHold = () => {
    if (!hold.current) return
    window.clearTimeout(hold.current.timer)
    hold.current = null
    setSign((s) => (s && !s.leaving ? { ...s, leaving: true } : s))
  }
  useEffect(() => () => window.clearTimeout(hold.current?.timer), [])

  const startHold = (x: number, y: number) => {
    cancelHold()
    const h = { x0: x, y0: y, x, y, armed: false, timer: 0 }
    h.timer = window.setTimeout(() => {
      const st = useStore.getState()
      if (hold.current !== h) return
      if (st.mode === 'review' || st.tool !== 'select') return cancelHold()
      h.armed = true
      // The marquee starts from where the finger rests now.
      h.x0 = h.x
      h.y0 = h.y
      setSign({ x: h.x, y: h.y, leaving: false })
    }, HOLD_MS)
    hold.current = h
  }

  /** A held finger moved. True when the hold has taken the move, so it neither pans nor moves shapes. */
  const holdMove = (x: number, y: number): boolean => {
    const h = hold.current
    if (!h) return false
    h.x = x
    h.y = y
    const still = Math.hypot(x - h.x0, y - h.y0) <= HOLD_SLOP
    if (!h.armed) {
      const d = dragRef.current
      if (!still || (d?.kind === 'move' && d.moved)) cancelHold()
      return false
    }
    if (still) return true
    cancelHold()
    // What the press itself picked is undone; like taps, the marquee adds to the selection or takes out of it.
    if (selectionAtTouch.current) useStore.setState(selectionAtTouch.current)
    toggleOnUp.current = null
    lastClick.current = null
    setDragBoth({ kind: 'marquee', start: toWorld(h.x0, h.y0), cur: toWorld(x, y), additive: true, toggles: true })
    return true
  }

  // ---------- drag lifecycle ----------
  /** Commit whatever the current drag has done and clear it. Idempotent. */
  const endDrag = () => {
    cancelHold()
    const d = dragRef.current
    if (!d) return
    const st = useStore.getState()
    if (d.kind === 'marquee') {
      const b: BBox = {
        minX: Math.min(d.start.x, d.cur.x),
        minY: Math.min(d.start.y, d.cur.y),
        maxX: Math.max(d.start.x, d.cur.x),
        maxY: Math.max(d.start.y, d.cur.y),
      }
      const dragged = (b.maxX - b.minX) * st.view.zoom > MARQUEE_PX || (b.maxY - b.minY) * st.view.zoom > MARQUEE_PX
      if (d.away) {
        if (dragged) pen.selectBox(d.start, d.cur, d.additive)
      } else if (dragged) {
        let inside = visible
          .filter((s) => {
            if (s.locked) return false
            const sb = wbbox(s)
            return sb.minX >= b.minX && sb.maxX <= b.maxX && sb.minY >= b.minY && sb.maxY <= b.maxY
          })
          .map((s) => s.id)
        if (st.enteredGroup) {
          // Inside a group the marquee picks its members one by one.
          const own = new Set(st.doc.shapes.filter((s) => s.groupId === st.enteredGroup).map((s) => s.id))
          inside = inside.filter((id) => own.has(id))
        } else if (st.mode === 'design') {
          // A group is one object: the marquee takes it only when all of it is inside, and then whole.
          const ins = new Set(inside)
          const partial = new Set<string>()
          for (const s of visible) if (s.groupId && !s.locked && !ins.has(s.id)) partial.add(s.groupId)
          const whole = new Set(st.doc.shapes.filter((s) => ins.has(s.id) && s.groupId && !partial.has(s.groupId)).map((s) => s.groupId))
          inside = st.doc.shapes
            .filter((s) => (ins.has(s.id) && !s.groupId) || (s.groupId && whole.has(s.groupId) && !s.locked))
            .map((s) => s.id)
        }
        const picked = new Set(inside)
        if (d.toggles && inside.length && inside.every((id) => st.selection.includes(id))) st.select(st.selection.filter((id) => !picked.has(id)))
        else st.select(d.additive ? [...new Set([...st.selection, ...inside])] : inside)
      } else if (!d.additive && !st.selection.length) leaveGroup() // a click on empty canvas
    }
    // A one-finger tap on empty canvas clears the selection; a pan does not.
    if (d.kind === 'pan' && d.tap && !d.moved && clearsSelectionAt(d.sx, d.sy)) {
      st.select([])
      leaveGroup()
    }
    if (d.kind === 'turn' && d.moved && d.value !== d.base) {
      st.checkpoint()
      if (d.what === 'shape') st.patchShapes([...d.orig.keys()], (s) => turnShape(d.orig.get(s.id)!, d.pivot, d.value - d.base))
      else st.patchShapes([...d.orig.keys()], (s) => withBoxAngle(s, d.value))
      holdOrigin(d.origin)
    }
    if (d.kind === 'scale' && d.moved) st.patchShapes([...d.orig.keys()], normalizeParametric)
    setGuides((g) => (g.length ? [] : g))
    setDragBoth(null)
  }
  latest.current.endDrag = endDrag

  const startPinch = () => {
    cancelHold()
    const pts = [...touches.current.values()]
    const svg = svgRef.current
    if (pts.length < 2 || !svg) return
    // The first finger may already have selected or moved something. Undo that, so a pinch changes nothing but the view.
    const first = dragRef.current
    if (first?.kind === 'move' && first.moved) {
      const orig = first.orig
      useStore.getState().patchShapes([...orig.keys()], (s) => ({ ...s, x: orig.get(s.id)!.x, y: orig.get(s.id)!.y }))
    }
    if (first?.kind === 'scale' && first.moved) {
      const orig = first.orig
      useStore.getState().patchShapes([...orig.keys()], (s) => shapeFromFrame(orig.get(s.id)!, first.angle))
    }
    if (first?.kind === 'move' || first?.kind === 'scale' || first?.kind === 'turn') {
      setDragBoth(null)
      setGuides((g) => (g.length ? [] : g))
    } else {
      if (first?.kind === 'pan') setDragBoth({ ...first, tap: false })
      endDrag()
    }
    if (selectionAtTouch.current) useStore.setState(selectionAtTouch.current)
    selectionAtTouch.current = null
    const r = svg.getBoundingClientRect()
    const [a, b] = pts
    const mx = (a.x + b.x) / 2 - r.left
    const my = (a.y + b.y) / 2 - r.top
    const v = useStore.getState().view
    setDragBoth({
      kind: 'pinch',
      dist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
      zoom: v.zoom,
      anchor: { x: (mx - v.panX) / v.zoom, y: (my - v.panY) / v.zoom },
    })
  }

  const updatePinch = (d: Extract<Drag, { kind: 'pinch' }>) => {
    const pts = [...touches.current.values()]
    const svg = svgRef.current
    if (pts.length < 2 || !svg) return
    const r = svg.getBoundingClientRect()
    const [a, b] = pts
    const mx = (a.x + b.x) / 2 - r.left
    const my = (a.y + b.y) / 2 - r.top
    const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1
    const zoom = clampRange((d.zoom * dist) / d.dist, 0.05, 2000)
    useStore.getState().setView({ zoom, panX: mx - d.anchor.x * zoom, panY: my - d.anchor.y * zoom })
  }

  // ---------- pointer handlers ----------
  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    const st = useStore.getState()
    if (st.curvePick && e.button === 0 && !spaceDown) {
      // Picking the curve a modifier follows: the click chooses it and leaves the selection alone.
      const hit = hitTest(toWorld(e.clientX, e.clientY), (s) => s.kind === 'image' || st.selection.includes(s.id))
      if (hit) pickCurve(hit.id)
      return
    }
    if (st.popover && !st.curvePick) st.setPopover(null)
    if (st.anchorPicking) {
      // Shape Anchor mode: any click picks the origin for the selection (no pan, no selection change).
      const joint = boxJointForSelection(st.doc, st.selection)
      if (joint) {
        // Box joints anchor only on their stock: its corners and centre.
        const a = stockAnchorAt(joint, toWorld(e.clientX, e.clientY), view.zoom)
        if (a) setBoxJointAnchor(joint.id, a)
      } else if (selBBox && bboxValid(selBBox)) {
        const raw = toWorld(e.clientX, e.clientY)
        const stock = originAt(toFrame(raw, boxAngle), selBBox, view.zoom)
        // Over a stock point it wins; elsewhere the pick lands where the red dot was snapped.
        const w = typeof stock === 'string' ? raw : snapAnchorPick(raw, st, e).pt
        const ref = typeof stock === 'string' ? stock : originAt(toFrame(w, boxAngle), selBBox, view.zoom)
        st.setOriginPoint(ref)
        // A free pick also leaves a custom anchor marker on the canvas until it is cleared.
        if (typeof ref !== 'string') st.setCustomAnchor(w)
      }
      st.setAnchorPicking(false)
      setAnchorHover(null)
      setGuides([])
      return
    }
    lastPtrType.current = e.pointerType
    toggleOnUp.current = null
    if (e.button === 1) e.preventDefault() // stop browser autoscroll on middle click
    svgRef.current?.setPointerCapture?.(e.pointerId)
    if (e.pointerType === 'touch') {
      if (touches.current.size === 0) selectionAtTouch.current = { selection: st.selection, enteredGroup: st.enteredGroup }
      touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (touches.current.size >= 2) {
        startPinch()
        return
      }
    }
    const p = toWorld(e.clientX, e.clientY)
    const pan = (tap: boolean) =>
      setDragBoth({ kind: 'pan', sx: e.clientX, sy: e.clientY, px: st.view.panX, py: st.view.panY, moved: false, tap })

    if (e.button === 1 && getPrefs().mouseNav === 'pan') {
      // Mouse Nav 'pan' preset: middle-button drag zooms about where it started (the wheel pans instead).
      const r = svgRef.current!.getBoundingClientRect()
      const mx = e.clientX - r.left
      const my = e.clientY - r.top
      setDragBoth({
        kind: 'zoom',
        sy: e.clientY,
        zoom: st.view.zoom,
        anchor: { x: (mx - st.view.panX) / st.view.zoom, y: (my - st.view.panY) / st.view.zoom },
      })
      return
    }
    if (e.button === 1 || e.button === 2 || spaceDown || mode === 'review') {
      pan(false)
      return
    }

    if (tool === 'pen' && mode === 'design') {
      pen.draftDown(e)
      return
    }
    if (pen.editing) {
      if (pen.editDown(e)) return
      // A drag from anywhere off the path boxes points; only a click there leaves the node editor.
      // Touch has no box: its drag on empty canvas pans, as elsewhere.
      if (e.pointerType !== 'touch') {
        const { clientX, clientY, shiftKey, metaKey, altKey, pointerType } = e
        setDragBoth({ kind: 'marquee', start: p, cur: p, additive: shiftKey, away: { clientX, clientY, shiftKey, metaKey, altKey, pointerType } })
        return
      }
      st.setPenEdit(null)
    }

    pressSelect(e)
    if (e.pointerType === 'touch') {
      // Not after a double tap that opened a group or a path.
      const now = useStore.getState()
      if (!now.penEditId && (!now.enteredGroup || now.enteredGroup === st.enteredGroup)) startHold(e.clientX, e.clientY)
    }
  }

  /** A press that selects: picks what is under it and starts the move, pan or marquee drag. */
  const pressSelect = (e: Press) => {
    let st = useStore.getState()
    const p = toWorld(e.clientX, e.clientY)
    const pan = (tap: boolean) =>
      setDragBoth({ kind: 'pan', sx: e.clientX, sy: e.clientY, px: st.view.panX, py: st.view.panY, moved: false, tap })
    const hit = hitTest(p)
    // A press on anything outside the open group leaves it and selects afresh.
    if (hit && st.enteredGroup && hit.groupId !== st.enteredGroup) {
      leaveGroup()
      st.select([])
      st = useStore.getState()
    }
    // Double-click opens a group, with the member under the pointer selected; on a pen path (loose, or in
    // the open group) it opens the node editor. Box joints and 3D carves stay whole.
    const opens = !!hit?.groupId && hit.groupId !== st.enteredGroup && !hit.locked && !isFeatureGroup(st.doc, hit.groupId)
    if (hit && mode === 'design' && (opens || isPenShape(hit)) && !e.shiftKey && !e.metaKey && !e.altKey) {
      const now = performance.now()
      const prev = lastClick.current
      lastClick.current = { t: now, x: e.clientX, y: e.clientY }
      if (prev && now - prev.t < DOUBLE_CLICK_MS && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 8) {
        lastClick.current = null
        if (opens) st.enterGroup(hit.groupId!, [hit.id])
        else enterPenEdit(hit.id)
        return
      }
    }
    if (hit) {
      let sel = st.selection
      if (e.shiftKey || e.metaKey) {
        // In Design a group is one object: shift-click adds or removes all of its unlocked members.
        const unit =
          hit.groupId && hit.groupId !== st.enteredGroup && mode === 'design' && !e.altKey && !hit.locked
            ? st.doc.shapes.filter((s) => s.groupId === hit.groupId && !s.locked).map((s) => s.id)
            : [hit.id]
        sel = sel.includes(hit.id) ? sel.filter((i) => !unit.includes(i)) : [...new Set([...sel, ...unit])]
        st.select(sel)
      } else if (hit.groupId && e.altKey) {
        // Alt+click picks this one element out of its group (to edit its cut type, depth or bit).
        sel = [hit.id]
        st.select(sel)
      } else {
        // A plain click is enough to build up a selection (as in Studio). Once two or more objects are selected,
        // a click adds an unselected one, and a click on a selected one takes just that one out (on release, if
        // it did not drag). With a single object, a click on another replaces the selection.
        const design = mode === 'design'
        const unit =
          hit.groupId && hit.groupId !== st.enteredGroup && design && !hit.locked
            ? st.doc.shapes.filter((s) => s.groupId === hit.groupId && !s.locked).map((s) => s.id)
            : [hit.id]
        // Touch has no shift key: taps always accumulate into the selection, and tapping a selected one removes it.
        const multi =
          e.pointerType === 'touch'
            ? sel.length > 0
            : selectionUnitCount(st.doc.shapes.filter((s) => sel.includes(s.id)), design, st.enteredGroup) > 1
        if (sel.includes(hit.id) && multi) {
          toggleOnUp.current = unit
        } else if (multi) {
          sel = [...new Set([...sel, ...unit])]
          st.select(sel)
        } else if (!sel.includes(hit.id)) {
          if (hit.groupId && hit.groupId !== st.enteredGroup && design && !hit.locked) {
            // A plain click on a grouped element selects the whole group, so it drags as one.
            st.selectGroup(hit.groupId)
            sel = useStore.getState().selection
          } else {
            sel = [hit.id]
            st.select(sel)
          }
        }
      }
      if (mode === 'design' && sel.includes(hit.id)) {
        // References can be selected but never moved, and a selection with one in it stays put (as in Studio).
        const moving = st.doc.shapes.filter((s) => sel.includes(s.id))
        if (moving.length && !moving.some((s) => s.locked)) {
          const orig = new Map<string, Pt>()
          for (const s of moving) orig.set(s.id, { x: s.x, y: s.y })
          setDragBoth({ kind: 'move', start: p, orig, bbox: unionBBox(moving), moved: false })
        }
      }
      return
    }

    if (e.pointerType === 'touch') {
      // Touch on empty canvas pans; a tap without movement clears the selection.
      pan(true)
      return
    }
    if (!e.shiftKey && clearsSelectionAt(e.clientX, e.clientY)) st.select([])
    setDragBoth({ kind: 'marquee', start: p, cur: p, additive: e.shiftKey })
  }

  /** A press on one of the selection's handles: takes the pointer. False when it was a second finger, which pinches. */
  const grabHandle = (e: React.PointerEvent): boolean => {
    e.stopPropagation() // the svg handlers do not also run for the handle
    lastPtrType.current = e.pointerType
    svgRef.current?.setPointerCapture?.(e.pointerId)
    if (e.pointerType === 'touch') {
      const { selection, enteredGroup } = useStore.getState()
      if (touches.current.size === 0) selectionAtTouch.current = { selection, enteredGroup }
      touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (touches.current.size >= 2) {
        startPinch()
        return false
      }
    }
    return true
  }

  /** What the angle readout shows for the selection: a lone shape's rotation (or its joint's), nothing for several. */
  const turnedShape = selShapes.length === 1 ? selShapes[0] : groupOutlineFor(doc, selection)

  const startTurn = (e: React.PointerEvent, what: 'shape' | 'box') => {
    if (!grabHandle(e) || e.button !== 0 || !selFrame) return
    const st = useStore.getState()
    const { b, angle } = selFrame
    const orig = new Map(selShapes.filter((s) => !s.locked).map((s) => [s.id, s]))
    if (!orig.size) return
    const origin = originWorld(selShapes, activeOrigin(st.doc, st.selection) ?? 'mc', selFrame)
    const pivot = what === 'shape' ? origin : fromFrame({ x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 }, angle)
    const base = what === 'box' ? angle : (turnedShape?.rotation ?? 0)
    const start = toWorld(e.clientX, e.clientY)
    setDragBoth({ kind: 'turn', what, start, last: start, pivot, origin, orig, angle, base, value: base, moved: false })
  }

  /** Turn to where the pointer is; `snap` (Ctrl / Cmd) goes in 5° steps. */
  const turnTo = (d: Extract<Drag, { kind: 'turn' }>, p: Pt, snap: boolean) => {
    const st = useStore.getState()
    if (!d.moved && Math.hypot(p.x - d.start.x, p.y - d.start.y) * st.view.zoom < 3) return
    const at = (q: Pt) => (Math.atan2(q.y - d.pivot.y, q.x - d.pivot.x) * 180) / Math.PI
    // The short way round, so an amount reads -10° rather than 350°.
    const swing = normAngle(at(p) - at(d.start) + 180) - 180
    const value = roundAngle(d.base + swing, snap)
    if (d.moved && value === d.value) return
    if (d.what === 'box') {
      const box = selectionFrame(selShapes, normAngle(value))
      if (box) setTurnLive({ w: box.b.maxX - box.b.minX, h: box.b.maxY - box.b.minY })
    } else if (turnedShape) setTurnLive({ rotation: normAngle(value) })
    setDragBoth({ ...d, last: p, value, moved: true })
  }

  // Ctrl / Cmd pressed or let go while the pointer rests takes effect at once.
  const turnRef = useRef(turnTo)
  turnRef.current = turnTo
  const isTurning = drag?.kind === 'turn'
  useEffect(() => {
    if (!isTurning) return
    const key = (e: KeyboardEvent) => {
      const d = dragRef.current
      if ((e.key === 'Control' || e.key === 'Meta') && !e.repeat && d?.kind === 'turn' && d.moved) turnRef.current(d, d.last, e.ctrlKey || e.metaKey)
    }
    window.addEventListener('keydown', key)
    window.addEventListener('keyup', key)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('keyup', key)
    }
  }, [isTurning])

  const startScale = (e: React.PointerEvent, h: Handle) => {
    if (!grabHandle(e) || !selBBox) return
    const st = useStore.getState()
    const b = selBBox
    const pos = (hh: Handle): Pt => ({
      x: hh.includes('l') ? b.minX : hh.includes('r') ? b.maxX : (b.minX + b.maxX) / 2,
      y: hh.startsWith('t') ? b.minY : hh.startsWith('b') ? b.maxY : (b.minY + b.maxY) / 2,
    })
    // Scaling is always about the anchor (the centre unless another point was picked, or a template's own
    // anchor such as the keyhole's neck centre), as in Studio.
    const origin = activeOrigin(st.doc, st.selection) ?? 'mc'
    const own = ownAnchorPoint(selShapes, origin)
    const anchor = own ? toFrame(own, boxAngle) : anchorPoint(b, origin)
    // No checkpoint here: the undo step is taken on the first real movement.
    const orig = new Map<string, Shape>()
    // Shapes rotated against the box are baked, so scaling runs along its axes.
    // Box joints are never baked: the scale goes into their params.
    const joints = boxJointPartsOf(st.doc, selShapes.map((s) => s.id))
    for (const s of selShapes) {
      if (s.locked) continue
      const keep = joints.outlines.has(s.id) || joints.guides.has(s.id)
      const f = shapeToFrame(s, boxAngle)
      orig.set(s.id, f.rotation % 360 !== 0 && !keep ? bake(f) : f)
    }
    if (!orig.size) return
    setDragBoth({ kind: 'scale', handle: h, anchor, ref: pos(h), start: toFrame(toWorld(e.clientX, e.clientY), boxAngle), orig, bbox: b, angle: boxAngle, moved: false })
  }

  /** A free anchor pick snaps like Studio's custom anchor: to every visible shape (the selection too) and the grid. */
  const snapAnchorPick = (raw: Pt, st: ReturnType<typeof useStore.getState>, e: { ctrlKey: boolean; altKey: boolean }) => snapFreePoint(raw, st, e)

  /** Snap the free-anchor preview to the enabled targets; hidden over the nine stock points and for box joints. */
  const updateAnchorHover = (raw: Pt, st: ReturnType<typeof useStore.getState>, e: { ctrlKey: boolean; altKey: boolean }) => {
    const joint = boxJointForSelection(st.doc, st.selection)
    if (joint || !selBBox || !bboxValid(selBBox) || typeof originAt(toFrame(raw, boxAngle), selBBox, st.view.zoom) === 'string') {
      setAnchorHover(null)
      setGuides((prev) => (prev.length ? [] : prev))
      return
    }
    const hit = snapAnchorPick(raw, st, e)
    setAnchorHover(hit.pt)
    setGuides(hit.guides)
  }

  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.pointerType === 'touch' && touches.current.has(e.pointerId)) touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const d = dragRef.current
    if (d?.kind === 'pinch') {
      updatePinch(d)
      return
    }
    if (e.pointerType === 'touch' && holdMove(e.clientX, e.clientY)) return
    const p = toWorld(e.clientX, e.clientY)
    const st = useStore.getState()
    if (st.anchorPicking) {
      updateAnchorHover(p, st, e)
      return
    }
    if (tool === 'pen' && mode === 'design') {
      pen.draftMove(e)
      return
    }
    if (pen.editing && pen.editMove(e)) return
    if (!d) {
      if (tool === 'select' && mode !== 'review' && e.pointerType !== 'touch') scheduleHover(p)
      return
    }
    switch (d.kind) {
      case 'pan': {
        const dx = e.clientX - d.sx
        const dy = e.clientY - d.sy
        st.setView({ panX: d.px + dx, panY: d.py + dy })
        if (!d.moved && Math.hypot(dx, dy) > 4) setDragBoth({ ...d, moved: true })
        break
      }
      case 'zoom': {
        // Drag up to zoom in, down to zoom out, about the drag's anchor point (as with a pinch).
        const zoom = clampRange(d.zoom * Math.exp(-(e.clientY - d.sy) * 0.01), 0.05, 2000)
        const r = svgRef.current!.getBoundingClientRect()
        const mx = e.clientX - r.left
        const my = e.clientY - r.top
        st.setView({ zoom, panX: mx - d.anchor.x * zoom, panY: my - d.anchor.y * zoom })
        break
      }
      case 'marquee':
        setDragBoth({ ...d, cur: p })
        break
      case 'move': {
        let dx = p.x - d.start.x
        let dy = p.y - d.start.y
        if (!d.moved && Math.hypot(dx, dy) * st.view.zoom < 3) return
        if (!d.moved) st.checkpoint()
        // Shift locks the move to an axis or a diagonal, as in Studio; snapping still runs on both axes afterwards.
        if (e.shiftKey) ({ x: dx, y: dy } = orthoDelta(dx, dy))
        const g: Guide[] = []
        const snap = snapSetup(st, e, (s) => !d.orig.has(s.id))
        if (snap) {
          // Studio lines up the selection's left, right and centre (and the anchor) with every target line.
          const b = d.bbox
          const moving = st.doc.shapes.filter((q) => d.orig.has(q.id)).map((q) => ({ ...q, ...d.orig.get(q.id)! }))
          const origin = activeOrigin(st.doc, st.selection) ?? 'mc'
          const box = selectionFrame(moving)
          const ap = box ? originWorld(moving, origin, box) : { x: b.minX, y: b.minY }
          const hx = snapAxis([b.minX, b.maxX, (b.minX + b.maxX) / 2, ap.x], dx, snap.xs, snap.tol, snap.grid)
          const hy = snapAxis([b.minY, b.maxY, (b.minY + b.maxY) / 2, ap.y], dy, snap.ys, snap.tol, snap.grid)
          if (hx) dx += hx.shift
          if (hy) dy += hy.shift
          if (hx) g.push(guideFor('x', hx, b.minY + dy, b.maxY + dy))
          if (hy) g.push(guideFor('y', hy, b.minX + dx, b.maxX + dx))
        }
        setGuides((prev) => (g.length || prev.length ? g : prev))
        st.patchShapes([...d.orig.keys()], (s) => {
          const o = d.orig.get(s.id)!
          return { ...s, x: o.x + dx, y: o.y + dy }
        })
        if (!d.moved) setDragBoth({ ...d, moved: true })
        break
      }
      case 'turn':
        turnTo(d, p, e.ctrlKey || e.metaKey)
        break
      case 'scale': {
        const { anchor, ref, handle, start, angle } = d
        const q = toFrame(p, angle)
        const delta = { x: q.x - start.x, y: q.y - start.y }
        // Studio snaps only the edge being dragged by a side handle; corners, a rotated shape and a turned box never snap.
        const g: Guide[] = []
        const side = handle === 'tm' || handle === 'bm' || handle === 'lm' || handle === 'rm'
        const one = d.orig.size === 1 ? [...d.orig.values()][0] : null
        const snap = side && !angle && !(one && one.rotation % 360 !== 0) ? snapSetup(st, e, (s) => !d.orig.has(s.id)) : null
        if (snap) {
          const b = d.bbox
          if (handle === 'lm' || handle === 'rm') {
            const hx = snapAxis([ref.x], delta.x, snap.xs, snap.tol, snap.grid)
            if (hx) {
              delta.x += hx.shift
              g.push(guideFor('x', hx, b.minY, b.maxY))
            }
          } else {
            const hy = snapAxis([ref.y], delta.y, snap.ys, snap.tol, snap.grid)
            if (hy) {
              delta.y += hy.shift
              g.push(guideFor('y', hy, b.minX, b.maxX))
            }
          }
        }
        setGuides((prev) => (g.length || prev.length ? g : prev))
        // Edge handles scale one axis about the anchor; an axis through the anchor keeps factor 1.
        let fx = handle === 'tm' || handle === 'bm' ? 1 : edgeFactor(delta.x, anchor.x, ref.x)
        let fy = handle === 'lm' || handle === 'rm' ? 1 : edgeFactor(delta.y, anchor.y, ref.y)
        const corner = handle.length === 2 && !handle.includes('m')
        if (corner && !e.shiftKey) {
          // Corners scale proportionally (Shift for free scaling).
          fx = fy = cornerFactor(delta, anchor, ref)
        }
        // The first real movement creates the undo step.
        if (!d.moved) st.checkpoint()
        // Box joints are rebuilt from scaled params (never stretched) and their guides re-laid out.
        const joints = boxJointPartsOf(st.doc, d.orig.keys())
        st.patchShapes([...d.orig.keys()], (s) => {
          const o = d.orig.get(s.id)!
          if (joints.outlines.has(s.id)) return shapeFromFrame(scaleBoxJoint(o, fx, fy, anchor, st.doc.units), angle)
          if (joints.guides.has(s.id)) return s
          // Parametric shapes are rebuilt each move (as on release) so corner radii stay round while resizing.
          return shapeFromFrame(
            normalizeParametric({
              ...o,
              x: anchor.x + (o.x - anchor.x) * fx,
              y: anchor.y + (o.y - anchor.y) * fy,
              sx: o.sx * fx,
              sy: o.sy * fy,
              ...(o.modifiers && { modifiers: scaleModifiers(o.modifiers, fx, fy) }),
            }),
            angle,
          )
        })
        for (const id of joints.outlines) syncBoxJointGuides(id)
        if (!d.moved) setDragBoth({ ...d, moved: true })
        break
      }
    }
  }

  const onPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    touches.current.delete(e.pointerId)
    pen.draftUp()
    pen.editUp()
    const box = dragRef.current
    if (box?.kind === 'marquee' && box.away && Math.max(Math.abs(box.cur.x - box.start.x), Math.abs(box.cur.y - box.start.y)) * view.zoom <= MARQUEE_PX) {
      // It never dragged: a click away. Leave the editor and let the click act as usual.
      setDragBoth(null)
      useStore.getState().setPenEdit(null)
      pressSelect(box.away)
    }
    const tog = toggleOnUp.current
    toggleOnUp.current = null
    const d = dragRef.current
    const dragged = !!d && (d.kind === 'move' || d.kind === 'scale') && d.moved
    endDrag()
    if (tog && !dragged) {
      const st = useStore.getState()
      st.select(st.selection.filter((id) => !tog.includes(id)))
    }
  }

  const onLostCapture = (e: React.PointerEvent<SVGSVGElement>) => {
    touches.current.delete(e.pointerId)
    pen.editUp()
    endDrag()
  }

  // ---------- rendering ----------
  const z = view.zoom
  // Position > Show grid: dashed lines every grid step, with the x / y axes through the origin.
  let gridEl: JSX.Element | null = null
  if (doc.settings.showPosition) {
    const step = gridSizeMm(doc)
    const px = step * z
    const ax = sx(0)
    const ay = sy(0)
    const lines: JSX.Element[] = []
    if (gridShown(doc) && px >= 8) {
      const i0 = Math.ceil(-view.panX / px)
      const i1 = Math.floor((viewport.w - view.panX) / px)
      const j0 = Math.ceil(-view.panY / px)
      const j1 = Math.floor((viewport.h - view.panY) / px)
      if (i1 - i0 + j1 - j0 < 600) {
        for (let i = i0; i <= i1; i++) if (i) lines.push(<line key={'v' + i} x1={sx(i * step)} x2={sx(i * step)} y1={0} y2={viewport.h} />)
        for (let j = j0; j <= j1; j++) if (j) lines.push(<line key={'h' + j} x1={0} x2={viewport.w} y1={sy(j * step)} y2={sy(j * step)} />)
      }
    }
    gridEl = (
      <g className="cv-grid" pointerEvents="none">
        {lines}
        <line className="cv-grid__axis" x1={ax} x2={ax} y1={0} y2={viewport.h} />
        <line className="cv-grid__axis" x1={0} x2={viewport.w} y1={ay} y2={ay} />
      </g>
    )
  }
  const worldTransform = `matrix(${z} 0 0 ${z} ${view.panX} ${view.panY})`
  const onScreen = visibleWorldRect(view, viewport.w, viewport.h)
  const handleSize = lastPtrType.current === 'touch' ? HANDLE_TOUCH : HANDLE_MOUSE
  const cutAll = doc.settings.cutPathDisplay

  /** Whether a shape is close enough to the viewport to need its band computed. */
  const inView = (s: Shape) => {
    const b = wbbox(s)
    const pad = CULL_PX / z + s.cut.bitDia + Math.abs(s.cut.offset)
    return b.maxX >= onScreen.minX - pad && b.minX <= onScreen.maxX + pad && b.maxY >= onScreen.minY - pad && b.minY <= onScreen.maxY + pad
  }

  let shapeEls: React.ReactNode[]
  // Hovering one member of a group highlights the whole group.
  const hoverSet = useMemo(() => {
    const h = hover ? visible.find((s) => s.id === hover) : undefined
    if (!h) return new Set<string>()
    // Plan elements carry their own cut type and depth, so only the hovered one lights up there.
    if (!h.groupId || h.groupId === enteredGroup || mode === 'plan' || h.locked) return new Set([h.id])
    return new Set(visible.filter((s) => s.groupId === h.groupId && !s.locked).map((s) => s.id))
  }, [hover, visible, mode, enteredGroup])
  // The open group: a dashed box around it, with everything outside it faded.
  const openFrame = useMemo(() => (enteredGroup ? selectionFrame(visible.filter((s) => s.groupId === enteredGroup)) : null), [enteredGroup, visible])
  if (mode === 'design') {
    const spin = turn?.what === 'shape' ? `rotate(${turn.value - turn.base} ${turn.pivot.x} ${turn.pivot.y})` : undefined
    // What follows a curve is laid out along it, from the top of a closed one whichever way that is turned
    // (geometry/alongCurve), so it only turns together with an open curve.
    const spins = (s: Shape) =>
      !!turn?.orig.has(s.id) &&
      !s.modifiers?.some((m) => {
        const c = m.off ? undefined : curveOf(m)
        return !!c?.id && (c.closed || !turn.orig.has(c.id))
      })
    shapeEls = visible.map((s) => (
      <g key={s.id} transform={spin && spins(s) ? spin : undefined} className={enteredGroup && s.groupId !== enteredGroup ? 'cv-outside-group' : undefined}>
        <DesignShape s={s} selected={selSet.has(s.id)} hovered={hoverSet.has(s.id) && !selSet.has(s.id)} />
      </g>
    ))
  } else if (mode === 'plan') {
    shapeEls = visible.map((s) => {
      const selected = selSet.has(s.id)
      const hovered = (hoverSet.has(s.id) && !selected) || planHighlight === s.id
      const isGuide = s.cut.type === 'guide'
      const showCut = !isGuide && (selected || hovered || cutAll)
      const geom = showCut && inView(s) ? requestCut(s) : undefined
      return <PlanShape key={s.id} s={s} selected={selected} hovered={hovered} showCut={showCut} geom={geom} />
    })
  } else {
    // Review: deeper cuts are drawn last so they sit on top of shallower ones.
    const items = visible
      .filter((s) => s.cut.type !== 'guide')
      .map((s) => ({ s, level: depthLevel(s.cut.depth), geom: inView(s) ? requestCut(s) : undefined }))
      .filter((x) => x.geom)
      .sort((a, b) => a.level - b.level)
    shapeEls = items.map(({ s, geom }) => <ReviewShape key={s.id} s={s} geom={geom} zoom={z} />)
  }

  // selection overlay (screen space)
  // Custom anchor: a free marker that stays on the canvas until cleared (design mode only).
  const activeOrig = activeOrigin(doc, selection) ?? 'mc'
  const customActive = typeof activeOrig !== 'string'
  // The free anchor is a fraction of the selection's bounds: the regular overlay draws it, and only while
  // something is selected. The picker draws it itself so it can show it as chosen.
  const hasSelBox = !!selBBox && bboxValid(selBBox)
  const customPt = anchorPicking && customActive && hasSelBox ? originWorld(selShapes, activeOrig, selFrame!) : null
  const customEl =
    mode === 'design' && customPt ? (
      <rect
        className={'cv-anchor-point__dot is-custom' + (customActive ? ' is-active' : '')}
        x={sx(customPt.x) - ANCHOR_SIZE / 2}
        y={sy(customPt.y) - ANCHOR_SIZE / 2}
        width={ANCHOR_SIZE}
        height={ANCHOR_SIZE}
        rx={ANCHOR_RX}
      />
    ) : null
  let overlay: React.ReactNode = null
  // The box on screen: drawn upright around its true middle, then turned about it.
  const boxW = selBBox ? (selBBox.maxX - selBBox.minX) * z : 0
  const boxH = selBBox ? (selBBox.maxY - selBBox.minY) * z : 0
  const mid = selBBox ? fromFrame({ x: (selBBox.minX + selBBox.maxX) / 2, y: (selBBox.minY + selBBox.maxY) / 2 }, boxAngle) : { x: 0, y: 0 }
  const cx = sx(mid.x)
  const cy = sy(mid.y)
  const x0 = cx - boxW / 2
  const x1 = cx + boxW / 2
  const y0 = cy - boxH / 2
  const y1 = cy + boxH / 2
  const turned = boxAngle ? `rotate(${boxAngle} ${cx} ${cy})` : undefined
  if (anchorPicking && mode === 'design' && selBBox && bboxValid(selBBox)) {
    const joint = boxJointForSelection(doc, selection)
    const jointPts = joint
      ? STOCK_ANCHORS.map((a) => {
          const q = stockAnchorWorld(joint, a)
          return { key: a, x: sx(q.x), y: sy(q.y), active: stockAnchorOf(joint) === a }
        })
      : undefined
    overlay = (
      <AnchorPickOverlay
        x0={x0}
        y0={y0}
        x1={x1}
        y1={y1}
        angle={boxAngle}
        value={activeOrigin(doc, selection) ?? 'mc'}
        hasCustom={!!doc.settings.customAnchor}
        w={viewport.w}
        h={viewport.h}
        points={jointPts}
      />
    )
  } else if (selBBox && bboxValid(selBBox) && tool === 'select' && !pen.editing) {
    // Studio's brackets sit 8px outside the bounds, with 10px arms.
    const pad = 8
    const L = 10
    const units = doc.units
    if (mode === 'design' && selShapes.some((s) => s.locked)) {
      // A selection with a reference in it: Studio's thin orange box, no handles, labels or anchor.
      overlay = (
        <g className="cv-overlay">
          <rect x={x0} y={y0} width={x1 - x0} height={y1 - y0} className="cv-bbox is-reference" transform={turned} />
        </g>
      )
    } else if (mode === 'design') {
      const hb = selBBox
      const hpos = (hh: Handle): Pt => ({
        x: hh.includes('l') ? hb.minX : hh.includes('r') ? hb.maxX : (hb.minX + hb.maxX) / 2,
        y: hh.startsWith('t') ? hb.minY : hh.startsWith('b') ? hb.maxY : (hb.minY + hb.maxY) / 2,
      })
      const handleOrigin = activeOrigin(doc, selection) ?? 'mc'
      const live = turn
      // Mid-turn the anchor stays put, unless it is a point of the box and only the box turns.
      const heldAnchor = live && (live.what === 'shape' || typeof handleOrigin !== 'string') ? live.origin : null
      const ownAnchor = heldAnchor ?? ownAnchorPoint(selShapes, handleOrigin)
      const handleAnchor = ownAnchor ? toFrame(ownAnchor, boxAngle) : anchorPoint(hb, handleOrigin)
      // Studio hides the handles a selected template cannot be dragged by (the keyhole keeps only the bottom one).
      const noHandles = disallowedHandles(selShapes)
      const H = (h: Handle, x: number, y: number, dx: number, dy: number) => {
        if (noHandles.has(h) || !handleUsable(h, hpos(h), handleAnchor)) return null
        const corner = !h.includes('m')
        const half = handleSize / 2
        return (
          <g key={h} className={'cv-handle cv-handle--' + h} style={boxAngle ? { cursor: resizeCursor(h, boxAngle) } : undefined} onPointerDown={(e) => startScale(e, h)}>
            <rect x={x - half} y={y - half} width={handleSize} height={handleSize} fill="transparent" />
            {corner ? (
              <path d={`M${x + dx * L} ${y}H${x}V${y + dy * L}`} />
            ) : h === 'tm' || h === 'bm' ? (
              <line x1={x - 6} x2={x + 6} y1={y} y2={y} />
            ) : (
              <line x1={x} x2={x} y1={y - 6} y2={y + 6} />
            )}
          </g>
        )
      }
      const wLabel = fmtLen(selBBox.maxX - selBBox.minX, units)
      const hLabel = fmtLen(selBBox.maxY - selBBox.minY, units)
      // Position labels: the anchor's coordinates, on the axis lines through it (Studio's X / Y pills).
      const posOn = labelsShown(doc)
      const anchorAt = fromFrame(handleAnchor, boxAngle)
      const xLabel = `X: ${fmtLen(anchorAt.x, units)}`
      const yLabel = `Y: ${fmtLen(anchorAt.y, units)}`
      const xW = textPillWidth(xLabel)
      const yW = textPillWidth(yLabel)
      const ax = sx(anchorAt.x)
      const ay = sy(anchorAt.y)
      const hOnLeft = cx < viewport.w / 2
      // The box's own left side is on the right of the screen once it is turned past a quarter.
      const rad = (boxAngle * Math.PI) / 180
      const hLeft = Math.cos(rad) < 0 ? !hOnLeft : hOnLeft
      // How far the turned box reaches on screen, for the labels that stay level.
      const reachX = (Math.abs(boxW * Math.cos(rad)) + Math.abs(boxH * Math.sin(rad))) / 2
      const reachY = (Math.abs(boxW * Math.sin(rad)) + Math.abs(boxH * Math.cos(rad))) / 2
      const left = cx - reachX
      const right = cx + reachX
      const top = cy - reachY
      /** Text on the turned box is flipped rather than left upside down. */
      const readable = (deg: number) => {
        const t = normAngle(deg + boxAngle)
        return t > 90 && t <= 270 ? deg + 180 : deg
      }
      const pill = (key: string, text: string, x: number, y: number, deg: number) => {
        const w = textPillWidth(text)
        return (
          <g key={key} className="cv-label" transform={`translate(${x} ${y}) rotate(${readable(deg)})`}>
            <rect x={-w / 2} y={-10} width={w} height={18} rx={3} />
            <text textAnchor="middle" y={4}>
              {text}
            </text>
          </g>
        )
      }
      // The turn handles: a dot out of the top turns the shape, a square out of the bottom only the box.
      const stem = lastPtrType.current === 'touch' ? STEM_TOUCH : STEM_PX
      const dotY = y0 - pad - stem
      const squareY = y1 + pad + stem
      const degrees = (v: number) => `${+v.toFixed(1)}°`
      const shapeAngle = live?.what === 'shape' && !turnedShape ? live.value : normAngle(live?.what === 'shape' ? live.value : (turnedShape?.rotation ?? 0))
      const angleLabel = shapeAngle || live?.what === 'shape' ? degrees(shapeAngle) : null
      const boxLabel = live?.what === 'box' ? degrees(normAngle(live.value)) : null
      // Keyed on the selection, so the handles play their entrance again on every selection change (as in Studio).
      // Several objects: the box around them is gray (Studio's group box); the measurements stay blue.
      const multi = selectionUnitCount(selShapes, true, enteredGroup) > 1
      overlay = (
        <g key={selection.join(',')} className={'cv-overlay' + (multi ? ' is-multi' : '')}>
          <g transform={turned}>
            <rect x={x0} y={y0} width={x1 - x0} height={y1 - y0} className="cv-bbox" />
            <g className={'cv-handle cv-handle--turn' + (live?.what === 'shape' ? ' is-active' : '')} data-handle="rotate" onPointerDown={(e) => startTurn(e, 'shape')}>
              <title>Drag to rotate. Hold Ctrl or ⌘ for 5° steps.</title>
              <line x1={cx} x2={cx} y1={y0 - pad} y2={dotY} />
              <circle cx={cx} cy={dotY} r={handleSize / 2 + 2} className="cv-handle__hit" />
              <circle cx={cx} cy={dotY} r={5} className="cv-handle__grip" />
            </g>
            <g className={'cv-handle cv-handle--turn-box' + (live?.what === 'box' ? ' is-active' : '')} data-handle="rotate-box" onPointerDown={(e) => startTurn(e, 'box')}>
              <title>Drag to turn the box around the shape. Hold Ctrl or ⌘ for 5° steps.</title>
              <line x1={cx} x2={cx} y1={y1 + pad} y2={squareY} />
              <circle cx={cx} cy={squareY} r={handleSize / 2 + 2} className="cv-handle__hit" />
              <rect x={cx - ANCHOR_SIZE / 2} y={squareY - ANCHOR_SIZE / 2} width={ANCHOR_SIZE} height={ANCHOR_SIZE} rx={ANCHOR_RX} className="cv-handle__grip" />
            </g>
            {H('tl', x0 - pad, y0 - pad, 1, 1)}
            {H('tr', x1 + pad, y0 - pad, -1, 1)}
            {H('br', x1 + pad, y1 + pad, -1, -1)}
            {H('bl', x0 - pad, y1 + pad, 1, -1)}
            {H('tm', cx, y0 - pad, 0, 0)}
            {H('bm', cx, y1 + pad, 0, 0)}
            {H('lm', x0 - pad, cy, 0, 0)}
            {H('rm', x1 + pad, cy, 0, 0)}
            {/* Width beside the rotation stem, the angle on its other side; height on the side away from the middle of the viewport. */}
            {pill('w', wLabel, cx + 12 + textPillWidth(wLabel) / 2, y0 - 24, 0)}
            {angleLabel && pill('a', angleLabel, cx - 12 - textPillWidth(angleLabel) / 2, y0 - 24, 0)}
            {boxLabel && pill('b', boxLabel, cx + 12 + textPillWidth(boxLabel) / 2, squareY, 0)}
            {pill('h', hLabel, hLeft ? x0 - 24 : x1 + 24, cy, 90)}
          </g>
          {/* The origin marker: the usual centre dot, or the picked point (blue when snapped, red when free). */}
          {(() => {
            const o = activeOrigin(doc, selection) ?? 'mc'
            const ap = heldAnchor ?? originWorld(selShapes, o, selFrame!)
            const free = typeof o !== 'string'
            const cls = o === 'mc' ? 'cv-center' : 'cv-anchor-mark' + (free ? ' is-free' : '')
            return <rect x={sx(ap.x) - ANCHOR_SIZE / 2} y={sy(ap.y) - ANCHOR_SIZE / 2} width={ANCHOR_SIZE} height={ANCHOR_SIZE} rx={ANCHOR_RX} className={cls} transform={boxAngle ? `rotate(${boxAngle} ${sx(ap.x)} ${sy(ap.y)})` : undefined} />
          })()}
          {posOn && (
            <>
              {/* Y above the box (clear of the width label); X on the side away from the height label. */}
              <line className="cv-pos-tick" x1={ax} x2={ax} y1={top - 6} y2={top + 6} />
              <g className="cv-label" transform={`translate(${ax} ${top - 54})`}>
                <rect x={-yW / 2} y={-10} width={yW} height={18} rx={3} />
                <text textAnchor="middle" y={4}>
                  {yLabel}
                </text>
              </g>
              <line className="cv-pos-tick" x1={hOnLeft ? right - 6 : left - 6} x2={hOnLeft ? right + 6 : left + 6} y1={ay} y2={ay} />
              <g className="cv-label" transform={`translate(${hOnLeft ? right + 24 + xW / 2 : left - 24 - xW / 2} ${ay})`}>
                <rect x={-xW / 2} y={-10} width={xW} height={18} rx={3} />
                <text textAnchor="middle" y={4}>
                  {xLabel}
                </text>
              </g>
            </>
          )}
        </g>
      )
    } else if (mode === 'plan' && selShapes.length && !selShapes.every((s) => s.cut.type === 'guide')) {
      // Depth 0 (or NaN) means unset, the same as null.
      const depths = [...new Set(selShapes.map((s) => s.cut.depth || null))]
      const unset = depths.length === 1 && depths[0] == null
      const label = depths.length > 1 ? 'mixed' : depths[0] == null ? 'unset' : fmtLen(depths[0], units)
      // Left of the selection, clamped so it never leaves the viewport.
      const tipW = 96
      const tipH = 26
      const wb = unionBBox(selShapes)
      const tx = clampRange(sx(wb.minX) - tipW - 8, 4, viewport.w - tipW - 4)
      const ty = clampRange((sy(wb.minY) + sy(wb.maxY)) / 2 - tipH / 2, 4, viewport.h - tipH - 4)
      overlay = (
        <foreignObject x={tx} y={ty} width={tipW} height={tipH} style={{ overflow: 'visible' }}>
          <div className={'cut-depth-tooltip' + (unset ? ' is-unset' : '')}>
            <IconArrowDown size={14} />
            <span>{label}</span>
          </div>
        </foreignObject>
      )
    }
  }

  let marquee: React.ReactNode = null
  if (drag?.kind === 'marquee') {
    const x = Math.min(sx(drag.start.x), sx(drag.cur.x))
    const y = Math.min(sy(drag.start.y), sy(drag.cur.y))
    marquee = <rect className="cv-marquee" x={x} y={y} width={Math.abs(sx(drag.cur.x) - sx(drag.start.x))} height={Math.abs(sy(drag.cur.y) - sy(drag.start.y))} />
  }

  const guideEls = mode === 'review'
    ? null
    : guides.map((g, i) => {
        // As in Studio, an object guide runs between the moved thing and its target; a grid guide crosses the view.
        const span = g.from !== undefined && g.to !== undefined
        return g.axis === 'x' ? (
          <line key={i} className={g.grid ? 'cv-guide cv-guide--grid' : 'cv-guide'} x1={sx(g.at)} x2={sx(g.at)} y1={span ? sy(g.from!) : 0} y2={span ? sy(g.to!) : viewport.h} />
        ) : (
          <line key={i} className={g.grid ? 'cv-guide cv-guide--grid' : 'cv-guide'} y1={sy(g.at)} y2={sy(g.at)} x1={span ? sx(g.from!) : 0} x2={span ? sx(g.to!) : viewport.w} />
        )
      })

  const cursorStyle = curvePicking
    ? 'crosshair'
    : anchorPicking
    ? 'default'
    : drag?.kind === 'pan' || spaceDown
      ? drag
        ? 'grabbing'
        : 'grab'
      : drag?.kind === 'pinch' || drag?.kind === 'turn'
        ? 'grabbing'
        : drag?.kind === 'zoom'
          ? 'ns-resize'
          : tool === 'pen'
          ? 'crosshair'
          : pen.cursorStyle
            ? pen.cursorStyle
          : hover && mode === 'design' && !doc.shapes.find((x) => x.id === hover)?.locked
            ? 'move'
            : 'default'

  return (
    <svg
      ref={svgRef}
      className={'ui-viewport mode-' + mode + (anchorPicking ? ' is-anchor-picking' : '')}
      style={{ cursor: cursorStyle }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onLostPointerCapture={onLostCapture}
      onPointerLeave={() => {
        setAnchorHover(null)
        setHover(null)
        pen.clearCursor()
        if (!dragRef.current) setGuides((prev) => (prev.length ? [] : prev))
      }}
      onContextMenu={(e) => e.preventDefault()}
      onAuxClick={(e) => e.preventDefault()}
    >
      <defs>
        {/* Pocket tick pattern, in world units so ticks stay a constant screen size. */}
        <pattern id="ss-pocket-ticks" patternUnits="userSpaceOnUse" width={TICK_PX / z} height={TICK_PX / z}>
          {/* Four short ticks pointing into the tile corners: reads as a sparse dotted grid. */}
          <path
            d={(() => {
              const t = TICK_PX / z
              const a = t * 0.12
              const b = t * 0.26
              return `M${a} ${a}L${b} ${b}M${t - a} ${a}L${t - b} ${b}M${a} ${t - a}L${b} ${t - b}M${t - a} ${t - a}L${t - b} ${t - b}`
            })()}
            stroke="#fdfdfe"
            strokeWidth={1 / z}
            strokeLinecap="round"
            fill="none"
          />
        </pattern>
        {/* Procedural wood grain, anchored to the workspace like Studio's tile (it pans and zooms with the sheet). */}
        <pattern id="rv-grain" patternUnits="userSpaceOnUse" width={GRAIN_TILE * z} height={GRAIN_TILE * z} patternTransform={`translate(${view.panX} ${view.panY})`}>
          <g transform={`scale(${z})`}>
            {GRAIN_LINES.map((l, i) => (
              <g key={i} fill="none" strokeLinecap="round">
                <path d={l.d} stroke="rgba(118,120,128,.10)" strokeWidth={l.w * 2} />
                <path d={l.d} stroke="rgba(118,120,128,.2)" strokeWidth={l.w} />
              </g>
            ))}
          </g>
        </pattern>
      </defs>
      {mode === 'review' && (
        <>
          <rect width="100%" height="100%" className="rv-bg" />
          <rect width="100%" height="100%" fill="url(#rv-grain)" />
        </>
      )}
      {mode !== 'review' && gridEl}
      {mode !== 'review' && doc.settings.originAnchor && (
        // Origin Anchor: Studio's red corner marker at the workspace origin (fixed screen size, corner on 0,0).
        <path className="cv-origin" d={`M ${sx(0)} ${sy(0) - 24} V ${sy(0)} H ${sx(0) + 14} Z`} pointerEvents="none" />
      )}
      <g transform={worldTransform}>{shapeEls}</g>
      {guideEls}
      {openFrame && (() => {
        const { b, angle } = openFrame
        const m = fromFrame({ x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 }, angle)
        const w = (b.maxX - b.minX) * z + 2 * GROUP_BOX_PAD
        const h = (b.maxY - b.minY) * z + 2 * GROUP_BOX_PAD
        return <rect className="cv-group-box" x={sx(m.x) - w / 2} y={sy(m.y) - h / 2} width={w} height={h} transform={angle ? `rotate(${angle} ${sx(m.x)} ${sy(m.y)})` : undefined} />
      })()}
      {overlay}
      {customEl}
      {anchorPicking && mode === 'design' && anchorHover && (
        <g className="cv-anchor-hover">
          <circle cx={sx(anchorHover.x)} cy={sy(anchorHover.y)} r={ANCHOR_RING_R} className="cv-anchor-hover__halo" />
          <rect
            x={sx(anchorHover.x) - ANCHOR_SIZE / 2}
            y={sy(anchorHover.y) - ANCHOR_SIZE / 2}
            width={ANCHOR_SIZE}
            height={ANCHOR_SIZE}
            rx={ANCHOR_RX}
          />
        </g>
      )}
      {marquee}
      {pen.render(sx, sy)}
      {sign && <MarqueeSign x={sign.x} y={sign.y} leaving={sign.leaving} onGone={() => setSign(null)} />}
    </svg>
  )
}
