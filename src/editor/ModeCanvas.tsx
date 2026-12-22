// Pan/zoom canvas shared by the full-screen modes (ShapeShifter, Offset, Custom Radius). It navigates
// like the studio canvas (Canvas.tsx): same wheel / trackpad rules, pinch, Mouse Nav preset, zoom
// buttons and shortcuts. Children draw in world mm inside the transformed group; `tapOk()` tells
// click handlers the pointer did not drag or pinch.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import * as Ic from '../ui/icons'
import type { BBox } from '../geometry/transform'
import { getPrefs } from '../state/prefs'
import { clampRange, isMouseWheelDelta, wheelZoomFactor } from './canvas/canvasMath'

interface View {
  zoom: number
  panX: number
  panY: number
}

interface Pt {
  x: number
  y: number
}

/** `zoom` is the Mouse Nav 'pan' preset's middle-button drag; `anchor` is the world point held in place. */
type Drag =
  | { kind: 'pan'; x: number; y: number; panX: number; panY: number; slop: number }
  | { kind: 'zoom'; y: number; zoom: number; anchor: Pt }
  | { kind: 'pinch'; dist: number; zoom: number; anchor: Pt }

const MIN_ZOOM = 0.05
const MAX_ZOOM = 2000
/** Same readout scale as the studio's zoom controls: 100% is real size. */
const PX_PER_MM_AT_100 = 96 / 25.4

function fitView(b: BBox, w: number, h: number): View {
  const pad = Math.min(120, w * 0.2, h * 0.2)
  const bw = Math.max(b.maxX - b.minX, 1)
  const bh = Math.max(b.maxY - b.minY, 1)
  const zoom = Math.max(MIN_ZOOM, Math.min((w - pad * 2) / bw, (h - pad * 2) / bh, 400))
  return { zoom, panX: w / 2 - ((b.minX + b.maxX) / 2) * zoom, panY: h / 2 - ((b.minY + b.maxY) / 2) * zoom }
}

/** Zoom by `factor` keeping the screen point (x, y) still. */
function zoomAbout(v: View, factor: number, x: number, y: number): View {
  const zoom = clampRange(v.zoom * factor, MIN_ZOOM, MAX_ZOOM)
  const k = zoom / v.zoom
  return { zoom, panX: x - (x - v.panX) * k, panY: y - (y - v.panY) * k }
}

