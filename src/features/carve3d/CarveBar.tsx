// 3D Carve's bottom bar, in Studio's action bar style. Before the cut paths exist it holds the one
// next step, Create cut paths. After that it plays the cuts: which one is showing, back and
// forward through them, the animation, and what the view shows.
import { useEffect, useRef, useState } from 'react'
import { HoverButton } from '../../ui/HoverButton'
import { IconChevronLeft, IconChevronRight, IconClose, IconEye, IconPause, IconPlay, IconRestart } from '../../ui/icons'
import type { CutStep } from './CarvePanels'
import type { AnimState } from './Viewer3D'

/** Extras drawn over the view, whatever it shows. */
export interface Overlays {
  model: boolean
  paths: boolean
  dims: boolean
}

const OVERLAYS: [keyof Overlays, string][] = [
  ['dims', 'Measurements'],
  ['paths', 'Cut paths'],
  ['model', 'Original model'],
]
const SPEEDS = [1, 10, 50, 200]

export interface CarveBarProps {
  /** The cut paths have been asked for. */
  created: boolean
  canCreate: boolean
  onCreate: () => void
  steps: CutStep[]
  /** The cut on show; null while the whole part is. */
  step: number | null
  onStep: (i: number) => void
  onOrder: () => void
  anim: AnimState
  onAnim: (next: (a: AnimState) => AnimState) => void
  progress: number
  onProgress: (f: number) => void
  /** Play from the whole part: shows the first cut and runs it. */
  onPlay: () => void
  overlays: Overlays
  onOverlays: (o: Overlays) => void
}

export function CarveBar(p: CarveBarProps) {
  const { anim, step, steps } = p
  const [showOpen, setShowOpen] = useState(false)
  const showRef = useRef<HTMLDivElement>(null)
  const resume = useRef(false)
  useEffect(() => {
    if (!showOpen) return
    const onDown = (e: PointerEvent) => !showRef.current?.contains(e.target as Node) && setShowOpen(false)
    window.addEventListener('pointerdown', onDown, true)
    return () => window.removeEventListener('pointerdown', onDown, true)
  }, [showOpen])

  if (!p.created)
    return (
      <button type="button" className="ss-btn ss-btn--primary c3d-go" disabled={!p.canCreate} onClick={p.onCreate}>
        Create cut paths
      </button>
    )

  const cur = step !== null ? steps[step] : null
  return (
    <>
      {cur && step !== null && (
        <div className="c3d-pill" role="group" aria-label="Cut on show">
          <button type="button" className="c3d-pill__btn" aria-label="Previous cut" title="Previous cut (←)" disabled={step === 0} onClick={() => p.onStep(step - 1)}>
            <IconChevronLeft size={20} />
          </button>
          <button type="button" className="c3d-pill__label" title={`${cur.bit}. See every cut in order`} onClick={p.onOrder}>
            <span className="c3d-pill__count">
              {step + 1}/{steps.length}
            </span>
            {cur.where} · {cur.what}
          </button>
          <button type="button" className="c3d-pill__btn" aria-label="Next cut" title="Next cut (→)" disabled={step === steps.length - 1} onClick={() => p.onStep(step + 1)}>
            <IconChevronRight size={20} />
          </button>
        </div>
      )}
      {anim.on ? (
        <div className="c3d-pill" role="group" aria-label="Animation">
          <button
            type="button"
            className="c3d-pill__btn"
            aria-label={anim.playing ? 'Pause' : 'Play'}
            onClick={() => {
              // Play after the end starts a fresh run.
              const again = !anim.playing && p.progress >= 1
              if (again) p.onProgress(0)
              p.onAnim((a) => ({ ...a, playing: !a.playing, run: again ? a.run + 1 : a.run }))
            }}
          >
            {anim.playing ? <IconPause size={18} /> : p.progress >= 1 ? <IconRestart size={18} /> : <IconPlay size={18} />}
          </button>
          <input
            type="range"
            className="c3d-scrub"
            aria-label="Position in the cut"
            min={0}
            max={1000}
            value={Math.round(p.progress * 1000)}
            style={{ ['--p' as string]: `${p.progress * 100}%` }}
            onPointerDown={() => {
              resume.current = anim.playing
              p.onAnim((a) => (a.playing ? { ...a, playing: false } : a))
            }}
            onChange={(e) => {
              const f = Number(e.target.value) / 1000
              p.onProgress(f)
              p.onAnim((a) => ({ ...a, seek: { f, n: (a.seek?.n ?? 0) + 1 } }))
            }}
            onPointerUp={() => {
              if (resume.current && p.progress < 1) p.onAnim((a) => ({ ...a, playing: true }))
              resume.current = false
            }}
          />
          <button type="button" className="c3d-pill__speed" title="Animation speed" aria-label={`Animation speed ${anim.speed}×`} onClick={() => p.onAnim((a) => ({ ...a, speed: SPEEDS[(SPEEDS.indexOf(a.speed) + 1) % SPEEDS.length] }))}>
            {anim.speed}×
          </button>
          <button type="button" className="c3d-pill__btn" aria-label="Stop the animation" title="Stop" onClick={() => p.onAnim((a) => ({ ...a, on: false, playing: false }))}>
            <IconClose size={16} />
          </button>
        </div>
      ) : (
        <button type="button" className="c3d-pill c3d-pill--play" disabled={!steps.length || cur?.empty} title={cur?.empty ? 'Later cuts take everything this one could' : undefined} onClick={p.onPlay}>
          <IconPlay size={18} />
          {cur?.empty ? 'Nothing to cut' : 'Watch it cut'}
        </button>
      )}
      <div className="c3d-showwrap" ref={showRef}>
        {showOpen && (
          <div className="c3d-show" role="group" aria-label="Show in the view">
            {OVERLAYS.map(([k, label]) => (
              <label key={k} className="ss-check">
                <input type="checkbox" checked={p.overlays[k]} onChange={(e) => p.onOverlays({ ...p.overlays, [k]: e.target.checked })} />
                {label}
              </label>
            ))}
          </div>
        )}
        <HoverButton label={showOpen ? '' : 'Show'} labelSide="top" className="ui-round ui-round--dark" active={showOpen} pressed={showOpen} title="What the view shows" onClick={() => setShowOpen(!showOpen)}>
          <IconEye />
        </HoverButton>
      </div>
    </>
  )
}
