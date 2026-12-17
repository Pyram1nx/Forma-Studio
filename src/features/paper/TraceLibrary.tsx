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
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { JSX, MouseEvent as ReactMouseEvent } from 'react'
import type { Units } from '../../model/types'
import { fmtLen } from '../../model/factory'
import * as Ic from '../../ui/icons'
import type { TraceResult } from './TraceMode'
import type { VectorMode } from './trace'
import { deleteTraces, renameTrace, restoreTraces, saveTrace, traceSignature, useTraces, type SavedTrace } from './traceStore'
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
const plural = (n: number) => `${n} ${n === 1 ? 'trace' : 'traces'}`

/** How long a delete can be undone from the bar. */
const UNDO_MS = 8000

export interface TraceLibraryGridProps {
  traces: SavedTrace[] | null
  units: Units
  /** The picked traces' ids, in the order they were picked. */
  selected: string[]
  onSelect: (ids: string[]) => void
  /** Select mode: every card is a checkbox, for importing or deleting several at once. */
  selecting: boolean
  onSelecting: (on: boolean) => void
  onNew: () => void
  /** Use traces in the host (double-click, or the primary button). Absent: manage only. */
  onUse?: (ts: SavedTrace[]) => void
  useLabel?: string
  /** A host's message about the picked traces (it found nothing it can use in them). */
  note?: string | null
  query: string
  onQuery: (q: string) => void
  /** Listen for the library's keys (Delete, Cmd/Ctrl+A). Off while something covers it. */
  active?: boolean
}

