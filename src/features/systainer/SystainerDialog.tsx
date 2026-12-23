// Full-screen "Systainer Insert" dialog: drag Shaper gear from the gear library into a Festool T-Loc
// Systainer, flip and turn it, and add the foam insert (outline + pockets) to the design.
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as RPointerEvent, type ReactNode } from 'react'
import type { ImportPayload, StudioDoc, Units } from '../../model/types'
import { fmtLen } from '../../model/factory'
import { uid } from '../../model/ids'
import { exportSVG } from '../../io/svgExport'
import { offsetContours } from '../../geometry/offset'
import { pointInContours } from '../../geometry/transform'
import { readScoped, SYNCED_SETTINGS, writeScoped } from '../../storage/space'
import { importSVGFile } from '../../io/svgImport'
import { IconCheck, IconChevronDown, IconClose, IconDelete, IconDesignMode, IconDownload, IconDuplicate, IconEye, IconGlide, IconImportFile, IconMouse, IconPlanMode, IconRedo, IconReviewMode, IconShapes, IconSpeed, IconSwapDir, IconSystainer, IconTrackpad, IconUnits, IconUndo, IconZoomPointer } from '../../ui/icons'
import { usePrefs, type SysNav } from '../../state/prefs'
import { NumField } from '../../editor/Panels'
import { inScrubContinuation } from '../../ui/scrub'
import { useScrubRestore } from '../../state/scrubRestore'
import { Field } from '../carve3d/fields'
import { getItem, itemParams, type CategoryId, type ItemDef } from './catalog'
import { defaultLayout, depthRange, fillThickness, insertCuts, liveCuts, liveOverride, SHAPER_FOAM, evaluate, insertShapes, placedDepth, posed, type CutOverride, type Fit, type Layout, type Placed, type PlacedEval } from './layout'
import { baseDepth, insertOutline, SYS_SIZES, sysSpec, type SysSize } from './systainerModel'
import SystainerViewer, { type ViewAngle, type ViewerHandle, type ViewMode } from './SystainerViewer'
import SystainerPlan from './SystainerPlan'
import LineBitField from './LineBitField'
import { CutPropertiesPanel, PlanChangeWarning, PlanSettingsPanel, type CutPatch } from './SystainerPlanPanel'
import SystainerLibrary from './SystainerLibrary'
import { HoverButton } from '../../ui/HoverButton'
import { registerTraced, TRACE_TILE, tracedFromResult, type TracedShape } from './traced'
import { registerSvg, SVG_TILE, svgItemsFromImport, type SvgShape } from './svgItems'
import type { TraceResult } from '../paper/TraceMode'
import { hasModelMesh, isUploaded, MODEL_ACCEPT, readUploadedModel, registerModel, UPLOAD_TILE, type UploadedModel } from './uploaded'
import { getModels, pruneModels, putModel } from '../../storage/modelStore'
import { subscribeDesigns } from '../../storage/designStore'
import { onceSettled, syncSettled } from '../../storage/sync'
import { listToolDesigns } from '../toolDesigns'
import { useDarkFade } from '../../state/theme'
import { artBytes, artFor, cleanLook, MAX_ART_BYTES, LID_FIELDS, LOOK_PARTS, partColor, withArt, withColor, type LidPlace, type LookPart, type SysLook } from './look'
import ColorChooser from './ColorChooser'
import { colorPopOpen } from './colorPresets'
import LidArtEditor, { LidArtThumb } from './LidArtEditor'
import PresetLibrary from './PresetLibrary'
import { BRAND_PRESETS, presetLook, presetOf, type BrandPreset } from './brandPresets'
import '../carve3d/carve3d.css'
import './systainer.css'

/** The studio's own Trace flow, shared: opens on the trace library (see paper/TraceLibrary.tsx). Loaded only when it is opened. */
const TraceHub = lazy(() => import('../paper/TraceLibrary'))

export interface SystainerDialogProps {
  units: Units
  onClose: () => void
  onImport: (p: ImportPayload) => void
  /** The Design settings' Units switch: the pick re-labels this tool and moves the design it lands in. */
  onUnitsChange: (u: Units) => void
  /**
   * The saved design's layout JSON to open (null = a new design). Left out, the dialog keeps its
   * single autosaved layout, as before saved designs.
   */
  saved?: string | null
  /** Called with the layout JSON on every change (instead of the single autosave). */
  onSave?: (raw: string) => void
  /** The Forma logo that opens the app menu, for the top left corner (ui/LogoMenuButton). */
  menuButton?: ReactNode
}

const STORE_KEY = SYNCED_SETTINGS.systainer
const SVG_ACCEPT = '.svg,image/svg+xml'
/** Each left-rail button's rung in Studio's ladder (app.css .ladder): its stagger as the rail hides. */
const rung = (i: number) => ({ '--i': i }) as CSSProperties

/**
 * Studio's three modes, for the insert: Design places the gear, Plan sets how it is cut (cutter,
 * fit, depths), Review checks the cut file and adds it to the design.
 */
type Step = 'design' | 'plan' | 'review'
const STEPS: { id: Step; label: string; icon: ReactNode }[] = [
  { id: 'design', label: 'Design', icon: <IconDesignMode /> },
  { id: 'plan', label: 'Plan', icon: <IconPlanMode /> },
  { id: 'review', label: 'Review', icon: <IconReviewMode /> },
]

/** Studio's settings popover row (editor/Chrome.tsx): icon, label and the control it works. */
function SettingsRow(p: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="settings-pop__row">
      {p.icon}
      <span className="settings-pop__label">{p.label}</span>
      {p.children}
    </div>
  )
}

/** Studio's in / mm segmented control (editor/Chrome.tsx UnitsSeg), wired to this tool's units. */
function UnitsSeg({ units, onChange }: { units: Units; onChange: (u: Units) => void }) {
  return (
    <div className="ss-seg ss-seg--units" role="group" aria-label="Units">
      <button type="button" aria-pressed={units === 'in'} className={units === 'in' ? 'is-active' : ''} onClick={() => onChange('in')}>
        in
      </button>
      <button type="button" aria-pressed={units === 'mm'} className={units === 'mm' ? 'is-active' : ''} onClick={() => onChange('mm')}>
        mm
      </button>
    </div>
  )
}

/** A segmented control for one of the Navigation settings. */
function NavSeg<K extends keyof SysNav>({ k, label, options }: { k: K; label: string; options: [SysNav[K], string, string?][] }) {
  const value = usePrefs((s) => s.sysNav[k])
  return (
    <div className="ss-seg" role="group" aria-label={label}>
      {options.map(([v, text, title]) => (
        <button key={String(v)} type="button" aria-pressed={value === v} title={title} onClick={() => usePrefs.getState().set({ sysNav: { ...usePrefs.getState().sysNav, [k]: v } })}>
          {text}
        </button>
      ))}
    </div>
  )
}

/** Studio's switch (editor/Chrome.tsx Switch) for one of the Navigation settings' flags. */
function NavSwitch({ k, label }: { k: 'invertOrbit' | 'zoomToPointer' | 'smooth'; label: string }) {
  const on = usePrefs((s) => s.sysNav[k])
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      className={'ss-switch' + (on ? ' is-on' : '')}
      onClick={() => usePrefs.getState().set({ sysNav: { ...usePrefs.getState().sysNav, [k]: !on } })}
    />
  )
}

/** The Navigation section's camera shortcuts. */
const VIEW_ANGLE_BUTTONS: { angle: ViewAngle; label: string; title: string }[] = [
  { angle: 'reset', label: 'Reset', title: 'Back to the opening view' },
  { angle: 'front', label: 'Front', title: 'Look at the latch side' },
  { angle: 'side', label: 'Side', title: 'Look from the right' },
  { angle: 'top', label: 'Top', title: 'Look straight down in 3D' },
]

/** Customize's camera shortcuts: the lid top, the front label panel, and the case all round. */
const CUSTOM_VIEWS: { angle: ViewAngle; label: string; title: string }[] = [
  { angle: 'reset', label: '3D', title: 'The case all round' },
  { angle: 'top', label: 'Top', title: 'Look down on the lid top' },
  { angle: 'front', label: 'Front', title: 'Look at the front label panel and the catch' },
]

/** A fresh random spin for each roll of a newly placed tape item (see ItemDef.randomSpin). */
const newSpinSeed = () => Math.floor(Math.random() * 0x7fffffff)

/** Uploaded models a saved design still uses: pruning keeps them. */
function modelsInSavedDesigns(): string[] {
  const ids: string[] = []
  for (const raw of [...listToolDesigns('systainer').map((d) => d.data), readScoped(STORE_KEY)]) {
    try {
      const l = JSON.parse(raw ?? 'null') as { models?: unknown } | null
      if (Array.isArray(l?.models)) for (const m of l.models) if (typeof m?.id === 'string') ids.push(m.id)
    } catch {
      /* not a layout: nothing it keeps */
    }
  }
  return ids
}

function loadSaved(raw: string | null): Layout | null {
  try {
    if (!raw) return null
    const l = JSON.parse(raw) as Layout
    if (!Array.isArray(l.items) || !SYS_SIZES.some((s) => s.size === l.size)) return null
    // Traced outlines first, so the items they back are found below.
    const traced = Array.isArray(l.traced) ? l.traced.filter((t: TracedShape) => t && typeof t.id === 'string' && Array.isArray(t.contours)) : []
    registerTraced(traced)
    // Imported SVG shapes likewise (their contours carry everything their items need).
    const svgShapes = Array.isArray(l.svgShapes)
      ? l.svgShapes.filter((t: SvgShape) => t && typeof t.id === 'string' && Array.isArray(t.contours) && typeof t.cutType === 'string' && (t.depth == null || typeof t.depth === 'number'))
      : []
    registerSvg(svgShapes)
    // "Snug" was the old name for the no-clearance fit. Its semantics are now Standard:
    // the source SVG outline, with no added offset.
    const fit: Fit = l.fit === 'roomy' || l.fit === 'loose' ? l.fit : 'standard'
    const models = Array.isArray(l.models) ? l.models.filter((m: UploadedModel) => m && typeof m.id === 'string' && m.natural > 0) : []
    // Uploaded models' meshes load from IndexedDB after this (see the dialog), so their items stay.
    return { ...defaultLayout(), ...l, fit, traced, svgShapes, models, look: cleanLook(l.look), items: l.items.filter((i) => getItem(i.item) || isUploaded(i.item)) }
  } catch {
    return null
  }
}

/** The layout as saved: only the traced outlines, SVG shapes and models some item still uses (undo keeps the rest in memory). */
function forSaving(l: Layout): Layout {
  const used = new Set(l.items.map((i) => i.item))
  const traced = (l.traced ?? []).filter((t) => used.has(t.id))
  const svgShapes = (l.svgShapes ?? []).filter((t) => used.has(t.id))
  const models = (l.models ?? []).filter((m) => used.has(m.id))
  const cuts = liveCuts(l)
  const { traced: _t, svgShapes: _s, models: _m, cuts: _c, ...rest } = l
  return { ...rest, ...(traced.length && { traced }), ...(svgShapes.length && { svgShapes }), ...(models.length && { models }), ...(cuts && { cuts }) }
}

/** The next free number for a traced item's name ("Traced 3"). */
const nextTracedNumber = (l: Layout) => Math.max(0, ...(l.traced ?? []).map((t) => Number(/(\d+)$/.exec(t.name)?.[1] ?? 0))) + 1

/** Keep a dragged item's centre over the insert. */
const clampX = (x: number) => Math.min(192, Math.max(-192, x))
const clampY = (y: number) => Math.min(142, Math.max(-140, y))

const norm = (deg: number) => ((Math.round(deg * 100) / 100) % 360 + 360) % 360

