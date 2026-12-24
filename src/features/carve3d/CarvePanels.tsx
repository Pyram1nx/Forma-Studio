// The 3D Carve cards: one per tool on the left rail (Size, Sides, Bits, Bridges, Cut order, Fine
// tuning), plus Export and the notes. Only one is open at a time, floating over the view's right
// edge. Each shows what most carves need; the rest folds out under "More".
import { useState, type ReactNode } from 'react'
import type { Units } from '../../model/types'
import { NumField, StepperParam } from '../../editor/Panels'
import { IconCheck, IconChevronDown, IconClose, IconLink, IconUnlink, IconWarning } from '../../ui/icons'
import type { Bit } from './bits'
import type { TabSettings } from './carvePlan'
import { Field } from './fields'
import { orientationLabel, sameOrientation, type BlockOrientation, type FitOption } from './fitBlock'
import type { CarveGoal } from './goal'
import type { ModelUnit, UpAxis, Vec3 } from './loadModel'
import type { Moment } from './multiSide'
import { SIDE_LABEL, SIDE_ORDER, type SideAnalysis, type SideId } from './sideAnalysis'

/** The card a rail tool (or the Export button, or the notes pill) opens. */
export type CarveCard = 'size' | 'sides' | 'bits' | 'bridges' | 'order' | 'fine' | 'export' | 'notes'

type Len = (mm: number) => string

export function Card({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <section className="ss-panel c3d-card" aria-label={title}>
      <div className="c3d-card__head">
        <h2 className="ss-panel__header">{title}</h2>
        <button type="button" className="c3d-card__close" aria-label={`Close ${title}`} onClick={onClose}>
          <IconClose size={14} />
        </button>
      </div>
      {children}
    </section>
  )
}

/** Settings most carves never touch, folded away. */
function More({ label = 'More', children }: { label?: string; children: ReactNode }) {
  return (
    <details className="c3d-more">
      <summary>
        {label}
        <IconChevronDown size={14} />
      </summary>
      <div className="c3d-more__body">{children}</div>
    </details>
  )
}

function SwitchRow({ label, hint, on, onChange }: { label: string; hint?: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="c3d-switchrow">
      <span className="c3d-switchrow__text">
        {label}
        {hint && <span className="ss-muted">{hint}</span>}
      </span>
      <button type="button" role="switch" aria-checked={on} aria-label={label} className={'ss-switch ss-switch--sm' + (on ? ' is-on' : '')} onClick={() => onChange(!on)} />
    </div>
  )
}

// ---- size --------------------------------------------------------------------------------------

const UP_AXES: UpAxis[] = ['z', 'y', '-y', 'x']

export interface SizeCardProps {
  units: Units
  L: Len
  goal: CarveGoal
  onGoal: (g: CarveGoal) => void
  /** The placed model's size; null when it doesn't fit the block. */
  size: Vec3 | null
  onDim: (axis: keyof Vec3, v: number) => void
  lockRatio: boolean
  onLockRatio: (on: boolean) => void
  /** Back to the file's own size; null when it is at it. */
  onOriginalSize: (() => void) | null
  /** The smallest stock that does, mm. */
  blank: Vec3 | null
  block: Vec3
  onBlock: (axis: keyof Vec3, v: number) => void
  fitOpts: FitOption[]
  fitPick: BlockOrientation | null
  fitThumbs: Record<string, string>
  onFit: (o: BlockOrientation) => void
  allowSide: boolean
  onAllowSide: (on: boolean) => void
  up: UpAxis
  onUp: (u: UpAxis) => void
  modelUnit: ModelUnit
  onModelUnit: (u: ModelUnit) => void
  stockMm: number
  onStock: (mm: number) => void
  marginMm: number
  onMargin: (mm: number) => void
  onOtherFile: () => void
}

