// The bit gallery: every bit the user owns (Shaper's catalogue plus their own additions), with
// photos, specs and a "what bit should I use?" suggester. It is the shared source of truth for
// bit ownership — the Plan panel and 3D Carve read suggestions through features/bitlibrary.
// Rendered three ways: full page (route /bits), inside the home window, and as a studio dialog.
//
// Layout: a calm photo grid (name + diameter only, a check to mark a bit as owned); everything
// else — specs, quantity, notes, the suggester and the add/edit form — opens in a sheet that
// slides in from the right (from the bottom on phones).
import CloudStatus from '../../account/CloudStatus'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { fmtLen, fmtNum } from '../../model/factory'
import type { Units } from '../../model/types'
import { BITS, reachDepth, type Bit, type BitGroup, type BitType } from '../carve3d/bits'
import { Field } from '../carve3d/fields'
import { NumField } from '../../editor/Panels'
import * as Ic from '../../ui/icons'
import { UnitsSeg } from '../../ui/UnitsSeg'
import BitPhoto from './BitPhoto'
import BitPreview from './BitPreview'
import BodyMaterial from './BodyMaterial'
import { defaultHelixAngle, type BitBody, type BitFinish, type BitHelix, type BitShoulder } from './renderBit'
import { allBits, customBitFromInput, defaultTaperRadius, suggestBits, useBitLibrary, type CustomBitInput, type SuggestRequest } from './library'
import { lastUnits } from '../../state/store'
import './bitlibrary.css'

const GROUPS: { id: BitGroup; title: string }[] = [
  { id: 'origin', title: 'Ships with Origin' },
  { id: 'flat', title: 'Flat & spiral' },
  { id: 'ball', title: 'Ball & tapered' },
  { id: 'engraving', title: 'Engraving / V' },
  { id: 'specialty', title: 'Specialty' },
]

const TYPE_LABEL: Record<BitType, string> = {
  flat: 'flat',
  ball: 'ball nose',
  taperedball: 'Tapered ball nose',
  vbit: 'V-bit',
  undercut: 'undercut',
}

/** Catalogue names without the noise: '1/4" X 1" Up-Spiral Flat Router Bit' → '1/4" × 1" Up-Spiral Flat'. */
const shortName = (bit: Bit) =>
  bit.name
    .replace(/\s*\(in Origin box\)/i, '')
    .replace(/\s+Router Bit$/i, '')
    .replace(/(\S) X (\S)/g, '$1 × $2')

/** Mark values inferred from the catalogue (rather than stated by Shaper) with "≈". */
function stated(bit: Bit, field: keyof Bit, text: string): string {
  return bit.inferred.includes(field as never) ? `≈ ${text}` : text
}

const isCustom = (bit: Bit) => bit.id.startsWith('custom-')

// ---- sheet ---------------------------------------------------------------

