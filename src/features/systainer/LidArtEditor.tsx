// Customize's lid art editor: a little canvas shaped like one of the lid's label fields (the top
// recess, its back edge a shallow arc; or the rectangle left of the T-Loc on the front), where the
// user lays out the FORMA lettering and their own SVGs. Drag to move, a corner to resize; with
// snapping on (Studio's Smart Alignment magnet) edges and centres catch on the field's and each
// other's. Click a shape of an uploaded SVG (⇧ to add more), or drag a box round shapes as in
// Studio, to give them a colour from the presets. Done hands the layers back as one change;
// Cancel drops them.
import { useEffect, useMemo, useRef, useState, type DragEvent, type PointerEvent as RPointerEvent } from 'react'
import type { Units } from '../../model/types'
import { fmtLen } from '../../model/factory'
import { uid } from '../../model/ids'
import { IconClose, IconDelete, IconMagnet, IconSystainer, IconText, IconUpload } from '../../ui/icons'
import LogoLibrary, { LOGO_TOGGLE } from './LogoLibrary'
import { logoUrl, type LidLogo } from './lidLogos'
import { NumField } from '../../editor/Panels'
import { useScrubRestore } from '../../state/scrubRestore'
import ColorChooser from './ColorChooser'
import { colorPopOpen } from './colorPresets'
import { recolorSvg, shapeAt, shapeColor, shapeOutline, shapesIn, svgArt } from './lidRelief'
import { artBytes, kB, MAX_ART_BYTES, defaultArt, withShapeColors, FORMA_ASPECT_GUESS, FORMA_DEFAULT, formaGlyphs, layerBox, LID_FIELDS, outlinePath, prepareSvg, snapBox, snapLines, svgUrl, type LidArtLayer, type LidPlace } from './look'

const SVG_ACCEPT = '.svg,image/svg+xml'
/** Room round the field in the canvas, mm (handles and guides reach past its edge). */
const PAD = 6
/** Snap reach, screen px. */
const SNAP_PX = 7
/** Smallest layer, mm tall. */
const MIN_H = 2

/** FORMA's unit glyphs as one path (y up, so drawn under a y-flipping transform). */
function useForma() {
  const [g, setG] = useState<{ d: string; aspect: number } | null>(null)
  useEffect(() => {
    let live = true
    formaGlyphs()
      .then((f) => live && setG({ d: f.contours.map((c) => 'M' + c.pts.map((p) => `${+p.x.toFixed(4)} ${+p.y.toFixed(4)}`).join('L') + 'Z').join(''), aspect: f.aspect }))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])
  return g
}

/** The layers drawn in field coordinates (inside an SVG whose y runs down: y is negated). */
function Layers({ layers, forma, fill }: { layers: LidArtLayer[]; forma: { d: string; aspect: number } | null; fill: string }) {
  return (
    <>
      {layers.map((l) => {
        if (l.kind === 'forma') return forma ? <path key={l.id} d={forma.d} fill={fill} fillRule="evenodd" transform={`translate(${l.x} ${-l.y}) scale(${l.h} ${-l.h})`} /> : null
        const b = layerBox(l, 1)
        return <image key={l.id} href={svgUrl(recolorSvg(l.svg!, l.colors))} x={b.x0} y={-b.y1} width={b.w} height={l.h} preserveAspectRatio="none" />
      })}
    </>
  )
}

/** A small read-only picture of a field and its art, for the Customize panel. */
export function LidArtThumb({ place, layers, lid, lettering }: { place: LidPlace; layers: LidArtLayer[]; lid: string; lettering: string }) {
  const f = LID_FIELDS[place]
  const forma = useForma()
  const clip = `sys-art-thumb-${place}`
  return (
    <svg className="sys-art-thumb" viewBox={`${f.x0} ${-f.y1} ${f.x1 - f.x0} ${f.y1 - f.y0}`} aria-hidden="true">
      <clipPath id={clip}>
        <path d={outlinePath(f.outline)} />
      </clipPath>
      <path d={outlinePath(f.outline)} fill={lid} />
      <g clipPath={`url(#${clip})`}>
        <Layers layers={layers} forma={forma} fill={lettering} />
      </g>
    </svg>
  )
}

