// The body material of a brazed cutter: the standard steel, or a colour of the
// user's own, picked in a small popover beside the sheet so the preview stays in view.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { Field } from '../carve3d/fields'
import { hexToHsv, hsvToHex, type Hsv } from './hsv'
import { myColors, useBitLibrary } from './library'
import type { BitBody } from './renderBit'

const DEFAULT_COLOR = '#b3261e'
const clamp = (x: number) => Math.min(1, Math.max(0, x))

function Picker({ value, anchor, onChange, onClose }: {
  value: BitBody
  anchor: HTMLElement
  onChange: (body: BitBody) => void
  onClose: () => void
}) {
  const custom = useBitLibrary((s) => s.custom)
  const pop = useRef<HTMLDivElement>(null)
  // HSV is kept here: a grey or black hex would forget the hue.
  const [hsv, setHsv] = useState<Hsv>(() => hexToHsv(value.color))
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)

  const pick = (next: Hsv) => {
    setHsv(next)
    onChange({ ...value, color: hsvToHex(next) })
  }

  // Left of the sheet, level with the field. Without room there (phones), along the bottom.
  useLayoutEffect(() => {
    const place = () => {
      const p = pop.current
      if (!p) return
      const w = p.offsetWidth
      const h = p.offsetHeight
      const sheet = (anchor.closest('.bl-sheet') ?? anchor).getBoundingClientRect()
      const beside = sheet.left - 10 - w
      setPos(beside >= 8
        ? { left: beside, top: Math.max(8, Math.min(window.innerHeight - h - 8, anchor.getBoundingClientRect().top - h / 2)) }
        : { left: Math.max(8, (window.innerWidth - w) / 2), top: Math.max(8, window.innerHeight - h - 8) })
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [anchor])

  useEffect(() => {
    const onDown = (e: globalThis.PointerEvent) => {
      const t = e.target as Node
      if (!pop.current?.contains(t) && !anchor.contains(t)) onClose()
    }
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      onClose()
    }
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [anchor, onClose])

  const drag = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    pick({ h: hsv.h, s: clamp((e.clientX - r.left) / r.width), v: 1 - clamp((e.clientY - r.top) / r.height) })
  }

  const nudge = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 0.1 : 0.02
    const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key]
    if (!move) return
    e.preventDefault()
    pick({ h: hsv.h, s: clamp(hsv.s + move[0]), v: clamp(hsv.v + move[1]) })
  }

  const colors = myColors(custom)

  return createPortal(
    <div ref={pop} className="bl-picker" role="dialog" aria-label="Body colour"
      style={pos ?? { left: -9999, top: 0 }} onPointerDown={(e) => e.stopPropagation()}>
      <div className="bl-picker__field" role="slider" tabIndex={0} aria-label="Saturation and brightness"
        aria-valuenow={Math.round(hsv.s * 100)}
        aria-valuetext={`Saturation ${Math.round(hsv.s * 100)}%, brightness ${Math.round(hsv.v * 100)}%`}
        style={{ backgroundColor: `hsl(${hsv.h} 100% 50%)` }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          drag(e)
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) drag(e)
        }}
        onKeyDown={nudge}>
        <span className="bl-picker__thumb" style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: value.color }} />
      </div>
      <input className="bl-picker__hue" type="range" min="0" max="359" step="1" aria-label="Hue"
        value={Math.round(hsv.h)} onChange={(e) => pick({ ...hsv, h: e.currentTarget.valueAsNumber })} />
      <div className="ss-seg bl-picker__finish" role="group" aria-label="Surface">
        {(['matte', 'polished'] as const).map((finish) => (
          <button key={finish} type="button" aria-pressed={value.finish === finish} onClick={() => onChange({ ...value, finish })}>
            {finish === 'matte' ? 'Matte' : 'Polished'}
          </button>
        ))}
      </div>
      <div className="bl-picker__label">My colors</div>
      {colors.length ? (
        <div className="bl-picker__colors">
          {colors.map((c) => (
            <button key={c} type="button" className="bl-picker__color" style={{ background: c }}
              aria-label={c} title={c} aria-pressed={c === value.color}
              onClick={() => {
                setHsv(hexToHsv(c))
                onChange({ ...value, color: c })
              }} />
          ))}
        </div>
      ) : (
        <p className="bl-picker__none">Colours from your saved bits show up here.</p>
      )}
    </div>,
    document.body,
  )
}

export default function BodyMaterial({ value, onChange }: { value?: BitBody; onChange: (body?: BitBody) => void }) {
  const custom = useBitLibrary((s) => s.custom)
  const row = useRef<HTMLDivElement>(null)
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  // Going back to steel and then to Custom again returns to the same colour.
  const last = useRef(value)
  useEffect(() => {
    if (value) last.current = value
  }, [value])
  const close = useCallback(() => setAnchor(null), [])

  return (
    <div className="bl-body-material">
      <Field label="body material">
        <div ref={row} className="bl-body-material__row">
          <select className="ss-select" aria-label="Body material" value={value ? 'custom' : 'steel'}
            onChange={(e) => {
              if (e.target.value === 'steel') {
                onChange(undefined)
                close()
                return
              }
              onChange(last.current ?? { color: myColors(custom)[0] ?? DEFAULT_COLOR, finish: 'matte' })
              setAnchor(row.current)
            }}>
            <option value="steel">Tempered / black-oxide steel</option>
            <option value="custom">Custom</option>
          </select>
          {value && (
            <button type="button" className="bl-body-material__swatch" style={{ background: value.color }}
              aria-label="Edit body colour" aria-haspopup="dialog" aria-expanded={!!anchor}
              onClick={() => setAnchor(anchor ? null : row.current)} />
          )}
        </div>
      </Field>
      {value && anchor && <Picker value={value} anchor={anchor} onChange={onChange} onClose={close} />}
    </div>
  )
}
