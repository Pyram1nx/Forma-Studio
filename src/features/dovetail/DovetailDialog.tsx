// Full-screen "Joinery" dialog: pick a joint (dovetail, fine-pin dovetail, Knapp, finger), set the boards,
// see the corner in 3D and add both boards' layouts to the design. Every number has a sensible
// automatic value; overriding one shows a reset. Geometry lives in ./joints (and ./dovetail).
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { ImportPayload, Units } from '../../model/types'
import { fmtLen } from '../../model/factory'
import { NumField, StepperParam } from '../../editor/Panels'
import { useScrubRestore } from '../../state/scrubRestore'
import { BITS, DEFAULT_BIT_ID } from '../carve3d/bits'
import BitPhoto from '../bitlibrary/BitPhoto'
import { saveCutFiles } from '../carve3d/saveCutFiles'
import WoodCustomize, { Choices } from '../carve3d/WoodCustomize'
import { DEFAULT_WOOD, packWood, readWood, type PackedWood, type Wood } from '../carve3d/wood'
import { IconCustomize } from '../../ui/icons'
import JointViewer from './JointViewer'
import { buildJointCutFiles } from './cutFiles'
import { autoTails, DEFAULT_PRESET, DOVETAIL_PRESETS, dovetailLayout, DEFAULT_GLUE_GAP, maxTails, type DovetailBit, type DovetailParams } from './dovetail'
import {
  angleToSlope,
  CUSTOM_BIT,
  DEFAULT_FIT,
  dovetailJoint,
  fingerJoint,
  finePinJoint,
  knappJoint,
  pickBit,
  resolveFinePin,
  resolveFinger,
  resolveKnapp,
  STRAIGHT_BITS,
  type BitChoice,
  type BoardLayout,
  type FingerDraft,
  type FinePinDraft,
  type Fit,
  type JointKind,
  type JointModel,
  type KnappDraft,
} from './joints'
import { clearJoineryStart, readJoineryStart, type JointLayout } from './joineryStart'
import '../carve3d/carve3d.css'
import './dovetail.css'

export interface DovetailDialogProps {
  units: Units
  onClose: () => void
  onImport: (p: ImportPayload) => void
  /** The tool page's units picker; this tool has no settings dropdown for it yet. */
  onUnitsChange?: (u: Units) => void
  /**
   * The saved design's JSON to open (null = a new design). Left out, the dialog keeps its single
   * autosaved joint, as before saved designs.
   */
  saved?: string | null
  /** Called with the joint's JSON on every change (instead of the single autosave). */
  onSave?: (raw: string) => void
  /** The Forma logo that opens the app menu, for the top left corner (ui/LogoMenuButton). */
  menuButton?: ReactNode
}

const STORE = 'formastudio:joinery-v2'

const KINDS: { id: JointKind; name: string; blurb: string }[] = [
  { id: 'dovetail', name: 'Dovetail', blurb: 'Classic through dovetails, cut with a dovetail bit on the end grain.' },
  { id: 'finepin', name: 'Fine pin', blurb: 'Through dovetails with pins as fine as your smallest straight bit. No dovetail bit needed.' },
  { id: 'knapp', name: 'Knapp', blurb: 'The pin-and-cove drawer joint: dowels on the front, half-round coves on the side.' },
  { id: 'finger', name: 'Finger', blurb: 'Square interlocking fingers (a box joint), cut with straight bits. Strong, simple, and a lot of glue surface.' },
]

// ---------------------------------------------------------------------------------------------
// Defaults and saved state

function defaultFinePin(units: Units): FinePinDraft {
  const inch = units === 'in'
  return {
    width: inch ? 152.4 : 150,
    tailThick: inch ? 12.7 : 12,
    pinThick: inch ? 12.7 : 12,
    pins: null,
    pinWidth: null,
    slope: 6,
    edgePin: null,
    tailBit: { id: CUSTOM_BIT, custom: inch ? { diameter: 1.5875, cutLength: 12.7 } : { diameter: 2, cutLength: 15 } },
    pinBit: pickBit(6.35, 14),
    fit: { ...DEFAULT_FIT[units] },
  }
}

function defaultKnapp(units: Units): KnappDraft {
  const inch = units === 'in'
  return {
    width: inch ? 101.6 : 100,
    sideThick: inch ? 12.7 : 12,
    frontThick: inch ? 19.05 : 19,
    pins: null,
    dowel: null,
    dowelLength: 0,
    cove: null,
    style: 'cove',
    margin: null,
    dowelPos: null,
    hidden: false,
    skin: inch ? 3.175 : 3,
    sideBit: pickBit(3.175, 12.7),
    frontBit: pickBit(4, 14),
    fit: { ...DEFAULT_FIT[units] },
  }
}

function defaultFinger(units: Units, start: JointLayout | null = null): FingerDraft {
  const inch = units === 'in'
  const t = inch ? 12.7 : 12
  return {
    width: inch ? 152.4 : 150,
    aThick: t,
    bThick: t,
    count: null,
    start: 'a',
    fingerWidth: null,
    ratio: 1,
    edgeWidth: null,
    graduate: start === 'finger-graduated' ? 0.5 : 0,
    aCut: 'upright',
    aBit: pickBit(6.35, t + 1),
    bBit: pickBit(6.35, t + 1),
    fit: { ...DEFAULT_FIT[units] },
  }
}

/** The dovetail-bit joint's settings, as saved. */
interface DovetailDraft {
  presetId: string
  bit: DovetailBit
  width: number
  tailThick: number
  pinThick: number
  /** null = follow the board width; 'max' = as many as fit (Infinity, which JSON can't hold). */
  tails: number | 'max' | null
  pinSet: number | null
  straightId: string
  glueGap: number
}

interface Saved {
  kind?: JointKind
  dovetail?: DovetailDraft
  finepin?: FinePinDraft
  knapp?: KnappDraft
  finger?: FingerDraft
  units?: Units
  wood?: PackedWood
}

/** The single autosaved joint from before saved designs (toolDesigns.legacyToolState reads it too). */
function readLegacyJoint(): string | null {
  try {
    return localStorage.getItem(STORE)
  } catch {
    return null
  }
}

function loadSaved(raw: string | null, units: Units): Saved {
  try {
    const s = JSON.parse(raw ?? '{}') as Saved
    // A design in other units starts from that unit's round numbers.
    return s.units === units ? s : { kind: s.kind, wood: s.wood }
  } catch {
    return {}
  }
}

/** Joints-page layouts that pick a joint kind. */
const START_KIND: Partial<Record<JointLayout, JointKind>> = { 'fine-pin': 'finepin', knapp: 'knapp', finger: 'finger', 'finger-graduated': 'finger' }

