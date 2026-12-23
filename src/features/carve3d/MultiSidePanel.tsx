// Side panel for multi-sided carving: which faces to carve, the moments (bits, fat to fine),
// the bridges that keep the part seated in the block between flips, and the resulting process
// table (one row per side × stage). Selecting a row points the 3D preview at that stage.
import type { Units } from '../../model/types'
import { ORIGIN_MAX_DEPTH, type Bit } from './bits'
import { Field, NumInput } from './fields'
import { isChannelCut, SIDE_LABEL, STAGE_LABEL, type Moment, type MultiSidePlan } from './multiSide'
import type { TabSettings } from './carvePlan'
import { SIDE_ORDER, type SideAnalysis, type SideId } from './sideAnalysis'

export interface MultiSidePanelProps {
  units: Units
  /** Result of analyzeSides for the placed model, when available. */
  analysis: Record<SideId, SideAnalysis> | null
  enabled: SideId[]
  onToggleSide: (s: SideId) => void
  moments: Moment[]
  onMoments: (m: Moment[]) => void
  /** Narrowest spot the moments could not reach, mm (null = all reached). */
  narrowestMm: number | null
  /** Bits to choose from: the user's own first, then the rest of the catalogue. */
  ownedBits: Bit[]
  catalogue: Bit[]
  allowance: number
  engraveDepth: number
  stepDown: number
  onStepDown: (v: number) => void
  stockMm: number
  onStock: (v: number) => void
  marginMm: number
  /** Stock left under the model for the bottom face to clear, mm (0 = none). */
  extraStock: number
  onMargin: (v: number) => void
  onAllowance: (v: number) => void
  onEngraveDepth: (v: number) => void
  bridges: TabSettings
  onBridges: (t: TabSettings) => void
  /** The cut-out moment is on: the part is cut out of the block, leaving the bridges. */
  cutout: boolean
  onCutout: (on: boolean) => void
  /** Bridges the plan placed (auto count resolved), null before a plan. */
  bridgesPlanned: number | null
  /** The top-down bridge editor is open. */
  editingBridges: boolean
  /** Opens/closes the bridge editor; null when there is nothing to edit yet. */
  onEditBridges: (() => void) | null
  /** The selected layer's plan (the whole block when it is one board). */
  layerPlan: MultiSidePlan | null
  /** "Layer 2 of 3" when the block is split, else null. */
  layerLabel: string | null
  /** Every layer's warnings. */
  warnings: string[]
  shapesCount: number
  /** Boards the block is split into. */
  layers: number
  onLayers: (n: number) => void
  /** Boards that would bring every top/bottom carve and cut-out within reach, when more are needed. */
  splitTo: number | null
  /** Thickest board the chosen bits handle, mm. */
  layerLimitMm: number | null
  /** Thickness of each board, mm. */
  boardMm: number
  /** Bit length lost to the collet and spindle, mm. */
  holderMm: number
  onHolder: (v: number) => void
  planCurrent: boolean
  computing: boolean
  progress: number
  /** Viewer selection: side + stage index into that side's plans. */
  selected: { side: SideId | null; stage: number }
  onSelect: (side: SideId, stage: number) => void
  L: (mm: number) => string
  toU: (mm: number) => number
  fromU: (v: number) => number
  dec: number
}

/** What each moment does, from its place in the order (see buildStages). */
function momentRole(ms: Moment[], i: number): string {
  if (ms[i].bit.type === 'vbit') return 'engrave'
  const straight = ms.filter((m) => m.bit.type !== 'vbit')
  const k = straight.indexOf(ms[i])
  if (straight.length === 1) return 'clear and finish'
  return k === 0 ? 'clear the bulk' : k === straight.length - 1 ? 'finish' : 'refine'
}

const sizeLabel = (b: Bit, L: (mm: number) => string) => (b.type === 'vbit' ? `${b.angle ?? '?'}° V` : `Ø${L(b.diameter)}`)

