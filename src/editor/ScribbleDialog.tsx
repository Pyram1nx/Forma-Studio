// The Scribble pad, opened from Make Shape: a full-screen sheet like Edit Text where strokes are
// drawn freehand. Each stroke is shown smoothed, and the Smoothness slider re-smooths them all as
// it moves; Place Scribble puts them in the design at the centre of the view, a shape per stroke, grouped.
import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react'
import type { Pt } from '../model/types'
import { useStore } from '../state/store'
import { usePrefs } from '../state/prefs'
import { penToD } from '../geometry/pen'
import * as Ic from '../ui/icons'
import { SmoothnessSlider } from './PenOptions'
import { padContour, placeScribble, scribbleShapes } from './scribble'

export default function ScribbleDialog() {
  const open = useStore((s) => s.dialog === 'scribble')
  // Mounted only while open, so every visit starts with an empty pad.
  return open ? <ScribblePad /> : null
}

function ScribblePad() {
  const smoothness = usePrefs((s) => s.smoothness)
  const [strokes, setStrokes] = useState<Pt[][]>([])
  const [live, setLive] = useState<Pt[] | null>(null)
  const liveRef = useRef<Pt[] | null>(null)
  const padRef = useRef<SVGSVGElement>(null)

  // Escape closes; ⌘/Ctrl Z takes back the last stroke (the studio's shortcuts are off while a dialog is open).
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') useStore.getState().openDialog(null)
      else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        setStrokes((s) => s.slice(0, -1))
      }
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [])

  const st = useStore.getState
  const close = () => st().openDialog(null)

  const padPoint = (e: RPointerEvent): Pt => {
    const r = padRef.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  const down = (e: RPointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // A pointer that is already gone cannot be captured; the stroke still draws.
    }
    liveRef.current = [padPoint(e)]
    setLive(liveRef.current)
  }
  const move = (e: RPointerEvent<SVGSVGElement>) => {
    const cur = liveRef.current
    if (!cur) return
    const p = padPoint(e)
    const last = cur[cur.length - 1]
    if (Math.hypot(p.x - last.x, p.y - last.y) < 1) return
    liveRef.current = [...cur, p]
    setLive(liveRef.current)
  }
  const up = () => {
    const cur = liveRef.current
    liveRef.current = null
    setLive(null)
    if (cur && cur.length > 1) setStrokes((s) => [...s, cur])
  }

  const place = () => {
    const { view, viewport } = st()
    const shapes = scribbleShapes(strokes, smoothness, { x: (viewport.w / 2 - view.panX) / view.zoom, y: (viewport.h / 2 - view.panY) / view.zoom })
    if (!shapes.length) return
    const wasEmpty = !st().doc.shapes.some((x) => !x.hidden)
    placeScribble(shapes)
    close()
    if (wasEmpty) st().zoomToFit()
    window.dispatchEvent(new Event('ss:open-props-sheet'))
  }

  const smoothD = strokes
    .map((s) => padContour(s, smoothness))
    .filter((c) => !!c)
    .map((c) => penToD([c!]))
    .join(' ')

  return (
    <div className="ss-dialog text-tool-dialog scribble-dialog" role="dialog" aria-modal="true" aria-label="Scribble">
      <div className="text-tool-dialog--heading">
        <Ic.IconScribble />
        Scribble
      </div>
      <div className="scribble-dialog__content">
        <svg ref={padRef} className="scribble-pad" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} aria-label="Scribble pad">
          {smoothD && <path d={smoothD} className="scribble-pad__stroke" />}
          {live && live.length > 1 && <polyline points={live.map((p) => `${p.x},${p.y}`).join(' ')} className="scribble-pad__live" />}
          {!strokes.length && !live && (
            <text x="50%" y="50%" className="scribble-pad__hint">
              Draw here
            </text>
          )}
        </svg>
        <div className="scribble-dialog__tools">
          <SmoothnessSlider value={smoothness} onChange={(v) => usePrefs.getState().set({ smoothness: v })} />
          <button className="ss-btn scribble-dialog__tool" onClick={() => setStrokes((s) => s.slice(0, -1))} disabled={!strokes.length}>
            <Ic.IconUndo size={18} /> Undo stroke
          </button>
          <button className="ss-btn scribble-dialog__tool" onClick={() => setStrokes([])} disabled={!strokes.length}>
            Clear
          </button>
        </div>
      </div>
      <div className="text-tool-dialog--actions">
        <button className="text-tool-dialog--submit-button" onClick={place} disabled={!strokes.length}>
          Place Scribble
        </button>
        <button className="text-tool-dialog--cancel-button" onClick={close} aria-label="Cancel">
          <Ic.IconClose />
        </button>
      </div>
    </div>
  )
}
