// Plan step's view: the insert's cut file in Studio's Plan look (editor/Canvas.tsx), from above.
// Every cut is the shape "Add to design" exports, drawn with Studio's own PlanShape, so the tool
// band, pocket fill and marching cut path read as they will in the studio. Click a cut to select
// it (shift / ⌘ adds); drag and the studio's marquee net takes every cut it fully covers (⇧ adds).
// Middle-button drag or a trackpad's two fingers pan; wheel or pinch zooms.
import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type PointerEvent as RPointerEvent } from 'react'
import type { Units } from '../../model/types'
import { fmtLen } from '../../model/factory'
import { pointInContours, bboxOfContours, type BBox } from '../../geometry/transform'
import { PlanShape } from '../../editor/canvas/ShapeViews'
import { requestCut, subscribeCut, wbbox, world } from '../../editor/geomCache'
import { clampRange, wheelZoomFactor } from '../../editor/canvas/canvasMath'
import { IconArrowDown } from '../../ui/icons'
import type { InsertCut } from './layout'

interface Props {
  cuts: InsertCut[]
  selected: string[]
  /** Show every cut's tool band and path, not only the selection's (Studio's Cut Path Display). */
  cutAll: boolean
  units: Units
  onSelect: (keys: string[]) => void
}

/** Screen size of the pocket tick pattern's tile, px (Studio's). */
const TICK_PX = 12
const PAD = 56