/** A free spot for a new item: the first place (back-left first) where its footprint clears the walls and the rest. */
function freeSpot(layout: Layout, def: ItemDef): { x: number; y: number } {
  const ev = evaluate(layout)
  const p = posed(def, 0, itemParams(def))
  const w = p.w / 2 + ev.clearance + 2
  const d = p.d / 2 + ev.clearance + 2
  const room = offsetContours([insertOutline()], -3)
  const pts = room.flatMap((c) => c.pts)
  const [x0, x1, y0, y1] = [Math.min(...pts.map((q) => q.x)), Math.max(...pts.map((q) => q.x)), Math.min(...pts.map((q) => q.y)), Math.max(...pts.map((q) => q.y))]
  const boxes = ev.pockets.map((pk) => {
    const q = pk.contours.flatMap((c) => c.pts)
    return { x0: Math.min(...q.map((v) => v.x)), x1: Math.max(...q.map((v) => v.x)), y0: Math.min(...q.map((v) => v.y)), y1: Math.max(...q.map((v) => v.y)) }
  })
  const inside = (x: number, y: number) => pointInContours({ x, y }, room)
  for (let y = y1 - d; y >= y0 + d; y -= 5)
    for (let x = x0 + w; x <= x1 - w; x += 5) {
      if (!(inside(x - w, y - d) && inside(x + w, y - d) && inside(x - w, y + d) && inside(x + w, y + d))) continue
      if (boxes.every((b) => x + w < b.x0 || x - w > b.x1 || y + d < b.y0 || y - d > b.y1)) return { x, y }
    }
  return { x: 0, y: 0 }
}

/** The insert as Studio would export it, for the SVG preview and download. */
function previewSvg(layout: Layout, units: Units): string {
  const ev = evaluate(layout)
  const gid = 'systainer'
  const shapes = insertShapes(ev, layout, units).map((s, i) => ({ ...s, id: `s${i}`, groupId: gid }))
  const doc: StudioDoc = {
    app: 'FormaStudio',
    version: 1,
    id: 'preview',
    name: `Systainer insert ${sysSpec(layout.size).name}`,
    units,
    shapes,
    groups: [{ id: gid, name: `Systainer insert – ${sysSpec(layout.size).name}` }],
    settings: { smartAlignment: true, showPosition: false, originAnchor: false, cutPathDisplay: false },
    createdAt: '',
    updatedAt: '',
  }
  return exportSVG(doc)
}

function SvgPreview({ layout, units }: { layout: Layout; units: Units }) {
  const svg = useMemo(() => previewSvg(layout, units), [layout, units])
  // A data URL: nothing to revoke (a blob URL would die in StrictMode's effect replay).
  const url = useMemo(() => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg), [svg])
  const ev = useMemo(() => evaluate(layout), [layout])
  // From the cut file itself, so Plan's changes show here too.
  const cuts = useMemo(() => insertCuts(ev, layout, units), [ev, layout, units])
  const outline = cuts[0].shape.cut
  const depths = [...new Set(cuts.slice(1).map((c) => +(c.shape.cut.depth ?? 0).toFixed(2)))].sort((a, b) => a - b)
  const changed = cuts.filter((c) => c.override).length
  const L = (mm: number) => fmtLen(mm, units)
  return (
    <div className="sys-svg">
      <div className="sys-svg__paper">
        <img src={url} alt="Insert SVG preview" className="sys-svg__img" draggable={false} />
      </div>
      <div className="sys-svg__legend">
        <span className="sys-key sys-key--outside" /> Outline, {L(outline.depth ?? 0)} deep
        <span className="sys-key sys-key--pocket" /> Pockets{depths.length ? `: ${depths.map(L).join(', ')}` : ''}
        {changed > 0 && <span className="sys-badge-warn"> · {changed} changed in Plan</span>}
        <a className="ss-btn sys-svg__dl" href={url} download={`systainer-insert-${sysSpec(layout.size).name.replace(' ', '')}.svg`}>
          <IconDownload size={18} /> Download SVG
        </a>
      </div>
    </div>
  )
}

/** Customize's mark on the rail: a painter's palette. */
const IconCustomize = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 3a9 9 0 0 0 0 18c1.1 0 1.8-.8 1.8-1.7 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-.9.8-1.7 1.7-1.7H16a5 5 0 0 0 5-5c0-4-4-7.2-9-7.2Z" />
    <circle cx="7.5" cy="11.5" r="1" fill="currentColor" />
    <circle cx="9.5" cy="7.5" r="1" fill="currentColor" />
    <circle cx="14.5" cy="7.5" r="1" fill="currentColor" />
  </svg>
)