export function SizeCard(p: SizeCardProps) {
  const { units, L, size, blank, block } = p
  const tip = (
    <button type="button" className="ss-btn ss-btn--sm" title="Stand the model another way up" onClick={() => p.onUp(UP_AXES[(UP_AXES.indexOf(p.up) + 1) % UP_AXES.length])}>
      Tip it over
    </button>
  )
  return (
    <>
      <div className="ss-seg c3d-fullseg" role="group" aria-label="What sets the size">
        <button type="button" aria-pressed={p.goal === 'size'} onClick={() => p.goal !== 'size' && p.onGoal('size')}>
          Set the size
        </button>
        <button type="button" aria-pressed={p.goal === 'block'} onClick={() => p.goal !== 'block' && p.onGoal('block')}>
          Fit my block
        </button>
      </div>

      {p.goal === 'size' ? (
        <>
          {size && (
            <Field label="finished size">
              <div className="size-fields">
                <div className="size-fields__inputs">
                  <NumField label="Width" adorn="W" value={size.x} units={units} onCommit={(v) => p.onDim('x', v)} />
                  <NumField label="Length" adorn="L" value={size.y} units={units} onCommit={(v) => p.onDim('y', v)} />
                  <NumField label="Height" adorn="H" value={size.z} units={units} onCommit={(v) => p.onDim('z', v)} />
                </div>
                <button
                  type="button"
                  className={'lock-ratio' + (p.lockRatio ? ' is-active' : '')}
                  aria-pressed={p.lockRatio}
                  aria-label="Keep proportions"
                  title="Keep proportions"
                  onClick={() => p.onLockRatio(!p.lockRatio)}
                >
                  {p.lockRatio ? <IconLink size={18} /> : <IconUnlink size={18} />}
                </button>
              </div>
            </Field>
          )}
          <div className="c3d-btnrow">
            {tip}
            {p.onOriginalSize && (
              <button type="button" className="ss-btn ss-btn--sm" onClick={p.onOriginalSize}>
                Original size
              </button>
            )}
          </div>
          {blank && (
            <p className="c3d-result">
              Wood you need
              <strong>
                {L(blank.x)} × {L(blank.y)} × {L(blank.z)}
              </strong>
            </p>
          )}
        </>
      ) : (
        <>
          <Field label="your block of wood">
            <div className="c3d-dims3">
              <NumField label="Block width" adorn="W" value={block.x} units={units} onCommit={(v) => p.onBlock('x', v)} />
              <NumField label="Block length" adorn="L" value={block.y} units={units} onCommit={(v) => p.onBlock('y', v)} />
              <NumField label="Block thickness" adorn="T" value={block.z} units={units} onCommit={(v) => p.onBlock('z', v)} />
            </div>
          </Field>
          {p.fitOpts.length > 1 && (
            <div className="c3d-fits" role="group" aria-label="How the model sits in the block">
              {p.fitOpts.map((o, i) => {
                const k = `${o.orient.up}|${o.orient.turn ? 1 : 0}`
                const on = !!p.fitPick && sameOrientation(p.fitPick, o.orient)
                return (
                  <button
                    key={k}
                    type="button"
                    className={'c3d-fit' + (on ? ' is-on' : '')}
                    aria-pressed={on}
                    title={`${orientationLabel(o)}: ${L(o.size.x)} × ${L(o.size.y)} × ${L(o.size.z)}`}
                    onClick={() => p.onFit(o.orient)}
                  >
                    <span className="c3d-fit__img">{p.fitThumbs[k] && <img src={p.fitThumbs[k]} alt="" />}</span>
                    <span className="c3d-fit__name">{orientationLabel(o)}</span>
                    <span className="c3d-fit__meta">{i === 0 ? 'largest' : `${Math.round((o.scale / p.fitOpts[0].scale) * 100)}% as big`}</span>
                  </button>
                )
              })}
            </div>
          )}
          <SwitchRow label="May lie on its side" hint="to come out larger" on={p.allowSide} onChange={p.onAllowSide} />
          <div className="c3d-btnrow">{tip}</div>
          {size ? (
            <p className="c3d-result">
              It comes out
              <strong>
                {L(size.x)} × {L(size.y)} × {L(size.z)}
              </strong>
            </p>
          ) : (
            <p className="c3d-error">No room left inside a {L(p.marginMm)} border.</p>
          )}
        </>
      )}

      <More>
        <Field label="border around the part">
          <NumField label="Border around the part" value={p.marginMm} units={units} onCommit={(v) => v >= 0 && p.onMargin(v)} />
        </Field>
        {p.goal === 'size' && (
          <>
            <Field label="wood thickness">
              <NumField label="Wood thickness" value={p.stockMm} units={units} onCommit={(v) => v > 0 && p.onStock(v)} />
            </Field>
            <Field label="the file is in">
              <select className="ss-select" aria-label="Units of the model file" value={p.modelUnit} onChange={(e) => p.onModelUnit(e.target.value as ModelUnit)}>
                <option value="mm">millimetres</option>
                <option value="cm">centimetres</option>
                <option value="in">inches</option>
                <option value="m">metres</option>
              </select>
            </Field>
          </>
        )}
        <button type="button" className="ss-btn ss-btn--sm" onClick={p.onOtherFile}>
          Use another model
        </button>
      </More>
    </>
  )
}