export default function ModeCanvas({
  bounds,
  zoomTarget,
  children,
}: {
  /** Framed once, on entry. */
  bounds: BBox
  /** What the zoom button frames (defaults to `bounds`). */
  zoomTarget?: () => BBox
  children: (tapOk: () => boolean) => ReactNode
}) {
  const [view, setView] = useState<View>({ zoom: 1, panX: 0, panY: 0 })
  const viewRef = useRef(view)
  viewRef.current = view
  const areaRef = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const pointers = useRef(new Map<number, Pt>())
  /** The press turned into a drag or pinch, so the click that follows it is not a tap. */
  const moved = useRef(false)
  const spaceDown = useRef(false)

  const local = (clientX: number, clientY: number): Pt => {
    const r = areaRef.current!.getBoundingClientRect()
    return { x: clientX - r.left, y: clientY - r.top }
  }

  const fit = (b: BBox) => {
    const r = areaRef.current?.getBoundingClientRect()
    if (r && Number.isFinite(b.minX)) setView(fitView(b, r.width, r.height))
  }
  /** Zoom about the middle of the canvas (buttons and keyboard). */
  const zoomCentre = (factor: number) => {
    const r = areaRef.current?.getBoundingClientRect()
    if (r) setView((v) => zoomAbout(v, factor, r.width / 2, r.height / 2))
  }
  useEffect(() => {
    fit(bounds)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Wheel, by the studio's rules (non-passive so the page does not scroll or zoom): a mouse wheel
  // zooms about the pointer unless the Mouse Nav preset is 'pan', a trackpad's two fingers pan, and
  // ctrl/cmd (a trackpad pinch) always zooms.
  useEffect(() => {
    const el = areaRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const ctrl = e.ctrlKey || e.metaKey
      if (ctrl || (isMouseWheelDelta(e) && getPrefs().mouseNav === 'zoom')) {
        const p = local(e.clientX, e.clientY)
        setView((v) => zoomAbout(v, wheelZoomFactor(e.deltaY, e.deltaMode, ctrl), p.x, p.y))
      } else {
        setView((v) => ({ ...v, panX: v.panX - e.deltaX, panY: v.panY - e.deltaY }))
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  // The app's shortcuts stand down while a mode is open, so the view keys are handled here.
  const latest = useRef({ fit: () => {}, zoomCentre })
  latest.current = { fit: () => fit(bounds), zoomCentre }
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      const inField = !!t?.closest?.('input:not([type="checkbox"]), textarea, select, [contenteditable]')
      const mod = e.metaKey || e.ctrlKey
      const k = e.key.toLowerCase()
      if (mod && (k === '=' || k === '+')) latest.current.zoomCentre(1.25)
      else if (mod && k === '-') latest.current.zoomCentre(0.8)
      else if (mod && k === '0') latest.current.fit()
      else if (!mod && !inField && k === 'f') latest.current.fit()
      else if (e.code === 'Space' && !inField && !t?.closest?.('button, a, input, [role="button"]')) spaceDown.current = true
      else return
      e.preventDefault()
    }
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') spaceDown.current = false
    }
    const blur = () => {
      spaceDown.current = false
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', blur)
    }
  }, [])

  const capture = (id: number) => {
    try {
      areaRef.current?.setPointerCapture?.(id)
    } catch {
      // The pointer is already gone.
    }
  }

  const pinchPoints = () => {
    const [a, b] = [...pointers.current.values()]
    const mid = local((a.x + b.x) / 2, (a.y + b.y) / 2)
    return { mid, dist: Math.hypot(a.x - b.x, a.y - b.y) || 1 }
  }

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as Element).closest('button')) return
    if (e.button === 1) e.preventDefault() // stop browser autoscroll on middle click
    // A primary pointer starts a fresh gesture: drop anything whose release was never seen.
    if (e.isPrimary) pointers.current.clear()
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const v = viewRef.current
    if (pointers.current.size >= 2) {
      const { mid, dist } = pinchPoints()
      moved.current = true
      drag.current = { kind: 'pinch', dist, zoom: v.zoom, anchor: { x: (mid.x - v.panX) / v.zoom, y: (mid.y - v.panY) / v.zoom } }
      for (const id of pointers.current.keys()) capture(id)
      return
    }
    moved.current = false
    if (e.button === 1 && getPrefs().mouseNav === 'pan') {
      const p = local(e.clientX, e.clientY)
      moved.current = true
      drag.current = { kind: 'zoom', y: e.clientY, zoom: v.zoom, anchor: { x: (p.x - v.panX) / v.zoom, y: (p.y - v.panY) / v.zoom } }
      capture(e.pointerId)
      return
    }
    // Middle, right and space drags are pure navigation; a plain press may still be a tap. Fingers
    // wobble far more than a mouse, so touch gets the platform-standard ~10px before it counts as a drag.
    const navOnly = e.button !== 0 || spaceDown.current
    if (navOnly) moved.current = true
    drag.current = { kind: 'pan', x: e.clientX, y: e.clientY, panX: v.panX, panY: v.panY, slop: navOnly ? 0 : e.pointerType === 'touch' ? 10 : 4 }
  }

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(e.pointerId)) return
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const d = drag.current
    if (!d) return
    if (d.kind === 'pinch') {
      if (pointers.current.size < 2) return
      const { mid, dist } = pinchPoints()
      const zoom = clampRange((d.zoom * dist) / d.dist, MIN_ZOOM, MAX_ZOOM)
      setView({ zoom, panX: mid.x - d.anchor.x * zoom, panY: mid.y - d.anchor.y * zoom })
    } else if (d.kind === 'zoom') {
      // Drag up to zoom in, down to zoom out, about where the drag started.
      const zoom = clampRange(d.zoom * Math.exp(-(e.clientY - d.y) * 0.01), MIN_ZOOM, MAX_ZOOM)
      const p = local(e.clientX, e.clientY)
      setView({ zoom, panX: p.x - d.anchor.x * zoom, panY: p.y - d.anchor.y * zoom })
    } else {
      const dx = e.clientX - d.x
      const dy = e.clientY - d.y
      if (!moved.current) {
        if (Math.hypot(dx, dy) < d.slop) return
        moved.current = true
      }
      // Captured only once it is a drag: capturing on press would retarget the tap's click.
      capture(e.pointerId)
      setView((v) => ({ ...v, panX: d.panX + dx, panY: d.panY + dy }))
    }
  }

  // Lifting either finger ends the pinch; the one left does nothing until it is lifted too.
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointers.current.delete(e.pointerId)) drag.current = null
  }

  const pct = Math.round((view.zoom / PX_PER_MM_AT_100) * 100)

  return (
    <div
      ref={areaRef}
      className="modeview__canvas"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onContextMenu={(e) => e.preventDefault()}
    >
      <svg className="modeview__svg">
        <g transform={`translate(${view.panX} ${view.panY}) scale(${view.zoom})`}>{children(() => !moved.current)}</g>
      </svg>
      <button type="button" className="modeview__zoom" aria-label="Zoom to Selection" title="Zoom to Selection" onClick={() => fit(zoomTarget ? zoomTarget() : bounds)}>
        <Ic.IconZoomSel size={20} />
      </button>
      {/* The studio's bottom-left buttons; like there, phones hide them and pinch instead. */}
      <div className="zoom-controls">
        <button type="button" className="ui-round zoom-controls__btn" onClick={() => zoomCentre(0.8)} aria-label="Zoom out" title="Zoom out (⌘−)">
          <Ic.IconMinus size={16} />
        </button>
        <button type="button" className="ui-round zoom-controls__btn" onClick={() => zoomCentre(1.25)} aria-label="Zoom in" title="Zoom in (⌘+)">
          <Ic.IconPlus size={16} />
        </button>
        <button type="button" className="zoom-controls__readout" onClick={() => fit(bounds)} aria-label={`Zoom ${pct} percent, fit to screen`} title="Fit to screen (F)">
          {pct}%
        </button>
      </div>
    </div>
  )
}
