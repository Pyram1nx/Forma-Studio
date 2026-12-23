// The bar under the canvas while the pen tool is out: Pen or Pencil, and with the Pencil, how much
// a stroke is smoothed when it is released. Moving the slider also re-smooths the stroke just drawn.
// On a phone, which has no Escape key, a checkmark beside the switch puts the tool away.
import { useStore } from '../state/store'
import { usePrefs } from '../state/prefs'
import * as Ic from '../ui/icons'
import { PEN_DONE, resmoothLastStroke } from './canvas/usePen'
import { TraceSlider } from '../ui/TraceSlider'

/** Smoothness slider with its value, in Trace's style; shared by the pencil bar and the Scribble pad. */
export function SmoothnessSlider({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <div className="smoothness">
      <span className="smoothness__label">Smoothness</span>
      <TraceSlider value={value} min={0} max={100} onChange={onChange} label="Smoothness" />
      <strong className="smoothness__value">{value}</strong>
    </div>
  )
}

export default function PenOptions() {
  const tool = useStore((s) => s.tool)
  const mode = useStore((s) => s.mode)
  const penMode = usePrefs((s) => s.penMode)
  const smoothness = usePrefs((s) => s.smoothness)
  if (tool !== 'pen' || mode !== 'design') return null
  const set = usePrefs.getState().set
  return (
    <div className="pen-options" role="toolbar" aria-label="Pen options" onPointerDown={(e) => e.stopPropagation()}>
      <div className="pen-options__modes" role="radiogroup" aria-label="Pen mode">
        <button role="radio" aria-checked={penMode === 'pen'} className={'pen-options__mode' + (penMode === 'pen' ? ' is-on' : '')} onClick={() => set({ penMode: 'pen' })} title="Pen: click for corners, drag for curves">
          <Ic.IconPen size={20} /> Pen
        </button>
        <button role="radio" aria-checked={penMode === 'pencil'} className={'pen-options__mode' + (penMode === 'pencil' ? ' is-on' : '')} onClick={() => set({ penMode: 'pencil' })} title="Pencil: draw one continuous stroke">
          <Ic.IconPencil size={20} /> Pencil
        </button>
      </div>
      <button className="pen-options__done" onClick={() => window.dispatchEvent(new Event(PEN_DONE))} aria-label="Done drawing" title="Done drawing">
        <Ic.IconCheck size={20} />
      </button>
      {penMode === 'pencil' && (
        <SmoothnessSlider
          value={smoothness}
          onChange={(v) => {
            set({ smoothness: v })
            resmoothLastStroke(v)
          }}
        />
      )}
    </div>
  )
}
