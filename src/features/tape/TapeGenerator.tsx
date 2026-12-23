// Tape generator: printable ShaperTape-style domino strips (or a full sticker sheet) with a live
// preview, SVG / PDF download and a print path that prints only the sheet, at 100% scale.
// Domino rules and sources: see tapeGeometry.ts. What is remembered, and presets: tapeStore.ts.
import { useEffect, useId, useMemo, useState, type ReactNode } from 'react'
import { downloadBlob } from '../../io/projectFile'
import type { Units } from '../../model/types'
import { NumField } from '../../editor/Panels'
import * as Ic from '../../ui/icons'
import { onRemoteSetting, SYNCED_SETTINGS } from '../../storage/space'
import { DOMINO_COUNT, PAGE_SIZES, layoutTape, type TapeMode, type TapeOptions } from './tapeGeometry'
import { addTapePreset, loadTapeOptions, parseTapeOptions, putTapePreset, rememberTapeOptions, removeTapePreset, sameTape, useTapePresets } from './tapeStore'
import { tapePdf } from './tapePdf'
import { tapeSvg } from './tapeSvg'
import './tape.css'

function randomSeed(): string {
  const a = new Uint32Array(1)
  crypto.getRandomValues(a)
  return a[0].toString(36).padStart(6, '0').slice(-6)
}

function fileStem(o: TapeOptions, first: number): string {
  const seed = o.seed.replace(/[^a-z0-9_-]+/gi, '-').replace(/^-+|-+$/g, '') || 'tape'
  return `domino-tape-${seed}-${first}`
}

/** Print only the sheet: a hidden frame holding the SVG at its physical size, @page sized to match. */
function printSheet(svg: string, w: number, h: number) {
  const frame = document.createElement('iframe')
  frame.setAttribute('aria-hidden', 'true')
  frame.className = 'tape-print-frame'
  document.body.appendChild(frame)
  const win = frame.contentWindow
  const doc = frame.contentDocument
  if (!win || !doc) {
    frame.remove()
    return
  }
  doc.open()
  doc.write(
    `<!doctype html><html><head><meta charset="utf-8"><title>Domino tape</title><style>` +
      `@page{size:${w}mm ${h}mm;margin:0}` +
      `html,body{margin:0;padding:0;background:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact}` +
      `svg{display:block;width:${w}mm;height:${h}mm}` +
      `</style></head><body>${svg}</body></html>`,
  )
  doc.close()
  let done = false
  const cleanup = () => {
    if (done) return
    done = true
    frame.remove()
  }
  win.addEventListener('afterprint', () => setTimeout(cleanup, 0))
  // Give the frame a tick to lay out, then print. Fallback cleanup in case afterprint never fires.
  setTimeout(() => {
    win.focus()
    win.print()
    setTimeout(cleanup, 60_000)
  }, 50)
}

// ---------- Parts ----------

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="ss-field tape-field" role="group" aria-label={label}>
      <span className="ss-label">{label}</span>
      {children}
    </div>
  )
}

function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: { v: T; label: ReactNode }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="ss-seg tape-seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.v} type="button" aria-pressed={value === o.v} onClick={() => onChange(o.v)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** Three dominoes to a row: strips with cut lines between them, or loose on a sheet. */
function KindArt({ mode }: { mode: TapeMode }) {
  return (
    <svg viewBox="0 0 96 56" aria-hidden="true">
      <rect className="tape-kind__paper" x="8" y="3" width="80" height="50" rx="3" />
      {[0, 1, 2].map((r) => (
        <g key={r}>
          {mode === 'strips' && <rect className="tape-kind__cut" x="13" y={8 + r * 14} width="70" height="12" />}
          {[0, 1, 2].map((c) => (
            <rect key={c} className="tape-kind__domino" x={16 + c * 22} y={10.5 + r * 14} width="20" height="7" rx="1.5" />
          ))}
        </g>
      ))}
    </svg>
  )
}

const KINDS: { mode: TapeMode; title: string; text: string }[] = [
  { mode: 'strips', title: 'Strips', text: 'Plain paper: cut out and tape down' },
  { mode: 'sheet', title: 'Sticker sheet', text: 'Label paper: fills the whole page' },
]

