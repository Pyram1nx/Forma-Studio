// The Modifiers popover: the Make Shape card, holding the modifiers to add and the selection's stack.
import { useEffect, type ReactNode } from 'react'
import type { CurveRef, Modifier, ModifierType, Units } from '../model/types'
import { MODIFIERS, modifierLabel } from '../geometry/modifiers'
import { useStore, withoutCheckpoint } from '../state/store'
import * as Ic from '../ui/icons'
import { addModifier, applyModifierStacks, modifiableShapes, moveModifier, removeModifier, updateModifier } from './modifierOps'
import { NumField } from './Panels'
import { dismissPopover, useOutsideDismiss } from './Popovers'

const ICONS: Record<ModifierType, (p: { size?: number }) => ReactNode> = {
  array: Ic.IconArray,
  radial: Ic.IconRadialArray,
  mirror: Ic.IconMirrorH,
  offset: Ic.IconOffset,
  curve: Ic.IconCurve,
}

const INSIDE = '.shape-creator, .hover-btn, .mode-switcher, .settings-pop, .numpad'

/** Run an edit; a coalesced one (a repeated arrow-key step) adds no new undo step. */
const mut = (coalesced: boolean, fn: () => void) => (coalesced ? withoutCheckpoint(fn) : fn())

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="modifier-card__row">
      <span>{label}</span>
      {children}
    </div>
  )
}

function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <Row label={label}>
      <button type="button" role="switch" aria-checked={on} aria-label={label} className={'ss-switch ss-switch--sm' + (on ? ' is-on' : '')} onClick={() => onChange(!on)} />
    </Row>
  )
}

function Choice<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <Row label={label}>
      <div className="ss-seg" role="group" aria-label={label}>
        {options.map(([v, text]) => (
          <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>
            {text}
          </button>
        ))}
      </div>
    </Row>
  )
}

const SIDES: [number, string][] = [[180, 'Left'], [0, 'Right'], [270, 'Up'], [90, 'Down']]

/** Where the mirrored copies go: each side switches on and off by itself. */
function Sides({ angles, onChange }: { angles: number[]; onChange: (angles: number[]) => void }) {
  const turn = (a: number) => ((Math.round(a) % 360) + 360) % 360
  return (
    <Row label="Copy to">
      <div className="ss-seg" role="group" aria-label="Copy to">
        {SIDES.map(([side, text]) => {
          const on = angles.some((a) => turn(a) === side)
          return (
            <button key={side} type="button" aria-pressed={on} onClick={() => onChange(on ? angles.filter((a) => turn(a) !== side) : [...angles, side])}>
              {text}
            </button>
          )
        })}
      </div>
    </Row>
  )
}

/** The shape being followed, with the button that picks it on the canvas. */
function CurvePicker({ id, curve }: { id: string; curve?: CurveRef }) {
  const picking = useStore((s) => s.curvePick === id)
  const name = useStore((s) => s.doc.shapes.find((x) => x.id === curve?.id)?.name)
  const label = picking ? 'Click a shape…' : curve ? (name ?? 'Detached curve') : 'Pick a curve'
  return (
    <Row label="Curve">
      <button
        type="button"
        className="ss-btn ss-btn--sm modifier-card__pick"
        aria-pressed={picking}
        title="Click a line, path or shape on the canvas"
        onClick={() => useStore.getState().setCurvePick(picking ? null : id)}
      >
        {label}
      </button>
    </Row>
  )
}