// ---- sides -------------------------------------------------------------------------------------

/** Each face of the block on a small cube seen from the front right; the hidden ones show through. */
const FACE: Record<SideId, string> = {
  top: 'M24 4 42 13 24 22 6 13Z',
  front: 'M6 13 24 22V40L6 31Z',
  right: 'M24 22 42 13V31L24 40Z',
  bottom: 'M24 22 42 31 24 40 6 31Z',
  back: 'M24 4 42 13V31L24 22Z',
  left: 'M6 13 24 4V22L6 31Z',
}

function FaceCube({ side }: { side: SideId }) {
  const hidden = side === 'bottom' || side === 'back' || side === 'left'
  return (
    <svg className="c3d-face__cube" viewBox="0 0 48 44" aria-hidden="true">
      {hidden && <path className="c3d-face__hidden" d="M24 4V22M6 31 24 22 42 31" />}
      <path className="c3d-face__on" d={FACE[side]} />
      <path d="M24 4 42 13V31L24 40 6 31V13Z M6 13 24 22 42 13 M24 22V40" opacity={hidden ? 0.45 : 1} />
    </svg>
  )
}

export function SidesCard({ L, analysis, enabled, extraStock, onToggle }: { L: Len; analysis: Record<SideId, SideAnalysis> | null; enabled: SideId[]; extraStock: number; onToggle: (s: SideId) => void }) {
  return (
    <>
      <p className="ss-muted">The faces with something to carve are picked for you. Tap one to add it or leave it out.</p>
      <div className="c3d-faces" role="group" aria-label="Faces to carve">
        {SIDE_ORDER.map((s) => {
          const a = analysis?.[s]
          // Stock thicker than the model: the bottom face takes the extra off.
          const depth = a ? (a.needed ? a.cutDepth : 0) + (s === 'bottom' ? extraStock : 0) : 0
          const on = enabled.includes(s)
          return (
            <button key={s} type="button" className={'c3d-face' + (on ? ' is-on' : '')} aria-pressed={on} onClick={() => onToggle(s)}>
              {on && <IconCheck size={14} className="icon c3d-face__check" />}
              <FaceCube side={s} />
              <span className="c3d-face__name">{SIDE_LABEL[s]}</span>
              <span className="c3d-face__meta">{!a ? ' ' : depth ? `${L(depth)} deep` : 'nothing to cut'}</span>
            </button>
          )
        })}
      </div>
    </>
  )
}

// ---- bits --------------------------------------------------------------------------------------

/** What each bit does, from its place in the order (see buildStages). */
function bitJob(ms: Moment[], i: number): string {
  if (ms[i].bit.type === 'vbit') return 'Engraves fine detail'
  const straight = ms.filter((m) => m.bit.type !== 'vbit')
  const k = straight.indexOf(ms[i])
  if (straight.length === 1) return 'Clears and finishes'
  return k === 0 ? 'Clears the bulk' : k === straight.length - 1 ? 'Finishes the surface' : 'Refines the shape'
}

