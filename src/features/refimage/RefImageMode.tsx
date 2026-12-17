// Reference Image: crop a dropped or imported picture and give it a real size, then place it on the Design
// canvas to trace over.
//
// - A photo of a sheet of paper: the sheet is found automatically (the Trace page finder) and its corners
//   are placed on it. Each corner drags on its own, so a sheet photographed at an angle can be framed
//   exactly; the crop is flattened (perspective-corrected) into a true rectangle when it is placed.
// - The sheet's real proportions are measured from its perspective (paperSize.ts) and matched to a paper
//   size (A3/A4/A5, Letter, Legal, Tabloid); that sets the image's size in mm. Pick another size, Custom,
//   or Proportional (type one side; the other follows the measured proportions).
// - Rectangle crop keeps the crop upright (plain crop for screenshots and scans).
// - An SVG with a real size (mm / in) keeps it, and stays vector while it is not cropped.
//
// The result is a reference image shape (refImage.ts). Editing one later reopens this screen on its
// original photo with its crop and size.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { MM_PER_IN, type Pt, type Units } from '../../model/types'
import { fmtLen, fromUnits } from '../../model/factory'
import { useStore } from '../../state/store'
import { shapesBBox, bboxValid } from '../../geometry/transform'
import { world } from '../../editor/geomCache'
import * as Ic from '../../ui/icons'
import { CanvasView, Loupe, Stage, type Size } from '../paper/TraceMode'
import { Detector } from '../paper/detectClient'
import { isSimpleQuad } from '../paper/detect'
import { estimateAspect, guessPaper, longShort, PRESETS } from '../paper/paperSize'
import {
  canvasFromDataUrl,
  DEFAULT_LONG_MM,
  DEFAULT_OPACITY,
  encodeCanvas,
  flattenCrop,
  fullQuad,
  imageFrame,
  isAxisRect,
  isFullQuad,
  loadPicture,
  makeRefImageShape,
  storedQuad,
  type LoadedPicture,
} from './refImage'
import { closeRefImage, useRefImageJob, type RefImageJob } from './refImageJob'
import '../paper/trace.css'
import './refimage.css'

const PAPERS = PRESETS.filter((p) => p.id !== 'custom')
/** Corner handles move at this fraction of the pointer with Shift held, for fine placement. */
const FINE_GAIN = 0.25

/** "210 × 297 mm" / "8.27 × 11.69 in": one unit for the pair, so the option stays short. */
const paperDims = (w: number, h: number, units: Units) =>
  units === 'in' ? `${(w / MM_PER_IN).toFixed(2)} × ${(h / MM_PER_IN).toFixed(2)} in` : `${+w.toFixed(1)} × ${+h.toFixed(1)} mm`

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
const round = (mm: number, units: Units) => (units === 'in' ? Math.round((mm / MM_PER_IN) * 1000) / 1000 : Math.round(mm * 10) / 10)

/** True width / height of what the crop frames: measured from perspective, or the pixels of a plain crop. */
function cropRatio(q: Pt[], pw: number, ph: number, rect: boolean): number {
  if (rect || isFullQuad(q, pw, ph)) {
    const w = Math.hypot(q[1].x - q[0].x, q[1].y - q[0].y)
    const h = Math.hypot(q[3].x - q[0].x, q[3].y - q[0].y)
    return w / Math.max(1e-6, h)
  }
  return estimateAspect(q, pw, ph).ratio
}

export default function RefImageHost() {
  const job = useRefImageJob((s) => s.job)
  const units = useStore((s) => s.doc.units)
  // Restored without a job (e.g. coming back from a tool page): nothing to show, so let the studio go.
  useEffect(() => {
    if (!job) closeRefImage()
  }, [job])
  if (!job) return null
  // Keyed so a new file starts from a clean slate.
  return <RefImageMode key={job.kind === 'new' ? job.file.name + job.file.lastModified + job.file.size : job.shapeId} job={job} units={units} />
}

interface Loaded {
  pic: LoadedPicture
  /** Re-editing: the image's current size and place, kept unless the size changes. */
  editing?: { id: string; center: Pt; rotation: number; w: number; h: number }
}

