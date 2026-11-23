// Plan step's panels: the insert's cut settings and its list of cuts, or (with cuts selected)
// Studio's cut properties for them (editor/Panels.tsx PlanPanel). A change of cut type, depth or
// offset here is a Plan override: it changes the cut file only, not the layout Design shows, so the
// dialog asks before the first one and every changed cut stays marked.
import { useState, type ReactNode } from 'react'
import type { CutType, Units } from '../../model/types'
import { MM_PER_IN } from '../../model/types'
import { fmtLen } from '../../model/factory'
import { CUT_TYPES, Floating, NumField } from '../../editor/Panels'
import { IconChevronDown, IconClose, IconCutMixed, IconFlipOffset } from '../../ui/icons'
import { Field } from '../carve3d/fields'
import { CUTTING_BITS, type Evaluation, type Fit, type InsertCut } from './layout'
import LineBitField from './LineBitField'

const typeLabel = (t: CutType) => CUT_TYPES.find((c) => c.id === t)?.label ?? t

/** What a cut's override changes, in words ("Pocket → Outside, 12 → 20 mm deep"). */
function overrideSummary(c: InsertCut, units: Units): string {
  const o = c.override
  if (!o) return ''
  const L = (mm: number) => fmtLen(mm, units)
  const parts: string[] = []
  if (o.type !== undefined) parts.push(`${typeLabel(c.base.type)} → ${typeLabel(o.type)}`)
  if (o.depth !== undefined) parts.push(`${L(c.base.depth ?? 0)} → ${L(o.depth)} deep`)
  if (o.offset !== undefined) parts.push(`offset ${L(o.offset)}`)
  return parts.join(', ')
}

/** Asked before the first Plan override: what it means for the insert. */
export function PlanChangeWarning({ onConfirm, onCancel }: { onConfirm: () => void; onCancel: () => void }) {
  return (
    <div className="sys-plan-warn-layer" onPointerDown={(e) => e.stopPropagation()}>
      <div className="ss-panel sys-plan-warn" role="alertdialog" aria-modal="true" aria-labelledby="sys-plan-warn-title" aria-describedby="sys-plan-warn-body">
        <strong id="sys-plan-warn-title">Change how this cuts?</strong>
        <div id="sys-plan-warn-body" className="sys-plan-warn__body">
          <p>Plan changes the cut file only. Design’s 3D and 2D views keep showing the layout as you placed it, so the insert will be cut differently from what you see there.</p>
          <p>A pocket made shallower leaves the gear standing proud; a deeper one, or a different cut type, changes the foam round it. Changed cuts are marked, and you can reset them to the layout at any time.</p>
        </div>
        <div className="sys-plan-warn__actions">
          <button type="button" className="ss-btn ss-btn--sm" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="ss-btn ss-btn--primary ss-btn--sm" autoFocus onClick={onConfirm}>
            Change cut
          </button>
        </div>
      </div>
    </div>
  )
}

/** The patch a cut properties control asks for, applied to every selected cut. */
export type CutPatch = { type?: CutType; depth?: number | ((cur: number) => number); offset?: number }

interface PanelProps {
  cuts: InsertCut[]
  selected: string[]
  ev: Evaluation
  fit: Fit
  units: Units
  onSelect: (keys: string[]) => void
  onPatch: (keys: string[], patch: CutPatch) => void
  onReset: (keys: string[]) => void
  onLayout: (patch: { bitId?: string; fit?: Fit }) => void
  /** Set the bit of these placed items' on-line cuts (a layout change: Design shows it too). */
  onLineBit: (itemUids: string[], dia: number, bitId: string | undefined) => void
}