export interface BitsCardProps {
  units: Units
  L: Len
  moments: Moment[]
  onMoments: (m: Moment[]) => void
  /** Bits picked again from the user's gallery. */
  onAuto: () => void
  /** Narrowest spot the bits could not reach, mm (null = all reached). */
  narrowestMm: number | null
  /** Bits to choose from: the user's own first, then the rest of the catalogue. */
  ownedBits: Bit[]
  catalogue: Bit[]
}

const isOwned = (owned: Bit[]) => {
  const ids = new Set(owned.map((b) => b.id))
  return (b: Bit) => ids.has(b.id)
}
const bitPool = (owned: Bit[], catalogue: Bit[]) => {
  const mine = isOwned(owned)
  return [...owned, ...catalogue.filter((b) => !mine(b))].filter((b) => b.carvable && b.type !== 'undercut')
}
/** The largest straight bit under `max` mm, the user's own before the catalogue's. */
function largestUnder(owned: Bit[], catalogue: Bit[], max: number): Bit | undefined {
  const mine = isOwned(owned)
  return bitPool(owned, catalogue)
    .filter((b) => (b.type === 'flat' || b.type === 'ball') && b.diameter < max - 1e-6)
    .sort((a, b) => Number(mine(b)) - Number(mine(a)) || b.diameter - a.diameter)[0]
}
/** Insert a straight bit after the others (before the engraving ones). */
function withBit(moments: Moment[], bit: Bit): Moment[] {
  const firstV = moments.findIndex((m) => m.bit.type === 'vbit')
  const next = [...moments]
  next.splice(firstV < 0 ? next.length : firstV, 0, { bit })
  return next
}

/** Waste narrower than the finest bit: says so, and adds the bit that gets in. */
export function NarrowNote({ L, moments, onMoments, narrowestMm, ownedBits, catalogue }: Pick<BitsCardProps, 'L' | 'moments' | 'onMoments' | 'narrowestMm' | 'ownedBits' | 'catalogue'>) {
  if (narrowestMm === null) return null
  const fits = largestUnder(ownedBits, catalogue, narrowestMm * 0.95)
  return (
    <div className="c3d-warn c3d-split">
      <span>
        Some gaps, about {L(narrowestMm)} wide, are too narrow for your finest bit.{fits ? '' : ' No bit in the list is small enough.'}
      </span>
      {fits && (
        <button type="button" className="ss-btn ss-btn--sm ss-btn--primary" title={fits.name} onClick={() => onMoments(withBit(moments, fits))}>
          Add a {L(fits.diameter)} bit
        </button>
      )}
    </div>
  )
}

