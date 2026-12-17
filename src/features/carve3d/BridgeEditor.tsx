// Top-down editor for the cut-out's bridges: the part's outline, the path the cut-out bit runs
// along, and each bridge as a handle on that path. Drag a handle to slide its bridge along the
// path, click the path to add one, double-click a handle (or select it and press Delete) to remove it.
// Edits are held by the parent as a draft and only handed back on Done (or Reset to auto); the
// cut paths are planned from the committed positions, so they don't rebuild after every move.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Units } from '../../model/types'
import type { BridgeLayout } from './multiSide'
import { pointAt, project, stretch, toLoop } from './bridgeLayout'

export interface BridgeEditorProps {
  layout: BridgeLayout
  /** The bridge centres being edited (the draft), model frame (mm, y up). */
  spots: [number, number][]
  /** The spots are hand-placed (false: automatic, so Reset does nothing). */
  custom: boolean
  units: Units
  /** The plan is rebuilding. */
  busy: boolean
  /** The draft changed: new bridge centres, model frame (mm, y up). Nothing is planned yet. */
  onChange: (spots: [number, number][]) => void
  /** Back to automatic positions (applied on Done). */
  onReset: () => void
  onDone: () => void
}

type Spot = [number, number]

const pathD = (pts: [number, number][], closed: boolean) =>
  pts.length ? 'M' + pts.map(([x, y]) => `${x.toFixed(3)} ${(-y).toFixed(3)}`).join('L') + (closed ? 'Z' : '') : ''

