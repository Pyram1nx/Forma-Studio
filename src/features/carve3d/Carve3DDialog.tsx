// Full-screen "3D Carve" dialog: load a model, preview the process plan, add toolpaths to the
// design. It is laid out as Studio and the Systainer Insert are: the view fills the screen, round
// tools on the left rail each open one small card (CarvePanels.tsx), and a bar along the bottom
// holds the next step and plays the cuts (CarveBar.tsx).
// The plan is always multi-sided: the block is carved from the faces that need it, each
// in process stages (rough → detail → engrave), with the outline cut through the stock and
// bridges holding the part in the block between flips.
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type ReactNode } from 'react'
import type { Group, ImportPayload, Units } from '../../model/types'
import { fmtLen } from '../../model/factory'
import { HoverButton } from '../../ui/HoverButton'
import { UnitsSeg } from '../../ui/UnitsSeg'
import { IconBitLibrary, IconCarveBridge, IconCarveSides, IconCarveSize, IconClose, IconCustomize, IconLayers, IconSliders, IconWarning } from '../../ui/icons'
import { useScrubRestore } from '../../state/scrubRestore'
import type { CarveGoal } from './goal'
import { fitOptions, sameOrientation, type BlockOrientation } from './fitBlock'
import { CarveCancelled, passDepths, type TabSettings } from './carvePlan'
import { outerShell } from './solidify'
import { MODEL_ACCEPT, MODEL_FORMATS_LABEL, UNIT_MM, defaultsFor, guessUnit, orientedSize, placeModel, readModelFiles, type ModelUnit, type UpAxis, type Vec3 } from './loadModel'
import { carvedSurface, type CarvedSurface } from './finishedSurface'
import { BitsCard, BridgesCard, Card, ExportCard, FineCard, NarrowNote, NotesCard, OrderCard, SidesCard, SizeCard, type CarveCard, type CutStep } from './CarvePanels'
import { CarveBar, type Overlays } from './CarveBar'
import BridgeEditor from './BridgeEditor'
import WoodCustomize, { Choices } from './WoodCustomize'
import { DEFAULT_WOOD, packWood, readWood, type Wood } from './wood'
import { ResumeModel } from './ResumeModel'
import { autoMoments, defaultSides, isChannelCut, MIN_STAGE, STAGE_LABEL, type Moment } from './multiSide'
import { ownedBits, useBitLibrary } from '../bitlibrary/library'
import { createMultiSideClient, type AnalysisMap, type MultiSideClient } from './multiSideClient'
import type { PartMesh } from './finishedPart'
import type { LayeredPlan } from './layers'
import { BITS, HOLDER_ALLOWANCE } from './bits'
import { SIDE_LABEL, type SideId } from './sideAnalysis'
import { disposeThumbnails, renderThumbnail } from './thumbnails'
import { buildCutFiles } from './cutFiles'
import {
  extentsOf,
  fitsDevice,
  meshSignature,
  modelKey,
  modelsUsed,
  packMoments,
  readCarve,
  sameModel,
  thumbKey,
  unpackMoments,
  type CarveModelInfo,
  type CarveSettings,
  type CarveThumb,
  type SavedCarve,
} from './carveSave'
import { listToolDesigns } from '../toolDesigns'
import { getModels, pruneModels, putModel } from '../../storage/modelStore'
import { subscribeDesigns } from '../../storage/designStore'
import { isAccountSpace } from '../../storage/space'
import { onceSettled, syncSettled } from '../../storage/sync'
import { saveCutFiles } from './saveCutFiles'
import { planCuts } from './toolRoute'
import Viewer3D, { type AnimState, type CarveView, type LayerOutline, type ReplayStep } from './Viewer3D'
import LoadingDomino from '../../ui/LoadingDomino'
import './carve3d.css'

const PASSES_KEY = 'forma.carve3d.manualPasses'
const PASS_MM_KEY = 'forma.carve3d.passMm'
/** Default depth per manual pass, mm. */
const DEFAULT_PASS_MM = 3
const readPref = (k: string): string | null => {
  try {
    return localStorage.getItem(k)
  } catch {
    return null
  }
}
const writePref = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v)
  } catch {
    // Private mode: the setting just isn't remembered.
  }
}

/** What the view shows: the finished part, the part still in its block, or one cut at a time. */
type ViewMode = 'finished' | 'inBlock' | 'cuts'
const VIEWS: [ViewMode, string, string][] = [
  ['finished', 'Finished', 'The finished part, every side carved'],
  ['inBlock', 'In block', 'The part after the last cut, still held in its block by the bridges'],
  ['cuts', 'Cuts', 'One cut at a time, in order'],
]

const RAIL: { id: CarveCard; label: string; icon: ReactNode }[] = [
  { id: 'size', label: 'Size', icon: <IconCarveSize /> },
  { id: 'sides', label: 'Sides', icon: <IconCarveSides /> },
  { id: 'bits', label: 'Bits', icon: <IconBitLibrary /> },
  { id: 'bridges', label: 'Bridges', icon: <IconCarveBridge /> },
  { id: 'order', label: 'Cut Order', icon: <IconLayers /> },
  { id: 'fine', label: 'Fine Tuning', icon: <IconSliders /> },
]
const CARD_TITLE: Record<CarveCard, string> = { size: 'size', sides: 'sides', bits: 'bits', bridges: 'bridges', order: 'cut order', fine: 'fine tuning', export: 'export', notes: 'before you cut' }

const rung = (i: number) => ({ '--i': i }) as CSSProperties

export interface Carve3DDialogProps {
  units: Units
  onClose: () => void
  onImport: (p: ImportPayload) => void
  /** The tool page's units picker. */
  onUnitsChange?: (u: Units) => void
  /** The open carve as saved (carveSave.ts); null = a new one. Read once: another carve remounts the dialog. */
  saved?: string | null
  /** The carve as it stands now, whenever it changes. */
  onSave?: (raw: string) => void
  onName?: (name: string) => void
  /** The Forma logo that opens the app menu, and the cloud beside it. */
  menuButton?: ReactNode
}