export function BitsCard(p: BitsCardProps) {
  const [open, setOpen] = useState<number | null>(null)
  const mine = isOwned(p.ownedBits)
  const pool = bitPool(p.ownedBits, p.catalogue)
  const set = (i: number, m: Moment) => p.onMoments(p.moments.map((x, k) => (k === i ? m : x)))
  const move = (i: number, d: -1 | 1) => {
    const next = [...p.moments]
    ;[next[i], next[i + d]] = [next[i + d], next[i]]
    p.onMoments(next)
    setOpen(i + d)
  }
  /** The next finer straight bit than the finest so far (else the finest there is). */
  const addFiner = () => {
    const finest = p.moments.reduce((a, m) => (m.bit.type === 'vbit' ? a : Math.min(a, m.bit.diameter)), Infinity)
    const pick = largestUnder(p.ownedBits, p.catalogue, finest) ?? pool.filter((b) => b.type === 'flat' || b.type === 'ball').sort((a, b) => a.diameter - b.diameter)[0]
    if (pick) p.onMoments(withBit(p.moments, pick))
  }
  const group = (label: string, bits: Bit[]) =>
    bits.length > 0 && (
      <optgroup label={label}>
        {bits.map((b) => (
          <option key={b.id} value={b.id}>
            {b.name}
          </option>
        ))}
      </optgroup>
    )
  return (
    <>
      <p className="ss-muted">Used in this order, biggest first.</p>
      <ol className="c3d-bits">
        {p.moments.map((m, i) => (
          <li key={i} className="c3d-bitrow">
            <div className="c3d-bitrow__head">
              <span className="c3d-bitrow__n">{i + 1}</span>
              <span className="c3d-bitrow__job">{bitJob(p.moments, i)}</span>
              <button type="button" className="c3d-iconbtn" aria-label={`Options for bit ${i + 1}`} title="Options" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>
                <IconChevronDown size={16} className={'icon c3d-chev' + (open === i ? ' is-open' : '')} />
              </button>
              <button
                type="button"
                className="c3d-iconbtn"
                aria-label={`Remove bit ${i + 1}`}
                title="Remove"
                onClick={() => {
                  setOpen(null)
                  p.onMoments(p.moments.filter((_, k) => k !== i))
                }}
              >
                <IconClose size={14} />
              </button>
            </div>
            <select
              className="ss-select"
              value={m.bit.id}
              aria-label={`Bit ${i + 1}`}
              onChange={(e) => {
                const b = pool.find((x) => x.id === e.target.value)
                if (b) set(i, { ...m, bit: b })
              }}
            >
              {!pool.some((b) => b.id === m.bit.id) && <option value={m.bit.id}>{m.bit.name}</option>}
              {group('your bits', pool.filter(mine))}
              {group(p.ownedBits.length ? 'catalogue' : 'bits', pool.filter((b) => !mine(b)))}
            </select>
            {open === i && (
              <div className="c3d-bitrow__more">
                <Field label="depth per layer">
                  <NumField
                    label={`Bit ${i + 1} depth per layer`}
                    value={m.stepDown ?? null}
                    placeholder="Automatic"
                    units={p.units}
                   
                    onCommit={(v) => set(i, { ...m, stepDown: v > 0 ? v : undefined })}
                    onClear={() => set(i, { ...m, stepDown: undefined })}
                  />
                </Field>
                <div className="c3d-btnrow">
                  <button type="button" className="ss-btn ss-btn--sm" disabled={i === 0} onClick={() => move(i, -1)}>
                    Earlier
                  </button>
                  <button type="button" className="ss-btn ss-btn--sm" disabled={i === p.moments.length - 1} onClick={() => move(i, 1)}>
                    Later
                  </button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ol>
      <div className="c3d-btnrow">
        <button type="button" className="ss-btn ss-btn--sm" onClick={addFiner}>
          Add a finer bit
        </button>
        <button type="button" className="ss-btn ss-btn--sm" title="Pick again from the bits you own" onClick={p.onAuto}>
          Pick for me
        </button>
      </div>
      <NarrowNote {...p} />
    </>
  )
}

// ---- bridges -----------------------------------------------------------------------------------

export function BridgesCard({
  units,
  bridges,
  onBridges,
  planned,
  cutout,
  onCutout,
  onEdit,
}: {
  units: Units
  bridges: TabSettings
  onBridges: (t: TabSettings) => void
  /** Bridges the plan placed (auto count resolved), null before a plan. */
  planned: number | null
  cutout: boolean
  onCutout: (on: boolean) => void
  /** Opens the top-down editor; null when there is nothing to edit yet. */
  onEdit: (() => void) | null
}) {
  const byHand = !!bridges.spots?.length
  const auto = !!bridges.auto && !byHand
  const count = auto || byHand ? planned ?? bridges.count : bridges.count
  return (
    <>
      <p className="ss-muted">Small bridges hold the part in its block while you flip it. Cut them off at the end.</p>
      <SwitchRow label="Automatic" hint="as many as the part needs" on={auto} onChange={(on) => onBridges(on ? { ...bridges, auto: true, spots: undefined } : { ...bridges, auto: false, count })} />
      <div className="c3d-switchrow">
        <span className="c3d-switchrow__text">
          Bridges
          {byHand && <span className="ss-muted">placed by hand</span>}
        </span>
        {/* Changing the count means "this many, placed for me": moved ones are placed again. */}
        <StepperParam label="bridges" value={count} min={0} max={40} onCommit={(n) => onBridges({ ...bridges, auto: false, spots: undefined, count: n })} />
      </div>
      <button type="button" className="ss-btn ss-btn--sm" disabled={!onEdit} title={onEdit ? 'Slide the bridges along the cut-out, seen from above' : 'Create the cut paths first'} onClick={() => onEdit?.()}>
        Move them
      </button>
      <SwitchRow label="Cut the part out" hint={cutout ? undefined : 'you cut it free yourself'} on={cutout} onChange={onCutout} />
      <More label="Bridge size">
        <div className="c3d-two">
          <Field label="width">
            <NumField label="Bridge width" value={bridges.width} units={units} onCommit={(v) => v >= 0 && onBridges({ ...bridges, width: v })} />
          </Field>
          <Field label="height">
            <NumField label="Bridge height" value={bridges.height} units={units} onCommit={(v) => v >= 0 && onBridges({ ...bridges, height: v })} />
          </Field>
        </div>
      </More>
    </>
  )
}

// ---- cut order ---------------------------------------------------------------------------------

/** One cut: a side of a board with one bit, start to finish. */
export interface CutStep {
  layer: number
  side: SideId
  stage: number
  /** "Top", or "Board 2 · Top" when the block is split. */
  where: string
  /** What the cut does, as the exported files name it: "Rough", "Detail", "Cut out". */
  what: string
  bit: string
  depth: number
  /** Later cuts take everything this one could: it has nothing to cut. */
  empty: boolean
}

export function OrderCard({ L, steps, current, onPick }: { L: Len; steps: CutStep[]; current: number | null; onPick: (i: number) => void }) {
  if (!steps.length) return <p className="ss-muted">Create the cut paths to see every cut in order.</p>
  return (
    <>
      <p className="ss-muted">Tap a cut to see it. Flip the block when the side changes.</p>
      <ol className="c3d-steps">
        {steps.map((s, i) => (
          <li key={i}>
            {s.where !== steps[i - 1]?.where && <span className="c3d-steps__side">{s.where}</span>}
            <button type="button" className={'c3d-step' + (current === i ? ' is-on' : '')} aria-pressed={current === i} onClick={() => onPick(i)}>
              <span className="c3d-step__n">{i + 1}</span>
              <span className="c3d-step__text">
                <strong>{s.what}</strong>
                <span className="ss-muted">{s.bit}</span>
              </span>
              <span className="c3d-step__depth">{s.empty ? 'Nothing to cut' : L(s.depth)}</span>
            </button>
          </li>
        ))}
      </ol>
    </>
  )
}

// ---- fine tuning -------------------------------------------------------------------------------

export interface FineCardProps {
  units: Units
  L: Len
  stepDown: number
  onStepDown: (mm: number) => void
  allowance: number
  onAllowance: (mm: number) => void
  engraveDepth: number
  onEngraveDepth: (mm: number) => void
  boards: number
  onBoards: (n: number) => void
  boardMm: number
  holderMm: number
  onHolder: (mm: number) => void
  /** Deepest the chosen bits reach, mm. */
  reachMm: number | null
}

export function FineCard(p: FineCardProps) {
  const len = (label: string, hint: string, value: number, onCommit: (v: number) => void, min = 0) => (
    <div title={hint}>
      <Field label={label}>
        <NumField label={label} value={value} units={p.units} onCommit={(v) => (min ? v > 0 : v >= 0) && onCommit(v)} />
      </Field>
    </div>
  )
  return (
    <>
      <p className="ss-muted">The defaults suit most carves.</p>
      {len('depth per layer', 'How far each layer goes down. Smaller is smoother and slower.', p.stepDown, p.onStepDown, 1)}
      {len('left for the finishing bit', 'Wood the clearing bit leaves on the walls for the finer ones.', p.allowance, p.onAllowance)}
      {len('engraving depth', 'How deep the V-bit goes over the detail.', p.engraveDepth, p.onEngraveDepth)}
      {len('bit length in the collet', 'Bit length lost to the collet and spindle: it sets how deep a bit can reach.', p.holderMm, p.onHolder)}
      <div className="c3d-switchrow">
        <span className="c3d-switchrow__text">
          Boards
          <span className="ss-muted">{p.boards > 1 ? `${p.L(p.boardMm)} each, glued up after` : 'one solid block'}</span>
        </span>
        <StepperParam label="boards" value={p.boards} min={1} max={20} onCommit={(n) => p.onBoards(n)} />
      </div>
      {p.reachMm !== null && Number.isFinite(p.reachMm) && <p className="ss-muted">Your bits reach {p.L(p.reachMm)} deep.</p>}
    </>
  )
}

// ---- export ------------------------------------------------------------------------------------

export interface ExportCardProps {
  units: Units
  ready: boolean
  busy: boolean
  /** Cuts and sides in the plan. */
  files: number
  release: boolean
  sides: number
  exporting: boolean
  message: string | null
  onExport: () => void
  onAdd: () => void
  /** For an Origin without Auto Pass: every cut as a stack of shapes, one per depth pass. */
  passes: boolean
  onPasses: (on: boolean) => void
  passMm: number
  onPassMm: (mm: number) => void
  L: Len
  guides: boolean
  onGuides: (on: boolean) => void
  outlines: boolean
  onOutlines: (on: boolean) => void
}

export function ExportCard(p: ExportCardProps) {
  return (
    <>
      <p className="ss-muted">
        {p.ready
          ? `${p.files} cut file${p.files === 1 ? '' : 's'} for ${p.sides} side${p.sides === 1 ? '' : 's'}, numbered in order, with a cut sheet.${p.release ? ' Cutting the bridges comes last, in a file of its own.' : ''}`
          : p.busy
            ? 'Still working out the cut paths…'
            : 'Nothing to export yet.'}
      </p>
      <button type="button" className="ss-btn ss-btn--primary" disabled={!p.ready || p.exporting} onClick={p.onExport}>
        {p.exporting ? 'Saving…' : 'Export cut files'}
      </button>
      <button type="button" className="ss-btn" disabled={!p.ready} title="Put every cut on the studio canvas, one sheet per side" onClick={p.onAdd}>
        Add to Design
      </button>
      {p.message && <p className={p.message.startsWith('Export failed') ? 'c3d-error' : 'ss-muted'}>{p.message}</p>}
      <More label="Options">
        <SwitchRow label="Separate depth passes" hint="for an Origin without Auto Pass" on={p.passes} onChange={p.onPasses} />
        {p.passes && (
          <>
            <Field label="depth per pass">
              <NumField label="Depth per pass" value={p.passMm} units={p.units} onCommit={(v) => v > 0 && p.onPassMm(v)} />
            </Field>
            <div className="c3d-guide">
              <span>Each cut is a stack of the same shape, {p.L(p.passMm)} deeper each time.</span>
              <ol>
                <li>Hover the stack and press select to step through its passes.</li>
                <li>Start with the shallowest depth on screen.</li>
                <li>Cut, select the next one, and go on to the deepest.</li>
              </ol>
            </div>
          </>
        )}
        <SwitchRow label="Outline paths" on={p.outlines} onChange={p.onOutlines} />
        <SwitchRow label="Model contours as guides" on={p.guides} onChange={p.onGuides} />
      </More>
    </>
  )
}

// ---- notes -------------------------------------------------------------------------------------

/** What to know before cutting. The ones with a fix (`actions`) come first. */
export function NotesCard({ error, actions, notes }: { error: string | null; actions: ReactNode; notes: string[] }) {
  return (
    <>
      {error && <p className="c3d-error">{error}</p>}
      {actions}
      {notes.length > 0 && (
        <ul className="c3d-notes">
          {notes.map((n, i) => (
            <li key={i}>
              <IconWarning size={14} />
              <span>{n}</span>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