// ---------------------------------------------------------------------------------------------
// Small pieces

function KindGlyph({ kind }: { kind: JointKind }) {
  if (kind === 'finger')
    return (
      <svg viewBox="0 0 48 32" className="jt-kind__glyph" aria-hidden="true">
        <rect x="2" y="4" width="44" height="26" className="jt-g-tail" />
        {[2, 20, 38].map((x) => (
          <rect key={x} x={x} y="4" width="8" height="14" className="jt-g-pin" />
        ))}
        <rect x="2" y="2" width="44" height="2" className="jt-g-pin" />
      </svg>
    )
  if (kind === 'knapp')
    return (
      <svg viewBox="0 0 48 32" className="jt-kind__glyph" aria-hidden="true">
        <path d="M2 4H46V14H40A6 6 0 0 0 28 14H20A6 6 0 0 0 8 14H2Z" className="jt-g-pin" />
        <path d="M2 14H8A6 6 0 0 1 20 14H28A6 6 0 0 1 40 14H46V30H2Z" className="jt-g-tail" />
        <circle cx="14" cy="14" r="2.6" className="jt-g-pin" />
        <circle cx="34" cy="14" r="2.6" className="jt-g-pin" />
      </svg>
    )
  const fine = kind === 'finepin'
  const pins = fine ? [4, 15, 26, 37] : [4, 24]
  const wN = fine ? 1.6 : 4
  const wW = fine ? 4 : 8
  return (
    <svg viewBox="0 0 48 32" className="jt-kind__glyph" aria-hidden="true">
      <rect x="2" y="4" width="44" height="26" className="jt-g-tail" />
      {[0, ...pins.map((x) => x + (fine ? 5.5 : 10)), 46].map((cx, i) => (
        <path key={i} d={`M${cx - wN} 4H${cx + wN}L${cx + wW} 18H${cx - wW}Z`} className="jt-g-pin" />
      ))}
      <rect x="2" y="2" width="44" height="2" className="jt-g-pin" />
    </svg>
  )
}

// ---------------------------------------------------------------------------------------------
// The setup guide: one joint, then the boards, then that joint's own steps, then the cut card.

type StepId = 'joint' | 'boards' | 'bits' | 'layout' | 'look' | 'fit' | 'cut'

/** One step of the guide: its short name (progress bar), title, one line on what to decide, and its fields. */
interface GuideStep {
  id: StepId
  short: string
  title: string
  lead: string
  body: ReactNode
}

/** The joint-specific steps between the joint and the cut card. */
type JointSteps = Partial<Record<Exclude<StepId, 'joint' | 'cut'>, Omit<GuideStep, 'id'>>>

const STEP_ORDER: StepId[] = ['joint', 'boards', 'bits', 'layout', 'look', 'fit', 'cut']

/** Common stock thicknesses, as one-click picks under a thickness field. */
const STOCK: Record<Units, { v: number; label: string }[]> = {
  mm: [6, 9, 12, 15, 18, 19].map((v) => ({ v, label: String(v) })),
  in: [
    { v: 6.35, label: '¼″' },
    { v: 9.525, label: '⅜″' },
    { v: 12.7, label: '½″' },
    { v: 15.875, label: '⅝″' },
    { v: 19.05, label: '¾″' },
  ],
}

/** A board thickness: the field, with common stock sizes to pick from under it. */
function Thickness({ label, hint, value, units, min, onCommit }: { label: string; hint?: string; value: number; units: Units; min: number; onCommit: (v: number) => void }) {
  return (
    <div className="ss-field jt-thick">
      <span className="ss-label">{label}</span>
      {hint && <span className="c3d-muted-note">{hint}</span>}
      <NumField label={label} adorn="T" units={units} value={value} onCommit={(v) => v > 0 && onCommit(Math.max(min, v))} />
      <div className="jt-chips" role="group" aria-label={`${label}: common sizes`}>
        {STOCK[units]
          .filter((s) => s.v >= min)
          .map((s) => (
            <button key={s.v} type="button" className="jt-chip" aria-pressed={Math.abs(s.v - value) < 0.01} onClick={() => onCommit(s.v)}>
              {s.label}
            </button>
          ))}
      </div>
    </div>
  )
}

/** The board-width field, with a line on what width means for this joint. */
function BoardWidth({ label, hint, value, units, onCommit }: { label: string; hint: string; value: number; units: Units; onCommit: (v: number) => void }) {
  return (
    <div className="ss-field">
      <span className="ss-label">{label}</span>
      <span className="c3d-muted-note">{hint}</span>
      <NumField label={label} adorn="W" units={units} value={value} onCommit={(v) => v > 0 && onCommit(Math.max(10, v))} />
    </div>
  )
}

/** A muted line under a choice, saying what the picked option does. */
const Note = ({ children }: { children: ReactNode }) => <span className="c3d-muted-note">{children}</span>

/** A labelled field whose value is automatic until set; set values show a reset. */
function Auto({ label, auto, onReset, children }: { label: string; auto: boolean; onReset: () => void; children: ReactNode }) {
  return (
    <div className="ss-field">
      <span className="ss-label jt-label">
        {label}
        {auto ? (
          <span className="jt-auto" title="Worked out for you. Type a value to set your own.">
            auto
          </span>
        ) : (
          <button type="button" className="jt-reset" onClick={onReset} title="Back to the automatic value">
            ↺ auto
          </button>
        )}
      </span>
      {children}
    </div>
  )
}

function Plain({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="ss-field">
      <span className="ss-label">{label}</span>
      {children}
    </div>
  )
}

