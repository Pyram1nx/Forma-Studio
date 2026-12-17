// Customize's colour chooser: a swatch button that opens the preset palette (Systainer RAL colours
// and tool brands, colorPresets.ts), a custom colour well, and reset. Used for the case's parts and
// for the shapes of uploaded lid art. The brands are many: a search field filters them (by brand,
// colour name or group), and the swatches scroll under it.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { COLOR_PRESETS, COLOR_POP as POP, presetFor, type ColorPreset } from './colorPresets'
import { focusSearch } from '../../ui/focusSearch'


export interface ColorChooserProps {
  /** What it colours, for labels ("Lid", "3 shapes"). */
  label: string
  value: string
  /** The selection holds several colours: the button shows that, and no swatch is ticked. */
  mixed?: boolean
  /**
   * A colour picked. `done` false while the custom well is being dragged (show it live), true once
   * it's chosen (one undo step).
   */
  onPick: (color: string, done: boolean) => void
  /** Back to the default; left out when there's nothing to reset. */
  onReset?: () => void
  resetLabel?: string
  className?: string
}

/** A group's swatches in runs: one brand's colours together, any other colour on its own. */
function clusters(colors: ColorPreset[]): ColorPreset[][] {
  const out: ColorPreset[][] = []
  for (const c of colors) {
    const last = out[out.length - 1]
    if (c.brand && last?.[0].brand === c.brand) last.push(c)
    else out.push([c])
  }
  return out
}

/** Lower case without accents, so "wurth" finds Würth and "lagler" Lägler. */
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** The presets matching a search (every one for none), groups with no match left out. */
function filtered(query: string) {
  const q = fold(query.trim())
  if (!q) return COLOR_PRESETS
  return COLOR_PRESETS.map((g) => ({
    ...g,
    colors: g.colors.filter((c) => fold(`${c.name} ${c.brand ?? ''} ${g.label}`).includes(q)),
  })).filter((g) => g.colors.length)
}

const describe = (hex: string) => {
  const p = presetFor(hex)
  return p ? `${p.name}${p.note ? ` (${p.note})` : ''}` : hex
}

export default function ColorChooser({ label, value, mixed, onPick, onReset, resetLabel = 'reset', className }: ColorChooserProps) {
  const [open, setOpen] = useState(false)
  const btn = useRef<HTMLButtonElement>(null)
  const pop = useRef<HTMLDivElement>(null)
  const well = useRef<HTMLInputElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  // The hovered (or focused) swatch's name, over it, in the palette's frame.
  const [tip, setTip] = useState<{ c: ColorPreset; x: number; y: number } | null>(null)
  const showTip = (el: HTMLElement, c: ColorPreset) => {
    const p = pop.current?.getBoundingClientRect()
    const r = el.getBoundingClientRect()
    if (p) setTip({ c, x: r.left + r.width / 2 - p.left, y: r.top - p.top })
  }

  // Placed under the button, right-aligned to it; flipped above when there's no room below. Its
  // search takes the focus on desktop, so typing filters at once.
  useLayoutEffect(() => {
    if (!open) return
    const b = btn.current?.getBoundingClientRect()
    const p = pop.current
    if (!b || !p) return
    const w = p.offsetWidth
    const h = p.offsetHeight
    const left = Math.max(8, Math.min(window.innerWidth - w - 8, b.right - w))
    let top = b.bottom + 6
    if (top + h > window.innerHeight - 8) top = Math.max(8, b.top - 6 - h)
    setPos({ left, top })
    focusSearch(search.current)
  }, [open])

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node
      if (pop.current?.contains(t) || btn.current?.contains(t)) return
      setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      setOpen(false)
      btn.current?.focus()
    }
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [open])

  // The custom well commits when its picker closes ('change'); 'input' only shows it live.
  const pickRef = useRef(onPick)
  useEffect(() => {
    pickRef.current = onPick
  })
  useEffect(() => {
    const el = well.current
    if (!el) return
    const onChange = () => pickRef.current(el.value, true)
    el.addEventListener('change', onChange)
    return () => el.removeEventListener('change', onChange)
  }, [open])

  const cur = value.toLowerCase()
  const groups = filtered(query)
  return (
    <>
      <button
        ref={btn}
        type="button"
        className={'sys-chooser' + (mixed ? ' is-mixed' : '') + (className ? ' ' + className : '')}
        style={mixed ? undefined : { background: value }}
        aria-label={`${label} colour: ${mixed ? 'several' : describe(value)}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={mixed ? 'Several colours' : describe(value)}
        onClick={() => {
          // Each opening starts with every colour.
          if (!open) setQuery('')
          setOpen((o) => !o)
        }}
      />
      {open &&
        createPortal(
          <div
            ref={pop}
            className={POP}
            role="dialog"
            aria-label={`${label} colour`}
            style={pos ? { left: pos.left, top: pos.top } : { left: -9999, top: 0 }}
            onPointerDown={(e) => e.stopPropagation()}
          >
            <input
              ref={search}
              type="search"
              className="sys-swatches__search"
              placeholder="Search colours and brands"
              aria-label="Search colours and brands"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setTip(null)
              }}
            />
            <div className="sys-swatches__scroll" onScroll={() => setTip(null)}>
              {groups.map((g) => (
                <div key={g.label} className="sys-swatches__group">
                  <div className="sys-swatches__label">{g.label}</div>
                  <div className={'sys-swatches__grid' + (g.colors.some((c) => c.brand) ? ' is-brands' : '')}>
                    {clusters(g.colors).map((cs) => (
                      <span key={cs[0].name} className="sys-swatches__brand" role="group" aria-label={cs[0].brand ?? cs[0].name}>
                        {cs.map((c) => (
                          <button
                            key={c.hex + c.name}
                            type="button"
                            className={'sys-swatch' + (!mixed && c.hex === cur ? ' is-on' : '')}
                            style={{ background: c.hex }}
                            aria-label={c.name}
                            aria-pressed={!mixed && c.hex === cur}
                            onPointerEnter={(e) => showTip(e.currentTarget, c)}
                            onPointerLeave={() => setTip(null)}
                            onFocus={(e) => showTip(e.currentTarget, c)}
                            onBlur={() => setTip(null)}
                            onClick={() => {
                              onPick(c.hex, true)
                              setOpen(false)
                            }}
                          />
                        ))}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
              {!groups.length && <div className="ss-muted sys-swatches__none">No colours match “{query.trim()}”.</div>}
            </div>
            {tip && (
              <div className="sys-swatches__tip" role="tooltip" style={{ left: tip.x, top: tip.y }}>
                {tip.c.name}
                {(tip.c.note || tip.c.approx) && <span>{[tip.c.note, tip.c.approx && 'approx.'].filter(Boolean).join(' · ')}</span>}
              </div>
            )}
            <div className="sys-swatches__foot">
              <label className="sys-swatches__custom" title="Any colour">
                <input ref={well} type="color" value={mixed ? '#808080' : cur} aria-label="Custom colour" onChange={(e) => onPick(e.target.value, false)} />
                <span>Custom</span>
              </label>
              <span className="sys-swatches__name">{mixed ? 'Several colours' : (presetFor(cur)?.name ?? cur)}</span>
              {onReset && (
                <button
                  type="button"
                  className="dt-link sys-link"
                  onClick={() => {
                    onReset()
                    setOpen(false)
                  }}
                >
                  {resetLabel}
                </button>
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  )
}