/** A selected shape of an SVG layer: `${layer id}:${shape index}`. */
const shapeKey = (id: string, idx: number) => `${id}:${idx}`
function parseKey(k: string): { id: string; idx: number } {
  const i = k.lastIndexOf(':')
  return { id: k.slice(0, i), idx: Number(k.slice(i + 1)) }
}

/** Below this, in screen px, a press on the canvas is a click, not a box. */
const BOX_PX = 3

interface Marquee {
  start: { x: number; y: number }
  cur: { x: number; y: number }
  /** ⇧: add to the shapes already selected. */
  additive: boolean
  pointerId: number
}

interface Drag {
  id: string
  /** 'move', or the resize handle's corner (±1, ±1). */
  kind: 'move' | [number, number]
  /** Pointer and layer at the start, field coordinates. */
  px: number
  py: number
  start: LidArtLayer
  pointerId: number
}

export interface LidArtEditorProps {
  place: LidPlace
  layers: LidArtLayer[]
  units: Units
  /** The lid and lettering colours, so the canvas previews the case. */
  lid: string
  lettering: string
  snap: boolean
  onSnap: (on: boolean) => void
  /** Bytes of uploaded art this field may hold (the design's allowance less the other field's). */
  budget: number
  onDone: (layers: LidArtLayer[]) => void
  onCancel: () => void
}