export default function MultiSidePanel(p: MultiSidePanelProps) {
  const ownedIds = new Set(p.ownedBits.map((b) => b.id))
  const pool = [...p.ownedBits, ...p.catalogue.filter((b) => !ownedIds.has(b.id))].filter((b) => b.carvable && b.type !== 'undercut')
  const byId = (id: string) => pool.find((b) => b.id === id)
  const set = (i: number, m: Moment | null) => {
    const next = [...p.moments]
    if (m) next[i] = m
    else next.splice(i, 1)
    p.onMoments(next)
  }
  const move = (i: number, d: -1 | 1) => {
    const j = i + d
    if (j < 0 || j >= p.moments.length) return
    const next = [...p.moments]
    ;[next[i], next[j]] = [next[j], next[i]]
    p.onMoments(next)
  }
  const flats = pool.filter((b) => b.type === 'flat' || b.type === 'ball')
  /** The largest straight bit under `max` mm, the user's own before the catalogue's. */
  const largestUnder = (max: number) =>
    [...flats].filter((b) => b.diameter < max - 1e-6).sort((a, b) => Number(ownedIds.has(b.id)) - Number(ownedIds.has(a.id)) || b.diameter - a.diameter)[0]
  /** Insert a straight moment after the others (before the engraving ones). */
  const insert = (bit: Bit) => {
    const firstV = p.moments.findIndex((m) => m.bit.type === 'vbit')
    const next = [...p.moments]
    next.splice(firstV < 0 ? next.length : firstV, 0, { bit })
    p.onMoments(next)
  }
  /** A new moment: the next finer straight bit than the finest so far (else the finest there is). */
  const addMoment = () => {
    const straight = p.moments.filter((m) => m.bit.type !== 'vbit')
    const finest = straight.reduce((a, m) => Math.min(a, m.bit.diameter), Infinity)
    const pick = largestUnder(finest) ?? [...flats].sort((a, b) => a.diameter - b.diameter)[0]
    if (pick) insert(pick)
  }
  /** The bit that gets into the narrowest uncut spot (a little narrower than it). */
  const fitsNarrowest = p.narrowestMm !== null ? largestUnder(p.narrowestMm * 0.95) : undefined
  const options = (
    <>
      {p.ownedBits.length > 0 && (
        <optgroup label="your bits">
          {pool
            .filter((b) => ownedIds.has(b.id))
            .map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
        </optgroup>
      )}
      <optgroup label={p.ownedBits.length ? 'catalogue' : 'bits'}>
        {pool
          .filter((b) => !ownedIds.has(b.id))
          .map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
      </optgroup>
    </>
  )

  return (
    <>
      <div className="c3d-section">
        <div className="ss-section-title">sides</div>
        <div className="c3d-two">
          <Field label="stock thickness">
            <NumInput value={p.toU(p.stockMm)} onChange={(v) => p.onStock(v)} decimals={p.dec} suffix={p.units} ariaLabel="stock thickness" />
          </Field>
          <Field label="step-down">
            <NumInput value={p.toU(p.stepDown)} onChange={(v) => p.onStepDown(v)} decimals={p.dec} suffix={p.units} ariaLabel="step-down" />
          </Field>
        </div>
        <Field label="margin">
          <NumInput value={p.toU(p.marginMm)} onChange={(v) => p.onMargin(p.fromU(v))} decimals={p.dec} suffix={p.units} ariaLabel="margin" />
        </Field>
        <div className="c3d-chips" role="group" aria-label="faces to carve">
          {SIDE_ORDER.map((s) => {
            const a = p.analysis?.[s]
            // Stock thicker than the model: the bottom face takes the extra off.
            const extra = s === 'bottom' ? p.extraStock : 0
            const depth = a ? (a.needed ? a.cutDepth : 0) + extra : 0
            const on = p.enabled.includes(s)
            return (
              <button
                key={s}
                type="button"
                className={'c3d-chip' + (on ? ' is-on' : '') + (a && !depth ? ' is-empty' : '')}
                aria-pressed={on}
                title={!a ? undefined : depth ? `carve ${p.L(depth)} deep${extra ? ` (${p.L(extra)} of it extra stock under the model)` : ''}` : 'flush with the model — nothing to carve'}
                onClick={() => p.onToggleSide(s)}
              >
                {SIDE_LABEL[s]}
                {depth ? <em>{p.L(depth)}</em> : null}
              </button>
            )
          })}
        </div>
      </div>

      <div className="c3d-section">
        <div className="ss-section-title">moments · fat bit to fine</div>
        <ol className="c3d-moments" aria-label="moments">
          {p.moments.map((m, i) => (
            <li key={i} className="c3d-moment">
              <span className="c3d-moment__n" title={momentRole(p.moments, i)}>
                {i + 1}
              </span>
              <div className="c3d-moment__body">
                <select
                  className="ss-select"
                  value={m.bit.id}
                  aria-label={`moment ${i + 1} bit`}
                  onChange={(e) => {
                    const b = byId(e.target.value)
                    if (b) set(i, { ...m, bit: b })
                  }}
                >
                  {!byId(m.bit.id) && <option value={m.bit.id}>{m.bit.name}</option>}
                  {options}
                </select>
                <div className="c3d-moment__row">
                  <span className="c3d-moment__meta ss-muted" title={`${sizeLabel(m.bit, p.L)} · ${momentRole(p.moments, i)}`}>
                    {momentRole(p.moments, i)}
                  </span>
                  <span className="c3d-moment__step" title="step-down for this bit (0 = automatic)">
                    <NumInput
                      value={m.stepDown ? p.toU(m.stepDown) : 0}
                      decimals={p.dec}
                      suffix={p.units}
                      ariaLabel={`moment ${i + 1} step-down (0 = auto)`}
                      onChange={(v) => set(i, { ...m, stepDown: v > 0 ? p.fromU(v) : undefined })}
                    />
                  </span>
                  <div className="c3d-moment__tools">
                    <button type="button" className="c3d-moment__btn" aria-label={`move moment ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                      ↑
                    </button>
                    <button type="button" className="c3d-moment__btn" aria-label={`move moment ${i + 1} down`} disabled={i === p.moments.length - 1} onClick={() => move(i, 1)}>
                      ↓
                    </button>
                    <button type="button" className="c3d-moment__btn" aria-label={`remove moment ${i + 1}`} onClick={() => set(i, null)}>
                      ×
                    </button>
                  </div>
                </div>
              </div>
            </li>
          ))}
        </ol>
        <button type="button" className="ss-btn ss-btn--sm" onClick={addMoment}>
          + Add a finer bit
        </button>
        {p.narrowestMm !== null && (
          <div className="c3d-warn c3d-split">
            <span>
              Some waste is narrower than your finest bit (about {p.L(p.narrowestMm)} wide) and stays uncut.
              {fitsNarrowest ? '' : ' No bit in the list is small enough.'}
            </span>
            {fitsNarrowest && (
              <button type="button" className="ss-btn ss-btn--sm ss-btn--primary" onClick={() => insert(fitsNarrowest)}>
                Add {fitsNarrowest.name}
              </button>
            )}
          </div>
        )}
        <div className="c3d-two">
          <Field label="finish allowance">
            <NumInput value={p.toU(p.allowance)} onChange={(v) => p.onAllowance(p.fromU(v))} decimals={p.dec} suffix={p.units} ariaLabel="finish allowance" />
          </Field>
          <Field label="engrave depth">
            <NumInput value={p.toU(p.engraveDepth)} onChange={(v) => p.onEngraveDepth(p.fromU(v))} decimals={p.dec} suffix={p.units} ariaLabel="engrave depth" />
          </Field>
        </div>
        <span className="ss-muted">
          Each moment is its own set of cut paths. The first bit clears the bulk with big steps and leaves the finish allowance; every finer bit
          only pockets what the bigger ones could not reach and takes the walls closer, the last straight bit cuts the true surface, and V-bits
          engrave the finest detail. Step-down 0 = automatic.
        </span>
      </div>

      <div className="c3d-section">
        <div className="ss-section-title">depth limits</div>
        <div className="c3d-two">
          <Field label="layers">
            <NumInput value={p.layers} decimals={0} onChange={(v) => p.onLayers(v)} ariaLabel="layers" />
          </Field>
          <Field label="collet allowance">
            <NumInput value={p.toU(p.holderMm)} decimals={p.dec} suffix={p.units} onChange={(v) => p.onHolder(v)} ariaLabel="collet allowance" />
          </Field>
        </div>
        <span className="ss-muted">
          Origin cuts at most {p.L(ORIGIN_MAX_DEPTH)}; a bit reaches its stated max depth, or its length less the collet allowance.
          {p.layerLimitMm !== null && Number.isFinite(p.layerLimitMm) ? ` Your bits reach ${p.L(p.layerLimitMm)}.` : ''}
          {p.layers > 1 ? ` ${p.layers} boards of ${p.L(p.boardMm)}, carved one by one and glued up.` : ''}
        </span>
        {p.splitTo !== null && (
          <div className="c3d-warn c3d-split">
            <span>
              This block is too deep for your bits. Split it into {p.splitTo} layers of {p.L((p.boardMm * p.layers) / p.splitTo)}: each board is carved
              from both faces and cut out within reach, then the boards are glued back up.
            </span>
            <button type="button" className="ss-btn ss-btn--sm ss-btn--primary" onClick={() => p.onLayers(p.splitTo!)}>
              Split into {p.splitTo} layers
            </button>
          </div>
        )}
      </div>

      <div className="c3d-section">
        <div className="ss-section-title">bridges</div>
        <span className="ss-muted">The part is cut out once, on the last top/bottom face, leaving bridges so it stays seated in the block while you flip it. No setup cuts through them.</span>
        <label className="ss-check" title="Off: no cut-out moment. The part stays in its block, held by the frame and the bridges, and you cut it free yourself.">
          <input type="checkbox" checked={p.cutout} onChange={(e) => p.onCutout(e.target.checked)} />
          cut the part out (cut-out moment)
        </label>
        <div className="c3d-three">
          <Field label="count">
            <div className="c3d-count">
              <NumInput
                value={p.bridges.auto || p.bridges.spots?.length ? p.bridgesPlanned ?? p.bridges.count : p.bridges.count}
                decimals={0}
                // Typing a count means "this many, placed for me": auto off, slid positions dropped.
                onChange={(v) => p.onBridges({ ...p.bridges, auto: false, spots: undefined, count: Math.max(0, Math.round(v)) })}
                ariaLabel="bridge count"
              />
              <button
                type="button"
                className={'c3d-auto' + (p.bridges.auto && !p.bridges.spots?.length ? ' is-on' : '')}
                aria-pressed={!!p.bridges.auto && !p.bridges.spots?.length}
                title="Auto: as many bridges as the part's size needs (about one per 200 mm of cut-out), on the straightest stretches"
                onClick={() =>
                  p.bridges.auto && !p.bridges.spots?.length
                    ? p.onBridges({ ...p.bridges, auto: false, count: p.bridgesPlanned ?? p.bridges.count })
                    : p.onBridges({ ...p.bridges, auto: true, spots: undefined })
                }
              >
                auto
              </button>
            </div>
          </Field>
          <Field label="width">
            <NumInput value={p.toU(p.bridges.width)} decimals={p.dec} suffix={p.units} onChange={(v) => p.onBridges({ ...p.bridges, width: p.fromU(v) })} ariaLabel="bridge width" />
          </Field>
          <Field label="height">
            <NumInput value={p.toU(p.bridges.height)} decimals={p.dec} suffix={p.units} onChange={(v) => p.onBridges({ ...p.bridges, height: p.fromU(v) })} ariaLabel="bridge height" />
          </Field>
        </div>
        <div className="c3d-bridgebar">
          <span className="ss-muted">
            {p.bridges.spots?.length
              ? `${p.bridges.spots.length} placed by hand`
              : p.bridges.auto
              ? p.bridgesPlanned === null
                ? 'Placed automatically'
                : `Auto: ${p.bridgesPlanned} on the straightest stretches`
              : 'Spread evenly, on the straightest stretches'}
          </span>
          {!!p.bridges.spots?.length && (
            <button type="button" className="ss-btn ss-btn--sm" onClick={() => p.onBridges({ ...p.bridges, spots: undefined })} title="Forget the hand-placed positions and place them automatically again">
              Reset
            </button>
          )}
          <button
            type="button"
            className={'ss-btn ss-btn--sm' + (p.editingBridges ? ' ss-btn--primary' : '')}
            disabled={!p.onEditBridges}
            aria-pressed={p.editingBridges}
            onClick={() => p.onEditBridges?.()}
            title="Slide the bridges along the cut-out in a view from above"
          >
            {p.editingBridges ? 'Done' : 'Edit positions'}
          </button>
        </div>
      </div>

      {p.computing && (
        <div className="c3d-progress" aria-label="computing">
          <span style={{ width: `${Math.round(p.progress * 100)}%` }} />
        </div>
      )}
      {p.warnings.map((w, i) => (
        <div key={i} className="c3d-warn">
          {w}
        </div>
      ))}

      {p.layerPlan && p.layerPlan.sides.length > 0 && (
        <div className="c3d-section">
          <div className="ss-section-title">process plan{p.layerLabel ? ` · ${p.layerLabel}` : ''}</div>
          <span className="c3d-order">Run the rows top to bottom: each side's moments in order, fat bit first, flipping the block between sides. ⧉ cuts the part out (leave the bridges).</span>
          <table className="c3d-table">
            <thead>
              <tr>
                <th>side</th>
                <th>moment</th>
                <th>depth</th>
                <th>layers</th>
              </tr>
            </thead>
            <tbody>
              {p.layerPlan.sides.map((s) =>
                s.plans.map((plan, k) => {
                  // Depths from the stock face, as set on the machine.
                  const cutout = isChannelCut(s.stages[k].role)
                  const from = cutout ? 0 : s.faceOffset + s.stages[k].depthFrom
                  const to = cutout ? Math.max(plan.throughDepth, ...(plan.tabs?.bridgeDepths ?? [])) : plan.layers[plan.layers.length - 1]?.depth ?? from
                  const sel = p.selected.side === s.side && p.selected.stage === k
                  return (
                    <tr
                      key={`${s.side}-${k}`}
                      className={sel ? 'is-sel' : undefined}
                      onClick={() => p.onSelect(s.side, k)}
                      title={`${s.label} · ${STAGE_LABEL[s.stages[k].role]} — ${plan.bit.name}`}
                    >
                      <td>{s.label}</td>
                      <td>
                        {s.stages[k].moment ? `${s.stages[k].moment} · ` : ''}
                        {STAGE_LABEL[s.stages[k].role]}
                        <span className="ss-muted"> · {plan.bit.name}</span>
                      </td>
                      <td>
                        {p.L(from)} → {p.L(to)}
                        {plan.throughCut ? ' ⧉' : ''}
                      </td>
                      <td>{cutout ? '—' : plan.layers.length}</td>
                    </tr>
                  )
                }),
              )}
            </tbody>
          </table>
          <span className="ss-muted">
            {p.shapesCount} shapes will be added
            {p.planCurrent ? '' : ' (settings changed, recalculating)'}
          </span>
        </div>
      )}
    </>
  )
}