/** Side sheet (bottom sheet on phones) over everything, including the studio dialog. */
function Sheet({ label, wide, onClose, children }: { label: string; wide?: boolean; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    // Capture phase, so the studio's own Escape handler (which closes the whole dialog) sees it consumed.
    const onKey = (e: KeyboardEvent) => {
      // An open colour picker takes Escape for itself.
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('.bl-picker')) return
      e.preventDefault()
      onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  return createPortal(
    <div className="bl-sheet-backdrop" onPointerDown={onClose}>
      <aside className={wide ? 'bl-sheet bl-sheet--wide' : 'bl-sheet'} role="dialog" aria-modal="true" aria-label={label} onPointerDown={(e) => e.stopPropagation()}>
        <button type="button" className="bl-sheet__close" aria-label="Close" onClick={onClose}>
          <Ic.IconClose size={18} />
        </button>
        {children}
      </aside>
    </div>,
    document.body,
  )
}

// ---- suggester -----------------------------------------------------------

const USES: { id: NonNullable<SuggestRequest['use']>; label: string }[] = [
  { id: 'inside', label: 'Inside' },
  { id: 'pocket', label: 'Pocket' },
  { id: 'online', label: 'On line' },
  { id: 'carve', label: '3D carve' },
  { id: 'engrave', label: 'Engrave' },
]

/** "Which bit should I use?" — ranks the gallery (owned first) against one cut. */
function SuggestPanel({ units, onPick }: { units: Units; onPick: (id: string) => void }) {
  const owned = useBitLibrary((s) => s.owned)
  const custom = useBitLibrary((s) => s.custom)
  const [depth, setDepth] = useState<number | null>(3)
  const [use, setUse] = useState<NonNullable<SuggestRequest['use']>>('inside')

  const top = useMemo(
    () => suggestBits({ owned, custom }, { depthMm: depth ?? undefined, use }).slice(0, 3),
    [owned, custom, depth, use],
  )

  return (
    <div className="bl-sheet__body">
      <h2 className="bl-sheet__title">Help me choose</h2>
      <p className="bl-sheet__lead">Pick the cut and how deep it goes. Bits in your kit come first.</p>

      <div className="bl-field-label">Cut</div>
      <div className="bl-chips" role="group" aria-label="Kind of cut">
        {USES.map((u) => (
          <button key={u.id} type="button" className={'bl-chip' + (use === u.id ? ' is-active' : '')} aria-pressed={use === u.id} onClick={() => setUse(u.id)}>
            {u.label}
          </button>
        ))}
      </div>

      <div className="bl-field-label">Depth</div>
      <div className="bl-depth">
        <NumField label="Cut depth" kind="length" units={units} value={depth} placeholder="any" onCommit={(v) => setDepth(v > 0 ? v : null)} />
      </div>

      <div className="bl-field-label">Best matches</div>
      <ol className="bl-picks">
        {top.map((s) => (
          <li key={s.bit.id}>
            <button type="button" className={'bl-pick' + (s.fits ? '' : ' is-nofit')} onClick={() => onPick(s.bit.id)}>
              <span className="bl-pick__media">
                <BitPhoto bit={s.bit} className="bl-pick__img" />
              </span>
              <span className="bl-pick__text">
                <span className="bl-pick__name">{shortName(s.bit)}</span>
                <span className="bl-pick__why">{s.fits ? s.reasons.join(' · ') || s.bit.subtype : "Won't reach this depth"}</span>
              </span>
              <Ic.IconChevronRight size={16} />
            </button>
          </li>
        ))}
      </ol>
    </div>
  )
}

// ---- custom bit form -----------------------------------------------------

/** Numeric form field: blank until set; commits mm (or degrees/counts) or null. */
function FormNum({
  label,
  kind = 'length',
  units,
  value,
  placeholder,
  onCommit,
}: {
  label: string
  kind?: 'length' | 'angle' | 'engravingAngle' | 'count'
  units: Units
  value: number | null
  placeholder?: string
  onCommit: (v: number | null) => void
}) {
  return (
    <NumField
      label={label}
      kind={kind === 'engravingAngle' ? 'angle' : kind}
      units={units}
      value={value}
      placeholder={placeholder}
      onClear={placeholder ? () => onCommit(null) : undefined}
      onCommit={(v) => {
        // NumField converts typed, stepped and dragged lengths to mm first.
        if (kind === 'length') return onCommit(Math.max(0.5, v))
        if (kind === 'engravingAngle') return onCommit(Math.max(0, Math.min(180, v)))
        onCommit(v)
      }}
    />
  )
}

interface FormState {
  name: string
  type: BitType
  subtype: string
  diameter: number | null
  shank: number | null
  flute: number | null
  usable: number | null
  overall: number | null
  maxDepth: number | null
  angle: number | null
  flutes: number | null
  blades: number
  tipDiameter: number | null
  tipRadius: number | null
  imageUrl: string
  finish: BitFinish
  body?: BitBody
  helix: BitHelix | 'auto'
  helixAngle?: number
  shoulder: BitShoulder
  neckDiameter: number | null
  headLength: number | null
  notes: string
}

// A new bit starts as a common two-flute end mill (1/4" × 3/4" or 6 × 20 mm, by the
// gallery's units) so the preview shows real measurements straight away; the owner
// overwrites what differs.
const defaultForm = (units: Units): FormState => {
  const inch = units === 'in'
  return {
    name: '', type: 'flat', subtype: '',
    diameter: inch ? 6.35 : 6, shank: inch ? 6.35 : 6, flute: inch ? 19.05 : 20, usable: null,
    overall: inch ? 50.8 : 50, maxDepth: null, angle: null, flutes: 2, blades: 1, tipDiameter: null, tipRadius: null,
    imageUrl: '', finish: 'carbide', helix: 'auto', notes: '',
    shoulder: 'chamfer', neckDiameter: null, headLength: null,
  }
}

const presetIds: Record<string, string> = {
  coving: 'SF1-8-REC',
  engraving: 'SE1-2500-V60E',
  taperedball: 'SE1-2500-TB10M',
  dovetail: 'SF1-8-DC15',
  't-slot': 'SF1-8-TSC',
}
const presetFor = (key: string) => BITS.find((bit) => bit.id === presetIds[key])

/** The kinds offered when adding a bit, each pictured by a catalogue bit of that kind. */
const TYPE_CHOICES: { value: string; label: string; hint: string; sample: string }[] = [
  { value: 'flat', label: 'Flat', hint: 'Pockets, profiles and cutouts', sample: 'SE1-2500-1000C' },
  { value: 'ball', label: 'Ball nose', hint: 'Rounded grooves and 3D carving', sample: 'SE1-2500-BNUS' },
  { value: 'taperedball', label: 'Tapered ball nose', hint: 'Fine detail in deep 3D carving', sample: 'SE1-2500-TB10M' },
  { value: 'engraving', label: 'Engraving', hint: 'Fine lines and lettering', sample: 'SE1-2500-V60E' },
  { value: 'vbit', label: 'V-bit', hint: 'V-carving and chamfers', sample: 'SE1-2500-V90E' },
  { value: 'coving', label: 'Coving', hint: 'Concave edge profiles', sample: 'SF1-8-REC' },
  { value: 'dovetail', label: 'Dovetail', hint: 'Interlocking angled joints', sample: 'SF1-8-DC15' },
  { value: 't-slot', label: 'T-slot', hint: 'Tracks for bolts and clamps', sample: 'SF1-8-TSC' },
]

/** First step of adding a bit: what kind is it? */
function TypePicker({ title, selected, onPick }: { title: string; selected?: string; onPick: (value: string) => void }) {
  return (
    <div className="bl-sheet__body">
      <h2 className="bl-sheet__title">{title}</h2>
      <p className="bl-sheet__lead">What kind of bit is it?</p>
      <div className="bl-types">
        {TYPE_CHOICES.map((c) => (
          <button key={c.value} type="button" className={'bl-type' + (selected === c.value ? ' is-active' : '')} aria-pressed={selected === c.value} onClick={() => onPick(c.value)}>
            <span className="bl-type__media">
              <BitPhoto bit={BITS.find((b) => b.id === c.sample)!} className="bl-type__img" />
            </span>
            <span className="bl-type__name">{c.label}</span>
            <span className="bl-type__hint">{c.hint}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

function BitForm({ initial, units, onUnitsChange, onDone, onCancel }: { initial?: Bit; units: Units; onUnitsChange: (u: Units) => void; onDone: (input: CustomBitInput) => void; onCancel: () => void }) {
  const [f, setF] = useState<FormState>(
    initial
      ? {
          name: initial.name,
          type: initial.type,
          subtype: initial.subtype,
          diameter: initial.diameter,
          shank: initial.shankDiameter,
          flute: initial.fluteLength,
          usable: initial.usableLength ?? null,
          overall: initial.overallLength,
          maxDepth: initial.maxDepth,
          angle: initial.angle,
          flutes: initial.subtype === 't-slot' ? 2 : initial.flutes,
          blades: initial.subtype === 't-slot' ? initial.flutes ?? 1 : 1,
          tipDiameter: initial.tipDiameter,
          tipRadius: initial.tipRadius,
          imageUrl: initial.imageUrl ?? '',
          finish: initial.look?.finish ?? 'carbide',
          body: initial.look?.body,
          helix: initial.look?.helix ?? 'auto',
          helixAngle: initial.look?.helixAngle,
          shoulder: initial.look?.shoulder ?? 'chamfer',
          neckDiameter: initial.neckDiameter ?? null,
          headLength: initial.headLength ?? null,
          notes: initial.notes,
        }
      : defaultForm(units),
  )
  // Captured once: the starting values, so switching type can tell them from edits.
  const [start] = useState(() => defaultForm(units))
  const [more, setMore] = useState(!!initial)
  // A new bit starts on the type grid; the form keeps its values while the owner is back there.
  const [picking, setPicking] = useState(!initial)
  const [picked, setPicked] = useState(!!initial)
  const set = (patch: Partial<FormState>) => setF((prev) => ({ ...prev, ...patch }))
  const dovetail = f.type === 'undercut' && f.subtype === 'dovetail'
  const slot = f.type === 'undercut' && f.subtype === 't-slot'
  const coving = f.type === 'ball' && f.subtype === 'coving'
  const engraver = f.type === 'vbit' && f.subtype.startsWith('engraving')
  const tapered = f.type === 'taperedball'
  const fluted = !coving && (f.type === 'flat' || f.type === 'ball' || f.type === 'taperedball')
  const showShoulder = fluted && f.shank != null && f.diameter != null && Math.abs(f.shank - f.diameter) > 1e-6
  const angled = dovetail || f.type === 'vbit' || f.type === 'taperedball'

  const selected = engraver ? 'engraving' : slot || dovetail || coving ? f.subtype : f.type
  function chooseType(value: string) {
    const preset = presetFor(value)
    if (preset) {
      // The form's starting values count as untouched, like the previous preset's.
      const previous = presetFor(selected) ?? {
        diameter: start.diameter, shankDiameter: start.shank, fluteLength: start.flute,
        overallLength: start.overall, flutes: start.flutes,
      }
      // Switch untouched preset dimensions together, keeping custom measurements.
      set({
        type: preset.type, subtype: value === 'engraving' ? 'engraving' : preset.subtype, angle: preset.angle,
        diameter: f.diameter === previous.diameter ? preset.diameter : f.diameter ?? preset.diameter,
        shank: f.shank === previous.shankDiameter ? preset.shankDiameter : f.shank ?? preset.shankDiameter,
        flute: f.flute === previous.fluteLength ? preset.fluteLength : f.flute ?? preset.fluteLength,
        overall: f.overall === previous.overallLength ? preset.overallLength : f.overall,
        flutes: value !== 't-slot' && f.flutes === previous.flutes ? preset.flutes : f.flutes,
        tipRadius: null,
        tipDiameter: preset.tipDiameter,
        neckDiameter: f.neckDiameter ?? preset.neckDiameter ?? null,
        headLength: f.headLength ?? preset.headLength ?? null,
      })
      return
    }
    // Leaving a preset type, its untouched dimensions go back to the starting ones.
    const previous = presetFor(selected)
    const reset = previous
      ? {
          diameter: f.diameter === previous.diameter ? start.diameter : f.diameter,
          shank: f.shank === previous.shankDiameter ? start.shank : f.shank,
          flute: f.flute === previous.fluteLength ? start.flute : f.flute,
          overall: f.overall === previous.overallLength ? start.overall : f.overall,
          flutes: f.flutes === previous.flutes ? start.flutes : f.flutes,
        }
      : {}
    set({ ...reset, type: value as BitType, subtype: '', angle: value === 'vbit' ? 60 : null, tipRadius: null, tipDiameter: null })
  }
  const pickType = (value: string) => {
    // Picking the current type again keeps everything, including an edited angle or tip.
    if (value !== selected) chooseType(value)
    setPicked(true)
    setPicking(false)
  }

  const toInput = (): CustomBitInput => ({
    name: f.name,
    type: f.type,
    subtype: f.subtype || undefined,
    // Placeholders keep the live preview drawing while the form is half filled.
    diameter: f.diameter ?? 6,
    shankDiameter: f.shank ?? undefined,
    fluteLength: f.flute ?? Math.min(20, f.usable ?? Infinity, f.overall ?? Infinity),
    usableLength: f.usable,
    overallLength: f.overall,
    maxDepth: f.maxDepth,
    angle: angled ? f.angle : null,
    neckDiameter: slot ? f.neckDiameter ?? undefined : undefined,
    headLength: slot ? f.headLength ?? undefined : undefined,
    flutes: slot ? f.blades : f.flutes,
    tipDiameter: f.type === 'vbit' ? (f.tipDiameter ?? 0) : null,
    tipRadius: f.type === 'ball' || f.type === 'taperedball' ? (f.tipRadius ?? undefined) : null,
    imageUrl: f.imageUrl || null,
    look: {
      finish: f.finish,
      body: dovetail || slot || coving ? f.body : undefined,
      helix: fluted && f.helix !== 'auto' ? f.helix : undefined,
      helixAngle: fluted && f.helix !== 'straight' ? f.helixAngle : undefined,
      shoulder: showShoulder ? f.shoulder : undefined,
    },
    notes: f.notes || undefined,
  })
  // The picture the bit will get in the gallery, redrawn as the numbers change.
  const previewBit = useMemo(
    () => customBitFromInput({ ...toInput(), imageUrl: null }, 'custom-preview'),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [f],
  )

  const helixAngle = f.helixAngle ?? defaultHelixAngle(previewBit)
  // Older custom tapered bits were saved with a full ball radius. Let the
  // owner correct it explicitly so editing a name never changes the profile.
  const invalidRadius = tapered && f.tipRadius != null && f.diameter != null && 2 * f.tipRadius >= f.diameter
  let issue = ''
  if (f.usable != null && f.flute != null && f.usable < f.flute) {
    issue = 'Usable length includes the full cutting length and any neck.'
  } else if (f.overall != null && f.overall < Math.max(f.flute ?? 0, f.usable ?? 0)) {
    issue = 'Overall length must cover the cutter and the usable length.'
  } else if (engraver && f.angle != null && (f.angle < 0 || f.angle > 180)) {
    issue = 'The engraving angle must be between 0° and 180°.'
  } else if (!engraver && (tapered || f.type === 'vbit') && (f.angle ?? 0) >= 180) {
    issue = 'The included angle must be less than 180°.'
  } else if (invalidRadius) {
    issue = 'Use a tip radius smaller than half the cutter diameter to leave room for the taper.'
  } else if (f.type === 'vbit' && f.tipDiameter != null && f.diameter != null && f.tipDiameter >= f.diameter) {
    issue = 'Tip diameter must be smaller than cutter diameter.'
  }
  if (slot && (!f.neckDiameter || !f.headLength || f.neckDiameter >= (f.diameter ?? Infinity) || f.headLength >= (f.flute ?? Infinity))) {
    issue = 'The neck must be narrower than the cutter and the head shorter than the blade.'
  } else if (slot && (!Number.isSafeInteger(f.blades) || f.blades < 1)) {
    issue = 'Enter a whole number of blades, starting at 1.'
  } else if (coving && f.flute != null && f.diameter != null && f.flute < f.diameter / 2) {
    issue = 'Cutting length must be at least half the diameter to fit the full cove.'
  }
  if (dovetail && f.angle && f.diameter && f.flute &&
    (f.angle >= 90 || f.diameter <= 2 * f.flute * Math.tan(f.angle * Math.PI / 180))) {
    issue = 'Reduce the side angle or flute length to leave room for the dovetail neck.'
  }
  const validAngle = !angled || (f.angle != null && (engraver || f.angle > 0))
  const valid = !issue && f.name.trim().length > 0 && (f.diameter ?? 0) > 0 && (f.flute ?? 0) > 0 && validAngle
  const submit = () => {
    if (!valid) return
    onDone(toInput())
  }

  const title = initial ? 'Edit bit' : 'Add a bit'
  if (picking) return <TypePicker title={title} selected={picked ? selected : undefined} onPick={pickType} />

  return (
    <form
      className="bl-sheet__body bl-form"
      aria-label={title}
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      <button type="button" className="bl-textbtn bl-back" onClick={() => setPicking(true)}>
        <Ic.IconChevronRight size={14} /> Change type
      </button>
      <h2 className="bl-sheet__title">
        {title} · {TYPE_CHOICES.find((c) => c.value === selected)?.label ?? TYPE_LABEL[f.type]}
      </h2>
      <div className="bl-form__intro">
        <p className="bl-sheet__lead">Enter the dimensions of your bit. The preview updates as you edit.</p>
        <UnitsSeg units={units} onChange={onUnitsChange} />
      </div>

      <div className="bl-form__cols">
        <div className="bl-form__side">
          <BitPreview bit={previewBit} units={units} draft={f} />
        </div>
        <div className="bl-form__fields">
          <Field label="name">
            <input className="ss-input bl-text" aria-label="Bit name" value={f.name} placeholder="e.g. 3 mm two-flute downcut" onChange={(e) => set({ name: e.target.value })} />
          </Field>
          <div className="bl-form__grid">
            <Field label="Ø cutting">
              <FormNum label="Cutting diameter" units={units} value={f.diameter} onCommit={(v) => set({ diameter: v })} />
            </Field>
            <Field label={slot || coving ? 'blade length' : 'flute length'}>
              <FormNum label={slot || coving ? 'Blade length' : 'Flute length'} units={units} value={f.flute} onCommit={(v) => set({ flute: v })} />
            </Field>
            <Field label="Ø shank">
              <FormNum label="Shank diameter" units={units} value={f.shank} placeholder="= cutting" onCommit={(v) => set({ shank: v })} />
            </Field>
            <Field label="usable length">
              <FormNum label="Usable length" units={units} value={f.usable} placeholder="Tip to shoulder" onCommit={(v) => set({ usable: v })} />
            </Field>
            <Field label="overall length">
              <FormNum label="Overall length" units={units} value={f.overall} placeholder="Optional" onCommit={(v) => set({ overall: v })} />
            </Field>
            {angled && (
              <Field label={dovetail ? 'side angle' : 'included angle'}>
                <FormNum label={dovetail ? 'Dovetail side angle' : 'Included angle'} kind={engraver ? 'engravingAngle' : 'angle'} units={units} value={f.angle} onCommit={(v) => set({ angle: v })} />
              </Field>
            )}
            {tapered && (
              <Field label="tip radius">
                <FormNum label="Tip radius" units={units} value={f.tipRadius}
                  placeholder={`Auto · ${fmtNum(previewBit.tipRadius!, units)}`} onCommit={(v) => set({ tipRadius: v })} />
              </Field>
            )}
            {f.type === 'vbit' && (
              <Field label="tip diameter">
                <FormNum label="Tip diameter" units={units} value={f.tipDiameter || null} placeholder="Sharp" onCommit={(v) => set({ tipDiameter: v })} />
              </Field>
            )}
            {slot && (
              <>
                <Field label="blades">
                  <FormNum label="Blades" kind="count" units={units} value={f.blades} onCommit={(v) => set({ blades: v ?? 1 })} />
                </Field>
                <Field label="Ø neck">
                  <FormNum label="Neck diameter" units={units} value={f.neckDiameter} onCommit={(v) => set({ neckDiameter: v })} />
                </Field>
                <Field label="head thickness">
                  <FormNum label="Head thickness" units={units} value={f.headLength} onCommit={(v) => set({ headLength: v })} />
                </Field>
              </>
            )}
            {(dovetail || slot || coving) && <BodyMaterial value={f.body} onChange={(body) => set({ body })} />}
            {showShoulder && (
              <Field label="shank transition">
                <select className="ss-select" aria-label="Shank transition" value={f.shoulder}
                  onChange={(e) => set({ shoulder: e.target.value as BitShoulder })}>
                  <option value="chamfer">Chamfer</option>
                  <option value="fillet">Fillet</option>
                  <option value="straight">Straight</option>
                </select>
              </Field>
            )}
          </div>
          {issue && (
            <p className="bl-note bl-note--warn" role="alert">
              {issue}
              {invalidRadius && f.diameter != null && (
                <button type="button" className="bl-radius-reset" onClick={() => set({ tipRadius: null })}>
                  Use suggested radius ({fmtLen(defaultTaperRadius(f.diameter), units)})
                </button>
              )}
            </p>
          )}

          <button type="button" className="bl-disclosure" aria-expanded={more} onClick={() => setMore(!more)}>
            More details
            <Ic.IconChevronRight size={14} />
          </button>
          {more && (
            <>
              <div className="bl-form__grid">
                {!slot && !coving && (
                  <Field label="flutes">
                    <FormNum label="Flutes" kind="count" units={units} value={f.flutes} placeholder="-" onCommit={(v) => set({ flutes: v })} />
                  </Field>
                )}
                <Field label="stated max depth">
                  <FormNum label="Stated maximum depth" units={units} value={f.maxDepth} placeholder={slot || coving ? 'blade length' : 'flute length'} onCommit={(v) => set({ maxDepth: v })} />
                </Field>
                {f.type === 'ball' && !coving && (
                  <Field label="tip R">
                    <FormNum label="Tip radius" units={units} value={f.tipRadius} placeholder="= Ø/2" onCommit={(v) => set({ tipRadius: v })} />
                  </Field>
                )}
              </div>
              <div className="bl-form__grid">
                <Field label="finish">
                  <select className="ss-select" aria-label="Bit finish" value={f.finish} onChange={(e) => set({ finish: e.target.value as BitFinish })}>
                    <option value="carbide">Bare carbide</option>
                    <option value="gold">Gold (TiN coated)</option>
                    <option value="black">Black (coated)</option>
                  </select>
                </Field>
                {fluted && (
                  <Field label="flute direction">
                    <select className="ss-select" aria-label="Flute direction" value={f.helix} onChange={(e) => set({ helix: e.target.value as FormState['helix'] })}>
                      <option value="auto">Automatic</option>
                      <option value="up">Up-spiral</option>
                      <option value="down">Down-spiral</option>
                      <option value="straight">Straight</option>
                    </select>
                  </Field>
                )}
              </div>
              {fluted && f.helix !== 'straight' && (
                <div className="bl-helix">
                  <div>
                    <label htmlFor="bl-helix-angle">Helix angle · {helixAngle}°</label>
                    <button type="button" disabled={f.helixAngle == null} onClick={() => set({ helixAngle: undefined })}>
                      {f.helixAngle == null ? 'Automatic' : 'Reset to auto'}
                    </button>
                  </div>
                  <input id="bl-helix-angle" aria-label="Helix angle" type="range" min="5" max="60" step="1"
                    value={helixAngle} aria-valuetext={`${helixAngle} degrees`}
                    onChange={(e) => set({ helixAngle: e.currentTarget.valueAsNumber })} />
                  <div><span>Open spiral</span><span>Tight spiral</span></div>
                </div>
              )}
              <Field label="image URL (replaces the render)">
                <input className="ss-input bl-text" aria-label="Image URL" type="url" value={f.imageUrl} placeholder="https://…" onChange={(e) => set({ imageUrl: e.target.value })} />
              </Field>
              <Field label="notes">
                <textarea className="bl-text bl-textarea" aria-label="Notes" rows={2} value={f.notes} placeholder="For acrylic, 6 mm shank…" onChange={(e) => set({ notes: e.target.value })} />
              </Field>
            </>
          )}

          <div className="bl-sheet__actions">
            <button type="button" className="ss-btn" onClick={onCancel}>
              Cancel
            </button>
            <button type="submit" className="ss-btn ss-btn--primary" disabled={!valid}>
              {initial ? 'Save changes' : 'Add to my kit'}
            </button>
          </div>
        </div>
      </div>
    </form>
  )
}

// ---- tile ----------------------------------------------------------------

function Tile({ bit, units, ownedQty, onOpen, onToggleOwned }: { bit: Bit; units: Units; ownedQty: number | null; onOpen: () => void; onToggleOwned: () => void }) {
  const owned = ownedQty != null
  return (
    <div className={'bl-tile' + (owned ? ' is-owned' : '')}>
      <button type="button" className="bl-tile__main" onClick={onOpen} aria-label={`${shortName(bit)}, details`}>
        <span className="bl-tile__media">
          <BitPhoto bit={bit} className="bl-tile__img" />
        </span>
        <span className="bl-tile__name">{shortName(bit)}</span>
        <span className="bl-tile__meta">
          Ø {stated(bit, 'diameter', fmtLen(bit.diameter, units))}
          {isCustom(bit) && ' · yours'}
        </span>
      </button>
      <button
        type="button"
        className="bl-tile__own"
        aria-pressed={owned}
        aria-label={owned ? `In my kit ×${ownedQty}; remove ${bit.name}` : `Add ${bit.name} to my kit`}
        title={owned ? 'In my kit' : 'I own this'}
        onClick={onToggleOwned}
      >
        <Ic.IconCheck size={14} />
        {owned && ownedQty! > 1 && <span>{ownedQty}</span>}
      </button>
    </div>
  )
}

// ---- detail --------------------------------------------------------------

function BitDetail({ bit, units, onEdit, onDelete }: { bit: Bit; units: Units; onEdit: () => void; onDelete: () => void }) {
  const owned = useBitLibrary((s) => s.owned[bit.id])
  const setOwned = useBitLibrary((s) => s.setOwned)
  const setQty = useBitLibrary((s) => s.setQty)
  const setNotes = useBitLibrary((s) => s.setNotes)
  const [specsOpen, setSpecsOpen] = useState(false)

  const big: [string, string][] = [
    ['Ø cutting', stated(bit, 'diameter', fmtNum(bit.diameter, units))],
    [bit.subtype === 't-slot' || bit.subtype === 'coving' ? 'blade length' : 'flute', stated(bit, 'fluteLength', fmtNum(bit.fluteLength, units))],
    ['reaches', fmtNum(reachDepth(bit), units)],
  ]

  const specs: [string, string][] = [
    ['Ø shank', stated(bit, 'shankDiameter', fmtLen(bit.shankDiameter, units))],
    ['usable length', bit.usableLength == null ? 'not stated' : fmtLen(bit.usableLength, units)],
    ['overall length', bit.overallLength == null ? 'not stated' : stated(bit, 'overallLength', fmtLen(bit.overallLength, units))],
  ]
  if (bit.angle != null) specs.push(['angle', `${stated(bit, 'angle', String(bit.angle))}° ${bit.subtype === 'dovetail' ? 'per side' : 'included'}`])
  if (bit.neckDiameter != null) specs.push(['Ø neck', fmtLen(bit.neckDiameter, units)])
  if (bit.headLength != null) specs.push(['head thickness', fmtLen(bit.headLength, units)])
  if (bit.look?.shoulder) specs.push(['shank transition', bit.look.shoulder])
  if (bit.look?.helixAngle != null) specs.push(['helix angle', `${bit.look.helixAngle}°`])
  if (bit.subtype === 't-slot' || bit.subtype === 'coving') specs.push(['blades', String(bit.flutes ?? 1)])
  else if (bit.flutes != null) specs.push(['flutes', stated(bit, 'flutes', String(bit.flutes))])
  if (bit.type === 'vbit') specs.push(['tip Ø', stated(bit, 'tipDiameter', fmtLen(bit.tipDiameter ?? 0, units))])
  if (bit.type === 'ball' || bit.type === 'taperedball') specs.push(['tip R', stated(bit, 'tipRadius', fmtLen(bit.tipRadius ?? bit.diameter / 2, units))])
  specs.push(['SKU', bit.sku ?? (bit.inBox ? 'none (in Origin box)' : '—')])

  const group = GROUPS.find((g) => g.id === bit.group)?.title

  return (
    <>
      <BitPreview bit={bit} units={units} detail />
      <div className="bl-sheet__body">
        <div className="bl-eyebrow">
          {group} · {bit.subtype}
        </div>
        <h2 className="bl-sheet__title">{shortName(bit)}</h2>

        <dl className="bl-stats">
          {big.map(([k, v]) => (
            <div key={k} className="bl-stat">
              <dd>
                {v}
                <small>{units}</small>
              </dd>
              <dt>{k}</dt>
            </div>
          ))}
        </dl>

        {owned ? (
          <div className="bl-kit">
            <span className="bl-kit__label">
              <Ic.IconCheck size={16} /> In my kit
            </span>
            <span className="bl-qty" aria-label="Quantity owned">
              <button type="button" aria-label="Fewer" onClick={() => setQty(bit.id, owned.qty - 1)} disabled={owned.qty <= 1}>
                <Ic.IconMinus size={14} />
              </button>
              <span>{owned.qty}</span>
              <button type="button" aria-label="More" onClick={() => setQty(bit.id, owned.qty + 1)} disabled={owned.qty >= 99}>
                <Ic.IconPlus size={11} />
              </button>
            </span>
            <button type="button" className="bl-textbtn" onClick={() => setOwned(bit.id, false)}>
              Remove
            </button>
          </div>
        ) : (
          <button type="button" className="ss-btn ss-btn--primary ss-btn--block bl-own-btn" onClick={() => setOwned(bit.id, true)}>
            <Ic.IconCheck size={16} /> I own this bit
          </button>
        )}
        {owned && (
          <input className="ss-input bl-text bl-notes" aria-label="My notes for this bit" placeholder="Add a note — dull, in the shop drawer…" value={owned.notes} onChange={(e) => setNotes(bit.id, e.target.value)} />
        )}

        {!bit.carvable && bit.carveReason && <p className="bl-note bl-note--warn">{bit.carveReason}</p>}

        <button type="button" className="bl-disclosure" aria-expanded={specsOpen} onClick={() => setSpecsOpen(!specsOpen)}>
          All specs
          <Ic.IconChevronRight size={14} />
        </button>
        {specsOpen && (
          <>
            <dl className="bl-specs">
              {specs.map(([k, v]) => (
                <div key={k} className="bl-spec">
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
            {bit.notes && <p className="bl-note">{bit.notes}</p>}
            {bit.inferred.length > 0 && <p className="bl-note">≈ marks values inferred from the catalogue, not stated by Shaper.</p>}
          </>
        )}

        <div className="bl-sheet__foot">
          {bit.productUrl && (
            <a className="bl-link" href={bit.productUrl} target="_blank" rel="noopener noreferrer">
              View on shapertools.com <span aria-hidden="true">↗</span>
            </a>
          )}
          {isCustom(bit) && (
            <span className="bl-sheet__foot-actions">
              <button type="button" className="bl-textbtn" onClick={onEdit}>
                <Ic.IconPencil size={14} /> Edit
              </button>
              <button type="button" className="bl-textbtn bl-textbtn--danger" onClick={onDelete}>
                Delete
              </button>
            </span>
          )}
        </div>
      </div>
    </>
  )
}

// ---- main gallery --------------------------------------------------------

type SheetState = { kind: 'bit'; id: string } | { kind: 'suggest' } | { kind: 'new' } | { kind: 'edit'; bit: Bit } | null

export default function BitLibrary({
  units: hostUnits,
  onUnitsChange,
  onClose,
  title = 'Bits',
}: {
  units: Units
  /** Shows a units toggle in the header too (the page and home window). Without it, a pick in the
      bit form stays in the gallery and leaves the open design's units alone. */
  onUnitsChange?: (u: Units) => void
  onClose?: () => void
  /** Heading; the studio's popup names it after its menu item. */
  title?: string
}) {
  const [ownUnits, setOwnUnits] = useState(hostUnits)
  const units = onUnitsChange ? hostUnits : ownUnits
  const state = useBitLibrary((s) => s)
  const { owned } = state
  const [query, setQuery] = useState('')
  const [view, setView] = useState<'all' | 'kit'>(() => (Object.keys(owned).length ? 'kit' : 'all'))
  const [sheet, setSheet] = useState<SheetState>(null)

  const bits = useMemo(() => allBits(state), [state])
  const ownedCount = bits.filter((b) => owned[b.id]).length

  const q = query.trim().toLowerCase()
  const matches = (b: Bit) =>
    !q ||
    b.name.toLowerCase().includes(q) ||
    (b.sku ?? '').toLowerCase().includes(q) ||
    b.subtype.toLowerCase().includes(q) ||
    TYPE_LABEL[b.type].toLowerCase().includes(q)
  const passes = (b: Bit) => matches(b) && (view === 'all' || !!owned[b.id])
  const anyShown = bits.some(passes)

  const openBit = bits.find((b) => sheet?.kind === 'bit' && b.id === sheet.id)
  const closeSheet = () => setSheet(null)

  const deleteBit = (bit: Bit) => {
    if (!window.confirm(`Delete "${bit.name}" from your gallery?`)) return
    state.removeCustomBit(bit.id)
    setSheet(null)
  }

  return (
    <div className="bl-root">
      <header className="bl-head">
        <div className="bl-head__text">
          <h1 className="bl-head__title">{title}</h1>
          <p className="bl-head__sub">
            {ownedCount ? `${ownedCount} in your kit` : 'Tick the bits you own'}
            <span className="bl-head__hint"> — Plan and 3D Carve suggest from your kit.</span>
          </p>
        </div>
        <div className="bl-head__actions">
          <CloudStatus />
          {onUnitsChange && (
            <UnitsSeg units={units} onChange={onUnitsChange} />
          )}
          <button type="button" className="ss-btn ss-btn--sm bl-help" onClick={() => setSheet({ kind: 'suggest' })}>
            <Ic.IconHelp size={16} /> Help me choose
          </button>
          <button type="button" className="ss-btn ss-btn--sm ss-btn--primary bl-add" aria-label="Add a bit" onClick={() => setSheet({ kind: 'new' })}>
            <Ic.IconPlus size={12} /> <span className="bl-add__label">Add bit</span>
          </button>
          {onClose && (
            <button type="button" className="bl-close" aria-label="Close bit gallery" onClick={onClose}>
              <Ic.IconClose size={18} />
            </button>
          )}
        </div>
      </header>

      <div className="bl-bar">
        <div className="bl-tabs" role="tablist" aria-label="Show">
          <button type="button" role="tab" aria-selected={view === 'kit'} className={view === 'kit' ? 'is-active' : ''} onClick={() => setView('kit')}>
            My kit <span className="bl-tabs__count">{ownedCount}</span>
          </button>
          <button type="button" role="tab" aria-selected={view === 'all'} className={view === 'all' ? 'is-active' : ''} onClick={() => setView('all')}>
            All bits <span className="bl-tabs__count">{bits.length}</span>
          </button>
        </div>
        <label className="bl-search">
          <Ic.IconSearch size={14} />
          <input type="search" aria-label="Search bits" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
      </div>

      {view === 'kit' && ownedCount === 0 ? (
        <div className="bl-empty">
          <div className="bl-empty__icon">
            <Ic.IconBitLibrary size={28} />
          </div>
          <h2>Your kit is empty</h2>
          <p>Tick the bits you own and the studio will suggest from them when you plan a cut.</p>
          <button type="button" className="ss-btn ss-btn--primary ss-btn--sm" onClick={() => setView('all')}>
            Browse all bits
          </button>
        </div>
      ) : (
        <div className="bl-groups">
          {GROUPS.map((g) => {
            const items = bits.filter((b) => b.group === g.id && passes(b))
            if (!items.length) return null
            return (
              <section key={g.id} className="bl-group" aria-label={g.title}>
                <h3 className="bl-group__title">
                  {g.title} <span>{items.length}</span>
                </h3>
                <div className="bl-grid">
                  {items.map((b) => (
                    <Tile
                      key={b.id}
                      bit={b}
                      units={units}
                      ownedQty={owned[b.id]?.qty ?? null}
                      onOpen={() => setSheet({ kind: 'bit', id: b.id })}
                      onToggleOwned={() => state.setOwned(b.id, !owned[b.id])}
                    />
                  ))}
                </div>
              </section>
            )
          })}
          {!anyShown && <div className="bl-none">No bits match “{query}”.</div>}
        </div>
      )}

      {sheet?.kind === 'bit' && openBit && (
        <Sheet label={openBit.name} onClose={closeSheet}>
          <BitDetail bit={openBit} units={units} onEdit={() => setSheet({ kind: 'edit', bit: openBit })} onDelete={() => deleteBit(openBit)} />
        </Sheet>
      )}
      {sheet?.kind === 'suggest' && (
        <Sheet label="Help me choose" onClose={closeSheet}>
          <SuggestPanel units={units} onPick={(id) => setSheet({ kind: 'bit', id })} />
        </Sheet>
      )}
      {(sheet?.kind === 'new' || sheet?.kind === 'edit') && (
        <Sheet label={sheet.kind === 'edit' ? 'Edit bit' : 'Add a bit'} wide onClose={closeSheet}>
          <BitForm
            initial={sheet.kind === 'edit' ? sheet.bit : undefined}
            units={units}
            onUnitsChange={onUnitsChange ?? setOwnUnits}
            onCancel={closeSheet}
            onDone={(input) => {
              const bit = sheet.kind === 'edit' ? state.updateCustomBit(sheet.bit.id, input) : state.addCustomBit(input)
              // Adding a bit of your own means you have it.
              if (bit && sheet.kind === 'new') state.setOwned(bit.id, true)
              setSheet(bit ? { kind: 'bit', id: bit.id } : null)
            }}
          />
        </Sheet>
      )}
    </div>
  )
}

// ---- entry points --------------------------------------------------------

/** The studio dialog (the 'bits' entry of the editor store's Dialog union). */
export function BitLibraryDialog({ units, onClose }: { units: Units; onClose: () => void }) {
  return (
    <div className="modal-backdrop" onPointerDown={onClose}>
      <div className="bl-dialog" role="dialog" aria-modal="true" aria-label="Bit gallery" onPointerDown={(e) => e.stopPropagation()}>
        <BitLibrary units={units} onClose={onClose} title="Bit Gallery" />
      </div>
    </div>
  )
}

/** The standalone page for route /bits. */
export function BitLibraryPage({ onClose }: { onClose?: () => void }) {
  const [units, setUnits] = useState<Units>(lastUnits())
  return (
    <div className="bl-page">
      <header className="bl-page__head">
        <a className="bl-page__brand" href="/">
          <Ic.FormaLogo size={22} />
          <span>Forma Studio</span>
        </a>
        {onClose && (
          <button type="button" className="ss-btn ss-btn--sm" onClick={onClose}>
            Back
          </button>
        )}
      </header>
      <BitLibrary units={units} onUnitsChange={setUnits} />
    </div>
  )
}