/** Saved presets: pick one, keep the current settings as one, or bring one up to date. */
function Presets({ opts, onPick }: { opts: TapeOptions; onPick: (o: TapeOptions) => void }) {
  const presets = useTapePresets()
  const [picked, setPicked] = useState<string | null>(null)
  const [naming, setNaming] = useState(false)
  // The one in use: the one these settings are, else the one they were changed from.
  const match = presets.find((p) => p.id === picked && sameTape(p.options, opts)) ?? presets.find((p) => sameTape(p.options, opts))
  const from = match ?? presets.find((p) => p.id === picked)
  const changed = !!from && !match

  return (
    <section className="tape-group">
      <div className="tape-group__head">
        <h2 className="ss-section-title">presets</h2>
        {!naming && !match && (
          <button type="button" className="ss-btn ss-btn--sm" onClick={() => setNaming(true)}>
            <Ic.IconPlus size={12} /> Save preset
          </button>
        )}
      </div>
      {naming && (
        <form
          className="tape-row"
          onSubmit={(e) => {
            e.preventDefault()
            const name = String(new FormData(e.currentTarget).get('name') ?? '')
            setPicked(addTapePreset(name, opts).id)
            setNaming(false)
          }}
          onKeyDown={(e) => e.key === 'Escape' && setNaming(false)}
        >
          <span className="ss-input tape-grow">
            <input name="name" type="text" aria-label="Preset name" placeholder="Name, such as Workshop strips" maxLength={60} autoFocus />
          </span>
          <button type="submit" className="ss-btn ss-btn--sm ss-btn--primary">
            Save
          </button>
          <button type="button" className="ss-btn ss-btn--sm" onClick={() => setNaming(false)}>
            Cancel
          </button>
        </form>
      )}
      {presets.length > 0 ? (
        <ul className="tape-presets">
          {presets.map((p) => (
            <li key={p.id} className={'tape-preset' + (from?.id === p.id ? ' is-on' : '')}>
              <button
                type="button"
                className="tape-preset__pick"
                aria-pressed={match?.id === p.id}
                onClick={() => {
                  setPicked(p.id)
                  onPick(p.options)
                }}
              >
                {p.name}
                {changed && from.id === p.id && <span className="tape-preset__edited"> · changed</span>}
              </button>
              <button
                type="button"
                className="tape-preset__del"
                aria-label={`Delete preset ${p.name}`}
                title="Delete preset"
                onClick={() => window.confirm(`Delete the preset “${p.name}”?`) && removeTapePreset(p.id)}
              >
                <Ic.IconClose size={14} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        !naming && <p className="tape-hint">Save a setup you print often, to bring it back in one click.</p>
      )}
      {changed && !naming && (
        <button type="button" className="ss-btn ss-btn--sm tape-update" onClick={() => putTapePreset({ ...from, options: opts })}>
          Update “{from.name}”
        </button>
      )}
    </section>
  )
}

// ---------- Page ----------

export default function TapeGenerator({ units = 'mm' }: { units?: Units }) {
  const [opts, setOpts] = useState<TapeOptions>(loadTapeOptions)
  const [more, setMore] = useState(false)
  const moreId = useId()
  const set = (patch: Partial<TapeOptions>) => setOpts((o) => ({ ...o, ...patch }))

  useEffect(() => rememberTapeOptions(opts), [opts])
  // Changed on another device or in another tab.
  useEffect(() => onRemoteSetting(SYNCED_SETTINGS.tape, (raw) => setOpts(parseTapeOptions(raw))), [])

  const layout = useMemo(() => layoutTape(opts), [opts])
  const svg = useMemo(() => tapeSvg(layout), [layout])

  const strips = opts.mode === 'strips'
  const count = layout.dominoes.length
  const first = layout.dominoes[0]?.id ?? opts.start + 1

  // Sheets of this pattern: each takes the next dominoes, so none repeats until they run out.
  const sheets = count ? Math.max(1, Math.floor(DOMINO_COUNT / count)) : 1
  const sheet = count ? Math.floor(opts.start / count) + 1 : 1
  const goSheet = (n: number) => set({ start: (n - 1) * count })

  const downloadSvg = () => downloadBlob(new Blob([svg], { type: 'image/svg+xml' }), fileStem(opts, first) + '.svg')
  const downloadPdf = () => downloadBlob(new Blob([tapePdf(layout) as BlobPart], { type: 'application/pdf' }), fileStem(opts, first) + '.pdf')

  const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
  const summary = `${plural(count, 'domino').replace('dominos', 'dominoes')} · ${plural(layout.rows, strips ? 'strip' : 'row')} of ${layout.perRow}`

  return (
    <div className="tape">
      <header className="home__head">
        <div>
          <h1>Tape generator</h1>
          <p className="ss-muted">Print your own marker tape for Shaper Origin.</p>
        </div>
      </header>

      <div className="tape-layout">
        <section className="tape-stage" aria-label="Sheet preview">
          <div className="tape-stage__info">
            <span className="ss-badge">{layout.problem ?? summary}</span>
          </div>
          <div className="tape-stage__page">
            <div
              className="tape-sheet"
              style={{ aspectRatio: `${layout.w} / ${layout.h}`, ['--ratio' as string]: layout.w / layout.h }}
              role="img"
              aria-label={`Preview: ${summary}`}
              dangerouslySetInnerHTML={{ __html: svg }}
            />
          </div>
          {count > 0 && (
            <div className="tape-pager" role="group" aria-label="Sheet">
              <button type="button" className="ss-btn-round" aria-label="Previous sheet" disabled={sheet <= 1} onClick={() => goSheet(sheet - 1)}>
                <Ic.IconChevronRight className="icon tape-pager__prev" />
              </button>
              <span className="tape-pager__text">
                <strong>
                  Sheet {sheet} of {Math.max(sheets, sheet)}
                </strong>
                <span className="ss-muted">Dominoes {layout.range}</span>
              </span>
              <button type="button" className="ss-btn-round" aria-label="Next sheet" title="Another sheet for the same workspace, with no domino repeated" disabled={sheet >= sheets} onClick={() => goSheet(sheet + 1)}>
                <Ic.IconChevronRight />
              </button>
            </div>
          )}
        </section>

        <aside className="tape-side" aria-label="Tape settings">
          <div className="tape-side__scroll">
            <Presets opts={opts} onPick={setOpts} />

            <section className="tape-group">
              <h2 className="ss-section-title">what to print</h2>
              <div className="tape-kinds" role="group" aria-label="What to print">
                {KINDS.map((k) => (
                  <button key={k.mode} type="button" className="tape-kind" aria-pressed={opts.mode === k.mode} onClick={() => set({ mode: k.mode })}>
                    <KindArt mode={k.mode} />
                    <strong>{k.title}</strong>
                    <span>{k.text}</span>
                  </button>
                ))}
              </div>
              {strips && (
                <div className="tape-pair">
                  <Field label="strips">
                    <NumField
                      kind="count"
                      label="Number of strips"
                      units={units}
                      value={opts.stripCount > 0 ? opts.stripCount : null}
                      placeholder="Fill page"
                      onCommit={(v) => set({ stripCount: Math.max(0, Math.round(v)) })}
                      onClear={() => set({ stripCount: 0 })}
                    />
                  </Field>
                  <Field label="strip length">
                    <NumField
                      label="Strip length"
                      units={units}
                      value={opts.stripLength > 0 ? opts.stripLength : null}
                      placeholder="Full width"
                      onCommit={(v) => set({ stripLength: Math.max(0, v) })}
                      onClear={() => set({ stripLength: 0 })}
                    />
                  </Field>
                </div>
              )}
            </section>

            <section className="tape-group">
              <h2 className="ss-section-title">paper</h2>
              <Seg
                label="Paper size"
                value={opts.page}
                onChange={(page) => set({ page })}
                options={[
                  { v: 'letter', label: PAGE_SIZES.letter.label },
                  { v: 'a4', label: PAGE_SIZES.a4.label },
                  { v: 'custom', label: 'Custom' },
                ]}
              />
              {opts.page === 'custom' && (
                <div className="tape-pair">
                  <NumField label="Paper width" adorn="W" units={units} value={opts.customW} onCommit={(v) => set({ customW: Math.max(20, v) })} />
                  <NumField label="Paper height" adorn="H" units={units} value={opts.customH} onCommit={(v) => set({ customH: Math.max(20, v) })} />
                </div>
              )}
              <Seg
                label="Orientation"
                value={opts.orientation}
                onChange={(orientation) => set({ orientation })}
                options={[
                  { v: 'portrait', label: 'Portrait' },
                  { v: 'landscape', label: 'Landscape' },
                ]}
              />
            </section>

            <section className="tape-group">
              <button type="button" className="tape-more" aria-expanded={more} aria-controls={moreId} onClick={() => setMore(!more)}>
                <span className="ss-section-title">more options</span>
                <Ic.IconChevronDown size={18} />
              </button>
              {more && (
                <div id={moreId} className="tape-group">
                  <div className="tape-pair">
                    <Field label="domino gap">
                      <NumField label="Domino gap" units={units} value={opts.dominoGap} onCommit={(v) => set({ dominoGap: Math.min(50, Math.max(1, v)) })} />
                    </Field>
                    <Field label={strips ? 'strip gap' : 'row gap'}>
                      <NumField label={strips ? 'Strip gap' : 'Row gap'} units={units} value={opts.rowGap} onCommit={(v) => set({ rowGap: Math.min(100, Math.max(0, v)) })} />
                    </Field>
                    <Field label="page margin">
                      <NumField label="Page margin" units={units} value={opts.margin} onCommit={(v) => set({ margin: Math.min(60, Math.max(0, v)) })} />
                    </Field>
                    <Field label="start at domino">
                      <NumField
                        kind="count"
                        label="Start at domino"
                        units={units}
                        value={opts.start + 1}
                        onCommit={(v) => set({ start: Math.min(DOMINO_COUNT, Math.max(1, Math.round(v))) - 1 })}
                      />
                    </Field>
                  </div>
                  <Field label="pattern name">
                    <span className="tape-row">
                      <span className="ss-input tape-grow">
                        <input type="text" aria-label="Pattern name" value={opts.seed} maxLength={40} onChange={(e) => set({ seed: e.target.value, start: 0 })} />
                      </span>
                      <button type="button" className="ss-btn ss-btn--sm" onClick={() => set({ seed: randomSeed(), start: 0 })}>
                        Shuffle
                      </button>
                    </span>
                  </Field>
                  <p className="tape-hint">The same name always prints the same dominoes, so a lost strip can be printed again.</p>
                  <label className="ss-check">
                    <input type="checkbox" checked={opts.footer} onChange={(e) => set({ footer: e.target.checked })} />
                    Print a ruler to check the scale
                  </label>
                </div>
              )}
            </section>
          </div>

          <footer className="tape-side__foot">
            {layout.wrapped && !layout.capped && (
              <p className="tape-warn">This sheet runs past domino {DOMINO_COUNT} and repeats some of sheet 1. Don’t use both in one workspace.</p>
            )}
            {layout.capped && <p className="tape-warn">There are only {DOMINO_COUNT} different dominoes, so the rest of the page stays empty.</p>}
            <p className="tape-hint">
              Print at <strong>100% scale</strong>, not “Fit to page”, on matte paper{opts.footer ? '. Then check the 50 mm ruler.' : '.'}
            </p>
            <button type="button" className="ss-btn ss-btn--primary tape-print" disabled={!count} onClick={() => printSheet(svg, layout.w, layout.h)}>
              <Ic.IconPrint size={18} /> Print sheet
            </button>
            <div className="tape-pair">
              <button type="button" className="ss-btn" disabled={!count} onClick={downloadPdf}>
                <Ic.IconDownload size={16} /> PDF
              </button>
              <button type="button" className="ss-btn" disabled={!count} onClick={downloadSvg}>
                <Ic.IconDownload size={16} /> SVG
              </button>
            </div>
          </footer>
        </aside>
      </div>
    </div>
  )
}
