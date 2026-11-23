// The trace library screen. Trace is a part of the app of its own: every confirmed trace is kept
// (traceStore.ts), and opening Trace from any feature greets you with them first. Pick a saved
// trace to use it again, or start a new one (paper, a Shaper Trace frame or any image — the
// shared TraceMode flow, from its media choice).
//
// TraceHub is what a host opens in place of TraceMode. It takes the same props: `onConfirm`
// gets a TraceResult whether it was traced just now or picked from the library, so the studio
// (traceImport.ts), Systainer Insert (systainer/traced.ts) and any later feature need nothing
// else. Without `onConfirm` (the account home's Traces page) it only builds the library.
//
// TraceLibraryGrid is the grid of cards with its action bar, shared by the hub and the account
// home's Traces page.
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import type { JSX } from 'react'
import type { Units } from '../../model/types'
import { fmtLen } from '../../model/factory'
import * as Ic from '../../ui/icons'
import type { TraceResult } from './TraceMode'
import type { VectorMode } from './trace'
import { deleteTrace, renameTrace, saveTrace, traceSignature, useTraces, type SavedTrace } from './traceStore'
import './traceLibrary.css'

const loadTraceMode = () => import('./TraceMode')
const TraceMode = lazy(loadTraceMode)

/* ------------------------------------------------------------------ */
/* Preview                                                             */
/* ------------------------------------------------------------------ */

/** Most points drawn per contour in a thumbnail; longer ones are thinned. */
const PREVIEW_PTS = 360

function pathFor(r: TraceResult): string {
  let d = ''
  for (const g of r.groups)
    for (const c of g) {
      const pts = c.pts
      if (pts.length < 2) continue
      const step = Math.max(1, Math.ceil(pts.length / PREVIEW_PTS))
      d += `M${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`
      for (let i = step; i < pts.length; i += step) d += `L${pts[i].x.toFixed(1)} ${pts[i].y.toFixed(1)}`
      d += c.closed ? 'Z' : `L${pts[pts.length - 1].x.toFixed(1)} ${pts[pts.length - 1].y.toFixed(1)}`
    }
  return d
}