export function PlanSettingsPanel({ cuts, selected, ev, fit, units, onSelect, onReset, onLayout }: PanelProps) {
  const L = (mm: number) => fmtLen(mm, units)
  const changed = cuts.filter((c) => c.override)
  return (
    <div className="ss-panel sys-panel" aria-label="Cut settings" inert={selected.length > 0}>
      <div className="ss-panel__header">plan</div>
      <Field label="cutter">
        <select className="ss-select" aria-label="Cutter" title={ev.bit.name} value={ev.bit.id} onChange={(e) => onLayout({ bitId: e.target.value })}>
          {CUTTING_BITS.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="fit">
        <select className="ss-select" aria-label="Fit" value={fit} onChange={(e) => onLayout({ fit: e.target.value as Fit })}>
          {(['standard', 'roomy', 'loose'] as Fit[]).map((f) => (
            <option key={f} value={f}>
              {f[0].toUpperCase() + f.slice(1)}
            </option>
          ))}
        </select>
      </Field>
      {changed.length > 0 && (
        <div className="c3d-warn sys-plan-changed">
          {changed.length} cut{changed.length === 1 ? '' : 's'} changed here no longer match{changed.length === 1 ? 'es' : ''} the Design layout.
          <button type="button" className="dt-link sys-link" title="Put every cut back as the layout gives it" onClick={() => onReset(changed.map((c) => c.key))}>
            reset all
          </button>
        </div>
      )}
      <div className="ss-field">
        <span className="ss-label">cuts</span>
        <ul className="sys-list sys-plan-cuts">
          {cuts.map((c) => (
            <li key={c.key} className={'sys-list__row' + (selected.includes(c.key) ? ' is-selected' : '') + (c.override ? ' is-changed' : '')}>
              <button
                type="button"
                className="sys-list__name"
                onClick={(e) => onSelect(e.shiftKey || e.metaKey ? (selected.includes(c.key) ? selected.filter((k) => k !== c.key) : [...selected, c.key]) : [c.key])}
                title={c.override ? `Changed in Plan: ${overrideSummary(c, units)}` : `${c.shape.name}: select to see its cut path`}
              >
                <span className="sys-list__label">
                  {c.override && <span className="sys-dot sys-dot--warn" aria-label="Changed in Plan" />}
                  {c.itemUid == null ? 'Outline' : c.shape.name.replace(/ · [^·]+$/, '')}
                </span>
                <span className="ss-muted">
                  {typeLabel(c.shape.cut.type)} · {L(c.shape.cut.depth ?? 0)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
      <span className="sys-panel__note">Select cuts on the sheet (⇧ adds) to see their cut paths and change them.</span>
    </div>
  )
}

export function CutPropertiesPanel({ cuts, selected, ev, units, onSelect, onPatch, onReset, onLayout, onLineBit }: PanelProps) {
  const [open, setOpen] = useState(false)
  const [typeBtn, setTypeBtn] = useState<HTMLButtonElement | null>(null)
  const sel = cuts.filter((c) => selected.includes(c.key))
  if (!sel.length) return null
  const L = (mm: number) => fmtLen(mm, units)
  const keys = sel.map((c) => c.key)
  const first = sel[0].shape.cut
  const same = <K extends 'type' | 'depth' | 'offset'>(k: K) => (sel.every((c) => c.shape.cut[k] === first[k]) ? first[k] : null)
  const type = same('type') as CutType | null
  const depth = same('depth') as number | null
  const offset = same('offset') as number | null
  const cur = CUT_TYPES.find((t) => t.id === type)
  const step = units === 'in' ? MM_PER_IN / 16 : 0.5
  const changed = sel.filter((c) => c.override)
  // What the changed depths do to the foam, in the panel as Studio warns of a too-deep cut.
  const through = sel.some((c) => c.shape.cut.type !== 'guide' && (c.shape.cut.depth ?? 0) > ev.thickness + 1e-6 && c.itemUid != null)
  const shallow = sel.some((c) => c.itemUid != null && c.shape.cut.depth != null && c.base.depth != null && c.shape.cut.depth < c.base.depth - 1e-6)
  // On-line cuts have their own bit (checked in its field); the insert's cutter cuts the rest.
  const lines = sel.every((c) => c.line)
  const lineDia = lines && sel.every((c) => Math.abs(c.line!.bitDia - sel[0].line!.bitDia) < 1e-6) ? sel[0].line!.bitDia : null
  const tooDeep = sel.some((c) => !c.line && (c.shape.cut.depth ?? 0) > ev.bit.fluteLength + 1e-6)
  const name = sel.length === 1 ? (sel[0].itemUid == null ? 'Outline' : sel[0].shape.name.replace(/ · [^·]+$/, '')) : `${sel.length} cuts`
  const warn = (text: ReactNode) => <div className="plan-warn sys-plan__warn">{text}</div>

  return (
    <div className="ss-panel sys-panel sys-cutprops" aria-label="Cut properties">
      <div className="ss-panel__header sys-panel__header">
        <span className="sys-panel__title">{name}</span>
        <button type="button" className="sys-panel__close" aria-label="Back to the plan settings" title="Back to the plan settings (Esc)" onClick={() => onSelect([])}>
          <IconClose size={14} />
        </button>
      </div>
      {changed.length > 0 && (
        <div className="c3d-warn sys-plan-changed" role="status">
          <strong>Doesn’t match Design.</strong>{' '}
          {sel.length === 1 ? `${overrideSummary(changed[0], units)}. ` : `${changed.length} of these cuts are changed. `}
          Design’s view doesn’t show this, so it will cut differently from the layout.
          <button type="button" className="dt-link sys-link" title="Put the cut back as the layout gives it" onClick={() => onReset(changed.map((c) => c.key))}>
            reset to Design
          </button>
        </div>
      )}
      <Field label="cut type">
        <div className="cut-type-select">
          <button
            type="button"
            ref={setTypeBtn}
            className={'cut-type-select__btn' + (open ? ' is-open' : '')}
            aria-haspopup="listbox"
            aria-expanded={open}
            aria-label={`Cut type: ${cur?.label ?? 'mixed'}`}
            onClick={() => setOpen(!open)}
          >
            {cur?.icon ?? <IconCutMixed size={18} />}
            <span>{cur?.label ?? 'mixed'}</span>
            <IconChevronDown size={16} className={'icon cut-type-select__chev' + (open ? ' is-open' : '')} />
          </button>
          {open && typeBtn && (
            <Floating anchor={typeBtn} side="left" className="cut-type-menu sys-cut-type-menu" onDismiss={() => setOpen(false)}>
              {CUT_TYPES.map((t) => (
                <button
                  type="button"
                  key={t.id}
                  className={'cut-type-menu__item' + (t.id === type ? ' is-active' : '')}
                  aria-current={t.id === type}
                  onClick={() => {
                    setOpen(false)
                    if (t.id !== type) onPatch(keys, { type: t.id })
                  }}
                >
                  {t.icon}
                  <span>{t.label}</span>
                </button>
              ))}
            </Floating>
          )}
        </div>
      </Field>
      {type !== 'guide' && (
        <>
          <Field label="depth">
            <div className="stepper">
              <button type="button" aria-label="Decrease depth" onClick={() => onPatch(keys, { depth: (d) => Math.max(step, d - step) })}>
                −
              </button>
              <NumField
                label="Depth"
                value={depth}
                units={units}
                step={step}
                placeholder="mixed"
                suffix=""
                onCommit={(v) => v > 0 && v !== depth && onPatch(keys, { depth: v })}
                className="stepper__input"
              />
              <button type="button" aria-label="Increase depth" onClick={() => onPatch(keys, { depth: (d) => d + step })}>
                +
              </button>
            </div>
            {through && warn(`Deeper than the ${L(ev.thickness)} foam: it cuts right through.`)}
            {shallow && warn('Shallower than the layout: the gear will stand proud of its pocket.')}
            {tooDeep && warn(`Deeper than the ${ev.bit.name} flute (${L(ev.bit.fluteLength)}).`)}
          </Field>
          <Field label="offset">
            <div className="offset-field">
              <button type="button" className="offset-field__flip" aria-label="Flip offset direction" title="Flip offset direction" disabled={!offset} onClick={() => onPatch(keys, { offset: -(offset ?? 0) })}>
                <IconFlipOffset size={16} />
              </button>
              <NumField label="Offset" value={offset} units={units} placeholder="mixed" onCommit={(v) => v !== offset && onPatch(keys, { offset: v })} />
            </div>
          </Field>
          {lines ? (
            <LineBitField
              dia={lineDia}
              bitId={lineDia != null && sel.every((c) => c.line!.bitId === sel[0].line!.bitId) ? sel[0].line!.bitId : undefined}
              depth={depth}
              units={units}
              onPick={(d, id) => onLineBit(sel.map((c) => c.itemUid!), d, id)}
            />
          ) : (
            <Field label="bit">
              <select className="ss-select" aria-label="Cutter" title="The cutter for the whole insert" value={ev.bit.id} onChange={(e) => onLayout({ bitId: e.target.value })}>
                {CUTTING_BITS.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
              <span className="sys-panel__note">{sel.some((c) => c.line) ? 'One cutter cuts the insert; on-line cuts keep their own bits.' : 'One cutter cuts the whole insert.'}</span>
            </Field>
          )}
        </>
      )}
      {sel.length === 1 && sel[0].shape.meta?.note && <div className="plan-note sys-plan__note">{sel[0].shape.meta.note}</div>}
    </div>
  )
}