export default function Carve3DDialog({ units, onUnitsChange, onClose, onImport, saved = null, onSave, onName, menuButton }: Carve3DDialogProps) {
  /** The carve this opened on, if it was saved before. */
  const [opened] = useState<SavedCarve | null>(() => readCarve(saved))
  const was: Partial<CarveSettings> = opened?.settings ?? {}
  const [wood, setWood] = useState(() => was.wood ? readWood(was.wood) : undefined)
  const [woodDraft, setWoodDraft] = useState<Wood | null>(null)
  const [woodPreview, setWoodPreview] = useState<'part' | 'blank'>('part')
  const customizing = woodDraft !== null
  // ---- model -------------------------------------------------------------
  /** The model's file name (inside a zip: the model's own name). */
  const [file, setFile] = useState<{ name: string } | null>(() => (opened?.model ? { name: opened.model.name } : null))
  const [modelRev, setModelRev] = useState(0)
  const [raw, setRaw] = useState<Float32Array | null>(null)
  /** The model the carve is made with. Without `raw`, it is still to be fetched, or added again. */
  const [modelInfo, setModelInfo] = useState<CarveModelInfo | null>(opened?.model ?? null)
  /** The saved model is on neither this device nor the account: the user has to add the file. */
  const [modelMissing, setModelMissing] = useState(false)
  /** The file added again is not the size of the one the carve was made with. */
  const [otherModel, setOtherModel] = useState(false)
  const [loading, setLoading] = useState(!!opened?.model)
  /** The file was not watertight: the model in use is its outer shell, at this voxel size (file units). */
  const [shellVoxel, setShellVoxel] = useState<number | null>(opened?.model?.shellVoxel ?? null)
  const [error, setError] = useState<string | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const [modelUnit, setModelUnit] = useState<ModelUnit>(was.modelUnit ?? 'mm')
  const [up, setUp] = useState<UpAxis>(was.up ?? 'z')
  /** Target model size in mm (W = x, L = y, H = z). null = the file's natural size. */
  const [sizeMm, setSizeMm] = useState<Vec3 | null>(was.sizeMm ?? null)
  const [lockRatio, setLockRatio] = useState(was.lockRatio ?? true)
  const fileInputRef = useRef<HTMLInputElement>(null)
  /** Only the newest load may update state (a slow earlier load must not overwrite a newer one). */
  const loadSeq = useRef(0)

  // ---- setup ---------------------------------------------------------------
  const [goal, setGoal] = useState<CarveGoal>(was.goal ?? 'size')
  /** Create cut paths pressed: only then is the carve planned. */
  const [setupDone, setSetupDone] = useState(was.setupDone ?? false)
  /** The user's block (mm, W = x, L = y, T = z) for the 'block' goal. */
  const [block, setBlock] = useState<Vec3>(() => was.block ?? (units === 'in' ? { x: 12 * 25.4, y: 8 * 25.4, z: 2 * 25.4 } : { x: 300, y: 200, z: 50 }))
  /** The fit may lay the model on a side, not only turn it on the bench. */
  const [allowSide, setAllowSide] = useState(was.allowSide ?? false)
  /** The orientation picked from the fit options; null (or no longer offered) = the largest fit. */
  const [fitPick, setFitPick] = useState<BlockOrientation | null>(was.fitPick ?? null)
  /** 'size' goal: the model's quarter turn, kept when switching over from a turned block fit. */
  const [sizeTurn, setSizeTurn] = useState(was.sizeTurn ?? false)
  /** The one open card. A carve still being set up starts on its size. */
  const [card, setCard] = useState<CarveCard | null>(was.setupDone ? null : 'size')
  const toggleCard = (c: CarveCard) => setCard((cur) => (cur === c ? null : c))

  // ---- carve settings (stored in mm) --------------------------------------
  const [stepOverride, setStepOverride] = useState<number | null>(was.stepOverride ?? null)
  const [stockOverride, setStockOverride] = useState<number | null>(was.stockOverride ?? null)
  const [marginMm, setMarginMm] = useState(was.marginMm ?? 12)
  // Every moment clears its waste (pockets): there is no outline-only carve to choose any more.
  const [outputs, setOutputs] = useState({ contour: was.outputs?.contour ?? false, toolpath: was.outputs?.toolpath ?? true, pocket: true as const })
  /**
   * Manual depth passes (an Origin without Auto Pass or Bench Pilot): every cut as a stack of
   * shapes `passMm` apart. Remembered: it is about the user's machine, not this model.
   */
  const [manualPasses, setManualPasses] = useState(() => was.manualPasses ?? readPref(PASSES_KEY) === '1')
  const [passMm, setPassMm] = useState(() => {
    const v = was.passMm ?? Number(readPref(PASS_MM_KEY))
    return v > 0 ? v : DEFAULT_PASS_MM
  })
  useEffect(() => writePref(PASSES_KEY, manualPasses ? '1' : '0'), [manualPasses])
  useEffect(() => writePref(PASS_MM_KEY, String(passMm)), [passMm])
  const passStep = manualPasses ? passMm : 0

  // ---- results -----------------------------------------------------------
  const [computing, setComputing] = useState(false)
  const [progress, setProgress] = useState(0)
  const [planError, setPlanError] = useState<string | null>(null)
  const [surface, setSurface] = useState<CarvedSurface | null>(null)
  const [viewMode, setViewMode] = useState<ViewMode>('finished')
  const [overlays, setOverlays] = useState<Overlays>({ model: false, paths: true, dims: true })
  const [anim, setAnim] = useState<AnimState>({ on: false, playing: false, speed: 10, run: 0 })
  const [animProgress, setAnimProgress] = useState(0)

  // ---- multi-side process plan --------------------------------------------
  const [msSides, setMsSides] = useState<SideId[]>(was.sides ?? [])
  // Stage bits default to the bits the user actually owns (a stage nothing owned can do
  // falls back to the catalogue). Changing the gallery later does not re-pick; the panel
  // is editable.
  const libOwned = useBitLibrary((s) => s.owned)
  const libCustom = useBitLibrary((s) => s.custom)
  const ownedPool = useMemo(() => ownedBits({ owned: libOwned, custom: libCustom }), [libOwned, libCustom])
  const [moments, setMoments] = useState<Moment[]>(() => {
    const kept = unpackMoments(was.moments ?? [], libCustom)
    return kept.length ? kept : autoMoments(ownedPool)
  })
  const [msAllowance, setMsAllowance] = useState(was.allowance ?? 1)
  const [msEngraveDepth, setMsEngraveDepth] = useState(was.engraveDepth ?? 1.5)
  const [msBridges, setMsBridges] = useState<TabSettings>(was.bridges ?? { count: 4, width: 10, height: 4, auto: true })
  /**
   * Sliding the bridges along the cut-out in a top-down view. The moves live here as a draft (spots
   * undefined: reset to auto) and only go into msBridges on Done, so the cut paths plan once, not
   * after every move. Null when not editing.
   */
  const [bridgeDraft, setBridgeDraft] = useState<{ spots: [number, number][] | undefined } | null>(null)
  const bridgeEdit = bridgeDraft !== null
  /** Cut the part out of the block on the last top/bottom face (false: leave it in, cut it free by hand). */
  const [msCutout, setMsCutout] = useState(was.cutout ?? true)
  /** Boards the block is split into (each a multi-sided job of its own). */
  const [msLayers, setMsLayers] = useState(was.layers ?? 1)
  /** Bit length lost to the collet and spindle (sets how deep a bit reaches). */
  const [holderMm, setHolderMm] = useState(was.holderMm ?? HOLDER_ALLOWANCE)
  const [msPlan, setMsPlan] = useState<LayeredPlan | null>(null)
  /** Each layer's finished part (its own frame), for the plan key they were built for. */
  const [parts, setParts] = useState<{ key: string; byLayer: Record<number, PartMesh | null> } | null>(null)
  /** Which layer, side and stage the Cuts view shows. */
  const [msSel, setMsSel] = useState<{ layer: number; side: SideId | null; stage: number }>({ layer: 0, side: null, stage: 0 })

  const L = (mm: number) => fmtLen(mm, units)

  // A right-click during a drag on a field's units puts these back.
  useScrubRestore(() => () => {
    setSizeMm(sizeMm)
    setBlock(block)
    setStepOverride(stepOverride)
    setStockOverride(stockOverride)
    setMarginMm(marginMm)
    setPassMm(passMm)
    setMoments(moments)
    setMsAllowance(msAllowance)
    setMsEngraveDepth(msEngraveDepth)
    setMsBridges(msBridges)
    setHolderMm(holderMm)
  })

  /** The file's natural size stood on each up axis, worked out once per axis. */
  const sizeOf = useMemo(() => {
    const cache = new Map<UpAxis, Vec3>()
    return (u: UpAxis) => {
      let v = cache.get(u)
      if (!v && raw) cache.set(u, (v = orientedSize(raw, modelUnit, u)))
      return v ?? { x: 0, y: 0, z: 0 }
    }
  }, [raw, modelUnit])
  /** 'block' goal: every way the model fits the block, largest first. */
  const fitOpts = useMemo(
    () => (goal === 'block' && raw ? fitOptions(raw, modelUnit, up, block, marginMm, allowSide, sizeOf) : []),
    [goal, raw, modelUnit, up, block, marginMm, allowSide, sizeOf],
  )
  const fit = goal === 'block' ? (fitPick && fitOpts.find((o) => sameOrientation(o.orient, fitPick))) || fitOpts[0] || null : null
  const placeUp = fit ? fit.orient.up : up
  const placeTurn = fit ? fit.orient.turn : sizeTurn
  const placeSize = goal === 'block' ? fit?.size ?? null : sizeMm
  const natural = useMemo(() => (raw ? orientedSize(raw, modelUnit, up, sizeTurn) : null), [raw, modelUnit, up, sizeTurn])
  // A block too small for the model (inside its margin) places nothing.
  const placed = useMemo(
    () => (raw && (goal !== 'block' || placeSize) ? placeModel(raw, modelUnit, placeUp, placeSize, placeTurn) : null),
    [raw, goal, modelUnit, placeUp, placeSize, placeTurn],
  )
  /** Outer-shell voxel size at the current placement, mm (null for watertight models). */
  const shellVoxelMm = useMemo(() => {
    if (shellVoxel === null || !placed || !natural) return null
    const n = Math.max(natural.x, natural.y, natural.z)
    return n > 0 ? (shellVoxel * UNIT_MM[modelUnit] * Math.max(placed.size.x, placed.size.y, placed.size.z)) / n : null
  }, [shellVoxel, placed, natural, modelUnit])

  /** Set one extent. With the aspect lock on, the other two scale by the same factor. */
  function setDim(axis: keyof Vec3, v: number) {
    const cur = sizeMm ?? natural
    if (!cur || !(v > 0)) return
    const target = Math.max(v, 0.01)
    if (lockRatio && cur[axis] > 0) {
      const k = target / cur[axis]
      setSizeMm({ x: cur.x * k, y: cur.y * k, z: cur.z * k })
    } else {
      setSizeMm({ ...cur, [axis]: target })
    }
  }
  const H = placed?.size.z ?? 0
  const stepMm = stepOverride ?? 2
  // Fitted to a block, the stock is the block's full thickness.
  const stockMm = goal === 'block' ? block.z : stockOverride ?? H
  /** Stock under the model that the Bottom face has to clear, mm. */
  const extraStock = stockMm - H > MIN_STAGE ? stockMm - H : 0
  /** Viewer stock margin; each stage plan raises the margin to its own bit's reach itself. */
  const effMargin = Math.max(marginMm, 9)
  /** The blank the plan carves: the model and its margin all round, the stock thick. */
  const blank = placed ? { x: placed.size.x + 2 * marginMm, y: placed.size.y + 2 * marginMm, z: Math.max(stockMm, H) } : null
  /** 'block' goal: how much longer and wider the user's block is than the blank (mm). */
  const blockSpare = goal === 'block' && blank ? { x: Math.max(0, block.x - blank.x), y: Math.max(0, block.y - blank.y) } : null
  const stockSize = useMemo(
    () =>
      placed
        ? // While fitting, show the user's own block around the model.
          goal === 'block' && !setupDone
          ? { x: block.x, y: block.y, z: Math.max(block.z, 0.01) }
          : { x: placed.size.x + 2 * effMargin, y: placed.size.y + 2 * effMargin, z: Math.max(stockMm, 0.01) }
        : null,
    [placed, effMargin, stockMm, goal, setupDone, block],
  )

  // ---- multi-side analysis & planning -------------------------------------
  // The planner (grid analysis, mesh slicing, clipper booleans) runs in a worker so the page
  // never blocks; see multiSideClient. One run at a time — a new run cancels the old one.

  /** Which faces of the block have claimed work, from the last analysis. */
  const [analysis, setAnalysis] = useState<AnalysisMap | null>(null)

  const msKey = [
    file?.name ?? '',
    modelRev,
    modelUnit,
    placeUp,
    placeTurn ? 'turned' : '',
    placeSize ? `${placeSize.x.toFixed(6)}:${placeSize.y.toFixed(6)}:${placeSize.z.toFixed(6)}` : 'natural',
    msSides.join(','),
    moments.map((m) => `${m.bit.id}@${(m.stepDown ?? 0).toFixed(6)}`).join(';'),
    msAllowance.toFixed(6),
    msEngraveDepth.toFixed(6),
    stepMm.toFixed(6),
    marginMm.toFixed(6),
    stockMm.toFixed(6),
    msBridges.auto ? 'auto' : msBridges.count,
    msBridges.spots?.map(([x, y]) => `${x.toFixed(4)},${y.toFixed(4)}`).join(';') ?? '',
    msBridges.width.toFixed(6),
    msBridges.height.toFixed(6),
    msCutout ? 'cutout' : 'no-cutout',
    msLayers,
    holderMm.toFixed(6),
    outputs.contour ? 1 : 0,
    outputs.toolpath ? 1 : 0,
    outputs.pocket ? 1 : 0,
    passStep.toFixed(6),
    units,
  ].join('|')
  const msCurrent = !!msPlan && msPlan.key === msKey

  // Build the multi-sided plan (all enabled sides × all stages) whenever its inputs change,
  // off the main thread. The faces are picked once per model and way up, so user toggles stick
  // (resizing the model included).
  const clientRef = useRef<MultiSideClient | null>(null)
  const facesKey = `${modelRev}|${placeUp}|${placeTurn ? 1 : 0}`
  const facesKeyRef = useRef(facesKey)
  const hasExtra = extraStock > 0
  const hasExtraRef = useRef(hasExtra)
  useEffect(() => {
    facesKeyRef.current = facesKey
    hasExtraRef.current = hasExtra
  })
  /** Until the saved carve has been analysed once, its sides are the user's: nothing picks them again. */
  const keepSides = useRef(!!opened?.settings.sides.length)
  // Stock made thicker than the model: the Bottom face goes on to clear the extra (once, so the
  // user can still switch it off).
  useEffect(() => {
    if (hasExtra && !keepSides.current) setMsSides((cur) => (cur.length && !cur.includes('bottom') ? [...cur, 'bottom'] : cur))
  }, [hasExtra])
  const facesPickedFor = useRef<string | null>(null)
  const getClient = () => {
    if (!clientRef.current) {
      clientRef.current = createMultiSideClient({
        onAnalysis: (a) => {
          setAnalysis(a)
          const key = facesKeyRef.current
          if (facesPickedFor.current !== key) {
            facesPickedFor.current = key
            if (keepSides.current) {
              keepSides.current = false
              return
            }
            const on = defaultSides(a)
            setMsSides(hasExtraRef.current && !on.includes('bottom') ? [...on, 'bottom'] : on)
          }
        },
        onPlan: (p) => {
          setMsPlan(p)
          setParts({ key: p.key, byLayer: {} })
          setComputing(false)
        },
        onPart: (layer, mesh, key) => {
          setParts((cur) => (cur && cur.key === key ? { key, byLayer: { ...cur.byLayer, [layer]: mesh } } : cur))
        },
        onProgress: (f) => setProgress(f),
        onError: (message) => {
          setMsPlan(null)
          setPlanError(message)
          setComputing(false)
        },
      })
    }
    return clientRef.current
  }
  useEffect(
    () => () => {
      clientRef.current?.dispose()
      clientRef.current = null
      disposeThumbnails()
    },
    [],
  )

  useEffect(() => {
    if (!placed || !setupDone || !msSides.length) {
      // Nothing is planned until the cut paths are asked for (or with every face switched off).
      // The faces are still analysed, so the Sides card can say what there is to carve.
      clientRef.current?.cancel()
      setComputing(false)
      setMsPlan(null)
      setParts(null)
      setPlanError(null)
      setAnim((a) => (a.on ? { ...a, on: false, playing: false } : a))
      if (!placed) return
      const timer = window.setTimeout(() => getClient().run(placed, null), 250)
      return () => window.clearTimeout(timer)
    }
    setComputing(true)
    setProgress(0)
    setPlanError(null)
    // Debounce so a burst of settings edits plans once.
    const timer = window.setTimeout(() => {
      getClient().run(placed, {
        sides: msSides,
        bits: moments,
        finishAllowance: msAllowance,
        engraveDepth: msEngraveDepth,
        stepDown: stepMm,
        margin: marginMm,
        stockThickness: stockMm,
        holderAllowance: holderMm,
        bridges: msBridges,
        cutout: msCutout,
        layers: msLayers,
        outputs,
        passStep,
        units,
        key: msKey,
      })
    }, 250)
    return () => window.clearTimeout(timer)
    // The key captures every input; the closure reads the current values.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placed, msKey, setupDone])

  // Keep the preview selection inside the plan.
  useEffect(() => {
    if (!msPlan) return
    const layer = msPlan.layers.find((l) => l.index === msSel.layer) ?? msPlan.layers[0]
    if (!layer) return
    const cur = layer.plan.sides.find((s) => s.side === msSel.side)
    if (layer.index !== msSel.layer || !cur || msSel.stage >= cur.plans.length)
      setMsSel({ layer: layer.index, side: cur?.side ?? layer.plan.sides[0]?.side ?? null, stage: cur && msSel.stage < cur.plans.length ? msSel.stage : 0 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [msPlan])

  /** What the viewer shows: the whole part (its boards glued up), or the selected layer's side and stage. */
  const assembled = viewMode !== 'cuts' && !!msPlan
  const selLayer = msPlan && !assembled ? msPlan.layers.find((l) => l.index === msSel.layer) ?? msPlan.layers[0] ?? null : null
  const selSide = selLayer ? selLayer.plan.sides.find((s) => s.side === msSel.side) ?? selLayer.plan.sides[0] ?? null : null
  // The bridges as planned (auto count and places resolved), from the selected layer.
  const bridgeLayout = (selLayer ?? msPlan?.layers[0])?.plan.bridgeLayout ?? null
  const selStage = selSide ? Math.min(Math.max(0, msSel.stage), selSide.plans.length - 1) : 0
  const activePlan = selSide?.plans[selStage] ?? null
  const replayStep = useMemo<ReplayStep | null>(
    () => (selLayer && selSide ? { sides: selLayer.plan.sides, side: selLayer.plan.sides.indexOf(selSide), stage: selStage, placed: selLayer.placed } : null),
    [selLayer, selSide, selStage],
  )
  const activePlaced = selSide ? selSide.placed : placed
  const partsCurrent = !!parts && !!msPlan && parts.key === msPlan.key
  const partBusy = !!msPlan && msPlan.layers.some((l) => !partsCurrent || !(l.index in parts!.byLayer))
  const activeStockSize = useMemo(() => {
    if (!activePlaced) return null
    if (selSide) {
      return {
        x: selSide.placed.size.x + 2 * effMargin,
        y: selSide.placed.size.y + 2 * effMargin,
        z: Math.max(selSide.blockDepth, 0.01),
      }
    }
    return stockSize
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePlaced, selSide, effMargin, stockSize])
  /** The selected setup's stock face sits `faceOffset` above the model face. */
  const activeStockTop = selSide ? selSide.placed.size.z + selSide.faceOffset : undefined

  /**
   * Which model and setup the 3D view shows. The camera re-frames only when this changes, not on
   * every plan rebuild (cut paths), so the user's orbit and angle survive regeneration.
   */
  const viewFrameKey = [
    file?.name ?? '',
    modelRev,
    placeUp,
    placeTurn ? 1 : 0,
    selLayer?.index ?? 0,
    selSide?.side ?? 'top',
    activePlaced ? activePlaced.size.x.toFixed(3) + ':' + activePlaced.size.y.toFixed(3) + ':' + activePlaced.size.z.toFixed(3) : '',
  ].join('|')

  /** The mesh the view shows of a layer's part: in its block (bridges and frame) or freed. */
  const partFor = (m: PartMesh | null | undefined) => (m && viewMode === 'inBlock' && m.inBlock ? m.inBlock : (m ?? null))

  // Each layer's finished part is built in its piece's own frame: stack them back at their
  // heights in the model frame.
  const assembledPart = useMemo(() => {
    if (!partsCurrent || !msPlan) return null
    const meshes = msPlan.layers.map((l) => ({ l, m: partFor(parts!.byLayer[l.index]) })).filter((x) => x.m)
    if (!meshes.length) return null
    const positions = new Float32Array(meshes.reduce((a, x) => a + x.m!.positions.length, 0))
    const indices = new Uint32Array(meshes.reduce((a, x) => a + x.m!.indices.length, 0))
    let pv = 0
    let pi = 0
    for (const { l, m } of meshes) {
      const src = m!.positions
      for (let i = 0; i < src.length; i += 3) positions.set([src[i], src[i + 1], src[i + 2] + l.offsetZ], pv + i)
      for (let i = 0; i < m!.indices.length; i++) indices[pi + i] = m!.indices[i] + pv / 3
      pv += src.length
      pi += m!.indices.length
    }
    return { positions, indices }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parts, partsCurrent, msPlan, viewMode === 'inBlock'])

  const viewPart = assembled ? assembledPart : null

  // The finished surface follows the plan the viewer shows. It is the slow part of the preview
  // after the plan itself, so it runs async and a newer plan aborts it; the old surface stays up.
  const [carving, setCarving] = useState(false)
  useEffect(() => {
    if (!activePlan) {
      setSurface(null)
      return
    }
    const ctrl = new AbortController()
    setCarving(true)
    carvedSurface(activePlan, activePlan.bit, ctrl.signal)
      .then((s) => {
        if (ctrl.signal.aborted) return
        setSurface(s)
        setCarving(false)
      })
      .catch((e: unknown) => {
        if (ctrl.signal.aborted || e instanceof CarveCancelled) return
        setSurface(null)
        setCarving(false)
      })
    return () => ctrl.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePlan])

  // Every cut in the order it is run: board by board, side by side, fat bit first.
  const cutSteps = useMemo<CutStep[]>(
    () =>
      (msPlan?.layers ?? []).flatMap((l) =>
        l.plan.sides.flatMap((s) =>
          s.plans.map((plan, k) => {
            const { role, bit, depthFrom } = s.stages[k]
            return {
              layer: l.index,
              side: s.side,
              stage: k,
              where: msPlan!.layers.length > 1 ? `Board ${l.index + 1} · ${s.label}` : s.label,
              what: STAGE_LABEL[role],
              bit: bit.name,
              empty: !planCuts(plan).length,
              // From the stock face, as set on the machine.
              depth: isChannelCut(role) ? Math.max(plan.throughDepth, ...(plan.tabs?.bridgeDepths ?? [])) : (plan.layers[plan.layers.length - 1]?.depth ?? s.faceOffset + depthFrom),
            }
          }),
        ),
      ),
    [msPlan],
  )
  /** Files the export writes, as buildCutFiles counts them: one per cut, and one per bridge release. */
  const allSides = (msPlan?.layers ?? []).flatMap((l) => l.plan.sides)
  const releaseCount = allSides.reduce((n, s) => n + s.plans.filter((p, k) => s.stages[k].role === 'cutout' && p.shapes.length && p.tabs?.release.length).length, 0)
  const cutFileCount = allSides.reduce((n, s) => n + s.plans.filter((p) => p.shapes.length).length, 0) + releaseCount
  const stepFound = selSide ? cutSteps.findIndex((s) => s.layer === selLayer!.index && s.side === selSide.side && s.stage === selStage) : -1
  /** The cut on show; null while the whole part is. */
  const stepIndex = stepFound >= 0 ? stepFound : null
  function pickStep(i: number) {
    const s = cutSteps[i]
    if (!s) return
    setViewMode('cuts')
    setAnimProgress(0)
    setMsSel({ layer: s.layer, side: s.side, stage: s.stage })
  }
  function playCut() {
    if (stepIndex === null) pickStep(Math.max(0, cutSteps.findIndex((s) => !s.empty)))
    setAnimProgress(0)
    setAnim((a) => ({ ...a, on: true, playing: true, run: a.run + 1 }))
  }
  function pickView(v: ViewMode) {
    setAnim((a) => (a.on ? { ...a, on: false, playing: false } : a))
    if (v === 'cuts') pickStep(0)
    else setViewMode(v)
  }

  // Escape closes what is open (the animation, then the card), then the dialog; the arrows step
  // through the cuts. Neither while a text field has focus.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (customizing) return
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      // The bridge editor has keys of its own.
      if (bridgeEdit) return
      if (e.key === 'Escape') {
        if (anim.on) setAnim((a) => ({ ...a, on: false, playing: false }))
        else if (card) setCard(null)
        else onClose()
      } else if (stepIndex !== null && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        const next = stepIndex + (e.key === 'ArrowRight' ? 1 : -1)
        if (cutSteps[next]) {
          e.preventDefault()
          pickStep(next)
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const outlines: LayerOutline[] = useMemo(
    // The paths as they are cut: one that runs unchanged through several layers shows once, at the
    // depth it is cut to (with separate depth passes, once per pass). The model's own contours, one
    // per layer, only when they go into the files as guides: they are easily taken for cuts.
    () =>
      activePlan
        ? [
            ...(outputs.contour ? activePlan.layers.map((l) => ({ z: activePlan.modelH - l.depth, guide: l.guide, toolpath: [] })) : []),
            ...(activePlan.cuts ?? []).flatMap((c) =>
              c.contours.flatMap((k, i) => passDepths(c.from[i], c.depth, activePlan.passStep).map((depth) => ({ z: activePlan.modelH - depth, guide: [], toolpath: [k] }))),
            ),
          ]
        : [],
    [activePlan, outputs.contour],
  )

  async function loadFile(files: File[]) {
    setWoodDraft(null)
    const seq = ++loadSeq.current
    setError(null)
    setLoading(true)
    try {
      const { positions: read, name } = await readModelFiles(files)
      if (seq !== loadSeq.current) return
      // A model with no height (a flat sheet) has nothing to carve.
      const ext = orientedSize(read, 'mm', 'z')
      const sorted = [ext.x, ext.y, ext.z].sort((a, b) => a - b)
      if (!(sorted[2] > 0) || sorted[0] < sorted[2] * 1e-6) throw new Error(`${name} is flat (no thickness in one direction), so there is nothing to carve in 3D. For a 2D shape, import it as SVG in the studio.`)
      // Open meshes (game/render exports: single-sided panels, interiors) cannot be sliced by
      // winding; carve their outer shell instead.
      const shell = await outerShell(read)
      if (seq !== loadSeq.current) return
      const info: CarveModelInfo = {
        name,
        sig: meshSignature(shell.positions),
        extents: extentsOf(read),
        shellVoxel: shell.solidified ? shell.voxel : null,
        inAccount: false,
      }
      keepModel(info, shell.positions, seq)
      // The saved carve's model, added again: every setting stays, and the plan picks up from it.
      if (modelMissing && modelInfo) {
        setOtherModel(!sameModel(modelInfo, info))
        setRaw(shell.positions)
        setShellVoxel(info.shellVoxel)
        setFile({ name })
        setModelInfo(info)
        setModelMissing(false)
        setModelRev((r) => r + 1)
        return
      }
      const d = defaultsFor(name)
      keepSides.current = false
      setModelInfo(info)
      setOtherModel(false)
      onName?.(name.replace(/\.[^.]+$/, ''))
      setRaw(shell.positions)
      setShellVoxel(shell.solidified ? shell.voxel : null)
      setFile({ name })
      setModelUnit(guessUnit(shell.positions, d.unit))
      setUp(d.up)
      setStockOverride(null)
      setSizeMm(null)
      setSizeTurn(false)
      setFitPick(null)
      setSetupDone(false)
      setCard('size')
      setViewMode('finished')
      setModelRev((r) => r + 1)
    } catch (e) {
      if (seq === loadSeq.current) setError(e instanceof Error ? e.message : String(e))
    } finally {
      if (seq === loadSeq.current) setLoading(false)
    }
  }

  /** Keep the model for next time: on this device, and in the account when it is light. */
  function keepModel(info: CarveModelInfo, positions: Float32Array, seq: number) {
    if (!onSave || !fitsDevice(positions)) return
    void putModel({ id: modelKey(info.sig), name: info.name, positions }).then(
      ({ inAccount }) => seq === loadSeq.current && inAccount && setModelInfo((m) => (m?.sig === info.sig ? { ...m, inAccount } : m)),
      () => {
        /* no room, or no IndexedDB: it lasts this session, and is asked for next time */
      },
    )
  }

  // Fetch the saved carve's model, from this device or the account.
  const fetchModel = useCallback(async (info: CarveModelInfo) => {
    const seq = ++loadSeq.current
    const [m] = await getModels([modelKey(info.sig)]).catch(() => [])
    if (seq !== loadSeq.current) return false
    setLoading(false)
    setModelMissing(!m)
    if (!m) return false
    setRaw(m.positions)
    setModelRev((r) => r + 1)
    return true
  }, [])
  useEffect(() => {
    const info = opened?.model
    let off = () => {}
    if (info) {
      void fetchModel(info).then((ok) => {
        // Opened on a new device, the carve can be here before its model is: take it when it lands.
        if (!ok && info.inAccount && !syncSettled()) {
          off = subscribeDesigns(() => {
            if (modelWaiting.current) void fetchModel(info).then((got) => got && off())
          })
        }
      })
    }
    // Models no saved carve uses any more.
    const cancel = onSave
      ? onceSettled(() => void pruneModels('carve:', new Set([...modelsUsed(listToolDesigns('carve')), ...(usedModel.current ? [usedModel.current] : [])]), true).catch(() => {}))
      : () => {}
    return () => {
      off()
      cancel()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const modelWaiting = useRef(false)
  const usedModel = useRef<string | null>(null)
  useEffect(() => {
    modelWaiting.current = modelMissing && !loading
    usedModel.current = modelInfo ? modelKey(modelInfo.sig) : null
  })

  // ---- saving --------------------------------------------------------------
  // Everything the cut paths come from, reported on each change (the page autosaves it).
  const settings: CarveSettings = {
    wood: packWood(wood),
    goal,
    setupDone,
    modelUnit,
    up,
    sizeMm,
    lockRatio,
    block,
    allowSide,
    fitPick,
    sizeTurn,
    stepOverride,
    stockOverride,
    marginMm,
    outputs: { contour: outputs.contour, toolpath: outputs.toolpath },
    manualPasses,
    passMm,
    sides: msSides,
    moments: packMoments(moments),
    allowance: msAllowance,
    engraveDepth: msEngraveDepth,
    bridges: msBridges,
    cutout: msCutout,
    layers: msLayers,
    holderMm,
  }
  const [thumb, setThumb] = useState<CarveThumb | null>(() => (opened?.thumb && opened.thumbKey ? { key: opened.thumbKey, url: opened.thumb } : null))
  const partsDone = msCurrent && partsCurrent && !!msPlan && msPlan.layers.every((l) => parts!.byLayer[l.index]) && viewMode !== 'inBlock'
  const wantThumb = !modelInfo || !placed ? null : setupDone ? (partsDone ? thumbKey(modelInfo.sig, settings, true) : null) : thumbKey(modelInfo.sig, settings, false)
  useEffect(() => {
    if (!onSave || !wantThumb || thumb?.key === wantThumb || !placed) return
    const one = partsDone ? (assembledPart ?? parts!.byLayer[msPlan!.layers[0].index]) : null
    const url = one ? renderThumbnail(one.positions, one.indices, true, 120, 'image/webp', wood) : renderThumbnail(placed.positions, null, !!wood, 120, 'image/webp', wood)
    if (url) setThumb({ key: wantThumb, url })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantThumb])
  const state = JSON.stringify({ v: 1, model: modelInfo, settings, thumb: thumb?.url ?? null, thumbKey: thumb?.key ?? null } satisfies SavedCarve)
  const onSaveRef = useRef(onSave)
  useEffect(() => {
    onSaveRef.current = onSave
  })
  useEffect(() => onSaveRef.current?.(state), [state])

  function resetModel() {
    loadSeq.current++
    keepSides.current = false
    setModelInfo(null)
    setModelMissing(false)
    setOtherModel(false)
    setThumb(null)
    setRaw(null)
    setShellVoxel(null)
    setFile(null)
    setSetupDone(false)
    setMsPlan(null)
    setParts(null)
    setAnalysis(null)
    setPlanError(null)
    setError(null)
    setLoading(false)
  }

  /** A switch of goal keeps the model as it is now: its size becomes the target size, or its blank the block. */
  function pickGoal(g: CarveGoal) {
    if (placed) {
      if (g === 'block' && blank) {
        setBlock({ x: blank.x, y: blank.y, z: blank.z })
        setFitPick({ up: placeUp, turn: placeTurn })
        // A model the size goal stood another way up than the file's stays that way.
        if (placeUp !== up) setAllowSide(true)
      } else {
        setUp(placeUp)
        setSizeTurn(placeTurn)
        setSizeMm({ ...placed.size })
        setStockOverride(block.z)
      }
    }
    setGoal(g)
  }

  function finishSetup() {
    if (!placed) return
    setViewMode('finished')
    setCard(null)
    setSetupDone(true)
  }

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault()
    setDragOver(false)
    const fs = [...e.dataTransfer.files]
    if (fs.length) void loadFile(fs)
  }

  function add() {
    if (!msPlan || !file || !msCurrent || msPlan.shapes.length === 0) return
    const baseName = file.name.replace(/\.[^.]+$/, '')
    const nl = msPlan.layers.length
    const ns = msPlan.layers.reduce((a, l) => a + l.plan.sides.length, 0)
    const group: Omit<Group, 'id'> = {
      name: `3D Carve – ${baseName} – ${nl > 1 ? `${nl} layers, ` : ''}${ns} side${ns === 1 ? '' : 's'}`,
      source: '3d',
      info: msPlan.info,
    }
    onImport({ group, shapes: msPlan.shapes })
    onClose()
  }

  const baseName = file ? file.name.replace(/\.[^.]+$/, '') : ''

  /** Export state: null idle, 'saving', or the last result line. */
  const [exportMsg, setExportMsg] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)
  const canUse = !computing && msCurrent && !!msPlan && msPlan.shapes.length > 0
  async function exportFiles() {
    if (!msPlan || !placed || !canUse) return
    setExporting(true)
    setExportMsg(null)
    try {
      const files = buildCutFiles(msPlan, { baseName, margin: marginMm, units, model: placed, passStep })
      const where = await saveCutFiles(files, baseName)
      setExportMsg(`${files.length - 1} cut files and the cut sheet saved to ${where}`)
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) setExportMsg(`Export failed: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setExporting(false)
    }
  }

  // Bridge positions: edits are a draft until Done, which commits them (one plan rebuild).
  const startBridgeEdit = () => setBridgeDraft({ spots: msBridges.spots })
  const finishBridgeEdit = () => {
    const draft = bridgeDraft
    setBridgeDraft(null)
    if (draft && draft.spots !== msBridges.spots) setMsBridges((b) => ({ ...b, spots: draft.spots }))
  }
  // Losing the plan's bridges (another model) ends the edit too, so a draft is never left uncommitted.
  useEffect(() => {
    if (!setupDone && bridgeDraft) finishBridgeEdit()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setupDone])
  const view: CarveView = {
    finished: viewMode !== 'cuts',
    inBlock: viewMode === 'inBlock',
    carved: viewMode === 'cuts',
    model: !customizing && overlays.model,
    layers: overlays.paths,
    dims: overlays.dims,
  }

  // The fit options' tiles: the model turned each way (scale doesn't change the picture).
  const fitKeys = fitOpts.map((o) => `${o.orient.up}|${o.orient.turn ? 1 : 0}`).join(',')
  const fitThumbs = useMemo(() => {
    const out: Record<string, string> = {}
    if (!raw || !fitKeys) return out
    for (const k of fitKeys.split(',')) {
      const [u, t] = k.split('|')
      out[k] = renderThumbnail(placeModel(raw, modelUnit, u as UpAxis, null, t === '1').positions, null, false, 96)
    }
    return out
  }, [raw, modelUnit, fitKeys])
  /** The block is bigger than the blank: the carve sits centred on it. */
  const spareBlock = !!blockSpare && (blockSpare.x > 0.5 || blockSpare.y > 0.5)
  const sideFacesOn = msSides.filter((sd) => sd !== 'top' && sd !== 'bottom')

  // ---- what to know before cutting ------------------------------------------
  const notes: string[] = [
    ...(otherModel ? ['This file is not the size of the model this carve was made with. Your settings were kept: check them before cutting.'] : []),
    ...(spareBlock && blank
      ? [
          setupDone && sideFacesOn.length
            ? `The ${sideFacesOn.map((sd) => SIDE_LABEL[sd]).join(', ')} setups measure from a ${L(blank.x)} × ${L(blank.y)} blank: trim the block to that size before carving them.`
            : `The carve takes ${L(blank.x)} × ${L(blank.y)} of the block, centred on it.`,
        ]
      : []),
    ...(msPlan?.warnings ?? []),
    ...(shellVoxelMm !== null ? [`This mesh is not watertight, so its outer shell is carved. Details finer than about ${L(shellVoxelMm)} are smoothed.`] : []),
    ...(onSave && raw && modelInfo && isAccountSpace() && !modelInfo.inAccount
      ? [`This model is too large for your account. The carve’s settings are saved there${fitsDevice(raw) ? ' and the model stays on this device' : ''}: on another device, add the file again to carry on.`]
      : []),
  ]
  const narrowest = msCurrent ? (msPlan?.narrowest ?? null) : null
  const splitTo = msCurrent ? (msPlan?.splitTo ?? null) : null
  const toFix = (planError ? 1 : 0) + (narrowest !== null ? 1 : 0) + (splitTo !== null ? 1 : 0)
  const noteCount = toFix + notes.length

  const setBoards = (n: number) => setMsLayers(Math.max(1, Math.min(20, Math.round(n) || 1)))
  const bitProps = { L, moments, onMoments: setMoments, narrowestMm: narrowest, ownedBits: ownedPool, catalogue: BITS }
  const started = !!raw
  const openCard = started && !bridgeEdit && !(card === 'notes' && !noteCount) ? card : null

  // The bar wraps on a narrow view: its height tells the card how far to stand above it.
  const barRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const bar = barRef.current
    const main = bar?.parentElement
    if (!bar || !main) return
    const ro = new ResizeObserver(() => main.style.setProperty('--c3d-bar-h', `${bar.offsetHeight}px`))
    ro.observe(bar)
    return () => ro.disconnect()
  }, [started, bridgeEdit, customizing])

  const cardBody = (c: CarveCard): ReactNode => {
    switch (c) {
      case 'size':
        return (
          <SizeCard
            units={units}
            L={L}
            goal={goal}
            onGoal={pickGoal}
            size={placed?.size ?? null}
            onDim={setDim}
            lockRatio={lockRatio}
            onLockRatio={setLockRatio}
            onOriginalSize={sizeMm ? () => setSizeMm(null) : null}
            blank={blank}
            block={block}
            onBlock={(axis, v) => v > 0 && setBlock((b) => ({ ...b, [axis]: v }))}
            fitOpts={fitOpts}
            fitPick={fit?.orient ?? null}
            fitThumbs={fitThumbs}
            onFit={setFitPick}
            allowSide={allowSide}
            onAllowSide={(on) => {
              setAllowSide(on)
              setFitPick(null)
            }}
            up={up}
            onUp={(u) => {
              setUp(u)
              setSizeMm(null)
              setFitPick(null)
            }}
            modelUnit={modelUnit}
            onModelUnit={(u) => {
              setModelUnit(u)
              setSizeMm(null)
            }}
            stockMm={stockMm}
            onStock={setStockOverride}
            marginMm={marginMm}
            onMargin={setMarginMm}
            onOtherFile={() => fileInputRef.current?.click()}
          />
        )
      case 'sides':
        return (
          <SidesCard
            L={L}
            analysis={selLayer?.plan.analysis ?? analysis}
            enabled={msSides}
            extraStock={extraStock}
            onToggle={(s) => setMsSides((cur) => (cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s]))}
          />
        )
      case 'bits':
        return <BitsCard {...bitProps} units={units} onAuto={() => setMoments(autoMoments(ownedPool))} />
      case 'bridges':
        return (
          <BridgesCard
            units={units}
            bridges={msBridges}
            onBridges={setMsBridges}
            planned={bridgeLayout ? bridgeLayout.spots.length : null}
            cutout={msCutout}
            onCutout={setMsCutout}
            onEdit={bridgeLayout ? startBridgeEdit : null}
          />
        )
      case 'order':
        return <OrderCard L={L} steps={cutSteps} current={stepIndex} onPick={pickStep} />
      case 'fine':
        return (
          <FineCard
            units={units}
            L={L}
            stepDown={stepMm}
            onStepDown={setStepOverride}
            allowance={msAllowance}
            onAllowance={setMsAllowance}
            engraveDepth={msEngraveDepth}
            onEngraveDepth={setMsEngraveDepth}
            boards={msLayers}
            onBoards={setBoards}
            boardMm={Math.max(stockMm, H) / msLayers}
            holderMm={holderMm}
            onHolder={setHolderMm}
            reachMm={msPlan?.layerLimit ?? null}
          />
        )
      case 'export':
        return (
          <ExportCard
            units={units}
            L={L}
            ready={canUse}
            busy={computing}
            files={cutFileCount}
            release={releaseCount > 0}
            sides={new Set(cutSteps.map((s) => s.where)).size}
            exporting={exporting}
            message={exportMsg}
            onExport={() => void exportFiles()}
            onAdd={add}
            passes={manualPasses}
            onPasses={setManualPasses}
            passMm={passMm}
            onPassMm={setPassMm}
            guides={outputs.contour}
            onGuides={(on) => setOutputs({ ...outputs, contour: on })}
            outlines={outputs.toolpath}
            onOutlines={(on) => setOutputs({ ...outputs, toolpath: on })}
          />
        )
      case 'notes':
        return (
          <NotesCard
            error={planError}
            notes={notes}
            actions={
              <>
                {splitTo !== null && (
                  <div className="c3d-warn c3d-split">
                    <span>The block is too deep for your bits. Carve it as {splitTo} boards and glue them up after.</span>
                    <button type="button" className="ss-btn ss-btn--sm ss-btn--primary" onClick={() => setBoards(splitTo)}>
                      Split into {splitTo} boards
                    </button>
                  </div>
                )}
                <NarrowNote {...bitProps} />
              </>
            }
          />
        )
    }
  }

  const status = !setupDone
    ? null
    : computing
      ? `Working out the cuts… ${Math.round(progress * 100)}%`
      : planError
        ? planError
        : !msSides.length
        ? 'Pick a side to carve'
        : assembled && partBusy
          ? 'Building the finished part…'
          : carving && !anim.on
            ? 'Updating…'
            : null

  return (
    <div className={'ss-dialog c3d-dialog' + (menuButton ? ' has-launcher' : '')} role="dialog" aria-label="3D Carve">
      {loading && <LoadingDomino withOverlay passThrough />}
      {menuButton && <div className="app-launcher">{menuButton}</div>}
      <input
        ref={fileInputRef}
        type="file"
        accept={MODEL_ACCEPT}
        multiple
        hidden
        onChange={(e) => {
          const fs = [...(e.target.files ?? [])]
          if (fs.length) void loadFile(fs)
          e.target.value = ''
        }}
      />
      <div
        className={'ss-dialog__main c3d-main' + (customizing ? ' is-wood' : '')}
        onDragOver={(e) => {
          e.preventDefault()
          setDragOver(true)
        }}
        onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setDragOver(false)}
        onDrop={onDrop}
      >
        {!started ? (
          <div className="c3d-start">
            {modelInfo ? (
              <ResumeModel name={modelInfo.name} thumb={thumb?.url ?? null} opening={!modelMissing} />
            ) : (
              <h1 className="ss-dialog__title">3D Carve</h1>
            )}
            {(!modelInfo || modelMissing) && (
              <>
                <button type="button" className={'ss-dropzone c3d-drop' + (dragOver ? ' is-over' : '')} onClick={() => fileInputRef.current?.click()}>
                  <IconCarveSize size={32} />
                  <strong>{loading ? 'Loading model…' : `Drop ${modelInfo ? modelInfo.name : 'a 3D model'} here, or click to choose`}</strong>
                  <span className="ss-muted">{MODEL_FORMATS_LABEL}</span>
                </button>
                {error && <p className="c3d-error">{error}</p>}
                {modelInfo && (
                  <button type="button" className="ss-btn ss-btn--sm" onClick={resetModel}>
                    Use another model
                  </button>
                )}
              </>
            )}
          </div>
        ) : activePlaced && activeStockSize ? (
          <Viewer3D
            positions={activePlaced.positions}
            wood={woodDraft ?? wood}
            boardOffset={selLayer?.offsetZ ?? 0}
            customize={customizing ? woodPreview : null}
            frameKey={viewFrameKey}
            modelSize={activePlaced.size}
            stockSize={activeStockSize}
            stockTop={activeStockTop}
            outlines={outlines}
            surface={surface}
            part={viewPart}
            show={view}
            step={replayStep}
            anim={customizing ? { ...anim, playing: false } : anim}
            onAnimProgress={setAnimProgress}
            onAnimComplete={() => setAnim((a) => ({ ...a, playing: false }))}
            dimLabels={{ x: `W ${L(activePlaced.size.x)}`, y: `L ${L(activePlaced.size.y)}`, z: `H ${L(activePlaced.size.z)}` }}
          />
        ) : (
          <div className="c3d-start">
            <h2 className="c3d-start__title">The model doesn't fit this block</h2>
            <p className="ss-muted">Inside a {L(marginMm)} border all round, the block has no room left. Enter a larger block or a smaller border.</p>
          </div>
        )}

        {started && dragOver && <div className="c3d-dropover">Drop to use this model instead</div>}

        {bridgeDraft && bridgeLayout && (
          <BridgeEditor
            layout={bridgeLayout}
            spots={bridgeDraft.spots ?? bridgeLayout.spots}
            custom={bridgeDraft.spots !== undefined}
            units={units}
            busy={computing}
            onChange={(spots) => setBridgeDraft({ spots })}
            onReset={() => setBridgeDraft({ spots: undefined })}
            onDone={finishBridgeEdit}
          />
        )}

        {woodDraft && (
          <WoodCustomize
            wood={woodDraft}
            units={units}
            view={<Choices label="Preview" value={woodPreview} options={[['part', 'Part'], ['blank', 'Blank']]} onChange={setWoodPreview} />}
            onChange={setWoodDraft}
            onCancel={() => setWoodDraft(null)}
            onDone={() => {
              setWood(woodDraft)
              setWoodDraft(null)
            }}
          />
        )}

        {!bridgeEdit && !customizing && (
          <div className="c3d-top">
            {msPlan && (
              <div className="ss-seg c3d-viewtoggle" role="group" aria-label="View">
                {VIEWS.map(([v, label, title]) => (
                  <button key={v} type="button" title={title} aria-pressed={viewMode === v} onClick={() => viewMode !== v && pickView(v)}>
                    {label}
                  </button>
                ))}
              </div>
            )}
            {started && <span className="ss-muted c3d-top__info">{baseName}</span>}
            <div className="c3d-top__end">
              {started && noteCount > 0 && (
                <button type="button" className={'ss-btn c3d-notesbtn' + (toFix ? ' is-warn' : '')} aria-pressed={card === 'notes'} onClick={() => toggleCard('notes')}>
                  <IconWarning size={16} />
                  {toFix ? `${toFix} to fix` : `${noteCount} note${noteCount === 1 ? '' : 's'}`}
                </button>
              )}
              {onUnitsChange && <UnitsSeg units={units} onChange={onUnitsChange} />}
              {started && setupDone && (
                <button type="button" className="ss-btn ss-btn--primary" aria-pressed={card === 'export'} onClick={() => toggleCard('export')}>
                  Export
                </button>
              )}
            </div>
          </div>
        )}

        {started && !bridgeEdit && !customizing && (
          <>
            {/* As the Systainer Insert's rail: a click gives its focus back, so the tool's name doesn't stay up. */}
            <nav
              className="canvas-action-menu ladder c3d-rail"
              aria-label="Tools"
              onClick={(e) => {
                if (e.detail > 0) (e.target as HTMLElement).closest('button')?.blur()
              }}
            >
              {RAIL.map((t, i) => (
                <HoverButton key={t.id} style={rung(i)} label={t.label} className="rail-btn" active={openCard === t.id} pressed={openCard === t.id} onClick={() => toggleCard(t.id)}>
                  {t.icon}
                </HoverButton>
              ))}
              {activePlaced && activeStockSize && (
                <HoverButton style={rung(RAIL.length)} label="Customize" className="rail-btn" onClick={() => {
                  setWoodPreview('part')
                  setWoodDraft(wood ?? DEFAULT_WOOD)
                }}>
                  <IconCustomize />
                </HoverButton>
              )}
            </nav>
            {openCard && (
              <div className="c3d-dock">
                <Card key={openCard} title={CARD_TITLE[openCard]} onClose={() => setCard(null)}>
                  {cardBody(openCard)}
                </Card>
              </div>
            )}
            {(status || error) && (
              <div className={'c3d-status' + (error ? ' is-error' : '')} role="status">
                {error ?? status}
                {error && (
                  <button type="button" className="c3d-iconbtn" aria-label="Dismiss" onClick={() => setError(null)}>
                    <IconClose size={12} />
                  </button>
                )}
              </div>
            )}
            <div ref={barRef} className="action-bar c3d-bar" role="toolbar" aria-label="Cuts">
              <CarveBar
                created={setupDone}
                canCreate={!!placed}
                onCreate={finishSetup}
                steps={cutSteps}
                step={stepIndex}
                onStep={pickStep}
                onOrder={() => setCard('order')}
                anim={anim}
                onAnim={setAnim}
                progress={animProgress}
                onProgress={setAnimProgress}
                onPlay={playCut}
                overlays={overlays}
                onOverlays={setOverlays}
              />
            </div>
          </>
        )}
      </div>
    </div>
  )
}