/** The trace's vectors on its sheet; `photo` puts the scan underneath. */
export function TracePreview({ result, photo = false, className }: { result: TraceResult; photo?: boolean; className?: string }): JSX.Element {
  const d = useMemo(() => pathFor(result), [result])
  const { wMm: w, hMm: h } = result
  const pad = Math.max(w, h) * 0.04
  const filled = result.mode !== 'centerline'
  return (
    <svg className={'tlib-preview' + (className ? ' ' + className : '')} viewBox={`${-pad} ${-pad} ${w + 2 * pad} ${h + 2 * pad}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      <rect className="tlib-preview__sheet" x={0} y={0} width={w} height={h} />
      {photo && result.photo && <image href={result.photo} x={0} y={0} width={w} height={h} preserveAspectRatio="none" className="tlib-preview__photo" />}
      <path d={d} className={'tlib-preview__ink' + (filled ? ' is-filled' : '')} fillRule="evenodd" />
    </svg>
  )
}

/* ------------------------------------------------------------------ */
/* Grid                                                                */
/* ------------------------------------------------------------------ */

const MODE_NAME: Record<VectorMode, string> = { centerline: 'Centerline', outline: 'Outline', layered: 'Layered' }
const SHEET_NAME = { paper: 'Paper', trace: 'Shaper Trace', image: 'Image' } as const

function describe(t: SavedTrace, units: Units): string {
  const r = t.result
  const n = r.groups.length
  const from = r.sheet === 'paper' && r.label ? r.label : r.sheet ? SHEET_NAME[r.sheet] : r.label
  const size = `${fmtLen(r.wMm, units)} × ${fmtLen(r.hMm, units)}`
  return [from, `${n} ${n === 1 ? 'piece' : 'pieces'}`, MODE_NAME[r.mode], size].filter(Boolean).join(' · ')
}

const dateOf = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' })

export interface TraceLibraryGridProps {
  traces: SavedTrace[] | null
  units: Units
  selectedId: string | null
  onSelect: (id: string | null) => void
  onNew: () => void
  /** Use the trace in the host (double-click, or the primary button). Absent: manage only. */
  onUse?: (t: SavedTrace) => void
  useLabel?: string
  /** A host's message about the selected trace (it found nothing it can use in it). */
  note?: string | null
  query?: string
}

export function TraceLibraryGrid({ traces, units, selectedId, onSelect, onNew, onUse, useLabel = 'Use trace', note, query = '' }: TraceLibraryGridProps): JSX.Element {
  const [renaming, setRenaming] = useState(false)
  const [draft, setDraft] = useState('')
  const [askDelete, setAskDelete] = useState(false)
  const selected = traces?.find((t) => t.id === selectedId) ?? null

  useEffect(() => {
    setRenaming(false)
    setAskDelete(false)
  }, [selectedId])

  // A selection that was deleted elsewhere goes away.
  useEffect(() => {
    if (traces && selectedId && !selected) onSelect(null)
  }, [traces, selectedId, selected, onSelect])

  const q = query.trim().toLowerCase()
  const shown = (traces ?? []).filter((t) => !q || t.name.toLowerCase().includes(q))

  const commitRename = () => {
    if (selected) void renameTrace(selected.id, draft)
    setRenaming(false)
  }

  const remove = () => {
    if (!selected) return
    const i = shown.findIndex((t) => t.id === selected.id)
    const next = shown[i + 1] ?? shown[i - 1] ?? null
    void deleteTrace(selected.id)
    onSelect(next?.id ?? null)
  }

  return (
    <div className="tlib-body">
      <ul className="tlib-grid" role="listbox" aria-label="Saved traces">
        <li>
          <button type="button" className="tlib-card tlib-card--new" onClick={onNew}>
            <span className="tlib-card__thumb tlib-card__thumb--new">
              <Ic.IconPlus size={26} />
            </span>
            <span className="tlib-card__name">New trace</span>
            <span className="tlib-card__meta">Paper, Shaper Trace or any image</span>
          </button>
        </li>
        {shown.map((t) => (
          <li key={t.id}>
            <button
              type="button"
              role="option"
              aria-selected={t.id === selectedId}
              className={'tlib-card' + (t.id === selectedId ? ' is-on' : '')}
              onClick={() => onSelect(t.id === selectedId && !onUse ? null : t.id)}
              onDoubleClick={() => onUse?.(t)}
              title={onUse ? `Double-click to ${useLabel.toLowerCase()}` : undefined}
            >
              <span className="tlib-card__thumb">
                <TracePreview result={t.result} />
                {t.result.photo && <img className="tlib-card__photo" src={t.result.photo} alt="" draggable={false} />}
              </span>
              <span className="tlib-card__name">{t.name}</span>
              <span className="tlib-card__meta">{describe(t, units)}</span>
              <span className="tlib-card__meta">{dateOf(t.createdAt)}</span>
            </button>
          </li>
        ))}
      </ul>
      {traces === null && <p className="tlib-hint">Loading your traces…</p>}
      {traces?.length === 0 && (
        <p className="tlib-hint">No saved traces yet. Start one with New trace.</p>
      )}
      {!!traces?.length && !shown.length && <p className="tlib-hint">No traces match “{query}”.</p>}

      <div className={'tlib-bar' + (selected ? ' is-on' : '')} aria-hidden={!selected}>
        {selected && (
          <>
            <div className="tlib-bar__info">
              {renaming ? (
                <input
                  className="tlib-bar__rename"
                  value={draft}
                  autoFocus
                  aria-label="Trace name"
                  onChange={(e) => setDraft(e.target.value)}
                  onBlur={commitRename}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitRename()
                    if (e.key === 'Escape') {
                      e.stopPropagation()
                      setRenaming(false)
                    }
                  }}
                />
              ) : (
                <strong className="tlib-bar__name">{selected.name}</strong>
              )}
              <span className="tlib-bar__meta">{note ?? describe(selected, units)}</span>
            </div>
            {askDelete ? (
              <>
                <span className="tlib-bar__ask">Delete this trace? This can’t be undone.</span>
                <button type="button" className="ss-btn" onClick={() => setAskDelete(false)}>
                  Keep
                </button>
                <button type="button" className="ss-btn tlib-bar__danger" onClick={remove}>
                  <Ic.IconDelete size={16} /> Delete
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="ss-btn"
                  onClick={() => {
                    setDraft(selected.name)
                    setRenaming(true)
                  }}
                >
                  <Ic.IconPencil size={16} /> Rename
                </button>
                <button type="button" className="ss-btn" onClick={() => setAskDelete(true)}>
                  <Ic.IconDelete size={16} /> Delete
                </button>
                {onUse && (
                  <button type="button" className="ss-btn ss-btn--primary" onClick={() => onUse(selected)}>
                    <Ic.IconCheck size={16} /> {useLabel}
                  </button>
                )}
              </>
            )}
          </>
        )}
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Hub                                                                 */
/* ------------------------------------------------------------------ */

export interface TraceHubProps {
  units: Units
  onClose: () => void
  /** Use a trace (new or saved). Return a message to stay open and show it. Absent: library only. */
  onConfirm?: (r: TraceResult) => string | void
  /** The use button's label, here and in Trace ("Add to design", "Add to insert"). */
  confirmLabel?: string
  /** Display mode a new paper scan starts in. */
  defaultMode?: VectorMode
  /** Open on a new trace rather than the library; closing it closes the hub. */
  startNew?: boolean
}

export default function TraceHub({ units, onClose, onConfirm, confirmLabel = 'Add to design', defaultMode, startNew = false }: TraceHubProps): JSX.Element {
  const traces = useTraces()
  const [view, setView] = useState<'library' | 'new'>(startNew ? 'new' : 'library')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const rootRef = useRef<HTMLDivElement>(null)
  /** Traces saved from this hub, so confirming the same one twice (after a refusal) keeps one copy. */
  const saved = useRef(new Set<string>())
  /** The host took the new trace: Trace's close then closes the hub too. */
  const accepted = useRef(false)

  // Fetch Trace while the library is up, so New trace opens without a blank moment.
  useEffect(() => void loadTraceMode(), [])

  const select = (id: string | null) => {
    setSelectedId(id)
    setNote(null)
  }

  /** Confirm in a new trace: keep it, then hand it to the host. */
  const confirmNew = (r: TraceResult): string | void => {
    const sig = traceSignature(r)
    if (!saved.current.has(sig)) {
      saved.current.add(sig)
      void saveTrace(r).then((t) => setSelectedId(t.id))
    }
    if (!onConfirm) return
    const msg = onConfirm(r)
    if (msg) return msg
    accepted.current = true
  }

  // Opened straight on a new trace (the account home), closing it closes the hub.
  const closeNew = () => {
    if (accepted.current || startNew) onClose()
    else setView('library')
  }

  const use = (t: SavedTrace) => {
    if (!onConfirm) return
    const msg = onConfirm(t.result)
    if (msg) {
      setSelectedId(t.id)
      setNote(msg)
    } else onClose()
  }

  // Escape: a new trace backs out to the library once Trace has nothing of its own to close
  // (it handles its sub-modes and intro in the window's capture phase, before this); the library
  // clears its search, then closes. Document capture: after Trace, before the host's handlers.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      e.preventDefault()
      e.stopPropagation()
      if (view === 'new') return closeNew()
      if (query) setQuery('')
      else if (selectedId) select(null)
      else onClose()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  })

  const count = traces?.length ?? 0

  return (
    <>
      <div ref={rootRef} className={'tlib' + (view === 'new' ? ' is-behind' : '')} role="dialog" aria-label="Trace library" aria-hidden={view === 'new'}>
        <button type="button" className="tlib__x" aria-label="Close Trace" onClick={onClose}>
          <Ic.IconClose size={22} />
        </button>
        <div className="tlib__scroll">
          <header className="tlib__head">
            <div className="tlib__kicker">Your</div>
            <h1 className="tlib__title">TRACES</h1>
            <p className="tlib__sub">
              {count ? `${count} saved. ` : ''}
              {onConfirm ? 'Pick a trace to use it again, or trace a new drawing.' : 'Every trace you make is kept here for any feature to use.'}
            </p>
            {count > 0 && (
              <label className="tlib__search">
                <Ic.IconSearch size={16} />
                <input type="search" placeholder="Search traces" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search traces" />
              </label>
            )}
          </header>
          <TraceLibraryGrid
            traces={traces}
            units={units}
            selectedId={selectedId}
            onSelect={select}
            onNew={() => {
              accepted.current = false
              setView('new')
            }}
            onUse={onConfirm ? use : undefined}
            useLabel={confirmLabel}
            note={note}
            query={query}
          />
        </div>
      </div>
      {view === 'new' && (
        <Suspense fallback={null}>
          <TraceMode units={units} onClose={closeNew} onConfirm={confirmNew} confirmLabel={onConfirm ? confirmLabel : 'Save trace'} defaultMode={defaultMode} skipWelcome />
        </Suspense>
      )}
    </>
  )
}