export function TraceLibraryGrid({
  traces,
  units,
  selected,
  onSelect,
  selecting,
  onSelecting,
  onNew,
  onUse,
  useLabel = 'Use trace',
  note,
  query,
  onQuery,
  active = true,
}: TraceLibraryGridProps): JSX.Element {
  const [renaming, setRenaming] = useState(false)
  const [draft, setDraft] = useState('')
  const [undo, setUndo] = useState<SavedTrace[] | null>(null)
  const undoTimer = useRef<number | undefined>(undefined)

  const byId = useMemo(() => new Map((traces ?? []).map((t) => [t.id, t])), [traces])
  const picked = selected.map((id) => byId.get(id)).filter((t): t is SavedTrace => !!t)
  const single = !selecting && picked.length === 1 ? picked[0] : null
  const pickedSet = new Set(selected)

  const q = query.trim().toLowerCase()
  const shown = (traces ?? []).filter((t) => !q || t.name.toLowerCase().includes(q))
  const allShown = shown.length > 0 && shown.every((t) => pickedSet.has(t.id))

  useEffect(() => setRenaming(false), [single?.id])

  // Picks that were deleted (here or in another page) go away.
  useEffect(() => {
    if (traces && picked.length !== selected.length) onSelect(picked.map((t) => t.id))
  }, [traces, picked, selected.length, onSelect])

  useEffect(() => () => window.clearTimeout(undoTimer.current), [])

  const toggle = (id: string) => onSelect(pickedSet.has(id) ? selected.filter((x) => x !== id) : [...selected, id])

  const clickCard = (t: SavedTrace, e: ReactMouseEvent) => {
    if (selecting) return toggle(t.id)
    // Cmd/Ctrl/Shift-click starts a multiple selection from the trace already picked.
    if (e.metaKey || e.ctrlKey || e.shiftKey) {
      onSelecting(true)
      return toggle(t.id)
    }
    onSelect(single?.id === t.id && !onUse ? [] : [t.id])
  }

  const selectAll = () => onSelect(allShown ? selected.filter((id) => !shown.some((t) => t.id === id)) : [...new Set([...selected, ...shown.map((t) => t.id)])])

  const commitRename = () => {
    if (single) void renameTrace(single.id, draft)
    setRenaming(false)
  }

  /** Delete the picked traces at once; the bar offers Undo for a few seconds. */
  const remove = () => {
    if (!picked.length) return
    const gone = picked
    void deleteTraces(gone.map((t) => t.id))
    onSelect([])
    setUndo(gone)
    window.clearTimeout(undoTimer.current)
    undoTimer.current = window.setTimeout(() => setUndo(null), UNDO_MS)
  }

  const restore = () => {
    if (!undo) return
    const back = undo
    // Pick them again once they are back in the list (a pick of a missing trace is dropped).
    void restoreTraces(back).then(() => {
      onSelect(back.map((t) => t.id))
      if (back.length > 1) onSelecting(true)
    })
    setUndo(null)
    window.clearTimeout(undoTimer.current)
  }

  // Delete/Backspace deletes the picked traces; Cmd/Ctrl+A picks every shown trace.
  const keys = useRef({ remove, selectAll, onSelecting, shown })
  keys.current = { remove, selectAll, onSelecting, shown }
  useEffect(() => {
    if (!active) return
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault()
        keys.current.remove()
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a' && keys.current.shown.length) {
        e.preventDefault()
        keys.current.onSelecting(true)
        keys.current.selectAll()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [active])

  const count = traces?.length ?? 0
  const barOn = selecting || picked.length > 0 || !!undo
  const n = picked.length

  return (
    <div className={'tlib-body' + (selecting ? ' is-selecting' : '')}>
      {count > 0 && (
        <div className="tlib-tools">
          <label className="tlib-tools__search">
            <Ic.IconSearch size={16} />
            <input type="search" placeholder="Search traces" value={query} onChange={(e) => onQuery(e.target.value)} aria-label="Search traces" />
          </label>
          <span className="tlib-tools__count">{selecting ? `${n} of ${plural(count)} selected` : plural(count)}</span>
          {selecting && (
            <button type="button" className="tlib-chip" onClick={selectAll} disabled={!shown.length}>
              {allShown ? 'Select none' : 'Select all'}
            </button>
          )}
          <button
            type="button"
            className={'tlib-chip tlib-chip--toggle' + (selecting ? ' is-on' : '')}
            aria-pressed={selecting}
            onClick={() => {
              if (selecting) onSelect(picked.length > 1 ? [] : selected)
              onSelecting(!selecting)
            }}
          >
            {selecting ? (
              'Done'
            ) : (
              <>
                <Ic.IconCheck size={15} /> Select
              </>
            )}
          </button>
        </div>
      )}

      <ul className="tlib-grid" role="listbox" aria-label="Saved traces" aria-multiselectable={selecting}>
        <li>
          <button type="button" className="tlib-card tlib-card--new" onClick={onNew} disabled={selecting}>
            <span className="tlib-card__thumb tlib-card__thumb--new">
              <span className="tlib-card__plus">
                <Ic.IconPlus size={24} />
              </span>
            </span>
            <span className="tlib-card__name">New trace</span>
            <span className="tlib-card__meta">Paper, Shaper Trace or any image</span>
          </button>
        </li>
        {shown.map((t) => {
          const on = pickedSet.has(t.id)
          return (
            <li key={t.id}>
              <button
                type="button"
                role="option"
                aria-selected={on}
                className={'tlib-card' + (on ? ' is-on' : '')}
                onClick={(e) => clickCard(t, e)}
                onDoubleClick={() => !selecting && onUse?.([t])}
                title={selecting ? undefined : onUse ? `Double-click to ${useLabel.toLowerCase()}` : undefined}
              >
                <span className="tlib-card__thumb">
                  <TracePreview result={t.result} />
                  {t.result.photo && <img className="tlib-card__photo" src={t.result.photo} alt="" draggable={false} />}
                  <span
                    className="tlib-card__check"
                    aria-hidden="true"
                    onClick={(e) => {
                      // The tick (shown on hover) starts select mode from any card.
                      if (selecting) return
                      e.stopPropagation()
                      onSelecting(true)
                      if (!on) onSelect([...selected, t.id])
                    }}
                  >
                    <Ic.IconCheck size={14} />
                  </span>
                </span>
                <span className="tlib-card__name">{t.name}</span>
                <span className="tlib-card__meta">{describe(t, units)}</span>
                <span className="tlib-card__meta">{dateOf(t.createdAt)}</span>
              </button>
            </li>
          )
        })}
      </ul>
      {traces === null && <p className="tlib-hint">Loading traces…</p>}
      {traces?.length === 0 && <p className="tlib-hint">No saved traces yet. Start one with New trace.</p>}
      {!!traces?.length && !shown.length && <p className="tlib-hint">No traces match “{query}”.</p>}

      <div className={'tlib-bar' + (barOn ? ' is-on' : '')} aria-hidden={!barOn}>
        {single ? (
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
                <strong className="tlib-bar__name">{single.name}</strong>
              )}
              <span className={'tlib-bar__meta' + (note ? ' is-note' : '')}>{note ?? describe(single, units)}</span>
            </div>
            <button
              type="button"
              className="ss-btn"
              onClick={() => {
                setDraft(single.name)
                setRenaming(true)
              }}
            >
              <Ic.IconPencil size={16} /> Rename
            </button>
            <button type="button" className="ss-btn tlib-bar__danger" onClick={remove}>
              <Ic.IconDelete size={16} /> Delete
            </button>
            {onUse && (
              <button type="button" className="ss-btn ss-btn--primary" onClick={() => onUse([single])}>
                <Ic.IconCheck size={16} /> {useLabel}
              </button>
            )}
          </>
        ) : undo && !n ? (
          <>
            <div className="tlib-bar__info">
              <strong className="tlib-bar__name">{undo.length === 1 ? `Deleted “${undo[0].name}”` : `Deleted ${plural(undo.length)}`}</strong>
            </div>
            <button type="button" className="ss-btn" onClick={restore}>
              <Ic.IconUndo size={16} /> Undo
            </button>
          </>
        ) : selecting || n > 0 ? (
          <>
            <div className="tlib-bar__info">
              <strong className="tlib-bar__name">
                <span className="tlib-bar__count">{n}</span> {n === 1 ? 'trace' : 'traces'} selected
              </strong>
              <span className={'tlib-bar__meta' + (note ? ' is-note' : '')}>
                {note ?? (n ? (onUse ? `${useLabel} together, or delete them.` : 'Delete them in one go.') : 'Click traces to select them.')}
              </span>
            </div>
            <button type="button" className="ss-btn tlib-bar__danger" onClick={remove} disabled={!n}>
              <Ic.IconDelete size={16} /> Delete{n > 1 ? ` ${n}` : ''}
            </button>
            {onUse && (
              <button type="button" className="ss-btn ss-btn--primary" onClick={() => onUse(picked)} disabled={!n}>
                <Ic.IconCheck size={16} /> {useLabel}
                {n > 1 ? ` (${n})` : ''}
              </button>
            )}
          </>
        ) : null}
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
  const [selected, setSelected] = useState<string[]>([])
  const [selecting, setSelecting] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const rootRef = useRef<HTMLDivElement>(null)
  /** Traces saved from this hub, so confirming the same one twice (after a refusal) keeps one copy. */
  const saved = useRef(new Set<string>())
  /** The host took the new trace: Trace's close then closes the hub too. */
  const accepted = useRef(false)

  // Fetch Trace while the library is up, so New trace opens without a blank moment.
  useEffect(() => void loadTraceMode(), [])

  const select = useCallback((ids: string[]) => {
    setSelected(ids)
    setNote(null)
  }, [])

  /** Confirm in a new trace: keep it, then hand it to the host. */
  const confirmNew = (r: TraceResult): string | void => {
    const sig = traceSignature(r)
    if (!saved.current.has(sig)) {
      saved.current.add(sig)
      void saveTrace(r).then((t) => {
        setSelecting(false)
        setSelected([t.id])
      })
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

  /** Hand the picked traces to the host, one after another. Closes once any of them was taken. */
  const use = (ts: SavedTrace[]) => {
    if (!onConfirm || !ts.length) return
    let took = 0
    let msg: string | null = null
    for (const t of ts) {
      const m = onConfirm(t.result)
      if (m) msg ??= m
      else took++
    }
    if (took) return onClose()
    setSelected(ts.map((t) => t.id))
    setNote(ts.length > 1 ? `None of these can be used here. ${msg}` : msg)
  }

  // Escape: a new trace backs out to the library once Trace has nothing of its own to close
  // (it handles its sub-modes and intro in the window's capture phase, before this); the library
  // clears its search, then select mode or the pick, then closes. Document capture: after Trace,
  // before the host's handlers.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      // Renaming: the field's own Escape cancels the rename.
      if ((e.target as HTMLElement | null)?.classList?.contains('tlib-bar__rename')) return
      e.preventDefault()
      e.stopPropagation()
      if (view === 'new') return closeNew()
      if (query) setQuery('')
      else if (selecting) {
        setSelecting(false)
        select([])
      } else if (selected.length) select([])
      else onClose()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  })

  return (
    <>
      <div ref={rootRef} className={'tlib' + (view === 'new' ? ' is-behind' : '')} role="dialog" aria-label="Trace library" aria-hidden={view === 'new'}>
        <button type="button" className="tlib__x" aria-label="Close Trace" onClick={onClose}>
          <Ic.IconClose size={22} />
        </button>
        <div className="tlib__scroll">
          <header className="tlib__head">
            <h1 className="tlib__title forma-wordmark">TRACE</h1>
            <p className="tlib__sub">{onConfirm ? 'Pick saved traces to use again, or trace a new drawing.' : 'Every trace you make is kept here for any feature to use.'}</p>
          </header>
          <TraceLibraryGrid
            traces={traces}
            units={units}
            selected={selected}
            onSelect={select}
            selecting={selecting}
            onSelecting={setSelecting}
            onNew={() => {
              accepted.current = false
              setView('new')
            }}
            onUse={onConfirm ? use : undefined}
            useLabel={confirmLabel}
            note={note}
            query={query}
            onQuery={setQuery}
            active={view === 'library'}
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