function RefImageMode({ job, units }: { job: RefImageJob; units: Units }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [quad, setQuad] = useState<Pt[] | null>(null)
  const [rect, setRect] = useState(false)
  const [sizeMode, setSizeMode] = useState<string>('free')
  const [landscape, setLandscape] = useState(false)
  /** Proportional / Custom sizes, mm. */
  const [wMm, setWMm] = useState(DEFAULT_LONG_MM)
  const [hMm, setHMm] = useState(DEFAULT_LONG_MM)
  const [opacity, setOpacity] = useState(DEFAULT_OPACITY)
  const [detecting, setDetecting] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [loupe, setLoupe] = useState<Pt | null>(null)
  const [busy, setBusy] = useState(false)
  /** The user picked the size: corner edits stop re-guessing the paper. */
  const sizeTouched = useRef(false)
  const detector = useRef<Detector | null>(null)

  const photo = loaded?.pic.canvas ?? null
  const pw = photo?.width ?? 1
  const ph = photo?.height ?? 1

  // ---------- load ----------
  useEffect(() => {
    let live = true
    ;(async () => {
      try {
        if (job.kind === 'new') {
          const pic = await loadPicture(job.file)
          if (!live) return
          setLoaded({ pic })
          const { width: w, height: h } = pic.canvas
          setQuad(fullQuad(w, h))
          if (pic.svg?.wMm && pic.svg.hMm) {
            // An SVG with a real size keeps it.
            setSizeMode('free')
            setWMm(pic.svg.wMm)
            setHMm(pic.svg.hMm)
            setNote(`Sized from the file: ${fmtLen(pic.svg.wMm, units)} × ${fmtLen(pic.svg.hMm, units)}`)
            return
          }
          const long = DEFAULT_LONG_MM
          setWMm(w >= h ? long : (long * w) / h)
          setHMm(w >= h ? (long * h) / w : long)
          if (!pic.svg) void detect(pic.canvas, true)
          return
        }
        const s = useStore.getState().doc.shapes.find((x) => x.id === job.shapeId)
        if (!s || s.kind !== 'image') throw new Error('That reference image is gone')
        const orig = typeof s.params?.orig === 'string' ? s.params.orig : String(s.params?.src ?? '')
        const canvas = await canvasFromDataUrl(orig)
        if (!live) return
        const f = imageFrame(world(s))
        if (!f) throw new Error('That reference image is damaged')
        setLoaded({ pic: { canvas, name: s.name, alpha: !/^data:image\/jpe?g/i.test(orig) }, editing: { id: s.id, ...f } })
        const q = storedQuad(s)
        const crop = q && s.params?.orig ? q.map((p) => ({ x: p.x * canvas.width, y: p.y * canvas.height })) : fullQuad(canvas.width, canvas.height)
        setQuad(crop)
        setRect(isAxisRect(crop) && !isFullQuad(crop, canvas.width, canvas.height))
        setSizeMode(String(s.params?.sizeMode ?? 'free'))
        setLandscape(s.params?.landscape === true)
        setWMm(f.w)
        setHMm(f.h)
        setOpacity(Number(s.params?.opacity ?? DEFAULT_OPACITY))
        sizeTouched.current = true
      } catch (e) {
        if (live) setError((e as Error).message || 'Could not read that image')
      }
    })()
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => () => detector.current?.dispose(), [])

  // Escape closes (the global shortcuts are off while a dialog is open).
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        closeRefImage()
      }
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [])

  // ---------- detection and size guessing ----------
  async function detect(c: HTMLCanvasElement, initial: boolean) {
    setDetecting(true)
    setNote(null)
    try {
      detector.current ??= new Detector()
      const r = await detector.current.detectCanvas(c, { kind: 'paper' })
      if (r.found && isSimpleQuad(r.quad)) {
        setRect(false)
        setQuad(r.quad)
        const g = guessPaper(r.ratio, sizeMode === 'free' || sizeMode === 'custom' ? 'a4' : sizeMode)
        if (g.presetId !== 'custom' && !(initial === false && sizeTouched.current)) {
          setSizeMode(g.presetId)
          setLandscape(g.landscape)
          const label = PRESETS.find((p) => p.id === g.presetId)?.label
          setNote(`Found the paper · ${label} proportions${g.presetId.startsWith('a') ? ' (A sizes share a shape, so check A3 / A4 / A5)' : ''}`)
        } else {
          applyFreeRatio(r.ratio)
          setNote('Found the paper · not a standard size, so pick one or type its width')
        }
      } else {
        setNote(initial ? null : "Couldn't find the paper edges — drag the corners onto the sheet")
      }
    } catch {
      setNote(initial ? null : 'Paper detection is unavailable here — drag the corners by hand')
    } finally {
      setDetecting(false)
    }
  }

  /** Proportional size: keep the long side, take the new proportions. */
  function applyFreeRatio(ratio: number) {
    const long = Math.max(wMm, hMm)
    if (ratio >= 1) {
      setWMm(long)
      setHMm(long / ratio)
    } else {
      setHMm(long)
      setWMm(long * ratio)
    }
  }

  /** After a corner drag: an untouched size follows the new crop's proportions. */
  function afterCornerEdit(q: Pt[]) {
    if (sizeTouched.current || !isSimpleQuad(q)) return
    const r = cropRatio(q, pw, ph, rect)
    const g = guessPaper(r, sizeMode === 'free' || sizeMode === 'custom' ? 'a4' : sizeMode)
    if (!isFullQuad(q, pw, ph) && g.presetId !== 'custom' && !rect) {
      setSizeMode(g.presetId)
      setLandscape(g.landscape)
    } else {
      setSizeMode('free')
      applyFreeRatio(r)
    }
  }

  // ---------- the final size ----------
  const ratio = quad && isSimpleQuad(quad) ? cropRatio(quad, pw, ph, rect) : pw / ph
  const paper = PAPERS.find((p) => p.id === sizeMode)
  const size = useMemo(() => {
    if (paper) return landscape ? { w: paper.h, h: paper.w } : { w: paper.w, h: paper.h }
    if (sizeMode === 'custom') return { w: wMm, h: hMm }
    // Proportional: the width typed (or kept) and the crop's true proportions.
    return { w: wMm, h: wMm / ratio }
  }, [paper, landscape, sizeMode, wMm, hMm, ratio])
  // Stretch: a paper size whose shape is far from the crop's measured shape distorts the picture.
  const stretch = paper ? longShort(size.w / size.h) / longShort(ratio) : 1
  const orientMismatch = paper && quad && !isFullQuad(quad, pw, ph) && (ratio >= 1) !== (size.w >= size.h)

  const setWidth = (mm: number) => {
    sizeTouched.current = true
    if (sizeMode === 'custom') return setWMm(mm)
    setWMm(mm)
    setHMm(mm / ratio)
  }
  const setHeight = (mm: number) => {
    sizeTouched.current = true
    if (sizeMode === 'custom') return setHMm(mm)
    setHMm(mm)
    setWMm(mm * ratio)
  }
  const chooseSize = (id: string) => {
    sizeTouched.current = true
    if (id === 'custom' || id === 'free') {
      setWMm(size.w)
      setHMm(size.h)
    }
    if (PAPERS.some((p) => p.id === id) && quad) setLandscape(ratio > 1)
    setSizeMode(id)
  }

  // ---------- crop tools ----------
  function toggleRect() {
    if (!quad) return
    if (!rect) {
      // Upright box around the current crop.
      const xs = quad.map((p) => p.x)
      const ys = quad.map((p) => p.y)
      const x0 = Math.min(...xs)
      const x1 = Math.max(...xs)
      const y0 = Math.min(...ys)
      const y1 = Math.max(...ys)
      const q = [
        { x: x0, y: y0 },
        { x: x1, y: y0 },
        { x: x1, y: y1 },
        { x: x0, y: y1 },
      ]
      setQuad(q)
      setRect(true)
      if (!sizeTouched.current) {
        setSizeMode('free')
        applyFreeRatio((x1 - x0) / Math.max(1, y1 - y0))
      }
    } else setRect(false)
  }

  function resetCrop() {
    const q = fullQuad(pw, ph)
    setQuad(q)
    setNote(null)
    if (!sizeTouched.current) {
      setSizeMode('free')
      applyFreeRatio(pw / ph)
    }
  }

  // ---------- place ----------
  const cornersCross = !!quad && !isSimpleQuad(quad)
  const canPlace = !!photo && !!quad && !cornersCross && size.w > 0.1 && size.h > 0.1 && !busy && !detecting

  async function place() {
    if (!photo || !quad || !loaded) return
    setBusy(true)
    await new Promise((r) => setTimeout(r, 30))
    try {
      const full = isFullQuad(quad, pw, ph)
      const { pic, editing } = loaded
      let src: string
      let orig: string | undefined
      if (full && pic.svg) src = pic.svg.dataUrl
      else if (full) src = encodeCanvas(flattenCrop(photo, quad, pw / ph), pic.alpha)
      else {
        src = encodeCanvas(flattenCrop(photo, quad, size.w / size.h), pic.alpha)
        // The uncropped photo, so the crop can be changed later.
        orig = encodeCanvas(photo.width * photo.height > 3000 * 3000 ? flattenCrop(photo, fullQuad(pw, ph), pw / ph) : photo, pic.alpha, 0.82)
      }
      if (full && job.kind === 'edit') orig = undefined
      const data = {
        name: editing ? useStore.getState().doc.shapes.find((s) => s.id === editing.id)?.name ?? pic.name : pic.name,
        src,
        orig,
        quad: orig ? quad.map((p) => ({ x: p.x / pw, y: p.y / ph })) : undefined,
        sizeMode,
        landscape,
        opacity,
        wMm: size.w,
        hMm: size.h,
      }
      const st = useStore.getState()
      if (editing) {
        const old = st.doc.shapes.find((s) => s.id === editing.id)
        if (!old) throw new Error('That reference image is gone')
        const next = makeRefImageShape(data, editing.center, editing.rotation)
        st.updateShapes([old.id], (s) => ({ ...next, id: s.id, locked: s.locked, hidden: s.hidden, groupId: s.groupId }))
        st.select([old.id])
      } else {
        const v = st.view
        const at = job.kind === 'new' && job.at ? job.at : { x: (st.viewport.w / 2 - v.panX) / v.zoom, y: (st.viewport.h / 2 - v.panY) / v.zoom }
        const shape = makeRefImageShape(data, at)
        st.addShapes([shape])
        // Bring it into view when it doesn't fit the screen.
        const b = shapesBBox([shape])
        const vw = st.viewport.w / v.zoom
        const vh = st.viewport.h / v.zoom
        const x0 = -v.panX / v.zoom
        const y0 = -v.panY / v.zoom
        if (bboxValid(b) && (b.minX < x0 || b.minY < y0 || b.maxX > x0 + vw || b.maxY > y0 + vh)) setTimeout(() => useStore.getState().zoomToFit(b), 0)
        st.showToast('Reference image placed · lock it with Set As Reference & Lock to trace over it')
      }
      closeRefImage()
    } catch (e) {
      setError((e as Error).message || 'Could not place the image')
      setBusy(false)
    }
  }

  // ---------- render ----------
  const inputVal = (mm: number) => round(mm, units)
  const parse = (v: string) => fromUnits(Math.max(0, Number(v) || 0), units)

  return (
    <div className="modeview trace trace--frame refimg" role="dialog" aria-label="Reference Image">
      <div className="modeview__canvas trace__main">
        {photo && quad && (
          <Stage aspect={pw / ph}>
            {(sz) => (
              <>
                <CanvasView src={photo} />
                <CropOverlay
                  quad={quad}
                  pw={pw}
                  ph={ph}
                  size={sz}
                  rect={rect}
                  onChange={(q) => {
                    setNote(null)
                    setQuad(q)
                  }}
                  onLoupe={setLoupe}
                  onEnd={afterCornerEdit}
                />
              </>
            )}
          </Stage>
        )}
        {loupe && photo && <Loupe src={photo} at={loupe} />}
        {!photo && !error && <div className="trace-busy">Opening the image…</div>}
        {detecting && <div className="trace-busy">Finding the paper…</div>}
        {busy && <div className="trace-busy">Flattening…</div>}
        {error && (
          <div className="refimg__error" role="alert">
            {error}
          </div>
        )}
      </div>

      <aside className="modeview__panel refimg__side">
        <button type="button" className="modeview__close" aria-label="Close Reference Image" onClick={closeRefImage}>
          <Ic.IconClose size={18} />
        </button>
        <div className="modeview__title">
          <Ic.IconImportFile size={18} />
          Reference Image
        </div>
        <p className="modeview__hint">Drag the corners onto the paper (or whatever should be kept). Each corner moves on its own; hold Shift for fine moves. The crop is flattened when it is placed.</p>

        <div className="modeview__label">crop</div>
        <div className="refimg__row">
          <button type="button" className="modeview__pill" onClick={() => photo && void detect(photo, false)} disabled={!photo || detecting || !!loaded?.pic.svg}>
            Find Paper
          </button>
          <button type="button" className="modeview__pill" onClick={resetCrop} disabled={!photo}>
            Whole Image
          </button>
        </div>
        <label className="modeview__keep">
          Rectangle crop
          <input type="checkbox" checked={rect} onChange={toggleRect} disabled={!photo} />
        </label>
        {note && <div className="refimg__note">{note}</div>}
        {cornersCross && <div className="trace-warn">The corners cross over each other. Drag them back into shape.</div>}

        <div className="modeview__label" style={{ marginTop: 8 }}>
          real size
        </div>
        <select className="ss-select trace-select" aria-label="Size" value={paper || sizeMode === 'custom' ? sizeMode : 'free'} onChange={(e) => chooseSize(e.target.value)}>
          <option value="free">Proportional (type one side)</option>
          <optgroup label="Paper">
            {PAPERS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label} · {paperDims(p.w, p.h, units)}
              </option>
            ))}
          </optgroup>
          <option value="custom">Custom width and height</option>
        </select>
        {paper && (
          <div className="ss-seg trace-seg" role="group" aria-label="Orientation">
            <button type="button" className={!landscape ? 'is-active' : ''} onClick={() => ((sizeTouched.current = true), setLandscape(false))}>
              Portrait
            </button>
            <button type="button" className={landscape ? 'is-active' : ''} onClick={() => ((sizeTouched.current = true), setLandscape(true))}>
              Landscape
            </button>
          </div>
        )}
        {!paper && (
          <div className="trace-row">
            <label className="refimg__dim">
              <span>W</span>
              <input className="ss-select" type="number" min={0} step="any" data-pad-unit={units} value={inputVal(size.w)} onChange={(e) => setWidth(parse(e.target.value))} aria-label="Width" />
            </label>
            <label className="refimg__dim">
              <span>H</span>
              <input className="ss-select" type="number" min={0} step="any" data-pad-unit={units} value={inputVal(size.h)} onChange={(e) => setHeight(parse(e.target.value))} aria-label="Height" />
            </label>
            <span className="modeview__label">{units}</span>
          </div>
        )}
        <div className="modeview__hint refimg__size">
          {fmtLen(size.w, units)} × {fmtLen(size.h, units)}
        </div>
        {(orientMismatch || stretch > 1.08) && (
          <div className="trace-warn">
            {orientMismatch ? 'The crop is ' + (ratio >= 1 ? 'landscape' : 'portrait') + ' but the size is not, so the picture will be squashed.' : 'This size is a different shape from the crop, so the picture will be stretched.'}
          </div>
        )}

        <div className="modeview__label" style={{ marginTop: 8 }}>
          opacity · {Math.round(opacity * 100)}%
        </div>
        <input className="refimg__slider" type="range" min={10} max={100} step={5} value={Math.round(opacity * 100)} onChange={(e) => setOpacity(Number(e.target.value) / 100)} aria-label="Opacity" />

        <div className="modeview__spacer" />
        <button type="button" className="modeview__finish" disabled={!canPlace} onClick={() => void place()}>
          {job.kind === 'edit' ? 'Update Image' : 'Place Image'}
        </button>
      </aside>
    </div>
  )
}