function Seg<T extends string | number>({ label, value, options, onChange }: { label: string; value: T | null; options: { v: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="ss-seg jt-seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={String(o.v)} type="button" aria-pressed={value === o.v} onClick={() => onChange(o.v)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

function BitSelect({ label, choice, units, onChange }: { label: string; choice: BitChoice; units: Units; onChange: (c: BitChoice) => void }) {
  const custom = choice.id === CUSTOM_BIT
  return (
    <Plain label={label}>
      <select className="ss-select" aria-label={label} value={choice.id} onChange={(e) => onChange({ ...choice, id: e.target.value })}>
        {STRAIGHT_BITS.map((b) => (
          <option key={b.id} value={b.id}>
            {b.name}
          </option>
        ))}
        <option value={CUSTOM_BIT}>Other bit (2 mm, 1/16″…)</option>
      </select>
      {custom && (
        <div className="c3d-two">
          <NumField label={`${label} diameter`} adorn="Ø" units={units} value={choice.custom.diameter} onCommit={(v) => v > 0.2 && onChange({ ...choice, custom: { ...choice.custom, diameter: v } })} />
          <NumField label={`${label} cutting length`} adorn="↧" units={units} value={choice.custom.cutLength} onCommit={(v) => v > 0.5 && onChange({ ...choice, custom: { ...choice.custom, cutLength: v } })} />
        </div>
      )}
    </Plain>
  )
}

type CornerOption = { v: Fit['corners']; label: string; note: string }

const ROUND_NOTE = 'No hand work: the mating board is cut round to match the corners the bit leaves.'
const CHISEL_NOTE = 'Crisp traditional look: square the corners with a chisel after cutting.'

function FitFields({
  fit,
  units,
  onChange,
  cornerLabels,
  corners,
}: {
  fit: Fit
  units: Units
  onChange: (f: Fit) => void
  /** The round / chisel labels; or give `corners` for other choices, or neither to leave them out. */
  cornerLabels?: [string, string]
  corners?: CornerOption[]
}) {
  const options: CornerOption[] =
    corners ??
    (cornerLabels
      ? [
          { v: 'round', label: cornerLabels[0], note: ROUND_NOTE },
          { v: 'chisel', label: cornerLabels[1], note: CHISEL_NOTE },
        ]
      : [])
  const picked = options.find((o) => o.v === fit.corners) ?? options[0]
  return (
    <>
      {picked && (
        <>
          <Plain label="inside corners">
            <Seg label="Inside corners" value={picked.v} options={options} onChange={(v) => onChange({ ...fit, corners: v })} />
          </Plain>
          <Note>{picked.note}</Note>
        </>
      )}
      <div className="c3d-two">
        <Plain label="glue gap (per side)">
          <NumField label="Glue gap" adorn="G" units={units} value={fit.gap} onCommit={(v) => v >= 0 && onChange({ ...fit, gap: Math.min(v, 1) })} />
        </Plain>
        <Plain label="leave proud">
          <NumField label="Leave proud" adorn="+" units={units} value={fit.proud} onCommit={(v) => v >= 0 && onChange({ ...fit, proud: Math.min(v, 3) })} />
        </Plain>
      </div>
      <Note>The glue gap leaves room for glue on every joint face. Leave proud lets the joint stand a little past the faces, to plane flush after glue-up.</Note>
    </>
  )
}

/** One board's layout as a thumbnail; click to enlarge. */
function LayoutCard({ layout, big, onToggle }: { layout: BoardLayout; big: boolean; onToggle: () => void }) {
  const pts = [...layout.guide.pts, ...layout.cuts.flatMap((k) => k.contours.flatMap((c) => c.pts))]
  const pad = 3
  const minX = Math.min(...pts.map((p) => p.x)) - pad
  const maxX = Math.max(...pts.map((p) => p.x)) + pad
  const minY = Math.min(...pts.map((p) => p.y)) - pad
  const maxY = Math.max(...pts.map((p) => p.y)) + pad
  const d = (cs: { pts: { x: number; y: number }[]; closed: boolean }[]) => cs.map((k) => 'M' + k.pts.map((p) => `${+p.x.toFixed(3)} ${+p.y.toFixed(3)}`).join('L') + (k.closed ? 'Z' : '')).join('')
  return (
    <button type="button" className={`dt-card${big ? ' dt-card--big' : ''}`} onClick={onToggle} aria-label={`${layout.title} layout${big ? ', click to shrink' : ', click to enlarge'}`}>
      <span className="dt-card__head">
        <span className="dt-card__title">{layout.title}</span>
        <span className="ss-muted">{layout.sub}</span>
      </span>
      <svg viewBox={`${minX} ${minY} ${maxX - minX} ${maxY - minY}`} preserveAspectRatio="xMidYMid meet" className="dt-card__svg">
        <path d={d([layout.guide])} className="dt-svg__board" vectorEffect="non-scaling-stroke" />
        {layout.cuts.map((k, i) =>
          k.type === 'online' ? (
            <g key={i}>
              <path d={d(k.contours)} className="dt-svg__band" strokeWidth={k.bitDia} />
              <path d={d(k.contours)} className="dt-svg__line" vectorEffect="non-scaling-stroke" />
            </g>
          ) : (
            <path key={i} d={d(k.contours)} className="dt-svg__pocket" fillRule="evenodd" vectorEffect="non-scaling-stroke" />
          ),
        )}
      </svg>
    </button>
  )
}

// ---------------------------------------------------------------------------------------------
// The original dovetail-bit joint's controls

const STRAIGHT_FOR_DOVETAIL = BITS.filter((b) => b.type === 'flat')

/** Side view of the dovetail bit: shank, flanks at the bit's angle, the tip at its widest. */
function BitGlyph({ bit }: { bit: DovetailBit }) {
  const t = Math.tan((Math.min(Math.max(bit.angle, 0), 40) * Math.PI) / 180)
  const h = 26
  const half = 13
  const top = Math.max(4, half - h * t)
  const cx = 30
  return (
    <svg className="dt-bit" viewBox="0 0 60 64" aria-hidden="true">
      <rect x={cx - 4} y={2} width={8} height={24} rx={1.5} className="dt-bit__shank" />
      <path d={`M${cx - top} 28 L${cx + top} 28 L${cx + half} ${28 + h} L${cx - half} ${28 + h} Z`} className="dt-bit__cutter" />
    </svg>
  )
}

function useDovetailBit(units: Units, start: JointLayout | null, L: (mm: number) => string, saved?: DovetailDraft) {
  const inch = units === 'in'
  /** A saved joint, unless a Joints-page layout picks the start. */
  const s = start ? undefined : saved
  const [presetId, setPresetId] = useState<string>(s?.presetId ?? DEFAULT_PRESET.id)
  const [bit, setBit] = useState<DovetailBit>(s?.bit ?? DEFAULT_PRESET.bit)
  const [width, setWidth] = useState(s?.width ?? (inch ? 152.4 : 150))
  const [tailThick, setTailThick] = useState(s?.tailThick ?? (inch ? 12.7 : 12))
  const [pinThick, setPinThick] = useState(s?.pinThick ?? (inch ? 12.7 : 12))
  /** null = follow the board width. Infinity = as many as fit. */
  const [tailsSet, setTailsSet] = useState<number | null>(() =>
    s ? (s.tails === 'max' ? Infinity : s.tails) : start === 'single' ? 1 : start === 'fine' ? Infinity : null,
  )
  /** null = the bit diameter (one pass per pin). */
  const [pinSet, setPinSet] = useState<number | null>(() => (s ? s.pinSet : start === 'wide-pins' ? 2 * DEFAULT_PRESET.bit.diameter : null))
  const [straightId, setStraightId] = useState(s?.straightId ?? DEFAULT_BIT_ID)
  const [glueGap, setGlueGap] = useState<number>(s?.glueGap ?? DEFAULT_GLUE_GAP[units])
  useScrubRestore(() => () => {
    setPresetId(presetId)
    setBit(bit)
    setWidth(width)
    setTailThick(tailThick)
    setPinThick(pinThick)
    setTailsSet(tailsSet)
    setPinSet(pinSet)
    setGlueGap(glueGap)
  })
  const draft: DovetailDraft = useMemo(
    () => ({ presetId, bit, width, tailThick, pinThick, tails: tailsSet === Infinity ? 'max' : tailsSet, pinSet, straightId, glueGap }),
    [presetId, bit, width, tailThick, pinThick, tailsSet, pinSet, straightId, glueGap],
  )

  const preset = DOVETAIL_PRESETS.find((p) => p.id === presetId)
  const catalogBit = preset?.bitId ? BITS.find((b) => b.id === preset.bitId) : undefined
  const straight = STRAIGHT_FOR_DOVETAIL.find((b) => b.id === straightId) ?? STRAIGHT_FOR_DOVETAIL[0]
  const pinWidth = Math.max(bit.diameter, pinSet ?? bit.diameter)
  const limit = maxTails({ width, pinWidth, straightBit: straight.diameter, glueGap })
  const tails = Math.min(limit, tailsSet ?? autoTails(width, pinWidth))
  const params: DovetailParams = useMemo(
    () => ({ bit, width, tailThick, pinThick, tails, pinWidth, straightBit: straight.diameter, glueGap }),
    [bit, width, tailThick, pinThick, tails, pinWidth, straight.diameter, glueGap],
  )
  const layout = useMemo(() => dovetailLayout(params), [params])
  const model = useMemo(
    () => dovetailJoint(params, preset?.name ?? `Custom ${+bit.angle.toFixed(2)}° · Ø${+bit.diameter.toFixed(2)} mm`, preset?.bitId, L),
    [params, preset, bit, L],
  )
  const setBitField = (patch: Partial<DovetailBit>) => {
    setBit((b) => ({ ...b, ...patch }))
    setPresetId('custom')
  }
  const pos = (set: (v: number) => void, min = 0.5) => (v: number) => v > 0 && set(Math.max(min, v))

  const steps: JointSteps = {
    boards: {
      short: 'Boards',
      title: 'Your boards',
      lead: 'Measure the two boards that meet at the corner. The tails go on one, the pins on the other.',
      body: (
        <>
          <BoardWidth label="Board width" hint="How wide the boards are across the joint." value={width} units={units} onCommit={setWidth} />
          <Thickness label="Tail board thickness" value={tailThick} units={units} min={1} onCommit={setTailThick} />
          <Thickness label="Pin board thickness" value={pinThick} units={units} min={1} onCommit={setPinThick} />
        </>
      ),
    },
    bits: {
      short: 'Bits',
      title: 'Your bits',
      lead: 'Pick the dovetail bit that cuts the tails, and the straight bit that clears the waste between the pins.',
      body: (
        <>
          <div className="dt-bitrow">
            {catalogBit ? (
              <span className="dt-photo" title={catalogBit.name}>
                <BitPhoto bit={catalogBit} className="dt-photo__img" />
              </span>
            ) : (
              <BitGlyph bit={bit} />
            )}
            <div className="dt-bitrow__fields">
              <select
                className="ss-select"
                aria-label="Dovetail bit"
                value={presetId}
                onChange={(e) => {
                  const p = DOVETAIL_PRESETS.find((x) => x.id === e.target.value)
                  setPresetId(e.target.value)
                  if (p) setBit(p.bit)
                }}
              >
                {DOVETAIL_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
                <option value="custom">Custom dovetail bit</option>
              </select>
              <div className="c3d-two">
                <NumField label="Bit angle" adorn="∠" kind="angle" units={units} value={bit.angle} onCommit={(v) => v > 0 && v < 45 && setBitField({ angle: v })} />
                <NumField label="Bit diameter" adorn="Ø" units={units} value={bit.diameter} onCommit={pos((v) => setBitField({ diameter: v }), 2)} />
              </div>
            </div>
          </div>
          <Plain label="dovetail bit cutting length">
            <NumField label="Cutting length" units={units} value={bit.fluteLength} onCommit={pos((v) => setBitField({ fluteLength: v }), 1)} />
          </Plain>
          <Plain label="pin board bit">
            <select className="ss-select" aria-label="Straight bit" value={straight.id} onChange={(e) => setStraightId(e.target.value)}>
              {STRAIGHT_FOR_DOVETAIL.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </Plain>
        </>
      ),
    },
    layout: {
      short: 'Tails',
      title: 'Tails & pins',
      lead: 'Plan the joint across the board. The count follows the board width until you set your own.',
      body: (
        <>
          <Auto label="tails" auto={tailsSet == null} onReset={() => setTailsSet(null)}>
            <StepperParam label="Tails" value={tails} min={1} max={limit} onCommit={(v) => setTailsSet(v)} />
          </Auto>
          <Auto label="pin width (at least the bit)" auto={pinSet == null} onReset={() => setPinSet(null)}>
            <NumField label="Pin width" units={units} value={pinWidth} onCommit={(v) => v > 0 && setPinSet(Math.max(bit.diameter, v))} />
          </Auto>
          <Note>
            Tails {L(layout.tailNarrow)} → {L(layout.tailWide)} · pins {L(Math.max(0, layout.pinNarrow))} → {L(pinWidth)} · up to {limit} tails with these bits
          </Note>
        </>
      ),
    },
    fit: {
      short: 'Fit',
      title: 'Fit',
      lead: 'The default suits most bits and woods. Loosen it if a test joint is too tight to close.',
      body: (
        <>
          <Plain label="glue gap (per side)">
            <NumField label="Glue gap" adorn="G" units={units} value={glueGap} onCommit={(v) => v >= 0 && setGlueGap(Math.min(v, 2))} />
          </Plain>
          <Note>Room for glue on every joint face. Too tight and the joint won’t close; too loose and it rattles.</Note>
        </>
      ),
    },
  }
  return { model, steps, draft }
}

// ---------------------------------------------------------------------------------------------
// The dialog

export default function DovetailDialog({ units, saved: savedRaw, onSave, menuButton }: DovetailDialogProps) {
  const L = useMemo(() => (mm: number) => fmtLen(mm, units), [units])
  /** A layout picked on the account's Joints page (./joineryStart); null = last session's joint. */
  const [start] = useState(readJoineryStart)
  useEffect(() => clearJoineryStart(), [])
  const [saved] = useState(() => loadSaved(savedRaw === undefined ? readLegacyJoint() : savedRaw, units))
  const [kind, setKind] = useState<JointKind>(() => (start ? (START_KIND[start] ?? 'dovetail') : (saved.kind ?? 'dovetail')))
  const [fp, setFp] = useState<FinePinDraft>(() => (start === 'fine-pin' ? defaultFinePin(units) : (saved.finepin ?? defaultFinePin(units))))
  const [kn, setKn] = useState<KnappDraft>(() => (start === 'knapp' ? defaultKnapp(units) : (saved.knapp ?? defaultKnapp(units))))
  const [fg, setFg] = useState<FingerDraft>(() => (start && START_KIND[start] === 'finger' ? defaultFinger(units, start) : (saved.finger ?? defaultFinger(units))))
  const [apart, setApart] = useState(false)
  const [wood, setWood] = useState(() => (saved.wood ? readWood(saved.wood) : undefined))
  /** The wood being tried out in Customize; null while it is closed. */
  const [woodDraft, setWoodDraft] = useState<Wood | null>(null)
  const [big, setBig] = useState<'tail' | 'pin' | null>(null)
  useScrubRestore(() => () => {
    setFp(fp)
    setKn(kn)
    setFg(fg)
  })
  /**
   * Where the guide opens: a new joint starts at the joint picker; a layout picked on the Joints
   * page has its joint already, so it starts at the boards; a saved joint opens on its cut card.
   */
  const [stepId, setStepId] = useState<StepId>(() => (start ? 'boards' : saved.kind ? 'cut' : 'joint'))

  const dove = useDovetailBit(units, start, L, saved.dovetail)
  const onSaveRef = useRef(onSave)
  useLayoutEffect(() => {
    onSaveRef.current = onSave
  })

  useEffect(() => {
    const raw = JSON.stringify({ kind, dovetail: dove.draft, finepin: fp, knapp: kn, finger: fg, units, wood: packWood(wood) } satisfies Saved)
    if (onSaveRef.current) return onSaveRef.current(raw)
    try {
      localStorage.setItem(STORE, raw)
    } catch {
      /* storage full or blocked: nothing to remember */
    }
  }, [kind, dove.draft, fp, kn, fg, units, wood])

  const fpModel = useMemo(() => finePinJoint(fp, L), [fp, L])
  const knModel = useMemo(() => knappJoint(kn, L), [kn, L])
  const fgModel = useMemo(() => fingerJoint(fg, L), [fg, L])
  const model: JointModel = kind === 'dovetail' ? dove.model : kind === 'finepin' ? fpModel : kind === 'knapp' ? knModel : fgModel

  const upFp = (patch: Partial<FinePinDraft>) => setFp((d) => ({ ...d, ...patch }))
  const upKn = (patch: Partial<KnappDraft>) => setKn((d) => ({ ...d, ...patch }))
  const upFg = (patch: Partial<FingerDraft>) => setFg((d) => ({ ...d, ...patch }))

  // ----- Fine pin
  const fr = resolveFinePin(fp)
  const fineSteps: JointSteps = {
    boards: {
      short: 'Boards',
      title: 'Your boards',
      lead: 'Measure the two boards that meet at the corner. The fine pins go on one, the tails on the other.',
      body: (
        <>
          <BoardWidth label="Board width" hint="How wide the boards are across the joint." value={fp.width} units={units} onCommit={(v) => upFp({ width: v })} />
          <Thickness label="Tail board thickness" value={fp.tailThick} units={units} min={1} onCommit={(v) => upFp({ tailThick: v })} />
          <Thickness label="Pin board thickness" value={fp.pinThick} units={units} min={1} onCommit={(v) => upFp({ pinThick: v })} />
        </>
      ),
    },
    bits: {
      short: 'Bits',
      title: 'Your bits',
      lead: 'Two straight bits: your finest one sets how slim the pins can be; a bigger one clears the pin board quickly.',
      body: (
        <>
          <BitSelect label="tail board (finest pins)" choice={fp.tailBit} units={units} onChange={(c) => upFp({ tailBit: c, pinWidth: null })} />
          <BitSelect label="pin board (clears the waste)" choice={fp.pinBit} units={units} onChange={(c) => upFp({ pinBit: c })} />
          <Note>Finest pin these bits allow: {L(fr.minPinWidth)}</Note>
        </>
      ),
    },
    layout: {
      short: 'Pins',
      title: 'Pins',
      lead: 'Plan the pins across the board. Everything follows the board and bits until you set your own.',
      body: (
        <>
          <Auto label="pins (plus a half pin at each edge)" auto={fp.pins == null} onReset={() => upFp({ pins: null })}>
            <StepperParam label="Pins" value={fr.pins} min={0} max={Math.max(0, fr.maxPins)} onCommit={(v) => upFp({ pins: v })} />
          </Auto>
          <Auto label="pin width at the face" auto={fp.pinWidth == null} onReset={() => upFp({ pinWidth: null })}>
            <NumField label="Pin width" units={units} value={fr.pinWidth} onCommit={(v) => v > 0 && upFp({ pinWidth: Math.max(fr.minPinWidth, v) })} />
          </Auto>
          <Plain label="slope">
            <div className="jt-row">
              <Seg
                label="Dovetail slope"
                value={[5, 6, 8].includes(fp.slope) ? fp.slope : null}
                options={[
                  { v: 5, label: '1:5' },
                  { v: 6, label: '1:6' },
                  { v: 8, label: '1:8' },
                ]}
                onChange={(v) => upFp({ slope: v })}
              />
              <NumField label="Slope angle" adorn="∠" kind="angle" units={units} value={+fr.angle.toFixed(2)} onCommit={(v) => v > 0 && v < 40 && upFp({ slope: angleToSlope(v) })} />
            </div>
          </Plain>
          <Auto label="edge pins at the face" auto={fp.edgePin == null} onReset={() => upFp({ edgePin: null })}>
            <NumField label="Edge pin width" units={units} value={fr.edgePin} onCommit={(v) => v > 0 && upFp({ edgePin: Math.max(0.5, v) })} />
          </Auto>
          <Note>
            Pins {L(fr.pinWidth)} → {L(fr.pinWide)} · tails {L(Math.max(0, fr.tailWide))} → {L(Math.max(0, fr.tailNarrow))}
          </Note>
        </>
      ),
    },
    fit: {
      short: 'Fit',
      title: 'Fit',
      lead: 'Decide how to deal with the round corners a bit leaves. The rest suits most woods as it is.',
      body: <FitFields fit={fp.fit} units={units} onChange={(f) => upFp({ fit: f })} cornerLabels={['Round to match', 'Chisel square']} />,
    },
  }

  // ----- Knapp
  const kr = resolveKnapp(kn)
  const knappSteps: JointSteps = {
    boards: {
      short: 'Boards',
      title: 'Your drawer parts',
      lead: 'Measure the drawer front and side. The dowels stand on the front; the side gets the holes and coves.',
      body: (
        <>
          <BoardWidth label="Drawer height" hint="The width of the boards: how tall the drawer is." value={kn.width} units={units} onCommit={(v) => upKn({ width: v })} />
          <Thickness label="Drawer side thickness" value={kn.sideThick} units={units} min={2} onCommit={(v) => upKn({ sideThick: v })} />
          <Thickness label="Drawer front thickness" value={kn.frontThick} units={units} min={4} onCommit={(v) => upKn({ frontThick: v })} />
        </>
      ),
    },
    bits: {
      short: 'Bits',
      title: 'Your bits',
      lead: 'A small bit drills the side’s holes and coves; the front’s bit cuts away around the dowels.',
      body: (
        <>
          <BitSelect label="drawer side (holes and coves)" choice={kn.sideBit} units={units} onChange={(c) => upKn({ sideBit: c })} />
          <BitSelect label="drawer front (around the dowels)" choice={kn.frontBit} units={units} onChange={(c) => upKn({ frontBit: c })} />
          <Note>Smallest cove the front bit can cut: {L(kr.minCove)}</Note>
        </>
      ),
    },
    layout: {
      short: 'Dowels',
      title: 'Dowels & coves',
      lead: 'Plan the dowels up the drawer. Their count and size follow the drawer until you set your own.',
      body: (
        <>
          <Auto label="dowels" auto={kn.pins == null} onReset={() => upKn({ pins: null })}>
            <StepperParam label="Dowels" value={kr.pins} min={1} max={kr.maxPins} onCommit={(v) => upKn({ pins: v })} />
          </Auto>
          <div className="c3d-two">
            <Auto label="dowel Ø" auto={kn.dowel == null} onReset={() => upKn({ dowel: null })}>
              <NumField label="Dowel diameter" adorn="Ø" units={units} value={kr.dowel} onCommit={(v) => v > 0 && upKn({ dowel: Math.max(1, v) })} />
            </Auto>
            <Auto label={kn.style === 'straight' ? 'set-back' : 'cove radius'} auto={kn.cove == null} onReset={() => upKn({ cove: null })}>
              <NumField label="Cove radius" adorn="R" units={units} value={kr.cove} onCommit={(v) => v > 0 && upKn({ cove: v })} />
            </Auto>
          </div>
          <details className="jt-more">
            <summary>Spacing</summary>
            <div className="jt-more__body">
              <div className="c3d-two">
                <Auto label="edge to 1st dowel" auto={kn.margin == null} onReset={() => upKn({ margin: null })}>
                  <NumField label="Edge margin" units={units} value={kr.margin} onCommit={(v) => v > 0 && upKn({ margin: Math.min(v, kn.width / 2) })} />
                </Auto>
                <Auto label="dowel from inside" auto={kn.dowelPos == null} onReset={() => upKn({ dowelPos: null })}>
                  <NumField label="Dowel position" units={units} value={kr.dowelPos} onCommit={(v) => v >= 0 && upKn({ dowelPos: Math.min(v, kn.frontThick) })} />
                </Auto>
              </div>
            </div>
          </details>
          <Note>
            Spacing {L(kr.pitch)} · front lap {L(Math.max(0, kr.lap))}
          </Note>
        </>
      ),
    },
    look: {
      short: 'Look',
      title: 'How it looks',
      lead: 'Choose the shape of the side’s end, the dowels, and whether the joint shows on the drawer side.',
      body: (
        <>
          <Plain label="side end">
            <Seg
              label="Side end"
              value={kn.style}
              options={[
                { v: 'cove', label: 'Coves' },
                { v: 'straight', label: 'Straight' },
              ]}
              onChange={(v) => upKn({ style: v })}
            />
          </Plain>
          <Plain label="joint on the side's face">
            <Seg
              label="Joint on the side's face"
              value={kn.hidden ? 'hidden' : 'shows'}
              options={[
                { v: 'shows', label: 'Shows' },
                { v: 'hidden', label: 'Hidden' },
              ]}
              onChange={(v) => upKn({ hidden: v === 'hidden' })}
            />
          </Plain>
          {kn.hidden && (
            <Plain label="outer skin left on the side">
              <NumField label="Skin" units={units} value={kn.skin} onCommit={(v) => v > 0 && upKn({ skin: Math.min(v, kn.sideThick - 1) })} />
            </Plain>
          )}
          <Plain label="dowel shape">
            <div className="jt-row">
              <Seg
                label="Dowel shape"
                value={kn.dowelLength > 0 ? 'slot' : 'round'}
                options={[
                  { v: 'round', label: 'Round' },
                  { v: 'slot', label: 'Slot' },
                ]}
                onChange={(v) => upKn({ dowelLength: v === 'slot' ? Math.round(kr.dowel) : 0 })}
              />
              {kn.dowelLength > 0 && <NumField label="Extra slot length" adorn="+" units={units} value={kn.dowelLength} onCommit={(v) => v >= 0 && upKn({ dowelLength: v })} />}
            </div>
          </Plain>
        </>
      ),
    },
    fit: {
      short: 'Fit',
      title: 'Fit',
      lead: 'Decide how to deal with the round corners a bit leaves. The rest suits most woods as it is.',
      body: <FitFields fit={kn.fit} units={units} onChange={(f) => upKn({ fit: f })} cornerLabels={['Round to match', 'Pare to a point']} />,
    },
  }

  // ----- Finger
  const gr = resolveFinger(fg)
  const aWidths = gr.widths.filter((_, k) => gr.owner[k] === 'a')
  const bWidths = gr.widths.filter((_, k) => gr.owner[k] === 'b')
  const range = (ws: number[]) => {
    if (!ws.length) return '–'
    const lo = Math.min(...ws)
    const hi = Math.max(...ws)
    return hi - lo < 0.05 ? L(lo) : `${L(lo)}–${L(hi)}`
  }
  const ratioPreset = [0.5, 1, 2].find((v) => Math.abs(v - fg.ratio) < 1e-6) ?? null
  const fingerSteps: JointSteps = {
    boards: {
      short: 'Boards',
      title: 'Your boards',
      lead: 'Measure the two boards that meet at the corner. They can be different thicknesses.',
      body: (
        <>
          <BoardWidth label="Board width" hint="How wide the boards are across the joint." value={fg.width} units={units} onCommit={(v) => upFg({ width: v })} />
          <Thickness label="Board A thickness" value={fg.aThick} units={units} min={1} onCommit={(v) => upFg({ aThick: v })} />
          <Thickness label="Board B thickness" value={fg.bThick} units={units} min={1} onCommit={(v) => upFg({ bThick: v })} />
        </>
      ),
    },
    bits: {
      short: 'Cutting',
      title: 'How you’ll cut',
      lead: 'Board B always stands on end. Choose how board A goes on the machine, and the bit for each board.',
      body: (
        <>
          <Plain label="board A is cut">
            <Seg
              label="Board A is cut"
              value={fg.aCut}
              options={[
                { v: 'upright', label: 'Upright' },
                { v: 'flat', label: 'Flat' },
              ]}
              onChange={(v) => upFg({ aCut: v })}
            />
          </Plain>
          <Note>
            {fg.aCut === 'upright'
              ? 'End grain up, like board B: every socket runs out of both faces, so all the fingers come out dead square.'
              : 'Face up on a spoilboard, for boards too long to stand up. You’ll choose how to deal with the round corners in the Fit step.'}
          </Note>
          <BitSelect label="board A bit" choice={fg.aBit} units={units} onChange={(c) => upFg({ aBit: c })} />
          <BitSelect label="board B bit" choice={fg.bBit} units={units} onChange={(c) => upFg({ bBit: c })} />
        </>
      ),
    },
    layout: {
      short: 'Fingers',
      title: 'Fingers',
      lead: 'Plan the fingers across the board. Their count and width follow the board until you set your own.',
      body: (
        <>
          <Auto label="fingers (both boards)" auto={fg.count == null} onReset={() => upFg({ count: null })}>
            <StepperParam label="Fingers" value={gr.count} min={2} max={gr.maxCount} onCommit={(v) => upFg({ count: v })} />
          </Auto>
          <Plain label="edge fingers on">
            <Seg
              label="Edge fingers on"
              value={fg.start}
              options={[
                { v: 'a', label: gr.count % 2 ? 'Board A' : 'A, then B' },
                { v: 'b', label: gr.count % 2 ? 'Board B' : 'B, then A' },
              ]}
              onChange={(v) => upFg({ start: v })}
            />
          </Plain>
          <div className="c3d-two">
            <Auto label="finger width" auto={fg.fingerWidth == null} onReset={() => upFg({ fingerWidth: null })}>
              <NumField label="Finger width" units={units} value={gr.fingerWidth} onCommit={(v) => v > 0 && upFg({ fingerWidth: Math.max(1, v), count: null })} />
            </Auto>
            <Auto label="edge fingers" auto={fg.edgeWidth == null} onReset={() => upFg({ edgeWidth: null })}>
              <NumField label="Edge finger width" units={units} value={gr.edgeWidth} onCommit={(v) => v > 0 && upFg({ edgeWidth: Math.min(Math.max(0.5, v), fg.width / 2 - 0.5) })} />
            </Auto>
          </div>
          <Note>
            Board A fingers {range(aWidths)} · board B fingers {range(bWidths)} · up to {gr.maxCount} fingers with these bits
          </Note>
        </>
      ),
    },
    look: {
      short: 'Pattern',
      title: 'Pattern',
      lead: 'Optional and purely decorative: the joint is just as strong either way.',
      body: (
        <>
          <Plain label="A : B finger widths">
            <div className="jt-row">
              <Seg
                label="A to B finger widths"
                value={ratioPreset}
                options={[
                  { v: 0.5, label: '1:2' },
                  { v: 1, label: '1:1' },
                  { v: 2, label: '2:1' },
                ]}
                onChange={(v) => upFg({ ratio: v })}
              />
              <NumField label="A to B ratio" adorn="A:B" kind="ratio" step={0.1} units={units} value={fg.ratio} onCommit={(v) => v > 0 && upFg({ ratio: Math.min(5, Math.max(0.2, v)) })} />
            </div>
          </Plain>
          <Plain label="spacing">
            <Seg
              label="Finger spacing"
              value={fg.graduate === 0 ? 'even' : fg.graduate > 0 ? 'middle' : 'edges'}
              options={[
                { v: 'even', label: 'Even' },
                { v: 'middle', label: 'Wide middle' },
                { v: 'edges', label: 'Wide edges' },
              ]}
              onChange={(v) => upFg({ graduate: v === 'even' ? 0 : (v === 'middle' ? 1 : -1) * (Math.abs(fg.graduate) || 0.5) })}
            />
          </Plain>
          {fg.graduate !== 0 && (
            <Plain label="graduation (narrowest finger shrinks by)">
              <NumField
                label="Graduation"
                kind="ratio"
                suffix="%"
                step={5}
                units={units}
                value={Math.round(Math.abs(fg.graduate) * 100)}
                onCommit={(v) => v > 0 && upFg({ graduate: (Math.sign(fg.graduate) * Math.min(80, v)) / 100 })}
              />
            </Plain>
          )}
        </>
      ),
    },
    fit: {
      short: 'Fit',
      title: 'Fit',
      lead: fg.aCut === 'flat' ? 'Board A is cut flat, so its sockets have round corners: choose how board B’s fingers meet them.' : 'The defaults suit most bits and woods. Loosen the gap if a test joint is too tight to close.',
      body: (
        <FitFields
          fit={fg.fit}
          units={units}
          onChange={(f) => upFg({ fit: f })}
          corners={
            fg.aCut === 'flat'
              ? [
                  { v: 'round', label: 'Round', note: 'No hand work: board B’s finger shoulders are cut round to match board A’s socket corners.' },
                  { v: 'dogbone', label: 'Dogbone', note: 'A small overcut on the diagonal at each corner, so board B’s fingers stay square. Barely shows.' },
                  { v: 'tbone', label: 'T-bone', note: 'The overcut runs on along the socket instead, so the fingers keep their full width at the shoulder.' },
                  { v: 'chisel', label: 'Chisel', note: CHISEL_NOTE },
                ]
              : undefined
          }
        />
      ),
    },
  }

  const info = KINDS.find((k) => k.id === kind)!
  const jointSteps = kind === 'dovetail' ? dove.steps : kind === 'finepin' ? fineSteps : kind === 'knapp' ? knappSteps : fingerSteps

  const warnings =
    model.warnings.length > 0 ? (
      <div className="jt-warnings">
        {model.warnings.map((w) => (
          <div key={w} className="c3d-warn">
            {w}
          </div>
        ))}
      </div>
    ) : null

  const [exportMsg, setExportMsg] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)
  async function exportFiles() {
    setExporting(true)
    setExportMsg(null)
    try {
      const files = buildJointCutFiles(model, { baseName: `${info.name} joint`, units })
      const where = await saveCutFiles(files, `${info.name} joint`)
      setExportMsg(`${files.length - 1} cut files and the cut sheet saved to ${where}`)
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) setExportMsg(`Export failed: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setExporting(false)
    }
  }

  const steps: GuideStep[] = STEP_ORDER.flatMap((id): GuideStep[] => {
    if (id === 'joint')
      return [
        {
          id,
          short: 'Joint',
          title: 'Choose a joint',
          lead: 'Which joint are you making? The next steps are set up for the one you pick.',
          body: (
            <div className="jt-kinds" role="radiogroup" aria-label="Joint">
              {KINDS.map((k) => (
                <button
                  key={k.id}
                  type="button"
                  role="radio"
                  aria-checked={kind === k.id}
                  className="jt-kind"
                  onClick={() => setKind(k.id)}
                  onDoubleClick={() => {
                    setKind(k.id)
                    setStepId('boards')
                  }}
                >
                  <KindGlyph kind={k.id} />
                  <span className="jt-kind__text">
                    <span className="jt-kind__name">{k.name}</span>
                    <span className="jt-kind__blurb">{k.blurb}</span>
                  </span>
                </button>
              ))}
            </div>
          ),
        },
      ]
    if (id === 'cut')
      return [
        {
          id,
          short: 'Cut',
          title: 'Cut it',
          lead: 'Your joint is planned. Follow these steps at the machine; click a layout under the 3D view to see it larger.',
          body: (
            <>
              <ol className="jt-cutsteps" aria-label="Cut card">
                {model.steps.map((s, i) => (
                  <li key={i} className={`jt-cutstep jt-cutstep--${s.board}`}>
                    <span className="jt-cutstep__title">{s.title}</span>
                    {s.bit && <span className="jt-cutstep__bit">{s.bit}</span>}
                    <span className="jt-cutstep__text">{s.text}</span>
                  </li>
                ))}
              </ol>
              <div className="jt-export">
                <button
                  type="button"
                  className="ss-btn ss-btn--primary"
                  disabled={!model.ok || exporting}
                  title="One SVG per board and bit, numbered in cut order, plus a cut sheet. Each carries its cut types and depths, and every file of a board shares the board's frame, so they line up with the workpiece at the origin."
                  onClick={() => void exportFiles()}
                >
                  {exporting ? 'Saving…' : 'Export cut files'}
                </button>
                {exportMsg && <span className={exportMsg.startsWith('Export failed') ? 'c3d-error' : 'ss-muted c3d-note'}>{exportMsg}</span>}
              </div>
            </>
          ),
        },
      ]
    const s = jointSteps[id]
    return s ? [{ id, ...s }] : []
  })
  const index = Math.max(0, steps.findIndex((s) => s.id === stepId))
  const step = steps[index]
  const prev = steps[index - 1]
  const next = steps[index + 1]

  // Each step starts at the top of the panel.
  const bodyRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    bodyRef.current?.scrollTo({ top: 0 })
  }, [step.id])

  return (
    <div className={`ss-dialog c3d-dialog dt-dialog${menuButton ? ' has-launcher' : ''}`} role="dialog" aria-label="Joinery">
      {/* The Forma logo, where Studio has it. */}
      {menuButton && <div className="app-launcher dt-launcher">{menuButton}</div>}

      <div className="ss-dialog__body">
        <div className={'ss-dialog__main c3d-main' + (woodDraft ? ' is-wood' : '')}>
          <JointViewer model={model} apart={apart} wood={woodDraft ?? wood} />
          {woodDraft && (
            <WoodCustomize
              wood={woodDraft}
              units={units}
              view={<Choices label="3D view" value={apart ? 'apart' : 'joined'} options={[['joined', 'Joined'], ['apart', 'Apart']]} onChange={(v) => setApart(v === 'apart')} />}
              onChange={setWoodDraft}
              onCancel={() => setWoodDraft(null)}
              onDone={() => {
                setWood(woodDraft)
                setWoodDraft(null)
              }}
            />
          )}
          {!woodDraft && <div className="c3d-overlay dt-overlay">
            <div className="ss-seg c3d-viewtoggle" role="group" aria-label="3D view">
              <button type="button" aria-pressed={!apart} onClick={() => setApart(false)}>
                Joined
              </button>
              <button type="button" aria-pressed={apart} onClick={() => setApart(true)}>
                Apart
              </button>
            </div>
            <button type="button" className="ss-btn dt-wood" title="Customize wood" onClick={() => setWoodDraft(wood ?? DEFAULT_WOOD)}>
              <IconCustomize size={16} />
              Wood
            </button>
            <span className="ss-muted jt-summary">{model.summary}</span>
          </div>}
          {!woodDraft && <div className={`dt-cards${big ? ' dt-cards--big' : ''}`}>
            {(['tail', 'pin'] as const).map((w) =>
              big && big !== w ? null : <LayoutCard key={w} layout={model.layouts[w]} big={big === w} onToggle={() => setBig((b) => (b === w ? null : w))} />,
            )}
          </div>}
        </div>

        {!woodDraft && <aside className="ss-dialog__side c3d-side jt-side" aria-label="Joint setup">
          <div className="jt-guide__head">
            <ol className="jt-progress" aria-label="Setup steps">
              {steps.map((s, i) => (
                <li key={s.id} className="jt-progress__item">
                  <button
                    type="button"
                    className={`jt-progress__seg${i < index ? ' is-done' : ''}${i === index ? ' is-current' : ''}`}
                    aria-current={i === index ? 'step' : undefined}
                    aria-label={`Step ${i + 1}: ${s.short}`}
                    title={s.short}
                    onClick={() => setStepId(s.id)}
                  />
                </li>
              ))}
            </ol>
            <div className="jt-guide__eyebrow">
              {step.id !== 'joint' && <KindGlyph kind={kind} />}
              <span>
                {step.id === 'joint' ? 'Joint setup' : info.name} · Step {index + 1} of {steps.length}
              </span>
            </div>
            <h2 className="jt-guide__title">{step.title}</h2>
            <p className="jt-guide__lead">{step.lead}</p>
          </div>

          <div className="jt-guide__body" ref={bodyRef}>
            {step.body}
            {step.id !== 'joint' && warnings}
          </div>

          <div className="jt-guide__nav">
            {prev && (
              <button type="button" className="ss-btn jt-guide__back" onClick={() => setStepId(prev.id)}>
                Back
              </button>
            )}
            {next && (
              <button type="button" className="ss-btn ss-btn--primary jt-guide__next" onClick={() => setStepId(next.id)}>
                Next: {next.short}
              </button>
            )}
          </div>
        </aside>}
      </div>
    </div>
  )
}