function Fields({ m, units }: { m: Modifier; units: Units }) {
  const set = (patch: Partial<Modifier>, coalesced = false) => mut(coalesced, () => updateModifier(m.id, patch))
  const num = (label: string, key: string, value: number, kind: 'length' | 'angle' | 'count' = 'length') => (
    <Row label={label}>
      <NumField label={label} kind={kind} value={value} units={units} onCommit={(v, c) => set({ [key]: kind === 'count' ? Math.max(1, Math.min(100, Math.round(v))) : v }, c)} />
    </Row>
  )
  const merge = 'merge' in m && <Toggle label="Weld overlaps" on={m.merge} onChange={(merge) => set({ merge })} />
  switch (m.type) {
    case 'array':
      return (
        <>
          <Choice label="Along" value={m.along} options={[['line', 'Line'], ['curve', 'Curve']]} onChange={(along) => set({ along })} />
          {m.along === 'curve' && <CurvePicker id={m.id} curve={m.curve} />}
          {num('Count', 'count', m.count, 'count')}
          {m.along === 'curve' ? (
            <>
              {num('Raise', 'rise', m.rise)}
              {num('Slide', 'shift', m.shift)}
              <Toggle label="Turn copies" on={m.rotate} onChange={(rotate) => set({ rotate })} />
              <Toggle label="Flip side" on={m.flip} onChange={(flip) => set({ flip })} />
            </>
          ) : (
            <>
              {num('Step X', 'dx', m.dx)}
              {num('Step Y', 'dy', m.dy)}
            </>
          )}
          {merge}
        </>
      )
    case 'curve':
      return (
        <>
          <CurvePicker id={m.id} curve={m.curve} />
          {num('Spacing', 'spacing', m.spacing)}
          <Choice label="Align" value={m.align} options={[['start', 'Start'], ['center', 'Center'], ['end', 'End']]} onChange={(align) => set({ align })} />
          <Choice label="Sits" value={m.seat} options={[['above', 'Above'], ['middle', 'Middle'], ['below', 'Below']]} onChange={(seat) => set({ seat })} />
          {num('Raise', 'rise', m.rise)}
          {num('Slide', 'shift', m.shift)}
          <Toggle label="Flip side" on={m.flip} onChange={(flip) => set({ flip })} />
          <Toggle label="Bend letters" on={m.bend} onChange={(bend) => set({ bend })} />
          {merge}
        </>
      )
    case 'radial':
      return (
        <>
          {num('Count', 'count', m.count, 'count')}
          {num('Radius', 'radius', m.radius)}
          {num('Start', 'start', m.start, 'angle')}
          {num('Sweep', 'sweep', m.sweep, 'angle')}
          <Toggle label="Turn copies" on={m.rotate} onChange={(rotate) => set({ rotate })} />
          {merge}
        </>
      )
    case 'mirror':
      return (
        <>
          <Sides angles={m.angles} onChange={(angles) => set({ angles })} />
          {num('Gap', 'gap', m.gap)}
          {merge}
        </>
      )
    case 'offset':
      return (
        <>
          {num('Distance', 'distance', m.distance)}
          <Choice label="Corners" value={m.join} options={[['round', 'Round'], ['miter', 'Sharp'], ['square', 'Square']]} onChange={(join) => set({ join })} />
          <Choice label="Result" value={m.result} options={[['offset', 'Offset'], ['cutout', 'Cutout'], ['layered', 'Layered']]} onChange={(result) => set({ result })} />
        </>
      )
  }
}

export function ModifiersPopover() {
  const popover = useStore((s) => s.popover)
  const mode = useStore((s) => s.mode)
  const shapes = useStore((s) => s.doc.shapes)
  const selection = useStore((s) => s.selection)
  const units = useStore((s) => s.doc.units)
  const picking = useStore((s) => s.curvePick !== null)
  // While a curve is being picked, the click on the canvas must not close the card.
  useOutsideDismiss(popover === 'modifiers' && mode === 'design' && !picking, INSIDE)
  useEffect(() => {
    if (!picking) return
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      useStore.getState().setCurvePick(null)
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [picking])
  if (popover !== 'modifiers' || mode !== 'design') return null
  const targets = modifiableShapes(shapes, selection)
  // With several objects selected the first one's stack is shown; edits reach the modifiers they share.
  const stack = targets[0]?.modifiers ?? []
  return (
    <div className="shape-creator" role="dialog" aria-label="Modifiers">
      <div className="shape-creator__head">
        {!targets.length
          ? selection.length
            ? 'This object can’t take modifiers.'
            : 'Select an object to add a modifier.'
          : targets.length > 1
            ? `${targets.length} objects selected`
            : targets[0].name}
      </div>
      <div className="shape-creator__label">modifiers</div>
      <div className="modifier-grid">
        {MODIFIERS.map(({ type, label, hint }) => {
          const Icon = ICONS[type]
          return (
            <button key={type} className="template-btn" title={hint} disabled={!targets.length} onClick={() => addModifier(type)}>
              <Icon size={24} />
              {label}
            </button>
          )
        })}
      </div>
      {stack.length > 0 && (
        <>
          <div className="shape-creator__label">on this object</div>
          {stack.map((m, i) => {
            const name = modifierLabel(m.type)
            return (
              <div key={m.id} className={'modifier-card' + (m.off ? ' is-off' : '')} role="group" aria-label={name}>
                <div className="modifier-card__head">
                  <span>{name}</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={!m.off}
                    aria-label={`${name} on`}
                    className={'ss-switch ss-switch--sm' + (m.off ? '' : ' is-on')}
                    onClick={() => updateModifier(m.id, { off: !m.off })}
                  />
                  <button className="ss-btn-round" aria-label={`Move ${name} up`} title="Move up" disabled={i === 0} onClick={() => moveModifier(m.id, -1)}>
                    <Ic.IconChevronDown size={12} style={{ transform: 'rotate(180deg)' }} />
                  </button>
                  <button className="ss-btn-round" aria-label={`Move ${name} down`} title="Move down" disabled={i === stack.length - 1} onClick={() => moveModifier(m.id, 1)}>
                    <Ic.IconChevronDown size={12} />
                  </button>
                  <button className="ss-btn-round" aria-label={`Remove ${name}`} title="Remove" onClick={() => removeModifier(m.id)}>
                    <Ic.IconClose size={14} />
                  </button>
                </div>
                <div className="modifier-card__body">
                  <Fields m={m} units={units} />
                </div>
              </div>
            )
          })}
          <button className="ss-btn ss-btn--sm ss-btn--block shape-creator__more" title="Turn the result into ordinary paths" onClick={applyModifierStacks}>
            Apply modifiers
          </button>
        </>
      )}
      <button className="shape-creator__close ss-btn-round" onClick={dismissPopover} aria-label="Close modifiers">
        <Ic.IconClose />
      </button>
    </div>
  )
}