type DragState =
  | { kind: 'corner'; index: number; cursor: Pt; start: Pt[] }
  | { kind: 'edge'; index: number; cursor: Pt; start: Pt[] }
  | { kind: 'move'; cursor: Pt; start: Pt[] }

/**
 * The crop over the photo, in photo pixels: four corner handles that each move on their own (or keep an
 * upright rectangle in Rectangle crop), edge handles that move one side, and the inside drags the whole crop.
 */
function CropOverlay({
  quad,
  pw,
  ph,
  size,
  rect,
  onChange,
  onLoupe,
  onEnd,
}: {
  quad: Pt[]
  pw: number
  ph: number
  size: Size
  rect: boolean
  onChange: (q: Pt[]) => void
  onLoupe: (p: Pt | null) => void
  onEnd: (q: Pt[]) => void
}) {
  const svgRef = useRef<SVGSVGElement>(null)
  const drag = useRef<DragState | null>(null)
  const last = useRef(quad)
  last.current = quad
  const k = size.w > 0 ? pw / size.w : 1
  const r = 9 * k
  const er = 6 * k

  const toPhoto = (e: { clientX: number; clientY: number }): Pt => {
    const box = svgRef.current!.getBoundingClientRect()
    return { x: ((e.clientX - box.left) * pw) / box.width, y: ((e.clientY - box.top) * ph) / box.height }
  }
  const clampPt = (p: Pt): Pt => ({ x: clamp(p.x, 0, pw), y: clamp(p.y, 0, ph) })

  const begin = (e: ReactPointerEvent, d: DragState) => {
    e.stopPropagation()
    e.preventDefault()
    drag.current = d
    svgRef.current?.setPointerCapture(e.pointerId)
  }

  const onMove = (e: ReactPointerEvent) => {
    const d = drag.current
    if (!d) return
    const p = toPhoto(e)
    const gain = e.shiftKey ? FINE_GAIN : 1
    const dx = (p.x - d.cursor.x) * gain
    const dy = (p.y - d.cursor.y) * gain
    const s = d.start
    let q: Pt[]
    if (d.kind === 'move') {
      // The whole crop, kept inside the photo.
      const xs = s.map((c) => c.x)
      const ys = s.map((c) => c.y)
      const mx = clamp(dx, -Math.min(...xs), pw - Math.max(...xs))
      const my = clamp(dy, -Math.min(...ys), ph - Math.max(...ys))
      q = s.map((c) => ({ x: c.x + mx, y: c.y + my }))
    } else if (d.kind === 'corner') {
      const c = clampPt({ x: s[d.index].x + dx, y: s[d.index].y + dy })
      if (rect) {
        // Neighbours share an x (left/right side) or a y (top/bottom side) with the dragged corner.
        const i = d.index
        const sameX = i === 0 ? 3 : i === 1 ? 2 : i === 2 ? 1 : 0
        const sameY = i === 0 ? 1 : i === 1 ? 0 : i === 2 ? 3 : 2
        q = s.map((p, j) => (j === i ? c : j === sameX ? { x: c.x, y: p.y } : j === sameY ? { x: p.x, y: c.y } : p))
      } else q = s.map((p, j) => (j === d.index ? c : p))
      onLoupe(c)
    } else {
      // Edge i runs from corner i to corner i+1; both ends move together.
      const a = d.index
      const b = (a + 1) % 4
      const horizontal = a === 0 || a === 2
      const mx = rect ? (horizontal ? 0 : dx) : dx
      const my = rect ? (horizontal ? dy : 0) : dy
      q = s.map((p, j) => (j === a || j === b ? clampPt({ x: p.x + mx, y: p.y + my }) : p))
    }
    onChange(q)
  }

  const finish = () => {
    if (!drag.current) return
    drag.current = null
    onLoupe(null)
    onEnd(last.current)
  }

  const pts = quad.map((p) => `${p.x},${p.y}`).join(' ')
  const shade = `M0 0H${pw}V${ph}H0Z M${quad.map((p) => `${p.x} ${p.y}`).join(' L')} Z`
  return (
    <svg ref={svgRef} className="trace-overlay refimg-overlay" viewBox={`0 0 ${pw} ${ph}`} onPointerMove={onMove} onPointerUp={finish} onPointerCancel={finish}>
      <path d={shade} fillRule="evenodd" className="trace-overlay__shade" />
      <polygon points={pts} className="trace-overlay__quad refimg-overlay__quad" onPointerDown={(e) => begin(e, { kind: 'move', cursor: toPhoto(e), start: quad })} />
      {/* Thirds, to help line the crop up with the paper's edges. */}
      {[1, 2].map((t) => {
        const f = t / 3
        const lerp = (a: Pt, b: Pt) => ({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f })
        const top = lerp(quad[0], quad[1])
        const bot = lerp(quad[3], quad[2])
        const left = lerp(quad[0], quad[3])
        const right = lerp(quad[1], quad[2])
        return (
          <g key={t} className="refimg-overlay__thirds">
            <line x1={top.x} y1={top.y} x2={bot.x} y2={bot.y} />
            <line x1={left.x} y1={left.y} x2={right.x} y2={right.y} />
          </g>
        )
      })}
      {quad.map((p, i) => {
        const n = quad[(i + 1) % 4]
        return (
          <rect
            key={'e' + i}
            x={(p.x + n.x) / 2 - er}
            y={(p.y + n.y) / 2 - er}
            width={er * 2}
            height={er * 2}
            rx={er * 0.4}
            className="trace-handle refimg-overlay__edge"
            onPointerDown={(e) => begin(e, { kind: 'edge', index: i, cursor: toPhoto(e), start: quad })}
          />
        )
      })}
      {quad.map((p, i) => (
        <circle key={i} cx={p.x} cy={p.y} r={r} className="trace-handle" onPointerDown={(e) => begin(e, { kind: 'corner', index: i, cursor: toPhoto(e), start: quad })} />
      ))}
    </svg>
  )
}