export default function SystainerPlan({ cuts, selected, cutAll, units, onSelect }: Props) {
  const svgRef = useRef<SVGSVGElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  /** Zoom (px per mm) and pan (px); null: fit the insert to the view. */
  const [view, setView] = useState<{ z: number; x: number; y: number } | null>(null)
  const [hover, setHover] = useState<string | null>(null)
  const [panning, setPanning] = useState(false)
  // Cut geometry is built a few shapes per frame (as in Studio): draw again as it lands.
  const [, bump] = useReducer((n: number) => n + 1, 0)
  useEffect(() => subscribeCut(bump), [])

  useLayoutEffect(() => {
    const el = svgRef.current
    if (!el) return
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect()
      setSize({ w: r.width, h: r.height })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const outline = cuts[0]
  const bounds: BBox | null = useMemo(() => (outline ? wbbox(outline.shape) : null), [outline])
  // The panel dock covers the right of the view on desktop: fit the insert to what's left.
  const rightInset = size.w > 700 ? 230 : 0
  const fit = useMemo(() => {
    if (!bounds || !size.w || !size.h) return { z: 1, x: 0, y: 0 }
    const w = Math.max(1, size.w - rightInset - PAD * 2)
    const h = Math.max(1, size.h - PAD * 2 - 24)
    const z = Math.min(w / (bounds.maxX - bounds.minX), h / (bounds.maxY - bounds.minY))
    return {
      z,
      x: PAD + w / 2 - ((bounds.minX + bounds.maxX) / 2) * z,
      y: PAD + 24 + h / 2 - ((bounds.minY + bounds.maxY) / 2) * z,
    }
  }, [bounds, size.w, size.h, rightInset])
  const v = view ?? fit
  const toWorld = (cx: number, cy: number) => {
    const r = svgRef.current!.getBoundingClientRect()
    return { x: (cx - r.left - v.x) / v.z, y: (cy - r.top - v.y) / v.z }
  }

  /** The cut under a point: the smallest closed one that holds it (pockets before the outline round them). */
  const order = useMemo(() => {
    const area = (c: InsertCut) => {
      const b = wbbox(c.shape)
      return (b.maxX - b.minX) * (b.maxY - b.minY)
    }
    return [...cuts].sort((a, b) => area(a) - area(b))
  }, [cuts])
  const hit = (cx: number, cy: number) => {
    const p = toWorld(cx, cy)
    return order.find((c) => pointInContours(p, world(c.shape)))?.key ?? null
  }

  // A drag is a pan (one touch finger or the mouse's middle button) or the studio's marquee net
  // (a left drag), mirrored in state so the net paints while it grows.
  type Drag =
    | { kind: 'pan'; id: number; sx: number; sy: number; vx: number; vy: number; moved: boolean; touch: boolean; tapKey: string | null }
    | { kind: 'marquee'; id: number; sx: number; sy: number; cx: number; cy: number; key: string | null; add: boolean; moved: boolean }
  const drag = useRef<Drag | null>(null)
  const [marquee, setMarquee] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const pinch = useRef<{ d: number; z: number; ax: number; ay: number } | null>(null)

  const onDown = (e: RPointerEvent) => {
    const touch = e.pointerType === 'touch'
    if (!touch && e.button !== 0 && e.button !== 1) return
    if (e.button === 1) e.preventDefault() // stop browser autoscroll on middle click (as in the studio)
    svgRef.current?.setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.current.size === 2) {
      // Two fingers: pinch to zoom about the world point under them, so moving the pair pans too.
      const [a, b] = [...pointers.current.values()]
      const r = svgRef.current!.getBoundingClientRect()
      const mx = (a.x + b.x) / 2 - r.left
      const my = (a.y + b.y) / 2 - r.top
      pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y), z: v.z, ax: (mx - v.x) / v.z, ay: (my - v.y) / v.z }
      drag.current = null
      setMarquee(null)
      return
    }
    if (touch || e.button === 1) {
      drag.current = { kind: 'pan', id: e.pointerId, sx: e.clientX, sy: e.clientY, vx: v.x, vy: v.y, moved: false, touch, tapKey: touch ? hit(e.clientX, e.clientY) : null }
      return
    }
    // A left drag is the studio's box select: a net over the sheet (⇧ adds to the selection).
    setHover(null)
    drag.current = { kind: 'marquee', id: e.pointerId, sx: e.clientX, sy: e.clientY, cx: e.clientX, cy: e.clientY, key: hit(e.clientX, e.clientY), add: e.shiftKey || e.metaKey || e.ctrlKey, moved: false }
    const r = svgRef.current!.getBoundingClientRect()
    const x = e.clientX - r.left
    const y = e.clientY - r.top
    setMarquee({ x0: x, y0: y, x1: x, y1: y })
  }
  const onMove = (e: RPointerEvent) => {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const pz = pinch.current
    if (pz && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      const r = svgRef.current!.getBoundingClientRect()
      const mx = (a.x + b.x) / 2 - r.left
      const my = (a.y + b.y) / 2 - r.top
      const z = clampRange((pz.z * Math.hypot(a.x - b.x, a.y - b.y)) / Math.max(1, pz.d), fit.z * 0.5, fit.z * 12)
      setView({ z, x: mx - pz.ax * z, y: my - pz.ay * z })
      return
    }
    const d = drag.current
    if (!d || d.id !== e.pointerId) {
      if (e.pointerType === 'mouse') setHover(hit(e.clientX, e.clientY))
      return
    }
    if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 4) return
    if (d.kind === 'pan') {
      // Cuts are placed in Design, never moved here: a pan drag only slides the sheet.
      if (!d.moved) setPanning(true)
      d.moved = true
      setView({ z: v.z, x: d.vx + e.clientX - d.sx, y: d.vy + e.clientY - d.sy })
      return
    }
    // The net grows with the drag; release does the selecting.
    d.moved = true
    d.cx = e.clientX
    d.cy = e.clientY
    const r = svgRef.current!.getBoundingClientRect()
    setMarquee({ x0: d.sx - r.left, y0: d.sy - r.top, x1: d.cx - r.left, y1: d.cy - r.top })
  }
  const onUp = (e: RPointerEvent) => {
    pointers.current.delete(e.pointerId)
    if (pointers.current.size < 2) pinch.current = null
    const d = drag.current
    drag.current = null
    setPanning(false)
    setMarquee(null)
    if (!d || d.id !== e.pointerId || e.type === 'pointercancel') return
    if (d.kind === 'marquee') {
      if (!d.moved) {
        // A click, not a net: a cut toggles or takes over the selection, the sheet clears (⇧ keeps).
        if (!d.key) {
          if (!d.add) onSelect([])
        } else if (d.add) onSelect(selected.includes(d.key) ? selected.filter((k) => k !== d.key) : [...selected, d.key])
        else onSelect([d.key])
        return
      }
      // The studio's rule: a cut joins only when the whole of it sits inside the net, and the net
      // has to be a real one (over 3px on screen) so a wiggle stays a click.
      if (Math.abs(d.cx - d.sx) > 3 || Math.abs(d.cy - d.sy) > 3) {
        const r = svgRef.current!.getBoundingClientRect()
        const b: BBox = {
          minX: (Math.min(d.sx, d.cx) - r.left - v.x) / v.z,
          maxX: (Math.max(d.sx, d.cx) - r.left - v.x) / v.z,
          minY: (Math.min(d.sy, d.cy) - r.top - v.y) / v.z,
          maxY: (Math.max(d.sy, d.cy) - r.top - v.y) / v.z,
        }
        const inside = cuts
          .filter((c) => {
            const cb = wbbox(c.shape)
            return cb.minX >= b.minX && cb.maxX <= b.maxX && cb.minY >= b.minY && cb.maxY <= b.maxY
          })
          .map((c) => c.key)
        onSelect(d.add ? [...new Set([...selected, ...inside])] : inside)
      }
      return
    }
    // A touch tap selects the cut under it, or clears on the sheet (a middle tap does nothing).
    if (!d.moved && d.touch) onSelect(d.tapKey ? [d.tapKey] : [])
  }

  // Wheel: zoom about the pointer (trackpad pinch arrives as ctrl+wheel, ⌘/⌃ scrolls zoom too); a trackpad's two-finger
  // scroll pans. Not passive, so the page itself never scrolls or zooms.
  const vRef = useRef(v)
  const fitRef = useRef(fit)
  useLayoutEffect(() => {
    vRef.current = v
    fitRef.current = fit
  })
  useEffect(() => {
    const el = svgRef.current
    if (!el) return
    // Zoom by f about a point on screen; the view is kept in vRef at once, so a burst of events
    // between renders keeps compounding instead of restarting from the last rendered view.
    const zoomAt = (f: number, clientX: number, clientY: number) => {
      const cur = vRef.current
      const r = el.getBoundingClientRect()
      const mx = clientX - r.left
      const my = clientY - r.top
      const z = clampRange(cur.z * f, fitRef.current.z * 0.5, fitRef.current.z * 12)
      const next = { z, x: mx - ((mx - cur.x) / cur.z) * z, y: my - ((my - cur.y) / cur.z) * z }
      vRef.current = next
      setView(next)
    }
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const cur = vRef.current
      const mouse = e.deltaMode !== 0 || (Math.abs(e.deltaY) >= 40 && Number.isInteger(e.deltaY) && !e.deltaX)
      // ⌘ or ⌃ held (a pinch is ctrl+wheel too): a Magic Mouse's or trackpad's scroll zooms.
      const held = e.ctrlKey || e.metaKey
      if (!held && !mouse) {
        setView({ ...cur, x: cur.x - e.deltaX, y: cur.y - e.deltaY })
        return
      }
      zoomAt(wheelZoomFactor(e.deltaY, e.deltaMode, held), e.clientX, e.clientY)
    }
    // Safari's trackpad pinch: gesture events carrying the scale since the pinch began (other
    // browsers send the pinch as ctrl+wheel above).
    let pinchScale = 1
    const onGestureStart = (e: Event) => {
      e.preventDefault()
      pinchScale = 1
    }
    const onGestureChange = (e: Event) => {
      e.preventDefault()
      const g = e as Event & { scale?: number; clientX?: number; clientY?: number }
      if (!g.scale || g.scale <= 0) return
      const f = g.scale / pinchScale
      pinchScale = g.scale
      const r = el.getBoundingClientRect()
      zoomAt(f, g.clientX ?? r.left + r.width / 2, g.clientY ?? r.top + r.height / 2)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    el.addEventListener('gesturestart', onGestureStart, { passive: false })
    el.addEventListener('gesturechange', onGestureChange, { passive: false })
    return () => {
      el.removeEventListener('wheel', onWheel)
      el.removeEventListener('gesturestart', onGestureStart)
      el.removeEventListener('gesturechange', onGestureChange)
    }
  }, [])

  const sel = new Set(selected)
  // The outline first, then the pockets, shallow to deep, so the deepest step draws on top.
  const drawn = [...cuts].sort((a, b) => (a.itemUid == null ? -1 : b.itemUid == null ? 1 : (a.shape.cut.depth ?? 0) - (b.shape.cut.depth ?? 0)))
  const shapeEls = drawn.map((c) => {
    const s = c.shape
    const selectedOne = sel.has(c.key)
    const hovered = hover === c.key && !selectedOne
    const showCut = s.cut.type !== 'guide' && (selectedOne || hovered || cutAll)
    return <PlanShape key={c.key} s={s} selected={selectedOne} hovered={hovered} showCut={showCut} geom={showCut ? requestCut(s) : undefined} />
  })
  // Changed cuts carry a mark beside them, so they read as different from Design at a glance.
  const marks = cuts
    .filter((c) => c.override)
    .map((c) => {
      const b = wbbox(c.shape)
      return (
        <g key={c.key} className="sys-plan__mark" transform={`translate(${b.maxX * v.z + v.x} ${b.minY * v.z + v.y})`}>
          <title>Changed in Plan: this cut differs from the Design layout</title>
          <circle r={8} />
          <text y={4} textAnchor="middle">
            !
          </text>
        </g>
      )
    })

  // Studio's depth tag, left of the selection.
  let tip: React.ReactNode = null
  const selCuts = cuts.filter((c) => sel.has(c.key) && c.shape.cut.type !== 'guide')
  if (selCuts.length) {
    const b = bboxOfContours(selCuts.flatMap((c) => world(c.shape)))
    const depths = [...new Set(selCuts.map((c) => c.shape.cut.depth || null))]
    const label = depths.length > 1 ? 'mixed' : depths[0] == null ? 'unset' : fmtLen(depths[0], units)
    const tipW = 96
    const tipH = 26
    const tx = clampRange(b.minX * v.z + v.x - tipW - 8, 4, size.w - tipW - 4)
    const ty = clampRange(((b.minY + b.maxY) / 2) * v.z + v.y - tipH / 2, 4, size.h - tipH - 4)
    tip = (
      <foreignObject x={tx} y={ty} width={tipW} height={tipH} style={{ overflow: 'visible' }}>
        <div className="cut-depth-tooltip">
          <IconArrowDown size={14} />
          <span>{label}</span>
        </div>
      </foreignObject>
    )
  }

  const t = TICK_PX / v.z
  const a = t * 0.12
  const bq = t * 0.26
  return (
    <svg
      ref={svgRef}
      className="ui-viewport mode-plan sys-plan"
      style={{ cursor: panning ? 'grabbing' : hover ? 'pointer' : 'default' }}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onPointerLeave={() => setHover(null)}
      onDoubleClick={(e) => !hit(e.clientX, e.clientY) && setView(null)}
      onContextMenu={(e) => e.preventDefault()}
    >
      <defs>
        {/* Studio's pocket ticks, under an id of its own: the studio canvas behind holds one at its zoom. */}
        <pattern id="sys-pocket-ticks" patternUnits="userSpaceOnUse" width={t} height={t}>
          <path
            d={`M${a} ${a}L${bq} ${bq}M${t - a} ${a}L${t - bq} ${bq}M${a} ${t - a}L${bq} ${t - bq}M${t - a} ${t - a}L${t - bq} ${t - bq}`}
            stroke="#fdfdfe"
            strokeWidth={1 / v.z}
            strokeLinecap="round"
            fill="none"
          />
        </pattern>
      </defs>
      <g transform={`matrix(${v.z} 0 0 ${v.z} ${v.x} ${v.y})`}>{shapeEls}</g>
      {marks}
      {tip}
      {/* The studio's marquee net, drawn in screen space like the canvas's own (canvas.css .cv-marquee). */}
      {marquee && (
        <rect
          className="cv-marquee"
          x={Math.min(marquee.x0, marquee.x1)}
          y={Math.min(marquee.y0, marquee.y1)}
          width={Math.abs(marquee.x1 - marquee.x0)}
          height={Math.abs(marquee.y1 - marquee.y0)}
        />
      )}
    </svg>
  )
}