export default function LidArtEditor({ place, layers: initial, units, lid, lettering, snap, onSnap, budget, onDone, onCancel }: LidArtEditorProps) {
  const f = LID_FIELDS[place]
  const [layers, setLayers] = useState<LidArtLayer[]>(initial)
  const [sel, setSel] = useState<string | null>(initial.length === 1 ? initial[0].id : null)
  const [shapes, setShapes] = useState<string[]>([])
  const [logosOpen, setLogosOpen] = useState(false)
  useScrubRestore(() => () => setLayers(layers))
  const [marquee, setMarquee] = useState<Marquee | null>(null)
  const [guides, setGuides] = useState<{ x: number | null; y: number | null }>({ x: null, y: null })
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null)
  const [dropping, setDropping] = useState(false)
  const svgRef = useRef<SVGSVGElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const drag = useRef<Drag | null>(null)
  const forma = useForma()
  const aspect = forma?.aspect ?? FORMA_ASPECT_GUESS
  const box = (l: LidArtLayer) => layerBox(l, aspect)
  const selected = layers.find((l) => l.id === sel) ?? null
  const hasForma = layers.some((l) => l.kind === 'forma')
  const L = (mm: number) => fmtLen(Math.round(mm * 10) / 10, units)

  const vb = { x: f.x0 - PAD, y: -f.y1 - PAD, w: f.x1 - f.x0 + 2 * PAD, h: f.y1 - f.y0 + 2 * PAD }

  /** A client point in field coordinates. */
  const toField = (cx: number, cy: number) => {
    const svg = svgRef.current!
    const m = svg.getScreenCTM()!.inverse()
    const p = new DOMPoint(cx, cy).matrixTransform(m)
    return { x: p.x, y: -p.y }
  }
  /** Field mm per screen px. */
  const mmPerPx = () => {
    // From the drawing's own scale: the canvas letterboxes when its height is capped.
    const a = svgRef.current?.getScreenCTM()?.a
    return a ? 1 / a : 0.3
  }
  /** Keep a layer's centre over the field. */
  const clampLayer = (l: LidArtLayer): LidArtLayer => ({ ...l, x: Math.min(f.x1, Math.max(f.x0, l.x)), y: Math.min(f.y1, Math.max(f.y0, l.y)) })
  const patch = (id: string, p: Partial<LidArtLayer>) => setLayers((ls) => ls.map((l) => (l.id === id ? clampLayer({ ...l, ...p }) : l)))

  const addSvg = async (file: File) => addSvgText(await file.text().catch(() => ''), file.name.replace(/\.svg$/i, ''))

  const addLogo = async (logo: LidLogo) => {
    setLogosOpen(false)
    try {
      const res = await fetch(logoUrl(logo))
      if (!res.ok) throw new Error()
      await addSvgText(await res.text(), logo.brand)
    } catch {
      setNote({ text: `Couldn’t load the ${logo.brand} logo.`, error: true })
    }
  }

  const addSvgText = async (text: string, name: string) => {
    try {
      const { svg, aspect: a } = prepareSvg(text)
      const room = budget - artBytes(layers)
      if (svg.length > room)
        throw new Error(
          room <= 0
            ? `This design already has ${kB(MAX_ART_BYTES)} of lid art, the most it can keep. Remove some art to add this ${kB(svg.length)} SVG.`
            : `This SVG is ${kB(svg.length)}, but the design only has ${kB(room)} of lid art left (${kB(MAX_ART_BYTES)} in all). Remove some art, or use a simpler SVG.`,
        )
      // Fit it in the field's middle, 60% of the room.
      const fw = f.x1 - f.x0
      const fh = (place === 'top' ? -6 : f.y1) - f.y0
      const h = Math.round(Math.max(MIN_H, Math.min(fh * 0.6, (fw * 0.6) / a)) * 10) / 10
      const l: LidArtLayer = { id: uid('art'), kind: 'svg', svg, aspect: a, name, x: (f.x0 + f.x1) / 2, y: f.y0 + fh / 2, h }
      setLayers((ls) => [...ls, l])
      setSel(l.id)
      setNote(null)
    } catch (err) {
      setNote({ text: err instanceof Error && err.message ? err.message : 'Couldn’t read that SVG.', error: true })
    }
  }

  const remove = (id: string) => {
    setLayers((ls) => ls.filter((l) => l.id !== id))
    setShapes((ks) => ks.filter((k) => parseKey(k).id !== id))
    if (sel === id) setSel(null)
  }

  /** Recolour the selected shapes (null: back to the file's own colours). */
  const colorShapes = (c: string | null) => {
    const byLayer = new Map<string, number[]>()
    for (const k of shapes) {
      const { id, idx } = parseKey(k)
      byLayer.set(id, [...(byLayer.get(id) ?? []), idx])
    }
    setLayers((ls) => ls.map((l) => (byLayer.has(l.id) ? withShapeColors(l, byLayer.get(l.id)!, c) : l)))
  }

  const startMarquee = (e: RPointerEvent) => {
    const p = toField(e.clientX, e.clientY)
    setMarquee({ start: p, cur: p, additive: e.shiftKey, pointerId: e.pointerId })
    svgRef.current?.setPointerCapture(e.pointerId)
  }

  const onDown = (e: RPointerEvent, id: string | null, kind: Drag['kind'] = 'move') => {
    if (e.button !== 0) return
    e.stopPropagation()
    const l = id ? layers.find((x) => x.id === id) : undefined
    if (!id || !l) {
      // Empty canvas: a box select (a plain click clears, on release).
      startMarquee(e)
      return
    }
    const p = toField(e.clientX, e.clientY)
    if (kind === 'move') {
      const art = l.kind === 'svg' && l.svg ? svgArt(l.svg) : null
      const hit = art ? shapeAt(art, l, p, 3 * mmPerPx()) : null
      const key = hit ? shapeKey(l.id, hit.idx) : null
      // A press between an unselected SVG's shapes starts a box, so art filling the field can still be boxed.
      if (art && !hit && sel !== l.id) {
        startMarquee(e)
        return
      }
      if (e.shiftKey) {
        // ⇧-click adds the shape to the selection, or takes it out.
        if (key) setShapes((ks) => (ks.includes(key) ? ks.filter((k) => k !== key) : [...ks, key]))
        setSel(l.id)
        return
      }
      // Pressing a shape already selected keeps the whole selection (to drag it).
      if (!key || !shapes.includes(key)) setShapes(key ? [key] : [])
    }
    setSel(id)
    drag.current = { id, kind, px: p.x, py: p.y, start: l, pointerId: e.pointerId }
    svgRef.current?.setPointerCapture(e.pointerId)
  }

  const endMarquee = (m: Marquee) => {
    const area = { x0: Math.min(m.start.x, m.cur.x), x1: Math.max(m.start.x, m.cur.x), y0: Math.min(m.start.y, m.cur.y), y1: Math.max(m.start.y, m.cur.y) }
    if (Math.max(area.x1 - area.x0, area.y1 - area.y0) / mmPerPx() <= BOX_PX) {
      if (!m.additive) {
        setSel(null)
        setShapes([])
      }
      return
    }
    // Shapes wholly inside, as Studio's marquee takes them.
    const got: string[] = []
    const ids = new Set<string>()
    for (const l of layers) {
      if (l.kind === 'forma') {
        const b = box(l)
        if (b.x0 >= area.x0 && b.x1 <= area.x1 && b.y0 >= area.y0 && b.y1 <= area.y1) ids.add(l.id)
        continue
      }
      const art = l.svg ? svgArt(l.svg) : null
      if (!art) continue
      for (const s of shapesIn(art, l, area)) {
        got.push(shapeKey(l.id, s.idx))
        ids.add(l.id)
      }
    }
    const next = m.additive ? [...new Set([...shapes, ...got])] : got
    setShapes(next)
    // One layer boxed: it's the one to move and size too.
    const layersHit = new Set(next.map((k) => parseKey(k).id))
    for (const id of ids) layersHit.add(id)
    if (layersHit.size === 1) setSel([...layersHit][0])
    else if (!m.additive) setSel(null)
  }

  const onMove = (e: RPointerEvent) => {
    if (marquee && e.pointerId === marquee.pointerId) {
      setMarquee({ ...marquee, cur: toField(e.clientX, e.clientY) })
      return
    }
    const d = drag.current
    if (!d || e.pointerId !== d.pointerId) return
    const p = toField(e.clientX, e.clientY)
    // Alt holds snapping off for this move, as in Studio.
    const snapping = snap && !e.altKey
    const tol = SNAP_PX * mmPerPx()
    const others = layers.filter((l) => l.id !== d.id).map(box)
    const lines = snapLines(place, others)
    const b0 = box(d.start)
    const a = b0.w / d.start.h
    if (d.kind === 'move') {
      let x = d.start.x + p.x - d.px
      let y = d.start.y + p.y - d.py
      let gx: number | null = null
      let gy: number | null = null
      if (snapping) {
        const sx = snapBox(x - b0.w / 2, x + b0.w / 2, lines.xs, tol)
        const sy = snapBox(y - d.start.h / 2, y + d.start.h / 2, lines.ys, tol)
        x += sx.d
        y += sy.d
        gx = sx.at
        gy = sy.at
      }
      patch(d.id, { x, y })
      setGuides({ x: gx, y: gy })
      return
    }
    // Resize from the opposite corner, which stays put; the aspect holds.
    const [sx, sy] = d.kind
    const ax = d.start.x - (sx * b0.w) / 2
    const ay = d.start.y - (sy * d.start.h) / 2
    let h = Math.max(MIN_H, Math.max(Math.abs(p.y - ay), Math.abs(p.x - ax) / a))
    let gx: number | null = null
    let gy: number | null = null
    if (snapping) {
      // The moving corner's edges: whichever lands nearest a line wins.
      const cx = ax + sx * h * a
      const cy = ay + sy * h
      const bx = lines.xs.reduce((best, t) => (Math.abs(t - cx) < Math.abs(best - cx) ? t : best), Infinity)
      const by = lines.ys.reduce((best, t) => (Math.abs(t - cy) < Math.abs(best - cy) ? t : best), Infinity)
      const dx = Math.abs(bx - cx)
      const dy = Math.abs(by - cy)
      if (dx <= tol && dx <= dy && Math.abs(bx - ax) / a >= MIN_H) {
        h = Math.abs(bx - ax) / a
        gx = bx
      } else if (dy <= tol && Math.abs(by - ay) >= MIN_H) {
        h = Math.abs(by - ay)
        gy = by
      }
    }
    patch(d.id, { h, x: ax + (sx * h * a) / 2, y: ay + (sy * h) / 2 })
    setGuides({ x: gx, y: gy })
  }

  const onUp = (e: RPointerEvent) => {
    if (marquee && e.pointerId === marquee.pointerId) {
      endMarquee(marquee)
      setMarquee(null)
      return
    }
    if (drag.current?.pointerId !== e.pointerId) return
    drag.current = null
    setGuides({ x: null, y: null })
  }

  // The keyboard is the editor's while it is open (the dialog behind it stands down).
  const live = useRef({ sel, shapes, layers, logosOpen, onCancel, onDone })
  live.current = { sel, shapes, layers, logosOpen, onCancel, onDone }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // The logo library has the keys while open (its search takes typing); Escape closes it.
      if (live.current.logosOpen) {
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          setLogosOpen(false)
        }
        return
      }
      // An open palette has the keys (Escape closes it).
      if (colorPopOpen()) return
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) {
        if (e.key === 'Escape') (t as HTMLInputElement).blur()
        return
      }
      const { sel: id, layers: ls } = live.current
      const k = e.key
      let handled = true
      if (k === 'Escape') {
        if (live.current.shapes.length) setShapes([])
        else if (id) setSel(null)
        else live.current.onCancel()
      } else if (k === 'Enter') live.current.onDone(ls)
      else if ((k === 'Delete' || k === 'Backspace') && id) remove(id)
      else if (k.startsWith('Arrow') && id) {
        const s = e.shiftKey ? 10 : 1
        const l = ls.find((x) => x.id === id)
        if (l) patch(id, { x: l.x + (k === 'ArrowLeft' ? -s : k === 'ArrowRight' ? s : 0), y: l.y + (k === 'ArrowDown' ? -s : k === 'ArrowUp' ? s : 0) })
      } else handled = false
      if (handled) {
        e.preventDefault()
        e.stopPropagation()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setDropping(false)
    const file = [...e.dataTransfer.files].find((x) => /\.svg$/i.test(x.name) || x.type === 'image/svg+xml')
    if (file) void addSvg(file)
    else if (e.dataTransfer.files.length) setNote({ text: 'Drop an SVG file here.', error: true })
  }

  // The selected shapes' colour: one, or "several".
  const shapeSel = (() => {
    if (!shapes.length) return null
    const colors: string[] = []
    let picked = false
    for (const k of shapes) {
      const { id, idx } = parseKey(k)
      const l = layers.find((x) => x.id === id)
      const p = l?.svg ? svgArt(l.svg)?.paths.find((q) => q.idx === idx) : undefined
      if (!l || !p) continue
      colors.push(shapeColor(p, l))
      if (l.colors?.[idx]) picked = true
    }
    if (!colors.length) return null
    return { value: colors[0], mixed: new Set(colors).size > 1, picked, label: shapes.length === 1 ? '1 shape' : `${shapes.length} shapes` }
  })()

  const clip = `sys-art-clip-${place}`
  const outline = useMemo(() => outlinePath(f.outline), [f])
  const sb = selected ? box(selected) : null
  // Handles keep their screen size whatever the zoom.
  const hs = 9 * mmPerPx()

  return (
    <div
      className="sys-plan-warn-layer sys-art-layer"
      onPointerDown={(e) => e.stopPropagation()}
      // A file dropped off the canvas is ignored, not opened by the browser.
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => e.preventDefault()}
    >
      <div className={'ss-panel sys-art sys-art--' + place} role="dialog" aria-modal="true" aria-label={`${f.label} art`}>
        <div className="sys-art__head">
          <strong>{f.label}</strong>
          <span className="ss-muted">
            {L(f.x1 - f.x0)} × {L(f.y1 - f.y0)}
          </span>
          <button type="button" className="sys-tb-btn sys-art__close" aria-label="Cancel" title="Cancel (Esc)" onClick={onCancel}>
            <IconClose size={16} />
          </button>
        </div>
        <div className="sys-art__tools" role="toolbar" aria-label="Art tools">
          <button type="button" className="ss-btn ss-btn--sm" onClick={() => fileRef.current?.click()} title="Add an SVG (or drop one on the canvas)">
            <IconUpload size={16} /> Upload SVG
          </button>
          <button
            type="button"
            className={'ss-btn ss-btn--sm' + (logosOpen ? ' is-on' : '')}
            {...{ [LOGO_TOGGLE]: '' }}
            aria-expanded={logosOpen}
            title="Logos of the brands that use Systainers"
            onClick={() => setLogosOpen((o) => !o)}
          >
            <IconSystainer size={16} /> Logos
          </button>
          <button
            type="button"
            className="ss-btn ss-btn--sm"
            disabled={hasForma}
            title={hasForma ? 'The lettering is already on this field' : 'Put the FORMA lettering back'}
            onClick={() => {
              const l: LidArtLayer = { id: uid('art'), kind: 'forma', ...FORMA_DEFAULT[place] }
              setLayers((ls) => [...ls, l])
              setSel(l.id)
            }}
          >
            <IconText size={16} /> FORMA
          </button>
          <span className="sys-art__spacer" />
          <button type="button" className={'sys-tb-btn sys-art__snap' + (snap ? ' is-on' : '')} aria-pressed={snap} aria-label="Snapping" title={snap ? 'Snapping on: edges and centres catch (hold ⌥ to move freely)' : 'Snapping off'} onClick={() => onSnap(!snap)}>
            <IconMagnet size={20} />
          </button>
          <button type="button" className="sys-tb-btn" aria-label="Remove" title="Remove the selected art (Delete)" disabled={!selected} onClick={() => selected && remove(selected.id)}>
            <IconDelete size={20} />
          </button>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept={SVG_ACCEPT}
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void addSvg(file)
          }}
        />
        <div
          className={'sys-art__stage' + (dropping ? ' is-dropping' : '')}
          onDragOver={(e) => {
            if (![...e.dataTransfer.items].some((i) => i.kind === 'file')) return
            e.preventDefault()
            setDropping(true)
          }}
          onDragLeave={() => setDropping(false)}
          onDrop={onDrop}
        >
          <svg
            ref={svgRef}
            className="sys-art__canvas"
            viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
            onPointerDown={(e) => onDown(e, null)}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
            role="img"
            aria-label={`${f.label} canvas`}
          >
            <clipPath id={clip}>
              <path d={outline} />
            </clipPath>
            <path d={outline} fill={lid} className="sys-art__field" />
            {/* Outside the field the art isn't printed: shown faint so it can still be found and dragged back. */}
            <g opacity={0.18}>
              <Layers layers={layers} forma={forma} fill={lettering} />
            </g>
            <g clipPath={`url(#${clip})`}>
              <Layers layers={layers} forma={forma} fill={lettering} />
            </g>
            <path d={outline} fill="none" className="sys-art__edge" vectorEffect="non-scaling-stroke" />
            {/* Hit boxes, one per layer (the art itself may be mostly empty). */}
            {layers.map((l) => {
              const b = box(l)
              return <rect key={l.id} x={b.x0} y={-b.y1} width={b.w} height={l.h} className="sys-art__hit" onPointerDown={(e) => onDown(e, l.id)} />
            })}
            {guides.x != null && <line x1={guides.x} x2={guides.x} y1={vb.y} y2={vb.y + vb.h} className="sys-art__guide" vectorEffect="non-scaling-stroke" />}
            {guides.y != null && <line y1={-guides.y} y2={-guides.y} x1={vb.x} x2={vb.x + vb.w} className="sys-art__guide" vectorEffect="non-scaling-stroke" />}
            {shapes.map((k) => {
              const { id, idx } = parseKey(k)
              const l = layers.find((x) => x.id === id)
              const art = l?.svg ? svgArt(l.svg) : null
              return l && art ? <path key={k} d={shapeOutline(art, l, idx)} className="sys-art__shape-sel" vectorEffect="non-scaling-stroke" pointerEvents="none" /> : null
            })}
            {marquee && (
              <rect
                x={Math.min(marquee.start.x, marquee.cur.x)}
                y={-Math.max(marquee.start.y, marquee.cur.y)}
                width={Math.abs(marquee.cur.x - marquee.start.x)}
                height={Math.abs(marquee.cur.y - marquee.start.y)}
                className="sys-art__marquee"
                vectorEffect="non-scaling-stroke"
                pointerEvents="none"
              />
            )}
            {sb && selected && (
              <g>
                <rect x={sb.x0} y={-sb.y1} width={sb.w} height={selected.h} className="sys-art__sel" vectorEffect="non-scaling-stroke" pointerEvents="none" />
                {(
                  [
                    [-1, -1],
                    [1, -1],
                    [1, 1],
                    [-1, 1],
                  ] as [number, number][]
                ).map(([sx, sy]) => (
                  <rect
                    key={`${sx}${sy}`}
                    x={(sx < 0 ? sb.x0 : sb.x1) - hs / 2}
                    y={-(sy < 0 ? sb.y0 : sb.y1) - hs / 2}
                    width={hs}
                    height={hs}
                    className={'sys-art__handle' + (sx === sy ? ' is-nesw' : ' is-nwse')}
                    vectorEffect="non-scaling-stroke"
                    onPointerDown={(e) => onDown(e, selected.id, [sx, sy])}
                  />
                ))}
              </g>
            )}
          </svg>
          {layers.length === 0 && <div className="sys-art__empty">Plain field. Upload an SVG, drop one here, or put FORMA back.</div>}
        </div>
        <div className="sys-art__layers" role="listbox" aria-label="Art on this field">
          {layers.map((l) => (
            <div key={l.id} role="option" aria-selected={l.id === sel} className={'sys-art__chip' + (l.id === sel ? ' is-selected' : '')}>
              <button type="button" className="sys-art__chip-name" onClick={() => setSel(l.id)} title={l.kind === 'forma' ? 'FORMA lettering (raised)' : `${l.name ?? 'SVG'} (raised, ${kB(l.svg?.length ?? 0)})`}>
                {l.kind === 'forma' ? 'FORMA' : l.name || 'SVG'}
              </button>
              <button type="button" className="sys-art__chip-del" aria-label={`Remove ${l.kind === 'forma' ? 'FORMA' : l.name || 'SVG'}`} onClick={() => remove(l.id)}>
                <IconClose size={12} />
              </button>
            </div>
          ))}
        </div>
        <div className="sys-art__foot">
          {selected && sb && (
            <label className="sys-art__size" title="Height; the width follows the art">
              <NumField label="Art height" adorn="H" units={units} value={selected.h} onCommit={(v) => v >= MIN_H && patch(selected.id, { h: v })} />
              <span className="ss-muted">× {L(sb.w)} wide</span>
            </label>
          )}
          {shapeSel ? (
            <span className="sys-art__paint" title="Colour of the selected shapes">
              <ColorChooser
                label={shapeSel.label}
                value={shapeSel.value}
                mixed={shapeSel.mixed}
                onPick={(c) => colorShapes(c)}
                onReset={shapeSel.picked ? () => colorShapes(null) : undefined}
                resetLabel="file's colours"
              />
              <span className="ss-muted">{shapeSel.label}</span>
            </span>
          ) : selected?.colors ? (
            <button type="button" className="dt-link sys-link" title="Every shape of this SVG back to the file's own colours" onClick={() => patch(selected.id, { colors: undefined })}>
              reset colours
            </button>
          ) : (
            !selected && <span className={'sys-art__note' + (note?.error ? ' is-error' : '')}>{note?.text ?? 'Drag art to move it, a corner to resize. Click a shape, or box some, to colour them.'}</span>
          )}
          <span className="sys-art__spacer" />
          <button type="button" className="dt-link sys-link" title="Back to the FORMA lettering where it came" onClick={() => (setLayers(defaultArt(place)), setSel(null))}>
            reset
          </button>
          <button type="button" className="ss-btn ss-btn--sm" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="ss-btn ss-btn--primary ss-btn--sm" onClick={() => onDone(layers)}>
            Done
          </button>
        </div>
        {selected && note && <div className={'sys-art__note' + (note.error ? ' is-error' : '')}>{note.text}</div>}
      </div>
      {logosOpen && <LogoLibrary onPick={(l) => void addLogo(l)} onClose={() => setLogosOpen(false)} />}
    </div>
  )
}