export default function BridgeEditor({ layout, spots: draft, custom, units, busy, onChange, onReset, onDone }: BridgeEditorProps) {
  const svgRef = useRef<SVGSVGElement>(null)
  const [spots, setSpots] = useState<Spot[]>(draft)
  const [drag, setDrag] = useState<number | null>(null)
  const [sel, setSel] = useState<number | null>(null)
  /** The drag moved its handle (a press alone commits nothing); the last press, for double presses. */
  const press = useRef<{ moved: boolean; last: { i: number; t: number } | null }>({ moved: false, last: null })
  // The parent's draft changed under us (Reset to auto): show it, keeping the selection on the
  // nearest bridge.
  useEffect(() => {
    if (drag !== null) return
    const was = sel !== null ? spots[sel] : null
    setSpots(draft)
    if (was) {
      let best: number | null = null
      let d = Infinity
      draft.forEach(([x, y], k) => {
        const dk = Math.hypot(x - was[0], y - was[1])
        if (dk < d) {
          d = dk
          best = k
        }
      })
      setSel(best)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft])

  const loop = useMemo(() => {
    const main = layout.path[layout.main] ?? []
    return toLoop({ pts: main.map(([x, y]) => ({ x, y })), closed: true })
  }, [layout])

  // Frame everything with a margin; y is flipped (SVG is y down).
  const view = useMemo(() => {
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    for (const c of [...layout.outline, ...layout.path])
      for (const [x, y] of c) {
        minX = Math.min(minX, x)
        maxX = Math.max(maxX, x)
        minY = Math.min(minY, -y)
        maxY = Math.max(maxY, -y)
      }
    if (!Number.isFinite(minX)) return { x: -50, y: -50, w: 100, h: 100 }
    const pad = Math.max(maxX - minX, maxY - minY) * 0.08 + 2
    return { x: minX - pad, y: minY - pad, w: maxX - minX + 2 * pad, h: maxY - minY + 2 * pad }
  }, [layout])
  const size = Math.max(view.w, view.h)
  const handleR = size * 0.008

  const toModel = (e: { clientX: number; clientY: number }): { x: number; y: number } | null => {
    const svg = svgRef.current
    const m = svg?.getScreenCTM()
    if (!svg || !m) return null
    const p = svg.createSVGPoint()
    p.x = e.clientX
    p.y = e.clientY
    const q = p.matrixTransform(m.inverse())
    return { x: q.x, y: -q.y }
  }
  const snap = (e: { clientX: number; clientY: number }): Spot | null => {
    const p = toModel(e)
    if (!p || loop.length <= 0) return null
    const q = pointAt(loop, project(loop, p))
    return [q.x, q.y]
  }
  const remove = (i: number) => {
    if (spots.length <= 1) return
    const next = spots.filter((_, k) => k !== i)
    setSpots(next)
    setSel(null)
    onChange(next)
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDone()
      else if ((e.key === 'Delete' || e.key === 'Backspace') && sel !== null && !(e.target instanceof HTMLInputElement)) {
        e.preventDefault()
        remove(sel)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const mm = units === 'in' ? (v: number) => `${(v / 25.4).toFixed(2)}″` : (v: number) => `${v.toFixed(0)} mm`

  return (
    <div className="c3d-bridged" role="dialog" aria-label="Bridge positions">
      <div className="c3d-bridged__bar">
        <strong>Bridge positions</strong>
        <span className="ss-muted">
          Seen from above · {spots.length} bridge{spots.length === 1 ? '' : 's'}, {mm(layout.width)} wide · drag to slide, click the path to add, double-click to remove
        </span>
        {busy && <span className="ss-muted c3d-updating">updating…</span>}
        <span className="c3d-bridged__grow" />
        <button type="button" className="ss-btn ss-btn--sm" disabled={!custom} onClick={onReset} title="Place them automatically again when you click Done">
          Reset to auto
        </button>
        <button type="button" className="ss-btn ss-btn--sm ss-btn--primary" onClick={onDone}>
          Done
        </button>
      </div>
      <svg
        ref={svgRef}
        className="c3d-bridged__svg"
        viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
        preserveAspectRatio="xMidYMid meet"
        onPointerMove={(e) => {
          if (drag === null) return
          const q = snap(e)
          if (!q) return
          press.current.moved = true
          setSpots((cur) => cur.map((s, k) => (k === drag ? q : s)))
        }}
        onPointerUp={() => {
          if (drag === null) return
          setDrag(null)
          if (press.current.moved) onChange(spots)
        }}
        onPointerDown={(e) => {
          if (e.target === svgRef.current) setSel(null)
        }}
      >
        {layout.outline.map((c, i) => (
          <path key={'o' + i} d={pathD(c, true)} className="c3d-bridged__part" />
        ))}
        {layout.path.map((c, i) => (
          <path key={'p' + i} d={pathD(c, true)} className="c3d-bridged__path" vectorEffect="non-scaling-stroke" />
        ))}
        {/* A wide invisible stroke over the main path: click it to add a bridge there. */}
        <path
          d={pathD(layout.path[layout.main] ?? [], true)}
          className="c3d-bridged__hit"
          strokeWidth={size * 0.03}
          onClick={(e) => {
            const q = snap(e)
            if (!q) return
            const next = [...spots, q]
            setSpots(next)
            setSel(next.length - 1)
            onChange(next)
          }}
        />
        {spots.map(([x, y], i) => {
          const s = project(loop, { x, y })
          const run = stretch(loop, s - layout.width / 2, s + layout.width / 2).map((p): Spot => [p.x, p.y])
          return (
            <g key={i} className={'c3d-bridged__bridge' + (sel === i ? ' is-sel' : '') + (drag === i ? ' is-drag' : '')}>
              <path d={pathD(run, false)} className="c3d-bridged__span" vectorEffect="non-scaling-stroke" />
              <circle
                cx={x}
                cy={-y}
                r={handleR}
                className="c3d-bridged__handle"
                vectorEffect="non-scaling-stroke"
                aria-label={`bridge ${i + 1}`}
                onPointerDown={(e) => {
                  e.stopPropagation()
                  // Double press removes it. (Not dblclick: the drag's pointer capture sends that to the svg.)
                  const last = press.current.last
                  if (last && last.i === i && e.timeStamp - last.t < 400) {
                    press.current.last = null
                    remove(i)
                    return
                  }
                  press.current = { moved: false, last: { i, t: e.timeStamp } }
                  e.currentTarget.ownerSVGElement?.setPointerCapture(e.pointerId)
                  setDrag(i)
                  setSel(i)
                }}
              />
            </g>
          )
        })}
      </svg>
    </div>
  )
}