export default function SystainerDialog({ units, onUnitsChange, onClose, onImport, saved, onSave, menuButton }: SystainerDialogProps) {
  const [layout, setLayout] = useState<Layout>(() => loadSaved(saved === undefined ? readScoped(STORE_KEY) : saved) ?? defaultLayout())
  /** The selected items, the latest picked last. Shift-click adds to it; only selected gear drags. */
  const [selected, setSelected] = useState<string[]>([])
  const [step, setStep] = useState<Step>('design')
  /** Studio's Design settings (the chevron on the selected Design tab) is open. */
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [view, setView] = useState<ViewMode>('3d')
  const [lidOpen, setLidOpen] = useState(true)
  const [xray, setXray] = useState(false)
  /** The placed gear shown; hidden, only the foam and its cutouts show. */
  const [showItems, setShowItems] = useState(true)
  /** The selection ring (turn it to rotate) shows only while Rotate is toggled on. */
  const [ringOn, setRingOn] = useState(false)
  /** The depth slider shows only while Depth is toggled on. */
  const [depthOn, setDepthOn] = useState(false)
  const [cat, setCat] = useState<CategoryId>('origin')
  /** The gear library (Studio's Make Shape popover, opened from the rail's Add Gear) is open. */
  const [libraryOpen, setLibraryOpen] = useState(false)
  /** Phones: the settings sheet along the bottom shows its header alone until opened. */
  const [sheetOpen, setSheetOpen] = useState(false)
  /** Design's Systainer card (size and foam) shows only while the rail's Systainer tool is on. */
  const [cardOpen, setCardOpen] = useState(false)
  /** Plan: the cuts selected on the sheet, by cut key. */
  const [planSel, setPlanSel] = useState<string[]>([])
  /** Plan: every cut's tool band and path shows, not only the selection's (Studio's Cut Path Display). */
  const [cutAll, setCutAll] = useState(false)
  /** A Plan change to the cut file, waiting on the warning's answer. */
  const [pendingCut, setPendingCut] = useState<Layout | null>(null)
  /** "Change cut" was answered while the dialog has been open: later Plan changes go straight in. */
  const cutWarned = useRef(false)
  /** The shared Trace flow is open over the insert, scanning a drawing to cut. */
  const [tracing, setTracing] = useState(false)
  /**
   * Customize: a view of its own, entered from Design's rail. The brand presets take the left, the
   * Systainer's colours and lid art the right, the shut case the middle; Done (or Esc) leaves it.
   */
  const [customizing, setCustomizing] = useState(false)
  /** The lid as it was before Customize shut it, opened again on the way out. */
  const lidBefore = useRef<boolean | null>(null)
  /** The lid art editor is open on one of the two fields. */
  const [artPlace, setArtPlace] = useState<LidPlace | null>(null)
  /** The art editor's snapping (Studio's Smart Alignment magnet); kept while the dialog is open. */
  const [artSnap, setArtSnap] = useState(true)
  const dark = useDarkFade() > 0.5
  /** Where the Trace tile was dropped: the traced drawing is centred there (null: on the insert). */
  const traceAt = useRef<{ x: number; y: number } | null>(null)
  const openTrace = (at: { x: number; y: number } | null) => {
    traceAt.current = at
    setTracing(true)
  }
  /** Bumped as uploaded models' meshes arrive from storage, so the insert is evaluated again with them. */
  const [modelsVersion, setModelsVersion] = useState(0)
  /** Storage has been read: an uploaded item still without a mesh isn't on this device. */
  const [modelsLoaded, setModelsLoaded] = useState(false)
  /** A file is being dragged over the page: the drop overlay shows. */
  const [fileOver, setFileOver] = useState(false)
  /** Reading an imported file, or why it couldn't be added. */
  const [modelNote, setModelNote] = useState<{ text: string; error?: boolean } | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  /** Where the import tile (3D model, SVG) was dropped (null: a free spot). */
  const importAt = useRef<{ x: number; y: number } | null>(null)
  /** Models added in this session: never pruned from storage while it is open. */
  const addedModels = useRef(new Set<string>())
  /** The 3D model and Import SVG tiles share one picker, offering only their kind of file; the file's extension decides how it is read. */
  const openUpload = (at: { x: number; y: number } | null, kind: 'svg' | 'model') => {
    importAt.current = at
    const input = fileRef.current
    if (!input) return
    input.accept = kind === 'svg' ? SVG_ACCEPT : MODEL_ACCEPT
    input.click()
  }
  const past = useRef<Layout[]>([])
  const future = useRef<Layout[]>([])
  const dragBase = useRef<Layout | null>(null)
  /** Undo/redo depths, for the buttons. */
  const [hist, setHist] = useState({ past: 0, future: 0 })
  const syncHist = () => setHist({ past: past.current.length, future: future.current.length })
  const viewer = useRef<ViewerHandle>(null)
  /** Studio's selection action bar, at the bottom of the view. */
  const barRef = useRef<HTMLDivElement>(null)
  const layoutRef = useRef(layout)
  const onSaveRef = useRef(onSave)
  useLayoutEffect(() => {
    onSaveRef.current = onSave
  })
  useLayoutEffect(() => {
    layoutRef.current = layout
  }, [layout])
  /** Set the layout; the ref follows at once so back-to-back events build on each other. */
  const put = (next: Layout) => {
    layoutRef.current = next
    setLayout(next)
  }

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const ev = useMemo(() => evaluate(layout), [layout, modelsVersion])
  const L = (mm: number) => fmtLen(mm, units)
  /** The cut file as Add to design exports it, Plan's changes applied. */
  const cuts = useMemo(() => insertCuts(ev, layout, units), [ev, layout, units])
  const cutsRef = useRef(cuts)
  cutsRef.current = cuts
  const changedCuts = cuts.filter((c) => c.override).length

  // Uploaded models: their meshes come from IndexedDB once the dialog opens; models nothing uses
  // any more are dropped from storage then (never one added since).
  useEffect(() => {
    let live = true
    const l = layoutRef.current
    const used = new Set(l.items.map((i) => i.item))
    const wanted = (l.models ?? []).filter((m) => used.has(m.id) && !hasModelMesh(m.id))
    const fetchModels = async () => {
      const missing = wanted.filter((m) => !hasModelMesh(m.id))
      const stored = await getModels(missing.map((m) => m.id))
      for (const s of stored) {
        const m = missing.find((w) => w.id === s.id)
        if (m) registerModel(m, s.positions)
      }
      if (live && stored.length) setModelsVersion((v) => v + 1)
    }
    let off = () => {}
    void fetchModels()
      .catch(() => {
        /* uploaded models only last the session */
      })
      .then(() => {
        if (!live) return
        setModelsLoaded(true)
        // On a new device the design can be here before its models: take them as they land.
        if (wanted.some((m) => !hasModelMesh(m.id)) && !syncSettled()) off = subscribeDesigns(() => void fetchModels().catch(() => {}))
      })
    const cancel = onceSettled(
      () => void pruneModels('model:', new Set([...used, ...addedModels.current, ...modelsInSavedDesigns()]), true).catch(() => {}),
    )
    return () => {
      live = false
      off()
      cancel()
    }
  }, [])

  useEffect(() => {
    // Storage full or blocked: the layout just isn't remembered.
    const next = JSON.stringify(forSaving(layout))
    if (onSaveRef.current) onSaveRef.current(next)
    else if (readScoped(STORE_KEY) !== next) writeScoped(STORE_KEY, next)
  }, [layout])

  useScrubRestore(() => {
    const was = layoutRef.current
    const undos = [...past.current]
    const redos = [...future.current]
    return () => {
      past.current = [...undos]
      future.current = [...redos]
      put(was)
      syncHist()
    }
  })
  /** Apply a change as one undo step. */
  const commit = useCallback((next: Layout) => {
    // Later changes of one drag on a field's units belong to the step its first change made.
    if (!inScrubContinuation()) past.current.push(layoutRef.current)
    if (past.current.length > 200) past.current.shift()
    future.current = []
    put(next)
    syncHist()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  /** A change during a drag: one undo step when it ends. */
  const live = useCallback((next: Layout, done: boolean) => {
    dragBase.current ??= layoutRef.current
    put(next)
    if (done) {
      past.current.push(dragBase.current)
      future.current = []
      dragBase.current = null
      syncHist()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const undo = useCallback(() => {
    const prev = past.current.pop()
    if (!prev) return
    future.current.push(layoutRef.current)
    put(prev)
    syncHist()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const redo = useCallback(() => {
    const next = future.current.pop()
    if (!next) return
    past.current.push(layoutRef.current)
    put(next)
    syncHist()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** Patch several items as one change. */
  const patchItems = useCallback(
    (patches: Record<string, Partial<Placed>>, mode: 'commit' | 'live' | 'end' = 'commit') => {
      const cur = layoutRef.current
      const next = { ...cur, items: cur.items.map((i) => (patches[i.uid] ? { ...i, ...patches[i.uid] } : i)) }
      if (mode === 'commit') commit(next)
      else live(next, mode === 'end')
    },
    [commit, live],
  )
  const patchItem = useCallback(
    (id: string, patch: Partial<Placed>, mode: 'commit' | 'live' | 'end' = 'commit') => patchItems({ [id]: patch }, mode),
    [patchItems],
  )
  /**
   * Move the items `ids` together so `lead` lands at x, y (clamped). The whole group stops at the
   * walls, so the items keep their places relative to each other.
   */
  const moveItems = useCallback(
    (ids: readonly string[], lead: string, x: number, y: number, mode: 'commit' | 'live' | 'end' = 'commit') => {
      const cur = layoutRef.current
      const it = cur.items.find((i) => i.uid === lead)
      const group = cur.items.filter((i) => i.uid === lead || ids.includes(i.uid))
      if (!it) return
      // The shift every item allows: from the lowest wall to the highest, per axis.
      const span = (vs: number[], clamp: (v: number) => number) => [Math.max(...vs.map((v) => clamp(-Infinity) - v)), Math.min(...vs.map((v) => clamp(Infinity) - v))]
      const [x0, x1] = span(group.map((g) => g.x), clampX)
      const [y0, y1] = span(group.map((g) => g.y), clampY)
      const dx = Math.min(Math.max(x1, 0), Math.max(Math.min(x0, 0), x - it.x))
      const dy = Math.min(Math.max(y1, 0), Math.max(Math.min(y0, 0), y - it.y))
      const r = (v: number) => Math.round(v * 1e4) / 1e4
      patchItems(Object.fromEntries(group.map((g) => [g.uid, { x: r(g.x + dx), y: r(g.y + dy) }])), mode)
    },
    [patchItems],
  )
  const setLayoutField = (patch: Partial<Layout>) => commit({ ...layoutRef.current, ...patch })

  const makePlaced = (def: ItemDef, pos: { x: number; y: number }, id = uid('it'), spinSeed = def.randomSpin ? newSpinSeed() : undefined): Placed => ({
    uid: id,
    item: def.id,
    x: pos.x,
    y: pos.y,
    rot: 0,
    pose: 0,
    depth: null,
    ...(def.params && { params: itemParams(def) }),
    ...(spinSeed !== undefined && { spinSeed }),
  })
  const addItem = useCallback(
    (def: ItemDef, at?: { x: number; y: number }, from?: Placed) => {
      const cur = layoutRef.current
      const item = from ?? makePlaced(def, at ?? freeSpot(cur, def))
      commit({ ...cur, items: [...cur.items, item] })
      setSelected([item.uid])
    },
    [commit],
  )
  /**
   * Trace confirmed: each separate outline in the drawing becomes a traced item, laid out as it
   * was drawn and centred where the Trace tile was dropped (or on the insert), in one undo step.
   * A message keeps Trace open instead.
   */
  const addTraced = (r: TraceResult): string | void => {
    const cur = layoutRef.current
    const made = tracedFromResult(r, nextTracedNumber(cur), () => uid('tr'))
    if (!made.length)
      return r.mode === 'centerline'
        ? 'No closed outline to cut: join up the drawn line, or switch the display to Shape shifted.'
        : 'Nothing in this trace makes a closed outline to cut.'
    registerTraced(made.map((m) => m.shape))
    const o = traceAt.current ?? { x: 0, y: 0 }
    const items = made.map((m) => makePlaced(getItem(m.shape.id)!, { x: clampX(o.x + m.at.x), y: clampY(o.y + m.at.y) }))
    commit({ ...cur, traced: [...(cur.traced ?? []), ...made.map((m) => m.shape)], items: [...cur.items, ...items] })
    // Everything traced is picked together, so it moves (and sinks) as one until clicked apart.
    setSelected(items.map((i) => i.uid))
  }
  /** A model file chosen or dropped: it becomes an item at `at` (or a free spot), in one undo step. */
  const addModelFile = async (file: File, at: { x: number; y: number } | null) => {
    setModelNote({ text: `Loading ${file.name}…` })
    try {
      const { model, positions } = await readUploadedModel(file, () => uid('md'))
      registerModel(model, positions)
      addedModels.current.add(model.id)
      let stored = true
      try {
        await putModel({ id: model.id, name: model.name, positions })
      } catch {
        stored = false
      }
      const def = getItem(model.id)!
      const cur = layoutRef.current
      const item = makePlaced(def, at ? { x: clampX(at.x), y: clampY(at.y) } : freeSpot(cur, def))
      commit({ ...cur, models: [...(cur.models ?? []), model], items: [...cur.items, item] })
      setSelected([item.uid])
      setModelNote(stored ? null : { text: 'Added, but this browser couldn’t store the model: it will be gone after a reload.', error: true })
    } catch (err) {
      setModelNote({ text: err instanceof Error && err.message ? err.message : 'Couldn’t read that model. Use STL, OBJ, GLB or GLTF.', error: true })
    }
  }
  /**
   * An SVG file chosen or dropped: every cut shape in it becomes an item, as drawn and centred on
   * `at` (or the insert), in one undo step. The note says what could not come in as pockets.
   */
  const addSvgFile = async (file: File, at: { x: number; y: number } | null) => {
    setModelNote({ text: `Reading ${file.name}…` })
    try {
      const { made, note } = svgItemsFromImport(await importSVGFile(file), () => uid('sv'))
      if (!made.length) {
        setModelNote({ text: note ?? 'No shapes were found in this file.', error: true })
        return
      }
      registerSvg(made.map((m) => m.shape))
      const cur = layoutRef.current
      const o = at ?? { x: 0, y: 0 }
      const items = made.map((m) => makePlaced(getItem(m.shape.id)!, { x: clampX(o.x + m.at.x), y: clampY(o.y + m.at.y) }))
      commit({ ...cur, svgShapes: [...(cur.svgShapes ?? []), ...made.map((m) => m.shape)], items: [...cur.items, ...items] })
      // Every shape from the file is picked together, as it was drawn.
      setSelected(items.map((i) => i.uid))
      setModelNote(note ? { text: note } : null)
    } catch (err) {
      setModelNote({ text: 'Import failed: ' + (err instanceof Error && err.message ? err.message : 'couldn’t read that SVG.'), error: true })
    }
  }
  // A file dragged anywhere over the page: the whole page tones down under "Drop a 3D model or an
  // SVG", and the drop is taken wherever it lands — where it was dropped over the Systainer, else
  // in a free spot. Trace handles its own drops (photos) while it is open.
  const addModelFileRef = useRef(addModelFile)
  addModelFileRef.current = addModelFile
  const addSvgFileRef = useRef(addSvgFile)
  addSvgFileRef.current = addSvgFile
  useEffect(() => {
    // The lid art editor takes its own drops (SVG art for the lid, not gear).
    if (tracing || artPlace) return
    const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files')
    // dragenter / dragleave fire for every element crossed: count them to know when it left the page.
    let depth = 0
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return
      depth++
      setFileOver(true)
    }
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return
      // Without this the browser would open the file itself.
      e.preventDefault()
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
      setFileOver(true)
    }
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return
      depth = Math.max(0, depth - 1)
      if (depth === 0 || !e.relatedTarget) setFileOver(false)
    }
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      depth = 0
      setFileOver(false)
      const f = e.dataTransfer?.files[0]
      if (!f) return
      const at = viewer.current?.pick(e.clientX, e.clientY) ?? null
      if (/\.svg$/i.test(f.name)) void addSvgFileRef.current(f, at)
      else void addModelFileRef.current(f, at)
    }
    window.addEventListener('dragenter', enter)
    window.addEventListener('dragover', over)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragenter', enter)
      window.removeEventListener('dragover', over)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
      setFileOver(false)
    }
  }, [tracing, artPlace])

  const removeItems = useCallback(
    (ids: readonly string[]) => {
      const cur = layoutRef.current
      commit({ ...cur, items: cur.items.filter((i) => !ids.includes(i.uid)) })
      setSelected((s) => s.filter((u) => !ids.includes(u)))
    },
    [commit],
  )
  /** Copies of the items, selected in their place: several keep one shared offset, so they stay laid out as they were. */
  const duplicate = useCallback(
    (ids: readonly string[]) => {
      const cur = layoutRef.current
      const srcs = cur.items.filter((i) => ids.includes(i.uid) && getItem(i.item))
      if (!srcs.length) return
      const sizes = srcs.map((src) => {
        const def = getItem(src.item)!
        return posed(def, src.pose, itemParams(def, src.params))
      })
      const ox = Math.min(40, Math.max(...sizes.map((p) => p.w * 0.5 + 8)))
      const oy = Math.min(40, Math.max(...sizes.map((p) => p.d * 0.5 + 8)))
      const copies = srcs.map((src) => ({
        ...src,
        uid: uid('it'),
        x: src.x + ox,
        y: src.y - oy,
        ...(getItem(src.item)!.randomSpin && { spinSeed: newSpinSeed() }),
      }))
      commit({ ...cur, items: [...cur.items, ...copies] })
      setSelected(copies.map((c) => c.uid))
    },
    [commit],
  )
  /** The bit that cuts these items' on-line cuts: its diameter (the kerf) and, when picked from the library, its id. */
  const setLineBit = useCallback(
    (ids: readonly string[], dia: number, bitId: string | undefined) => {
      const patches: Record<string, Partial<Placed>> = {}
      for (const it of layoutRef.current.items) {
        const def = ids.includes(it.uid) && getItem(it.item)
        if (def && def.onLine) patches[it.uid] = { params: { ...itemParams(def, it.params), bit: dia }, lineBit: bitId }
      }
      if (Object.keys(patches).length) patchItems(patches)
    },
    [patchItems],
  )
  /** Each item to its next orientation (or pose `to`); items with only one are left. */
  const flip = useCallback(
    (ids: readonly string[], to?: number) => {
      const patches: Record<string, Partial<Placed>> = {}
      for (const it of layoutRef.current.items) {
        const def = ids.includes(it.uid) && getItem(it.item)
        if (def && def.poses.length > 1) patches[it.uid] = { pose: to ?? (it.pose + 1) % def.poses.length, depth: null }
      }
      if (Object.keys(patches).length) patchItems(patches)
    },
    [patchItems],
  )
  /** Turn each item about its own centre. */
  const rotateBy = useCallback(
    (ids: readonly string[], deg: number) => {
      const patches = Object.fromEntries(layoutRef.current.items.filter((i) => ids.includes(i.uid)).map((i) => [i.uid, { rot: norm(i.rot + deg) }]))
      if (Object.keys(patches).length) patchItems(patches)
    },
    [patchItems],
  )
  /** New sizes for an item. Notches and cutouts keep a custom depth; an object keeps it unless its height changed. */
  const setParams = useCallback(
    (id: string, params: Record<string, number>, mode: 'commit' | 'live' | 'end' = 'commit', at?: { x: number; y: number }) => {
      const it = layoutRef.current.items.find((i) => i.uid === id)
      const def = it && getItem(it.item)
      if (!it || !def) return
      const keep = def.notch || def.cutout || Math.abs(posed(def, it.pose, itemParams(def, it.params)).height - posed(def, it.pose, itemParams(def, params)).height) < 1e-6
      // A handle resize moves the centre too (in the same step), so the opposite corner holds.
      patchItem(id, { params, ...(!keep && { depth: null }), ...at }, mode)
    },
    [patchItem],
  )
  /** The toolbar's depth slider while a pointer holds it (one undo step per drag). */
  const depthSlide = useRef<{ uids: string[]; changed: boolean } | null>(null)
  const endDepthSlide = useCallback(() => {
    const s = depthSlide.current
    depthSlide.current = null
    if (!s?.changed) return
    const items = layoutRef.current.items.filter((i) => s.uids.includes(i.uid))
    if (items.length) patchItems(Object.fromEntries(items.map((i) => [i.uid, { depth: i.depth }])), 'end')
  }, [patchItems])

  /**
   * Plan's change to the selected cuts. One that makes the cut file differ from the layout asks
   * first (once while the dialog is open): Design's views won't show it.
   */
  const patchCuts = (keys: string[], patch: CutPatch) => {
    const cur = layoutRef.current
    const next: Record<string, CutOverride> = { ...(cur.cuts ?? {}) }
    let diverges = false
    for (const c of cutsRef.current) {
      if (!keys.includes(c.key)) continue
      const o: CutOverride = { ...next[c.key] }
      if (patch.type !== undefined) o.type = patch.type
      if (patch.depth !== undefined) o.depth = Math.round((typeof patch.depth === 'function' ? patch.depth(c.shape.cut.depth ?? 0) : patch.depth) * 100) / 100
      if (patch.offset !== undefined) o.offset = patch.offset
      const changed = liveOverride(o, c.base)
      if (changed) next[c.key] = changed
      else delete next[c.key]
      if (changed && JSON.stringify(changed) !== JSON.stringify(c.override ?? null)) diverges = true
    }
    const l = { ...cur, cuts: Object.keys(next).length ? next : undefined }
    if (diverges && !cutWarned.current) setPendingCut(l)
    else commit(l)
  }
  /** Put cuts back as the layout gives them. */
  const resetCuts = (keys: string[]) => {
    const cur = layoutRef.current
    const next = Object.fromEntries(Object.entries(cur.cuts ?? {}).filter(([k]) => !keys.includes(k)))
    commit({ ...cur, cuts: Object.keys(next).length ? next : undefined })
  }

  /** Into Customize: nothing selected, the 3D view with the lid shut so both label fields show. */
  const enterCustomize = () => {
    setLibraryOpen(false)
    setSettingsOpen(false)
    setSelected([])
    setRingOn(false)
    setView('3d')
    lidBefore.current = lidOpen
    setLidOpen(false)
    setCustomizing(true)
    viewer.current?.look('reset')
  }
  /** Out of Customize, the lid as it was. */
  const leaveCustomize = () => {
    setCustomizing(false)
    if (lidBefore.current != null) setLidOpen(lidBefore.current)
    lidBefore.current = null
  }
  /** Dress the case as a brand's (null: Forma's own look again): one undo step. */
  const pickPreset = async (p: BrandPreset | null) => {
    if (!p) {
      if (layoutRef.current.look) commit({ ...layoutRef.current, look: undefined })
      return
    }
    const look = await presetLook(p)
    if (p.logo && !look.art?.top?.length) setModelNote({ text: `Couldn’t load the ${p.brand} logo: the case has its colours without it.`, error: true })
    commit({ ...layoutRef.current, look })
  }
  /** The preset the design wears (null: Forma's own look; undefined: colours of its own). */
  const curPreset = layout.look ? presetOf(layout.look)?.id : null

  /** Switch step. Review shows the cut file, so nothing stays selected; only Design turns the gear. */
  const goStep = useCallback((s: Step) => {
    setStep(s)
    setSheetOpen(false)
    if (s !== 'design') setSettingsOpen(false)
    if (s === 'review') {
      setSelected([])
      setPlanSel([])
    }
    if (s !== 'design') {
      setRingOn(false)
      setCustomizing(false)
    }
  }, [])

  /** Review's Add to design: the insert, as the SVG preview shows it, goes to the studio as one group. */
  const addToDesign = () => {
    const cur = layoutRef.current
    onImport({ group: { name: `Systainer insert – ${sysSpec(cur.size).name}` }, shapes: insertShapes(evaluate(cur), cur, units) })
    onClose()
  }

  // Keyboard: captured ahead of the editor so Escape clears the selection before closing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Trace has the keyboard while it is open, and so have the lid art editor and an open palette.
      if (tracing || artPlace || colorPopOpen()) return
      // The Plan warning holds the keyboard while it asks: Escape cancels it.
      if (pendingCut) {
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          setPendingCut(null)
        }
        return
      }
      // The gear library holds Escape, even from its search box: it closes the library.
      if (libraryOpen && e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        setLibraryOpen(false)
        return
      }
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      const mod = e.metaKey || e.ctrlKey
      const k = e.key.toLowerCase()
      // The settings popover holds Escape (as in Studio): it closes the popover, not the dialog.
      if (settingsOpen && k === 'escape') {
        e.preventDefault()
        e.stopPropagation()
        setSettingsOpen(false)
        return
      }
      // Items gone since they were picked (undone, say) no longer count.
      const sel = selected.filter((u) => layoutRef.current.items.some((i) => i.uid === u))
      const has = sel.length > 0
      const design = step === 'design'
      let handled = true
      if (mod && k === 'z') {
        if (e.shiftKey) redo()
        else undo()
      } else if (mod && k === 'y') redo()
      else if (mod && k === 'd' && has && design) duplicate(sel)
      else if (mod && k === 'a' && step === 'plan') setPlanSel(cutsRef.current.map((c) => c.key))
      else if (mod) handled = false
      else if (k === 'escape' && step === 'plan' && planSel.length) setPlanSel([])
      else if (k === 'escape' && customizing) leaveCustomize()
      else if (k === 'escape') {
        if (has) setSelected([])
        else if (cardOpen && design) setCardOpen(false)
        else onClose()
      } else if (k === '1' || k === '2' || k === '3') goStep(k === '1' ? 'design' : k === '2' ? 'plan' : 'review')
      // Placing the gear is Design's; Plan only sets depths.
      else if (!design) handled = false
      else if ((k === 'delete' || k === 'backspace') && has) removeItems(sel)
      else if (k === 'r' && has) rotateBy(sel, e.shiftKey ? 90 : -90)
      else if (k === 'f' && has) flip(sel)
      else if (k.startsWith('arrow') && has) {
        const lead = sel[sel.length - 1]
        const it = layoutRef.current.items.find((i) => i.uid === lead)
        const s = e.shiftKey ? 10 : 1
        if (it) moveItems(sel, lead, it.x + (k === 'arrowleft' ? -s : k === 'arrowright' ? s : 0), it.y + (k === 'arrowdown' ? -s : k === 'arrowup' ? s : 0))
      } else handled = false
      if (handled) {
        e.preventDefault()
        e.stopPropagation()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [selected, undo, redo, duplicate, removeItems, rotateBy, flip, moveItems, onClose, tracing, step, goStep, pendingCut, planSel.length, settingsOpen, libraryOpen, artPlace, customizing, cardOpen])

  // Escape that Trace leaves unhandled (it backs out of its own sub-modes and intro first) closes
  // it, as the studio's Escape closes Trace there. Bubble phase, so Trace's own handling runs first.
  useEffect(() => {
    if (!tracing) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      if ((e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable]')) return
      e.preventDefault()
      setTracing(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [tracing])

  // The settings popover closes on an outside pointer-down (as in Studio's SettingsPopover); the
  // mode tabs are exempt, so the Design tab's click can toggle it.
  useEffect(() => {
    if (!settingsOpen) return
    const down = (e: PointerEvent) => {
      if ((e.target as HTMLElement).closest('.settings-pop, .mode-switcher')) return
      setSettingsOpen(false)
    }
    window.addEventListener('pointerdown', down, true)
    return () => window.removeEventListener('pointerdown', down, true)
  }, [settingsOpen])

  // The gear library closes on a pointer-down outside it, as Studio's Make Shape popover does. The
  // rail is exempt, so Add Gear's own click can toggle it.
  useEffect(() => {
    if (!libraryOpen) return
    const down = (e: PointerEvent) => {
      if ((e.target as HTMLElement).closest('.sys-library, .sys-rail')) return
      setLibraryOpen(false)
    }
    window.addEventListener('pointerdown', down, true)
    return () => window.removeEventListener('pointerdown', down, true)
  }, [libraryOpen])
  // The library and its rail are Design's.
  useEffect(() => {
    if (step !== 'design') setLibraryOpen(false)
  }, [step])

  // Dragging a tile from the gear library into the view (a plain click adds it in a free spot).
  const [dragging, setDragging] = useState<{ def: ItemDef; x: number; y: number } | null>(null)
  /** The tile being dragged, placed provisionally under the pointer so its cutout shows in the foam live. */
  const [preview, setPreview] = useState<Placed | null>(null)
  const previewRef = useRef<Placed | null>(null)
  const showPreview = (p: Placed | null) => {
    const a = previewRef.current
    if (a === p || (a && p && a.x === p.x && a.y === p.y)) return
    previewRef.current = p
    setPreview(p)
  }
  // While a tile is dragged over the view the viewer shows the layout with it already placed.
  const viewLayout = useMemo(() => (preview ? { ...layout, items: [...layout.items, preview] } : layout), [layout, preview])
  // Only the dragged item is evaluated per move; the rest of the layout's evaluation is reused.
  const viewEv = useMemo(() => {
    if (!preview) return ev
    const pe = evaluate({ ...layout, items: [preview] })
    return { ...ev, items: [...ev.items, ...pe.items], pockets: [...ev.pockets, ...pe.pockets] }
  }, [layout, preview, ev])
  /** Build an item's model and pocket shapes ahead of its first drag (a big one takes seconds). */
  const warmed = useRef(new Set<string>())
  const warm = (def: ItemDef) => {
    if (warmed.current.has(def.id)) return
    warmed.current.add(def.id)
    setTimeout(() => evaluate({ ...layoutRef.current, items: [makePlaced(def, { x: 0, y: 0 })] }), 0)
  }
  const onTileDown = (e: RPointerEvent, def: ItemDef) => {
    if (e.button !== 0) return
    // The Trace, 3D model and SVG tiles drag like the others, but open Trace or a file picker where
    // they land instead of placing a model there.
    const trace = def === TRACE_TILE
    const upload = def === UPLOAD_TILE || def === SVG_TILE
    const kind = def === SVG_TILE ? 'svg' : 'model'
    const sx = e.clientX
    const sy = e.clientY
    let started = false
    if (!trace && !upload) warm(def)
    const trial = makePlaced(def, { x: 0, y: 0 })
    const move = (m: PointerEvent) => {
      // Touch: a swipe up or down scrolls the library; only a pull sideways, out of it, drags.
      const along = Math.abs(m.clientY - sy)
      const across = Math.abs(m.clientX - sx)
      if (!started && (m.pointerType === 'mouse' ? Math.hypot(along, across) > 5 : across > 10 && across > along)) started = true
      if (!started) return
      m.preventDefault()
      setDragging({ def, x: m.clientX, y: m.clientY })
      const at = viewer.current?.pick(m.clientX, m.clientY)
      // The provisional item stands in for the ghost, so the foam is cut as it travels.
      viewer.current?.ghost(null)
      if (!trace && !upload) showPreview(at ? { ...trial, x: at.x, y: at.y } : null)
    }
    const up = (u: PointerEvent) => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      viewer.current?.ghost(null)
      setDragging(null)
      showPreview(null)
      if (u.type === 'pointercancel') return
      // As Studio's Make Shape: the library closes once something is added (a drop off the insert keeps it open).
      if (!started) return addFromLibrary(def)
      const at = viewer.current?.pick(u.clientX, u.clientY)
      if (!at) return
      setLibraryOpen(false)
      if (trace) openTrace(at)
      else if (upload) openUpload(at, kind)
      else addItem(def, at, { ...trial, x: at.x, y: at.y })
    }
    window.addEventListener('pointermove', move, { passive: false })
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  /** A library tile clicked (or Enter on it): added in a free spot, or what it opens opened. */
  const addFromLibrary = (def: ItemDef) => {
    setLibraryOpen(false)
    if (def === TRACE_TILE) openTrace(null)
    else if (def === SVG_TILE) openUpload(null, 'svg')
    else if (def === UPLOAD_TILE) openUpload(null, 'model')
    else addItem(def)
  }

  // The selection, less any item gone since it was picked (undone, say), in the order picked.
  const selItems = selected.flatMap((u) => layout.items.filter((i) => i.uid === u))
  const selIds = selItems.map((i) => i.uid)
  const anySel = selItems.length > 0
  /**
   * The depth slider for the whole selection: it shifts every item's sink by the same amount, so
   * their depths keep their distances from each other. Its value is their mean sink, and its ends
   * are as far as the item nearest each limit lets the group go. One item alone: its own sink and range.
   */
  const groupDepth = (evs: PlacedEval[]) => {
    if (!evs.length) return null
    const value = evs.reduce((a, e) => a + e.sink, 0) / evs.length
    const lo = Math.max(...evs.map((e) => depthRange(e, ev).min - e.sink))
    const hi = Math.min(...evs.map((e) => depthRange(e, ev).max - e.sink))
    const mixed = evs.some((e) => Math.abs(e.sink - evs[0].sink) > 0.005)
    return { value, min: value + Math.min(0, lo), max: value + Math.max(0, hi), mixed, evs }
  }
  const selDepth = groupDepth(selIds.flatMap((u) => ev.items.filter((e) => e.uid === u)))
  /** Slide the selection's depth so its mean sink is `to`. */
  const slideDepth = (to: number) => {
    if (!selDepth) return
    const d = to - selDepth.value
    // Stored depths are measured from the foam surface.
    const patches = Object.fromEntries(selDepth.evs.map((e) => [e.uid, { depth: Math.round(placedDepth(e, ev, e.sink + d) * 100) / 100 }]))
    const s = depthSlide.current
    if (s && s.uids.join() === selIds.join()) {
      s.changed = true
      patchItems(patches, 'live')
    } else patchItems(patches)
  }
  // The item card keeps the last selection while it slides back out after deselecting.
  const lastShown = useRef<string[]>([])
  if (anySel) lastShown.current = selIds
  const shownItems = anySel ? selItems : lastShown.current.flatMap((u) => layout.items.filter((i) => i.uid === u))
  const shownMulti = shownItems.length > 1
  const shown = shownItems.length === 1 ? shownItems[0] : undefined
  const shownDef = shown && getItem(shown.item)
  const shownEv = shown && ev.items.find((e) => e.uid === shown.uid)
  const shownRange = shownEv ? depthRange(shownEv, ev) : null
  const shownDepth = shownMulti ? groupDepth(shownItems.flatMap((i) => ev.items.filter((e) => e.uid === i.uid))) : null
  // The selection bar shows the same items as the card, so it too keeps the last selection's
  // tools while it ladders out after deselecting.
  const barVisible = anySel && step === 'design'
  /** Design with nothing picked: the dock belongs to the rail's Systainer tool. */
  const cardTool = step === 'design' && !customizing && !anySel
  const cardShown = cardTool && cardOpen
  /** Flip, to the pose after the one shown: one item with more than one orientation. */
  const barFlip = shown && shownDef && shownDef.poses.length > 1 ? shownDef.poses[(shown.pose + 1) % shownDef.poses.length] ?? shownDef.poses[0] : undefined
  /** The depth slider for everything shown: its value, clamped to what it can reach, and its reading. */
  const barDepth = groupDepth(shownItems.flatMap((i) => ev.items.filter((e) => e.uid === i.uid)))
  const barDepthValue = barDepth ? Math.min(barDepth.max, Math.max(barDepth.min, barDepth.value)) : 0
  const barDepthText = barDepth ? (barDepth.mixed ? 'Mixed' : L(barDepth.evs[0].sink)) : ''
  // The bar wraps on a narrow view. Its height tells the settings card and the model note how far
  // to stand above it (systainer.css reads --sys-bar-h).
  useLayoutEffect(() => {
    const bar = barRef.current
    const view = bar?.parentElement
    if (!bar || !view) return
    const fit = () => view.style.setProperty('--sys-bar-h', `${bar.offsetHeight}px`)
    const ro = new ResizeObserver(fit)
    ro.observe(bar)
    fit()
    return () => ro.disconnect()
  }, [step])
  const problems = ev.items.filter((e) => e.problems.length).length
  const missingModels = modelsLoaded ? layout.items.filter((i) => isUploaded(i.item) && !hasModelMesh(i.item)).length : 0
  const spec = sysSpec(layout.size)
  // Review's summary: the pockets the cut file holds, and what still needs fixing before cutting.
  const pocketCount = cuts.filter((c, i) => i > 0 && !c.line).length
  const lineCount = cuts.filter((c) => c.line).length
  const pocketDepths = [...new Set(cuts.slice(1).filter((c) => !c.line).map((c) => +(c.shape.cut.depth ?? 0).toFixed(2)))].sort((a, b) => a - b)
  // Plan: the selection, less any cut that has gone with its item.
  const planKeys = planSel.filter((k) => cuts.some((c) => c.key === k))
  const planPanel = {
    cuts,
    selected: planKeys,
    ev,
    fit: layout.fit,
    units,
    onSelect: setPlanSel,
    onPatch: patchCuts,
    onReset: resetCuts,
    onLayout: (patch: { bitId?: string; fit?: Fit }) => setLayoutField(patch),
    onLineBit: (itemUids: string[], dia: number, bitId: string | undefined) => setLineBit(itemUids, dia, bitId),
  }
  const reviewIssues = problems + missingModels + (ev.lidRoom < 0 ? 1 : 0)

  return (
    <>
    <div className={'ss-dialog c3d-dialog sys-dialog' + (menuButton ? ' has-launcher' : '')} role="dialog" aria-label="Systainer Insert">
      {/* The Forma logo, where Studio has it; Plan's light sheet inverts it as Studio's Plan does. */}
      {menuButton && (
        <div className={step === 'plan' ? 'theme--plan sys-launcher-theme' : 'sys-launcher-theme'}>
          <div className="app-launcher sys-launcher">{menuButton}</div>
        </div>
      )}
      <div className="ss-dialog__body">
        <div className="ss-dialog__main sys-main">
          {/* The viewport: the 3D/2D stage (or the SVG preview), its overlay, and Studio's left rail
              with the gear library it opens. */}
          <div className={'sys-view' + (step === 'plan' ? ' theme--plan is-plan' : '') + (barVisible ? ' has-bar' : '') + (step === 'design' ? ' is-design' : '') + (customizing && step === 'design' ? ' is-customizing' : '')}>
          <input
            ref={fileRef}
            type="file"
            accept={MODEL_ACCEPT + ',' + SVG_ACCEPT}
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (!f) return
              if (/\.svg$/i.test(f.name)) void addSvgFile(f, importAt.current)
              else void addModelFile(f, importAt.current)
            }}
          />
          {modelNote && (
            <div className={'sys-model-note' + (modelNote.error ? ' is-error' : '')} role="status">
              {modelNote.text}
              {modelNote.error && (
                <button type="button" className="sys-model-note__close" aria-label="Dismiss" onClick={() => setModelNote(null)}>
                  <IconClose size={12} />
                </button>
              )}
            </div>
          )}
          <div className={'sys-stage' + (step !== 'design' ? ' is-hidden' : '')}>
            <SystainerViewer
              ref={viewer}
              layout={viewLayout}
              ev={viewEv}
              selected={selIds}
              view={view}
              lidOpen={lidOpen}
              xray={xray}
              showItems={showItems}
              ringOn={ringOn && step === 'design'}
              locked={step !== 'design'}
              onSelect={customizing ? () => {} : setSelected}
              look={layout.look}
              onMove={(id, x, y, done) => moveItems(selIds, id, x, y, done ? 'end' : 'live')}
              onRotate={(id, rot, done) => patchItem(id, { rot: norm(rot) }, done ? 'end' : 'live')}
              onResize={(id, params, done, x, y) => setParams(id, params, done ? 'end' : 'live', { x, y })}
            />
          </div>
          {/* Studio's selection action bar (editor/Chrome.tsx ActionBar), with the selected gear's
              quick settings: Flip, Rotate with its angle, Depth, Duplicate and Remove. Several
              items can't be flipped or turned, so their count stands in. As there, the bar stays
              mounted and holds the last selection's tools while it ladders out, and a tool that no
              longer applies sinks away before its slot closes. */}
          {step === 'design' && (
            <div ref={barRef} className={'action-bar ladder sys-bar' + (barVisible ? '' : ' is-hidden')} role="toolbar" aria-label="Selection actions" aria-hidden={!barVisible} inert={!barVisible}>
              <HoverButton style={rung(0)} label={barFlip ? `Flip to ${barFlip.label}` : 'Flip'} labelSide="top" className="ui-round ui-round--dark" collapsed={!barFlip} title="Flip to the next orientation (F)" onClick={() => flip(selIds)}>
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3" />
                  <path d="M18 3v4h-4M6 21v-4h4" />
                </svg>
              </HoverButton>
              <div className={'sys-pill sys-pill--angle is-open' + (shown ? '' : ' is-collapsed')} style={rung(1)} inert={!shown}>
                <HoverButton label="Rotate" labelSide="top" className="ui-round ui-round--dark" active={ringOn} pressed={ringOn} title="Rotate (drag the ring; ⇧R / R snap 90°)" onClick={() => setRingOn(!ringOn)}>
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M4 12a8 8 0 1 0 2.3-5.7" />
                    <path d="M4 4v4h4" />
                  </svg>
                </HoverButton>
                {/* Room for three digits, so the bar doesn't shift as an angle passes 9° or 99°. */}
                <span className="sys-pill__text">{Math.round(shown?.rot ?? 0)}°</span>
              </div>
              <div className={'sys-pill sys-pill--count is-open' + (shownMulti ? '' : ' is-collapsed')} style={rung(2)} inert={!shownMulti}>
                <span className="sys-pill__text" title="Shift-click gear to add it to the selection or take it out">
                  {shownItems.length} items
                </span>
              </div>
              <div className={'sys-pill sys-pill--depth' + (depthOn ? ' is-open' : '')} style={rung(3)}>
                <HoverButton label="Depth" labelSide="top" className="ui-round ui-round--dark" active={depthOn} pressed={depthOn} title={depthOn ? 'Hide the depth slider' : 'Show the depth slider'} onClick={() => setDepthOn(!depthOn)}>
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M4 5h16" />
                    <path d="M12 5v14" />
                    <path d="M7.5 14.5 12 19l4.5-4.5" />
                  </svg>
                </HoverButton>
                {barDepth && (
                  <label className="sys-pill__slider" title={barDepth.evs.length > 1 ? 'How deep the selection sits: the items move together, keeping their depths relative to each other' : barDepth.evs[0].def.notch ? 'How deep it cuts' : 'How deep it sits in the foam'}>
                    <span className="sys-pill__label">Depth</span>
                    <input
                      type="range"
                      className="sys-depth"
                      aria-label="Depth"
                      min={barDepth.min}
                      max={barDepth.max}
                      step={0.5}
                      value={barDepthValue}
                      disabled={barDepth.max - barDepth.min < 0.5}
                      aria-valuetext={barDepthText}
                      style={{ '--p': `${(barDepth.max > barDepth.min ? (barDepthValue - barDepth.min) / (barDepth.max - barDepth.min) : 1) * 100}%` } as CSSProperties}
                      onPointerDown={() => {
                        depthSlide.current = { uids: selIds, changed: false }
                        // The release can land off the slider.
                        window.addEventListener('pointerup', endDepthSlide, { once: true })
                      }}
                      onChange={(e) => slideDepth(+e.target.value)}
                      onBlur={endDepthSlide}
                    />
                    <span className="sys-pill__value">{barDepthText}</span>
                  </label>
                )}
              </div>
              <HoverButton style={rung(4)} label="Duplicate" labelSide="top" className="ui-round ui-round--dark" title="Duplicate (⌘D)" onClick={() => duplicate(selIds)}>
                <IconDuplicate />
              </HoverButton>
              <HoverButton style={rung(5)} label="Remove" labelSide="top" className="ui-round ui-round--dark" title="Remove (Delete)" onClick={() => anySel && removeItems(selIds)}>
                <IconDelete />
              </HoverButton>
            </div>
          )}
          {step === 'review' && <SvgPreview layout={layout} units={units} />}
          {/* Plan: the cut file in Studio's Plan view, as Add to design will place it. */}
          {step === 'plan' && <SystainerPlan cuts={cuts} selected={planKeys} cutAll={cutAll} units={units} onSelect={setPlanSel} />}

          <div className="c3d-overlay sys-overlay">
            {step === 'design' && !customizing && (
              <div className="ss-seg c3d-viewtoggle" role="group" aria-label="View">
                {(['3d', '2d'] as const).map((v) => (
                  <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}>
                    {v.toUpperCase()}
                  </button>
                ))}
              </div>
            )}
            {step === 'plan' && (
              <button type="button" className="ss-btn sys-cutpaths" aria-pressed={cutAll} onClick={() => setCutAll((c) => !c)} title="Show every cut’s tool band and cut path, not only the selection’s">
                Cut paths
              </button>
            )}
            {view === '3d' && step === 'design' && !customizing && (
              <button type="button" className="ss-btn sys-lid" aria-pressed={!lidOpen} onClick={() => setLidOpen((o) => !o)} title="Shut the lid to check what stands proud">
                {lidOpen ? 'Close lid' : 'Open lid'}
              </button>
            )}
            {customizing && step === 'design' && (
              <div className="sys-custom-bar">
                <span className="sys-custom-bar__title">Customize</span>
                <div className="ss-seg sys-custom-bar__views" role="group" aria-label="Look at">
                  {CUSTOM_VIEWS.map((b) => (
                    <button key={b.angle} type="button" title={b.title} onClick={() => viewer.current?.look(b.angle)}>
                      {b.label}
                    </button>
                  ))}
                </div>
                <button type="button" className="ss-btn sys-custom-bar__lid" aria-pressed={!lidOpen} onClick={() => setLidOpen((o) => !o)} title="Open the lid to see the case’s inside colour">
                  {lidOpen ? 'Close lid' : 'Open lid'}
                </button>
              </div>
            )}
            <span className="ss-muted sys-overlay__info">
              {spec.name} · {layout.items.length} item{layout.items.length === 1 ? '' : 's'}
              {problems > 0 && <span className="sys-badge-warn"> · {problems} to fix</span>}
              {changedCuts > 0 && (
                <span className="sys-badge-warn" title="Cuts changed in Plan: the cut file differs from the layout Design shows">
                  {' '}
                  · {changedCuts} cut{changedCuts === 1 ? '' : 's'} changed in Plan
                </span>
              )}
              {missingModels > 0 && (
                <span className="sys-badge-warn" title="Uploaded on another device or browser: its model file is stored there, not here. Upload it again here to see it.">
                  {' '}
                  · {missingModels} model{missingModels === 1 ? '' : 's'} not on this device
                </span>
              )}
            </span>
            {view === '3d' && step === 'design' && !customizing && (
              <button type="button" className="ss-btn sys-xray" aria-label="X-ray" aria-pressed={xray} onClick={() => setXray((x) => !x)} title="Ghost the walls: see the pockets from the side, and the gear through the shut lid">
                <IconEye size={16} />
                <span className="sys-btn-text">X-ray</span>
              </button>
            )}
            {/* The gear toggle and the steps hold the top right together, wrapping as one when the view is narrow. */}
            <div className="sys-overlay__end">
            {step === 'design' && !customizing && (
              <button type="button" className="ss-btn sys-gear" aria-label={showItems ? 'Hide gear' : 'Show gear'} aria-pressed={!showItems} onClick={() => setShowItems((s) => !s)} title="Hide the gear to see the cutouts alone">
                <IconShapes size={16} />
                <span className="sys-btn-text">{showItems ? 'Hide gear' : 'Show gear'}</span>
              </button>
            )}
            {/* Studio's mode switcher (editor/Chrome.tsx), same look: 1, 2, 3 switch too. The
                selected Design tab carries Studio's settings chevron; clicking it again opens
                the settings popover below. */}
            {customizing && step === 'design' && (
              <button type="button" className="ss-btn ss-btn--primary sys-custom-done" title="Back to the insert (Esc)" onClick={leaveCustomize}>
                Done
              </button>
            )}
            <div className="mode-switcher sys-steps" role="group" aria-label="Step">
              {STEPS.map((m, i) => {
                const sel = m.id === step
                // Studio gives Design and Plan a chevron on the selected tab; here Design has one.
                const hasSettings = sel && m.id === 'design'
                const open = hasSettings && settingsOpen
                return (
                  <button
                    type="button"
                    key={m.id}
                    className={'mode-switcher__tab' + (sel ? ' is-selected' : '')}
                    aria-pressed={sel}
                    aria-expanded={hasSettings ? open : undefined}
                    aria-haspopup={hasSettings ? 'dialog' : undefined}
                    title={`${m.label} (${i + 1})`}
                    onClick={() => {
                      if (!sel) goStep(m.id)
                      else if (hasSettings) setSettingsOpen(!open)
                    }}
                  >
                    <span className="mode-switcher__icon" aria-hidden="true">
                      {m.icon}
                    </span>
                    <span className="mode-switcher__text">{m.label}</span>
                    {hasSettings && <IconChevronDown size={16} className={'icon mode-switcher__chev' + (open ? ' is-open' : '')} />}
                  </button>
                )
              })}
            </div>
            {/* Studio's Design settings popover (editor/Chrome.tsx SettingsPopover), with the rows
                this tool responds to. Outside click and Escape close it, as there. */}
            {settingsOpen && (
              <div className="settings-pop sys-settings" role="dialog" aria-label="Design settings">
                <SettingsRow icon={<IconUnits size={20} />} label="Units">
                  <UnitsSeg units={units} onChange={onUnitsChange} />
                </SettingsRow>
                {/* Navigation: camera shortcuts, then how the mouse and trackpad drive the view
                    (account-wide prefs, so every Systainer design navigates the same way). */}
                <div className="sys-settings__head">Navigation</div>
                <div className="sys-settings__views" role="group" aria-label="Camera">
                  {VIEW_ANGLE_BUTTONS.map((b) => (
                    <button
                      key={b.angle}
                      type="button"
                      className="ss-btn ss-btn--sm"
                      title={b.angle === 'reset' && view === '2d' ? 'Recentre the 2D view' : b.title}
                      onClick={() => {
                        // The angles are the 3D view's; Reset recentres whichever view is up.
                        if (b.angle !== 'reset' && view === '2d') setView('3d')
                        viewer.current?.look(b.angle)
                      }}
                    >
                      {b.label}
                    </button>
                  ))}
                </div>
                <SettingsRow icon={<IconTrackpad size={20} />} label="Trackpad">
                  <NavSeg
                    k="scroll"
                    label="Two-finger scroll"
                    options={[
                      ['orbit', 'Orbit', 'Two-finger scroll turns the 3D view (pans the 2D one)'],
                      ['pan', 'Pan', 'Two-finger scroll slides the view'],
                      ['zoom', 'Zoom', 'Two-finger scroll zooms'],
                    ]}
                  />
                </SettingsRow>
                <SettingsRow icon={<IconMouse size={20} />} label="Mouse wheel">
                  <NavSeg
                    k="wheel"
                    label="Mouse wheel"
                    options={[
                      ['zoom', 'Zoom', 'Rolling the wheel zooms'],
                      ['pan', 'Pan', 'Rolling the wheel pans'],
                    ]}
                  />
                </SettingsRow>
                <SettingsRow icon={<IconSpeed size={20} />} label="Speed">
                  <NavSeg
                    k="speed"
                    label="Orbit and zoom speed"
                    options={[
                      ['slow', '½×', 'Slow'],
                      ['normal', '1×', 'Normal'],
                      ['fast', '2×', 'Fast'],
                    ]}
                  />
                </SettingsRow>
                <SettingsRow icon={<IconSwapDir size={20} />} label="Invert orbit">
                  <NavSwitch k="invertOrbit" label="Invert orbit" />
                </SettingsRow>
                <SettingsRow icon={<IconZoomPointer size={20} />} label="Zoom to pointer">
                  <NavSwitch k="zoomToPointer" label="Zoom to pointer" />
                </SettingsRow>
                <SettingsRow icon={<IconGlide size={20} />} label="Smooth orbit">
                  <NavSwitch k="smooth" label="Smooth orbit" />
                </SettingsRow>
                <p className="sys-settings__hint">Middle-drag orbits, right-drag pans. ⇧ + scroll pans; ⌘ or Ctrl + scroll and pinch always zoom.</p>
              </div>
            )}
            </div>
          </div>

          {/* Studio's left rail (editor/Chrome.tsx LeftRail): round tools with their names on hover.
              While gear is selected it ladders off to the left, as Studio's does. A click takes its
              focus back off the tool: left there, the next key pressed (⇧ + scroll to pan, ⌘Z) turns
              it into a keyboard focus, which names the tool again (systainer.css, Left rail). */}
          {/* Undo / redo as the studio draws them (editor/Chrome.tsx TopLeft): round, stacked under the
              logo. Undo shows once there is something to undo, Redo once there is something to redo. */}
          <div
            className="undo-redo"
            onClick={(e) => {
              if (e.detail > 0) (e.target as HTMLElement).closest('button')?.blur()
            }}
          >
            <HoverButton label="Undo" className={'ui-round' + (hist.past ? '' : ' is-empty')} onClick={undo}>
              <IconUndo />
            </HoverButton>
            {!!hist.future && (
              <HoverButton label="Redo" className="ui-round" onClick={redo}>
                <IconRedo />
              </HoverButton>
            )}
          </div>
          {step === 'design' && customizing && <PresetLibrary current={curPreset} onPick={(p) => void pickPreset(p)} />}
          {step === 'design' && !customizing && (
            <nav
              className={'canvas-action-menu ladder sys-rail' + (anySel ? ' is-hidden' : '')}
              aria-label="Tools"
              aria-hidden={anySel}
              inert={anySel}
              onClick={(e) => {
                // A pointer's click; the keyboard's (and code's) carries no detail.
                if (e.detail > 0) (e.target as HTMLElement).closest('button')?.blur()
              }}
            >
              <HoverButton style={rung(0)} label="Add Gear" className="rail-btn" active={libraryOpen} onClick={() => (setCardOpen(false), setLibraryOpen((o) => !o))}>
                <IconShapes />
              </HoverButton>
              <HoverButton style={rung(1)} label="Systainer" className="rail-btn" active={cardOpen} onClick={() => (setLibraryOpen(false), setCardOpen((o) => !o))}>
                <IconSystainer />
              </HoverButton>
              <HoverButton style={rung(2)} label="Import SVG" className="rail-btn" onClick={() => (setLibraryOpen(false), openUpload(null, 'svg'))}>
                <IconImportFile />
              </HoverButton>
              <HoverButton
                style={rung(3)}
                label="Customize"
                className="rail-btn"
                onClick={enterCustomize}
              >
                <IconCustomize />
              </HoverButton>
            </nav>
          )}
          {libraryOpen && step === 'design' && (
            <SystainerLibrary cat={cat} onCat={setCat} dragging={!!dragging} onClose={() => setLibraryOpen(false)} onTileDown={onTileDown} onAdd={addFromLibrary} onWarm={warm} />
          )}

          {layout.items.length === 0 && step === 'design' && !libraryOpen && !customizing && (
            <div className="sys-empty">
              <strong>Add gear to the Systainer</strong>
              <span>Open Add Gear and drag gear in. Flip it with the toolbar, turn it with the blue ring; the pockets follow.</span>
              <span className="sys-empty__more">Got something that isn’t listed? Trace a drawing of it, import an SVG, or bring in your own 3D model (or drop an STL, OBJ, GLB, GLTF or SVG file anywhere).</span>
            </div>
          )}

          {/* Settings cards, as Studio's floating shape panel: one per step (Design: the Systainer and
              insert; Plan: how it is cut; Review: the checks and Add to design). Selecting an item
              slides that item's card in from the right, over it. */}
          <div className={'sys-panel-dock' + (cardShown ? ' is-card' : '') + (sheetOpen && !cardTool ? ' is-expanded' : '') + (cardTool && !cardShown ? ' is-idle' : '')} onPointerDown={(e) => e.stopPropagation()}>
              {/* The Systainer card opens whole from the rail; the chevron is for the other sheets. */}
              {!(step === 'design' && customizing) && !cardTool && (
                <button type="button" className="sys-sheet-toggle" aria-label={sheetOpen ? 'Hide the settings' : 'Show the settings'} aria-expanded={sheetOpen} onClick={() => setSheetOpen((o) => !o)}>
                  <IconChevronDown size={18} />
                </button>
              )}
              {step === 'design' && customizing && (
                <div className="ss-panel sys-panel sys-look" aria-label="Customize">
                  <div className="sys-panel__row sys-look__header">
                    <span className="ss-panel__header">your systainer</span>
                  </div>
                  <span className="ss-muted sys-look__preset">
                    {curPreset === null ? 'Forma’s own look' : curPreset ? `${BRAND_PRESETS.find((b) => b.id === curPreset)?.brand} preset` : 'Your own colours'}
                  </span>
                  <Field label="colours">
                    <ul className="sys-look__colors">
                      {LOOK_PARTS.map((p) => {
                        const picked = layout.look?.colors?.[p.id]
                        const setColor = (c: string | null, done: boolean | null) => {
                          const next = { ...layoutRef.current, look: withColor(layoutRef.current.look, p.id as LookPart, c) }
                          if (done == null) commit(next)
                          else live(next, done)
                        }
                        return (
                          <li key={p.id} className="sys-look__color" title={p.title}>
                            <span className="sys-look__name">{p.label}</span>
                            {picked && (
                              <button type="button" className="dt-link sys-link" title="Back to the default colour" onClick={() => setColor(null, null)}>
                                reset
                              </button>
                            )}
                            <ColorChooser label={p.label} value={partColor(layout.look, p.id, dark)} onPick={(c, done) => setColor(c, done)} onReset={picked ? () => setColor(null, null) : undefined} resetLabel="default colour" />
                          </li>
                        )
                      })}
                    </ul>
                  </Field>
                  <Field label="lid art">
                    {(['top', 'front'] as const).map((place) => (
                      <button key={place} type="button" className="sys-look__art" title={`Lay out the art on the ${LID_FIELDS[place].label.toLowerCase()}`} onClick={() => setArtPlace(place)}>
                        <LidArtThumb place={place} layers={artFor(layout.look, place)} lid={partColor(layout.look, 'lid', dark)} lettering={partColor(layout.look, 'lettering', dark)} />
                        <span className="sys-look__art-label">
                          {LID_FIELDS[place].label}
                          <span className="ss-muted">{layout.look?.art?.[place] ? 'custom' : 'FORMA'}</span>
                        </span>
                      </button>
                    ))}
                  </Field>
                  {layout.look && (
                    <button type="button" className="dt-link sys-link sys-look__reset" onClick={() => commit({ ...layoutRef.current, look: undefined })}>
                      reset everything
                    </button>
                  )}
                </div>
              )}
              {step === 'design' && !customizing && (
                <div className="ss-panel sys-panel" aria-label="Insert settings" inert={!cardShown}>
                  <div className="ss-panel__header">systainer</div>
                  <Field label="size">
                    <select
                      className="ss-select"
                      aria-label="Systainer size"
                      title={`Festool T-Loc · ${L(396)} × ${L(296)} × ${L(spec.height)} outside · ${L(387.5)} × ${L(284)} insert`}
                      value={layout.size}
                      onChange={(e) => setLayoutField({ size: Number(e.target.value) as SysSize, thickness: null })}
                    >
                      {SYS_SIZES.map((s) => (
                        <option key={s.size} value={s.size}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label={layout.thickness == null ? 'thickness · stock foam' : 'thickness'}>
                    <NumField label="Insert thickness" adorn="T" units={units} value={ev.thickness} onCommit={(v) => v > 0 && setLayoutField({ thickness: Math.round(v * 10) / 10 })} />
                    <span
                      className={'sys-panel__note' + (ev.lidRoom < 0 ? ' is-warn' : '')}
                      title={`Base is ${L(baseDepth(layout.size))} deep. Every depth is measured down from the foam surface, so changing thickness carries each item and its pocket with that surface.`}
                    >
                      {ev.lidRoom >= 0 ? `${L(ev.lidRoom)} under the lid` : 'Lid won’t close'}
                      {layout.thickness != null && (
                        <button type="button" className="dt-link sys-link" title={`Shaper's stock insert, ${L(SHAPER_FOAM)}`} onClick={() => setLayoutField({ thickness: null })}>
                          stock
                        </button>
                      )}
                      {layout.thickness !== fillThickness(layout.size) && (
                        <button type="button" className="dt-link sys-link" title="Fill the base to the rim" onClick={() => setLayoutField({ thickness: fillThickness(layout.size) })}>
                          fill
                        </button>
                      )}
                    </span>
                  </Field>
                  {changedCuts > 0 && (
                    <div className="c3d-warn sys-plan-changed">
                      {changedCuts} cut{changedCuts === 1 ? ' was' : 's were'} changed in Plan: the view here doesn’t show {changedCuts === 1 ? 'it' : 'them'}, so the insert will cut differently.
                      <button type="button" className="dt-link sys-link" onClick={() => goStep('plan')}>
                        see in Plan
                      </button>
                    </div>
                  )}
                  {layout.items.length > 0 && (
                    <div className="ss-field">
                      <div className="sys-panel__row">
                        <span className="ss-label">in the insert</span>
                        <button
                          type="button"
                          className="dt-link sys-link"
                          onClick={() => {
                            commit({ ...layout, items: [] })
                            setSelected([])
                          }}
                        >
                          clear all
                        </button>
                      </div>
                      <ul className="sys-list">
                        {ev.items.map((e) => (
                          <li key={e.uid} className={'sys-list__row' + (selIds.includes(e.uid) ? ' is-selected' : '') + (e.problems.length ? ' has-problem' : '')}>
                            <button
                              type="button"
                              className="sys-list__name"
                              // Shift-click adds the row's item to the selection, or takes it out.
                              onClick={(c) => setSelected(c.shiftKey ? (selIds.includes(e.uid) ? selIds.filter((u) => u !== e.uid) : [...selIds, e.uid]) : [e.uid])}
                              title={e.problems.join(' ') || e.def.name}
                            >
                              {e.problems.length > 0 && <span className="sys-dot" aria-label="Needs attention" />}
                              {e.def.short}
                              <span className="ss-muted">{L(e.pockets[0]?.depth ?? 0)}</span>
                            </button>
                            <button type="button" className="sys-list__del" aria-label={`Remove ${e.def.short}`} onClick={() => removeItems([e.uid])}>
                              <IconClose size={14} />
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  <span className="sys-panel__credit" title="Sizes marked ≈ are estimates: check them against your own gear before cutting.">
                    Systainer model: Festool T-Loc reference models (Printables, CC BY-NC-SA)
                  </span>
                </div>
              )}
              {step === 'plan' && (
                <>
                  {planKeys.length === 0 && <PlanSettingsPanel {...planPanel} />}
                  {planKeys.length > 0 && <CutPropertiesPanel key={planKeys.join(',')} {...planPanel} />}
                </>
              )}
              {step === 'review' && (
                <div className="ss-panel sys-panel" aria-label="Review">
                  <div className="ss-panel__header">review</div>
                  <Field label="insert">
                    <span className="sys-panel__note">
                      {spec.name}, {L(ev.thickness)} foam
                    </span>
                    <span className="sys-panel__note">Outline cut {L(cuts[0].shape.cut.depth ?? 0)} deep</span>
                    <span className="sys-panel__note">
                      {pocketCount} pocket{pocketCount === 1 ? '' : 's'}
                      {pocketDepths.length > 0 && `: ${pocketDepths.map(L).join(', ')}`}
                    </span>
                    {lineCount > 0 && (
                      <span className="sys-panel__note">
                        {lineCount} on-line cut{lineCount === 1 ? '' : 's'}, each with its own bit
                      </span>
                    )}
                  </Field>
                  <Field label="cutter">
                    <span className="sys-panel__note">{ev.bit.name}</span>
                  </Field>
                  {changedCuts > 0 && (
                    <div className="c3d-warn sys-plan-changed">
                      {changedCuts} cut{changedCuts === 1 ? '' : 's'} changed in Plan: the cut file differs from the Design layout.
                      <button type="button" className="dt-link sys-link" onClick={() => goStep('plan')}>
                        check in Plan
                      </button>
                    </div>
                  )}
                  <Field label="checks">
                    {reviewIssues === 0 ? (
                      <span className="sys-review__ok">
                        <IconCheck size={16} /> Ready to cut
                      </span>
                    ) : (
                      <ul className="sys-review__issues">
                        {ev.lidRoom < 0 && <li className="sys-review__issue">Lid won’t close: thin the insert in Design.</li>}
                        {missingModels > 0 && (
                          <li className="sys-review__issue">
                            {missingModels} uploaded model{missingModels === 1 ? ' isn’t' : 's aren’t'} on this device, so {missingModels === 1 ? 'it has' : 'they have'} no pocket.
                          </li>
                        )}
                        {ev.items
                          .filter((e) => e.problems.length)
                          .map((e) => (
                            <li key={e.uid}>
                              <button
                                type="button"
                                className="sys-review__issue sys-review__fix"
                                title="Fix it in Design"
                                onClick={() => {
                                  goStep('design')
                                  setSelected([e.uid])
                                }}
                              >
                                <strong>{e.def.short}</strong> {e.problems.join(' ')}
                              </button>
                            </li>
                          ))}
                      </ul>
                    )}
                  </Field>
                  <div className="sys-panel__actions sys-review__actions">
                    <button type="button" className="ss-btn ss-btn--primary ss-btn--sm ss-btn--block" onClick={addToDesign} title="Add the insert's outline and pockets to your design as one group">
                      <IconImportFile size={16} />
                      Add to design
                    </button>
                  </div>
                </div>
              )}
              {/* Several items: what they share. Their depth moves together on the toolbar's slider. */}
              {shownMulti && shownDepth && step === 'design' && (
                <div className={'ss-panel sys-panel sys-panel--item' + (anySel ? ' is-open' : '')} aria-label="Selection settings" aria-hidden={!anySel} inert={!anySel}>
                  <div className="ss-panel__header sys-panel__header">
                    <span className="sys-panel__title">{shownItems.length} items</span>
                    <button type="button" className="sys-panel__close" aria-label="Back to the Systainer settings" title="Back to the Systainer settings (Esc)" onClick={() => setSelected([])}>
                      <IconClose size={14} />
                    </button>
                  </div>
                  <span className="sys-panel__note sys-panel__note--flush">
                    {shownDepth.evs.map((e) => e.def.short).join(', ')}. Shift-click gear to add it or take it out.
                  </span>
                  <Field label="depth">
                    <span className="sys-panel__note"><strong>{shownDepth.mixed ? 'Mixed' : L(shownDepth.evs[0].sink)}</strong></span>
                    <span className="sys-panel__note">Moves them all together with the toolbar’s Depth slider, keeping their depths relative to each other.</span>
                    {shownDepth.evs.some((e) => shownItems.find((i) => i.uid === e.uid)?.depth != null) && (
                      <button
                        type="button"
                        className="dt-link sys-link"
                        title={shownDepth.evs.every((e) => e.def.autoDepth) ? 'Back to the depths from your SVG file' : 'Back to each item’s automatic depth'}
                        onClick={() => patchItems(Object.fromEntries(shownItems.map((i) => [i.uid, { depth: null }])))}
                      >
                        {shownDepth.evs.every((e) => e.def.autoDepth) ? 'file depths' : 'auto'}
                      </button>
                    )}
                  </Field>
                  {shownDepth.evs
                    .filter((e) => e.problems.length)
                    .map((e) => (
                      <div key={e.uid} className="c3d-warn">
                        <strong>{e.def.short}</strong> {e.problems.join(' ')}
                      </div>
                    ))}
                  <div className="sys-panel__actions">
                    <button type="button" className="ss-btn ss-btn--sm" title="Duplicate (⌘D)" onClick={() => duplicate(shownItems.map((i) => i.uid))}>
                      <IconDuplicate size={14} />
                      Duplicate
                    </button>
                    <button type="button" className="ss-btn ss-btn--sm sys-panel__remove" title="Remove (Delete)" onClick={() => removeItems(shownItems.map((i) => i.uid))}>
                      <IconDelete size={14} />
                      Remove
                    </button>
                  </div>
                </div>
              )}
              {shown && shownDef && shownEv && shownRange && step === 'design' && (
                <div className={'ss-panel sys-panel sys-panel--item' + (anySel ? ' is-open' : '')} aria-label={`${shownDef.name} settings`} aria-hidden={!anySel} inert={!anySel}>
                  <div className="ss-panel__header sys-panel__header">
                    <span className="sys-panel__title">{shownDef.name}</span>
                    {shownDef.approx && (
                      <span className="sys-approx" title="Size estimated, not from the maker. Check it against yours.">
                        ≈ size
                      </span>
                    )}
                    <button type="button" className="sys-panel__close" aria-label="Back to the Systainer settings" title="Back to the Systainer settings (Esc)" onClick={() => setSelected([])}>
                      <IconClose size={14} />
                    </button>
                  </div>
                  {shownDef.note && <span className="sys-panel__note sys-panel__note--flush">{shownDef.note}</span>}
                  {shownDef.poses.length > 1 && step === 'design' && (
                    <Field label="orientation">
                      <div className="sys-poses" role="group" aria-label="Orientation">
                        {shownDef.poses.map((p, i) => (
                          <button key={p.id} type="button" aria-pressed={shown.pose === i} className="sys-pose" onClick={() => flip([shown.uid], i)}>
                            {p.label}
                          </button>
                        ))}
                      </div>
                    </Field>
                  )}
                  {step === 'design' && (
                  <Field label="rotation">
                    <div className="sys-panel__pair">
                      <NumField label="Rotation" adorn="A" kind="angle" units={units} value={shown.rot} step={1} onCommit={(v) => patchItem(shown.uid, { rot: norm(v) })} />
                      <button type="button" className="sys-panel__icon-btn" aria-label="Turn 90°" title="Turn 90° (R)" onClick={() => rotateBy([shown.uid], 90)}>
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M20 12a8 8 0 1 1-2.3-5.7" />
                          <path d="M20 4v4h-4" />
                        </svg>
                      </button>
                    </div>
                  </Field>
                  )}
                  <Field label={shownDef.notch || shownDef.fillsCut ? 'depth' : 'sits'}>
                    <NumField
                      label="Depth"
                      adorn="D"
                      units={units}
                      value={shownEv.sink}
                      onCommit={(v) => v > 0 && patchItem(shown.uid, { depth: placedDepth(shownEv, ev, Math.min(shownRange.max, Math.max(shownRange.min, v))) })}
                      tag={
                        // Auto or set, right in the box: on, it says the depth is automatic (typing a
                        // depth sets it); off, a click goes back to automatic.
                        shown.depth == null ? (
                          <span className="sys-auto is-on" title={shownDef.autoDepth?.on ?? (shownDef.notch ? 'Auto depth: follows the deepest pocket it overlaps. Type a depth to set your own.' : 'Auto depth. Type a depth to set your own.')}>
                            {shownDef.autoDepth?.label ?? 'Auto'}
                          </span>
                        ) : (
                          <button type="button" className="sys-auto" title={shownDef.autoDepth?.back ?? 'Back to the automatic depth'} onClick={() => patchItem(shown.uid, { depth: null })}>
                            {shownDef.autoDepth?.label ?? 'Auto'}
                          </button>
                        )
                      }
                    />
                    <span className="sys-panel__note">
                      {shownDef.notch
                        ? shown.depth == null
                          ? 'Auto: follows the deepest pocket it overlaps'
                          : 'Set depth: stays put whatever it overlaps'
                        : shownEv.above > 0.05
                          ? `${L(shownEv.above)} above the foam`
                          : 'Flush with the foam'}
                    </span>
                    <span className="sys-panel__note">
                      {L(shownRange.min)} to {L(shownRange.max)}
                    </span>
                  </Field>
                  {step === 'design' && shownDef.params?.filter((pd) => !(shownDef.onLine && pd.key === 'bit') && !(shownDef.fillsCut && pd.key === 'h')).map((pd) => (
                    <Field key={pd.key} label={pd.label.toLowerCase()}>
                      <NumField
                        label={pd.label}
                        adorn={pd.label[0].toUpperCase()}
                        units={units}
                        value={itemParams(shownDef, shown.params)[pd.key]}
                        onCommit={(v) => v > 0 && setParams(shown.uid, { ...itemParams(shownDef, shown.params), [pd.key]: Math.min(pd.max, Math.max(pd.min, v)) })}
                      />
                    </Field>
                  ))}
                  {step === 'design' && shownDef.onLine && shownEv.onLine && (
                    <LineBitField
                      dia={shownEv.onLine.bitDia}
                      bitId={shown.lineBit}
                      depth={shownEv.sink}
                      units={units}
                      onPick={(d, id) => setLineBit([shown.uid], d, id)}
                    />
                  )}
                  {shownEv.pockets.length > 0 && !shownEv.onLine && (
                    <Field label={shownEv.pockets.length > 1 ? 'stepped pocket' : 'pocket'}>
                      <span className="sys-panel__note">{shownEv.pockets.map((p) => L(p.depth)).join(' / ')} deep</span>
                    </Field>
                  )}
                  {shownEv.problems.map((p) => (
                    <div key={p} className="c3d-warn">
                      {p}
                    </div>
                  ))}
                  {step === 'design' && (
                  <div className="sys-panel__actions">
                    <button type="button" className="ss-btn ss-btn--sm" title="Duplicate (⌘D)" onClick={() => duplicate([shown.uid])}>
                      <IconDuplicate size={14} />
                      Duplicate
                    </button>
                    <button type="button" className="ss-btn ss-btn--sm sys-panel__remove" title="Remove (Delete)" onClick={() => removeItems([shown.uid])}>
                      <IconDelete size={14} />
                      Remove
                    </button>
                  </div>
                  )}
                </div>
              )}
          </div>
          </div>

        </div>

      </div>

      {dragging && (
        <div className="sys-dragchip" style={{ transform: `translate(${dragging.x}px, ${dragging.y}px)` }} aria-hidden="true">
          {dragging.def.short}
        </div>
      )}
    </div>
    {fileOver && (
      <div className="sys-file-drop" aria-hidden="true">
        <div className="sys-file-drop__card">
          <IconImportFile size={44} />
          <strong>Drop a 3D model or an SVG to bring it in</strong>
          <span>STL, OBJ, GLB, GLTF or SVG. It goes in the Systainer where you drop it.</span>
        </div>
      </div>
    )}
    {artPlace && (
      <LidArtEditor
        place={artPlace}
        layers={artFor(layout.look, artPlace)}
        units={units}
        lid={partColor(layout.look, 'lid', dark)}
        lettering={partColor(layout.look, 'lettering', dark)}
        snap={artSnap}
        onSnap={setArtSnap}
        budget={MAX_ART_BYTES - artBytes(artFor(layout.look, artPlace === 'top' ? 'front' : 'top'))}
        onCancel={() => setArtPlace(null)}
        onDone={(layers) => {
          const cur = layoutRef.current
          // Back to exactly the default lettering: nothing to keep.
          const isDefault = JSON.stringify(layers) === JSON.stringify(artFor(undefined, artPlace))
          const look: SysLook | undefined = withArt(cur.look, artPlace, isDefault ? null : layers)
          if (JSON.stringify(look) !== JSON.stringify(cur.look)) commit({ ...cur, look })
          setArtPlace(null)
        }}
      />
    )}
    {pendingCut && (
      <PlanChangeWarning
        onCancel={() => setPendingCut(null)}
        onConfirm={() => {
          cutWarned.current = true
          commit(pendingCut)
          setPendingCut(null)
        }}
      />
    )}
    {tracing && (
      <div className="sys-trace-layer">
        <Suspense fallback={null}>
          <TraceHub units={units} onClose={() => setTracing(false)} onConfirm={addTraced} confirmLabel="Add to insert" defaultMode="outline" />
        </Suspense>
      </div>
    )}
    </>
  )
}

