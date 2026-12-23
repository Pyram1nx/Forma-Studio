// Full-screen "3D Carve" dialog: load a model, preview the process plan, add toolpaths to the
// design. The plan is always multi-sided: the block is carved from the faces that need it, each
// in process stages (rough → detail → engrave), with the outline cut through the stock and
// bridges holding the part in the block between flips.
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react'
import type { Group, ImportPayload, Units } from '../../model/types'
import { fmtLen, fromUnits, toUnits } from '../../model/factory'
import { IconLink, IconUnlink, IconPause, IconPlay, IconRestart } from '../../ui/icons'
import { NumField } from '../../editor/Panels'
import { useScrubRestore } from '../../state/scrubRestore'
import { GoalPicker, ResumeModel, WizardSteps } from './SetupWizard'
import { GOAL_LABEL, type CarveGoal } from './goal'
import { fitOptions, orientationLabel, sameOrientation, type BlockOrientation } from './fitBlock'
import { CarveCancelled, type TabSettings } from './carvePlan'
import { outerShell } from './solidify'
import { MODEL_ACCEPT, MODEL_FORMATS_LABEL, UNIT_MM, defaultsFor, guessUnit, orientedSize, placeModel, readModelFiles, type ModelUnit, type UpAxis, type Vec3 } from './loadModel'
import { carvedSurface, type CarvedSurface } from './finishedSurface'
import { Field, NumInput } from './fields'
import MultiSidePanel from './MultiSidePanel'
import BridgeEditor from './BridgeEditor'
import { autoMoments, defaultSides, MIN_STAGE, STAGE_LABEL, type Moment } from './multiSide'
import { ownedBits, useBitLibrary } from '../bitlibrary/library'
import { createMultiSideClient, type AnalysisMap, type MultiSideClient } from './multiSideClient'
import type { PartMesh } from './finishedPart'
import type { LayeredPlan } from './layers'
import { BITS, HOLDER_ALLOWANCE } from './bits'
import { sideFrame, SIDE_LABEL, type SideId } from './sideAnalysis'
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
import Viewer3D, { type AnimState, type CarveView, type LayerOutline } from './Viewer3D'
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

const VIEW_TITLE: Partial<Record<keyof CarveView, string>> = {
  finished: 'The finished part: every side carved',
  inBlock: 'The part still in its block after the last setup, held by the bridges — cut them off to free it',
  carved: 'The selected stage alone, on uncut stock',
}

export interface Carve3DDialogProps {
  units: Units
  onClose: () => void
  onImport: (p: ImportPayload) => void
  /** The tool page's units picker; this tool has no settings dropdown for it yet. */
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

  // ---- setup wizard (see SetupWizard) --------------------------------------
  /** null: step 1, the goal is still to be chosen. */
  const [goal, setGoal] = useState<CarveGoal | null>(was.goal ?? null)
  /** Step 3 confirmed: only then is the carve planned. */
  const [setupDone, setSetupDone] = useState(was.setupDone ?? false)
  /** The user's block (mm, W = x, L = y, T = z) for the 'block' goal. */
  const [block, setBlock] = useState<Vec3>(() => was.block ?? (units === 'in' ? { x: 12 * 25.4, y: 8 * 25.4, z: 2 * 25.4 } : { x: 300, y: 200, z: 50 }))
  /** The fit may lay the model on a side, not only turn it on the bench. */
  const [allowSide, setAllowSide] = useState(was.allowSide ?? false)
  /** The orientation picked from the fit options; null (or no longer offered) = the largest fit. */
  const [fitPick, setFitPick] = useState<BlockOrientation | null>(was.fitPick ?? null)
  /** 'size' goal: the model's quarter turn, kept when switching over from a turned block fit. */
  const [sizeTurn, setSizeTurn] = useState(was.sizeTurn ?? false)
  useScrubRestore(() => () => {
    setSizeMm(sizeMm)
    setBlock(block)
  })
  /** Step 1 reopened ("Back" or "Change") with a model already loaded. */
  const [goalOpen, setGoalOpen] = useState(false)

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
  const [show, setShow] = useState<CarveView>({ finished: true, inBlock: false, carved: false, model: false, layers: false, dims: true })
  const [anim, setAnim] = useState<AnimState>({ on: false, playing: false, speed: 10, run: 0 })
  const [animProgress, setAnimProgress] = useState(0)
  const scrubResume = useRef(false)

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
  /** Which layer (or the glued-up block, 'all'), side and stage the 3D preview shows. */
  const [msSel, setMsSel] = useState<{ layer: number | 'all'; side: SideId | null; stage: number }>({ layer: 0, side: null, stage: 0 })

  const toU = (mm: number) => toUnits(mm, units)
  const fromU = (v: number) => fromUnits(v, units)
  const L = (mm: number) => fmtLen(mm, units)
  const dec = units === 'in' ? 3 : 2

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
  // off the main thread. Chip auto-selection runs once per placed model so user toggles stick.
  const clientRef = useRef<MultiSideClient | null>(null)
  const placedRef = useRef(placed)
  const hasExtra = extraStock > 0
  const hasExtraRef = useRef(hasExtra)
  useEffect(() => {
    placedRef.current = placed
    hasExtraRef.current = hasExtra
  })
  /** Until the saved carve has been planned once, its sides are the user's: nothing picks them again. */
  const keepSides = useRef(!!opened?.settings.setupDone && opened.settings.sides.length > 0)
  // Stock made thicker than the model: the Bottom face goes on to clear the extra (once, so the
  // user can still switch it off).
  useEffect(() => {
    if (hasExtra && !keepSides.current) setMsSides((cur) => (cur.length && !cur.includes('bottom') ? [...cur, 'bottom'] : cur))
  }, [hasExtra])
  const chipDefaultsFor = useRef<Float32Array | null>(null)
  const getClient = () => {
    if (!clientRef.current) {
      clientRef.current = createMultiSideClient({
        onAnalysis: (a) => {
          setAnalysis(a)
          const pos = placedRef.current?.positions ?? null
          if (pos && chipDefaultsFor.current !== pos) {
            chipDefaultsFor.current = pos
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
    // Nothing is planned until the setup is done.
    if (!placed || !setupDone) {
      clientRef.current?.cancel()
      setComputing(false)
      setMsPlan(null)
      setParts(null)
      setAnim((a) => (a.on ? { ...a, on: false, playing: false } : a))
      return
    }
    if (!msSides.length) {
      // Every face switched off: still analyse, so the chips light up for a new model.
      setMsPlan(null)
      setComputing(false)
      getClient().run(placed, null)
      return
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
    if (msSel.layer === 'all' && msPlan.layers.length > 1) return
    const layer = msPlan.layers.find((l) => l.index === msSel.layer) ?? msPlan.layers[0]
    if (!layer) return
    const cur = layer.plan.sides.find((s) => s.side === msSel.side)
    if (layer.index !== msSel.layer || !cur || msSel.stage >= cur.plans.length)
      setMsSel({ layer: layer.index, side: cur?.side ?? layer.plan.sides[0]?.side ?? null, stage: cur && msSel.stage < cur.plans.length ? msSel.stage : 0 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [msPlan])

  /** What the viewer shows: the glued-up block, or the selected layer's side and stage. */
  const assembled = msSel.layer === 'all' && !!msPlan && msPlan.layers.length > 1
  const selLayer = msPlan && !assembled ? msPlan.layers.find((l) => l.index === msSel.layer) ?? msPlan.layers[0] ?? null : null
  const selSide = selLayer ? selLayer.plan.sides.find((s) => s.side === msSel.side) ?? selLayer.plan.sides[0] ?? null : null
  // The bridges as planned (auto count and places resolved), from the selected layer.
  const bridgeLayout = (selLayer ?? msPlan?.layers[0])?.plan.bridgeLayout ?? null
  const bridgeCount = bridgeLayout ? bridgeLayout.spots.length : msBridges.auto ? 0 : msBridges.count
  const selStage = selSide ? Math.min(Math.max(0, msSel.stage), selSide.plans.length - 1) : 0
  const activePlan = selSide?.plans[selStage] ?? null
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
    msSel.layer,
    selSide?.side ?? '',
    activePlaced ? activePlaced.size.x.toFixed(3) + ':' + activePlaced.size.y.toFixed(3) + ':' + activePlaced.size.z.toFixed(3) : '',
  ].join('|')

  /** The mesh the view shows of a layer's part: in its block (bridges and frame) or freed. */
  const partFor = (m: PartMesh | null | undefined) => (m && show.inBlock && m.inBlock ? m.inBlock : (m ?? null))

  // Each layer's finished part is built in its piece's own frame. The glued-up block stacks
  // every layer's part back at its height in the model frame.
  const assembledPart = useMemo(() => {
    if (!partsCurrent || !msPlan || msPlan.layers.length < 2) return null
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
  }, [parts, partsCurrent, msPlan, show.inBlock])

  // One layer: turn its part to the side being viewed, so it lines up with that setup's stock,
  // paths and animation.
  const viewPart = useMemo(() => {
    if (assembled) return assembledPart
    const mesh = partsCurrent && selLayer ? partFor(parts!.byLayer[selLayer.index]) : null
    if (!mesh || !selLayer || !selSide) return null
    const { toSide } = sideFrame(selSide.side, selLayer.placed)
    const src = mesh.positions
    const out = new Float32Array(src.length)
    for (let i = 0; i < src.length; i += 3) out.set(toSide(src[i], src[i + 1], src[i + 2]), i)
    return { positions: out, indices: mesh.indices }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assembled, assembledPart, parts, partsCurrent, selLayer, selSide, show.inBlock])

  // Tile pictures: each layer (its finished part once built, else its piece of the model), and
  // the selected layer's sides, each turned that side up.
  const layerThumbs = useMemo(() => {
    const out: Record<string, string> = {}
    if (!msPlan) return out
    for (const l of msPlan.layers) {
      const m = partsCurrent ? parts!.byLayer[l.index] : null
      out[l.index] = m ? renderThumbnail(m.positions, m.indices, true) : renderThumbnail(l.placed.positions, null, false)
    }
    if (msPlan.layers.length > 1) {
      const allDone = partsCurrent && msPlan.layers.every((l) => parts!.byLayer[l.index])
      out.all = allDone && assembledPart ? renderThumbnail(assembledPart.positions, assembledPart.indices, true) : placed ? renderThumbnail(placed.positions, null, false) : ''
    }
    return out
  }, [msPlan, parts, partsCurrent, assembledPart, placed])
  const sideThumbs = useMemo(() => {
    const out: Record<string, string> = {}
    if (!selLayer) return out
    const m = partsCurrent ? parts!.byLayer[selLayer.index] : null
    for (const s of selLayer.plan.sides) {
      if (m) {
        const { toSide } = sideFrame(s.side, selLayer.placed)
        const pos = new Float32Array(m.positions.length)
        for (let i = 0; i < pos.length; i += 3) pos.set(toSide(m.positions[i], m.positions[i + 1], m.positions[i + 2]), i)
        out[s.side] = renderThumbnail(pos, m.indices, true)
      } else out[s.side] = renderThumbnail(s.placed.positions, null, false)
    }
    return out
  }, [selLayer, parts, partsCurrent])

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

  // Escape closes the dialog, but not while a text field has focus.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const outlines: LayerOutline[] = useMemo(
    // The guides layer by layer, the paths as they are cut: a path that runs unchanged through
    // several layers shows once, at the depth it is cut to.
    () =>
      activePlan
        ? [
            ...activePlan.layers.map((l) => ({ z: activePlan.modelH - l.depth, guide: l.guide, toolpath: [] })),
            ...(activePlan.cuts ?? []).map((c) => ({ z: activePlan.modelH - c.depth, guide: [], toolpath: c.contours })),
          ]
        : [],
    [activePlan],
  )

  async function loadFile(files: File[]) {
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
  const partsDone = msCurrent && partsCurrent && !!msPlan && msPlan.layers.every((l) => parts!.byLayer[l.index]) && !show.inBlock
  const wantThumb = !modelInfo || !placed ? null : setupDone ? (partsDone ? thumbKey(modelInfo.sig, settings, true) : null) : thumbKey(modelInfo.sig, settings, false)
  useEffect(() => {
    if (!onSave || !wantThumb || thumb?.key === wantThumb || !placed) return
    const one = partsDone ? (assembledPart ?? parts!.byLayer[msPlan!.layers[0].index]) : null
    const url = one ? renderThumbnail(one.positions, one.indices, true, 120, 'image/webp') : renderThumbnail(placed.positions, null, false, 120, 'image/webp')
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

  /**
   * Step 1's choice. With a model already loaded it goes straight on to step 3, and a switch of
   * goal keeps the model as it is now: its size becomes the target size, or its blank the block.
   */
  function pickGoal(g: CarveGoal) {
    if (raw && goal && g !== goal && placed) {
      if (g === 'block' && blank) {
        setBlock({ x: blank.x, y: blank.y, z: blank.z })
        setFitPick({ up: placeUp, turn: placeTurn })
        // A model the size goal stood another way up than the file's stays that way.
        if (placeUp !== up) setAllowSide(true)
      } else if (g === 'size') {
        setUp(placeUp)
        setSizeTurn(placeTurn)
        setSizeMm({ ...placed.size })
        setStockOverride(goal === 'block' ? block.z : null)
      }
    }
    setGoal(g)
    setGoalOpen(false)
    setSetupDone(false)
  }

  /** Back to step 1, keeping the model. */
  function openGoals() {
    setGoalOpen(true)
    setSetupDone(false)
  }

  function finishSetup() {
    if (!placed) return
    setShow({ finished: true, inBlock: false, carved: false, model: false, layers: false, dims: true })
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

  /** Setup step: 1 goal, 2 model, 3 size or block; 4 = set up, planning. */
  const step: 1 | 2 | 3 | 4 = goalOpen || !goal ? 1 : !raw ? 2 : !setupDone ? 3 : 4

  // Bridge positions: edits are a draft until Done, which commits them (one plan rebuild).
  const startBridgeEdit = () => setBridgeDraft({ spots: msBridges.spots })
  const finishBridgeEdit = () => {
    const draft = bridgeDraft
    setBridgeDraft(null)
    if (draft && draft.spots !== msBridges.spots) setMsBridges((b) => ({ ...b, spots: draft.spots }))
  }
  // Leaving the positions step ends the edit too, so a draft is never left uncommitted.
  useEffect(() => {
    if (step !== 4 && bridgeDraft) finishBridgeEdit()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step])
  /** While setting up, the preview is the model in its stock and nothing else. */
  const view: CarveView = step === 3 ? { finished: false, inBlock: false, carved: false, model: true, layers: false, dims: true } : show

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

  return (
    <div className={'ss-dialog c3d-dialog' + (menuButton ? ' has-launcher' : '')} role="dialog" aria-label="3D Carve">
      {(loading || computing || carving || partBusy) && <LoadingDomino withOverlay passThrough />}
      <div className="ss-dialog__header">
        {menuButton && <div className="app-launcher c3d-launcher">{menuButton}</div>}
        <h1 className="ss-dialog__title">3D Carve</h1>
        {onUnitsChange && (
          <div className="ss-seg ss-seg--units c3d-units" role="group" aria-label="Units">
            {(['in', 'mm'] as const).map((u) => (
              <button key={u} type="button" aria-pressed={units === u} className={units === u ? 'is-active' : ''} onClick={() => onUnitsChange(u)}>
                {u}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="ss-dialog__body">
        <div className="ss-dialog__main">
          {step === 1 ? (
            <GoalPicker current={goal} onPick={pickGoal} hasModel={!!raw} />
          ) : step >= 3 && !activePlaced ? (
            <div className="c3d-wizard">
              <WizardSteps step={3} goal={goal} />
              <h2 className="c3d-wizard__title">The model doesn't fit this block</h2>
              <p className="ss-muted c3d-wizard__lead">
                Inside a {L(marginMm)} border all round, the block has no room left. Enter a larger block or a smaller border.
              </p>
            </div>
          ) : step >= 3 && activePlaced && activeStockSize ? (
            <>
              <Viewer3D
                positions={activePlaced.positions}
                frameKey={viewFrameKey}
                modelSize={activePlaced.size}
                stockSize={activeStockSize}
                stockTop={activeStockTop}
                outlines={outlines}
                surface={surface}
                part={viewPart}
                show={view}
                plan={activePlan}
                anim={anim}
                onAnimProgress={setAnimProgress}
                onAnimComplete={() => setAnim((a) => ({ ...a, playing: false }))}
                dimLabels={{ x: `W ${L(activePlaced.size.x)}`, y: `L ${L(activePlaced.size.y)}`, z: `H ${L(activePlaced.size.z)}` }}
              />
              <div className="c3d-overlay">
                <span className="ss-badge">{baseName}</span>
                <span className="ss-muted">
                  {L(activePlaced.size.x)} × {L(activePlaced.size.y)} × {L(activePlaced.size.z)}
                </span>
                {step === 3 && goal === 'block' && (
                  <span className="ss-muted">
                    in a {L(block.x)} × {L(block.y)} × {L(block.z)} block
                  </span>
                )}
                {assembled && <span className="ss-badge">All layers · glued up</span>}
                {selSide && (
                  <span className="ss-badge">
                    {msPlan && msPlan.layers.length > 1 && selLayer ? `Layer ${selLayer.index + 1} · ` : ''}
                    {selSide.label} · {selSide.stages[selStage]?.moment ? `Moment ${selSide.stages[selStage].moment} · ` : ''}{STAGE_LABEL[selSide.stages[selStage]?.role ?? 'detail']} · {selSide.stages[selStage]?.bit.name ?? ''}
                    {selSide.freeing ? ' · bridges' : ''}
                  </span>
                )}
                {step === 4 && (
                <div className="ss-seg c3d-viewtoggle" role="group" aria-label="3D view">
                  {(
                    [
                      ['finished', 'Finished'],
                      ['inBlock', 'In block'],
                      ['carved', 'Stage'],
                      ['model', 'Model'],
                      ['layers', 'Paths'],
                      ['dims', 'Dims'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={show[key]}
                      title={VIEW_TITLE[key]}
                      onClick={() =>
                        // Finished and Stage are two views of the solid: one at a time. In block
                        // is the finished part before it comes out, so it brings Finished along.
                        setShow((s) => ({
                          ...s,
                          [key]: !s[key],
                          ...(key === 'finished' && !s.finished ? { carved: false } : {}),
                          ...(key === 'finished' && s.finished ? { inBlock: false } : {}),
                          ...(key === 'inBlock' && !s.inBlock ? { finished: true, carved: false } : {}),
                          ...(key === 'carved' && !s.carved ? { finished: false, inBlock: false } : {}),
                        }))
                      }
                    >
                      {label}
                    </button>
                  ))}
                </div>
                )}
                {step === 4 && show.finished && show.inBlock && viewPart && (
                  <span className="ss-muted">
                    {!msCutout
                      ? 'No cut-out: the part stays in its block, held by the frame and the bridges — cut it free yourself'
                      : bridgeCount > 0
                      ? `Still in the block: ${bridgeCount} bridge${bridgeCount === 1 ? '' : 's'} hold${bridgeCount === 1 ? 's' : ''} the part — cut ${bridgeCount === 1 ? 'it' : 'them'} off and sand flush`
                      : 'No bridges: the part comes loose at the cut-out'}
                  </span>
                )}
                {(computing || carving) && show.carved && surface && <span className="ss-muted c3d-updating">updating…</span>}
                {(computing || partBusy) && show.finished && <span className="ss-muted c3d-updating">{viewPart ? 'updating…' : 'building finished part…'}</span>}
              </div>
              {step === 4 && bridgeDraft && bridgeLayout && (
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
              {msPlan && msPlan.layers.length > 0 && (
                // Layers stacked downwards; the selected layer's sides fold out to its right.
                <div className="c3d-stack" role="group" aria-label="layers and sides">
                  {msPlan.layers.length > 1 && (
                    <div className="c3d-stack__row">
                      <button
                        type="button"
                        className={'c3d-tile' + (assembled ? ' is-on' : '')}
                        aria-pressed={assembled}
                        title="Every layer, glued up"
                        onClick={() => setMsSel((cur) => ({ ...cur, layer: 'all' }))}
                      >
                        {layerThumbs.all && <img src={layerThumbs.all} alt="" />}
                        <span>All</span>
                      </button>
                    </div>
                  )}
                  {msPlan.layers.map((l) => {
                    const on = !assembled && selLayer?.index === l.index
                    return (
                      <div className="c3d-stack__row" key={l.index}>
                        <button
                          type="button"
                          className={'c3d-tile' + (on ? ' is-on' : '')}
                          aria-pressed={on}
                          title={`Layer ${l.index + 1}: ${L(l.z1 - l.z0)} board`}
                          onClick={() => setMsSel((cur) => ({ layer: l.index, side: cur.side, stage: cur.stage }))}
                        >
                          {layerThumbs[l.index] && <img src={layerThumbs[l.index]} alt="" />}
                          <span>{msPlan.layers.length > 1 ? `Layer ${l.index + 1}` : 'Block'}</span>
                        </button>
                        {on && (
                          // Remounts per layer, so the sides fold out again on every switch.
                          <div className="c3d-stack__sides" key={`${msPlan.key}-${l.index}`}>
                            {l.plan.sides.map((sd, i) => (
                              <button
                                key={sd.side}
                                type="button"
                                className={'c3d-tile c3d-tile--side' + (selSide?.side === sd.side ? ' is-on' : '')}
                                aria-pressed={selSide?.side === sd.side}
                                style={{ animationDelay: `${i * 70}ms` }}
                                title={`${sd.label}: ${sd.stages.map((x) => `${STAGE_LABEL[x.role]} (${x.bit.name})`).join(' → ')}`}
                                onClick={() => setMsSel({ layer: l.index, side: sd.side, stage: selSide?.side === sd.side ? selStage : 0 })}
                              >
                                {sideThumbs[sd.side] && <img src={sideThumbs[sd.side]} alt="" />}
                                <span>{sd.label}</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
              {step === 4 && (
              <div className="c3d-animbar">
                {anim.on ? (
                  <>
                    <button
                      type="button"
                      className="ss-btn-round c3d-animbar__btn"
                      aria-label={anim.playing ? 'Pause' : 'Play'}
                      onClick={() => {
                        // Play after the end starts a fresh run.
                        if (!anim.playing && animProgress >= 1) setAnimProgress(0)
                        setAnim((a) => ({ ...a, playing: !a.playing, run: !a.playing && animProgress >= 1 ? a.run + 1 : a.run }))
                      }}
                    >
                      {anim.playing ? <IconPause size={16} /> : <IconPlay size={16} />}
                    </button>
                    <button
                      type="button"
                      className="ss-btn-round c3d-animbar__btn"
                      aria-label="Restart"
                      onClick={() => {
                        setAnimProgress(0)
                        setAnim((a) => ({ ...a, playing: true, run: a.run + 1 }))
                      }}
                    >
                      <IconRestart size={16} />
                    </button>
                    <input
                      type="range"
                      className="c3d-animbar__scrub"
                      aria-label="Cut position"
                      min={0}
                      max={1000}
                      step={1}
                      value={Math.round(animProgress * 1000)}
                      style={{ ['--p' as string]: `${animProgress * 100}%` }}
                      onPointerDown={() => {
                        scrubResume.current = anim.playing
                        setAnim((a) => (a.playing ? { ...a, playing: false } : a))
                      }}
                      onChange={(e) => {
                        const f = Number(e.target.value) / 1000
                        setAnimProgress(f)
                        setAnim((a) => ({ ...a, seek: { f, n: (a.seek?.n ?? 0) + 1 } }))
                      }}
                      onPointerUp={() => {
                        if (scrubResume.current && animProgress < 1) setAnim((a) => ({ ...a, playing: true }))
                        scrubResume.current = false
                      }}
                    />
                    <span className="c3d-animbar__pct">{(animProgress * 100).toFixed(1)}%</span>
                    <div className="ss-seg" role="group" aria-label="animation speed">
                      {[1, 10, 50, 200].map((x) => (
                        <button key={x} type="button" aria-pressed={anim.speed === x} onClick={() => setAnim((a) => ({ ...a, speed: x }))}>
                          {x}×
                        </button>
                      ))}
                    </div>
                    <input
                      type="range"
                      className="c3d-animbar__speed"
                      aria-label="Animation speed"
                      title={`${+anim.speed.toPrecision(3)}×`}
                      min={0}
                      max={1000}
                      value={Math.round((Math.log(anim.speed / 0.1) / Math.log(5000)) * 1000)}
                      onChange={(e) => {
                        const speed = 0.1 * Math.pow(5000, Number(e.target.value) / 1000)
                        setAnim((a) => ({ ...a, speed: +speed.toPrecision(3) }))
                      }}
                    />
                    <button type="button" className="ss-btn ss-btn--sm" onClick={() => setAnim((a) => ({ ...a, on: false, playing: false }))}>
                      Done
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="ss-btn ss-btn--sm"
                    disabled={!activePlan || activePlan.layers.length === 0}
                    onClick={() => {
                      setAnimProgress(0)
                      setAnim((a) => ({ ...a, on: true, playing: true, run: a.run + 1 }))
                    }}
                  >
                    <IconPlay size={14} /> Animate cut
                  </button>
                )}
              </div>
              )}
            </>
          ) : (
            <div className="c3d-wizard c3d-wizard--drop">
              {modelInfo ? (
                <ResumeModel name={modelInfo.name} thumb={thumb?.url ?? null} opening={!modelMissing} />
              ) : (
                <>
                  <WizardSteps step={2} goal={goal} />
                  <h2 className="c3d-wizard__title">{goal === 'block' ? 'Which model goes in the block?' : 'Which model are you making?'}</h2>
                </>
              )}
            {(!modelInfo || modelMissing) && (
              <>
            <div
              className={`ss-dropzone c3d-drop${dragOver ? ' is-over' : ''}`}
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault()
                setDragOver(true)
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={onDrop}
            >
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
              <strong>{loading ? 'Loading model…' : modelInfo ? `Drop ${modelInfo.name} here` : 'Drop a 3D model here'}</strong>
              <span className="ss-muted">{MODEL_FORMATS_LABEL}. A .gltf with its .bin: drop both, or the folder zipped. Click to choose.</span>
              {error && <span className="c3d-error">{error}</span>}
            </div>
              <div className="c3d-wizard__foot">
                <button type="button" className="ss-btn ss-btn--sm" onClick={modelInfo ? resetModel : () => setGoal(null)}>
                  {modelInfo ? 'Use another model' : 'Back'}
                </button>
              </div>
              </>
            )}
            </div>
          )}
        </div>

        {step >= 3 && (
        <aside className="ss-dialog__side c3d-side">
          {step === 3 ? (
            <WizardSteps step={3} goal={goal} />
          ) : (
            goal && (
              <div className="c3d-row c3d-row--between c3d-goalrow">
                <span className="ss-badge">{GOAL_LABEL[goal]}</span>
                <button type="button" className="ss-btn ss-btn--sm" onClick={openGoals}>
                  Change
                </button>
              </div>
            )
          )}

          {raw && goal === 'size' && (
            <div className="c3d-section">
              <div className="ss-section-title">{step === 3 ? 'how big should it be?' : 'model'}</div>
              <Field label="model units">
                <select className="ss-select" value={modelUnit} onChange={(e) => {
                    setModelUnit(e.target.value as ModelUnit)
                    setSizeMm(null)
                  }}>
                  <option value="mm">millimetres (mm)</option>
                  <option value="cm">centimetres (cm)</option>
                  <option value="in">inches (in)</option>
                  <option value="m">metres (m)</option>
                </select>
              </Field>
              <Field label="up axis">
                <select className="ss-select" value={up} onChange={(e) => {
                    setUp(e.target.value as UpAxis)
                    setSizeMm(null)
                  }}>
                  <option value="z">Z up</option>
                  <option value="y">Y up</option>
                  <option value="-y">-Y up</option>
                  <option value="x">X up</option>
                </select>
              </Field>
              {placed && (
                <Field label="finished size">
                  <div className="size-fields">
                    <div className="size-fields__inputs">
                      <NumField label="Width" adorn="W" value={placed.size.x} units={units} onCommit={(v) => setDim('x', v)} />
                      <NumField label="Length" adorn="L" value={placed.size.y} units={units} onCommit={(v) => setDim('y', v)} />
                      <NumField label="Height" adorn="H" value={placed.size.z} units={units} onCommit={(v) => setDim('z', v)} />
                    </div>
                    <button
                      type="button"
                      className={'lock-ratio' + (lockRatio ? ' is-active' : '')}
                      aria-pressed={lockRatio}
                      aria-label="Lock aspect ratio"
                      title="Lock aspect ratio"
                      onClick={() => setLockRatio(!lockRatio)}
                    >
                      {lockRatio ? <IconLink size={18} /> : <IconUnlink size={18} />}
                    </button>
                  </div>
                </Field>
              )}
              {step === 3 && (
                <Field label="border around the part">
                  <NumInput value={toU(marginMm)} onChange={(v) => setMarginMm(fromU(v))} decimals={dec} suffix={units} ariaLabel="border around the part" />
                </Field>
              )}
              {blank && (
                <span className="c3d-need">
                  Stock needed: at least{' '}
                  <strong>
                    {L(blank.x)} × {L(blank.y)} × {L(blank.z)}
                  </strong>
                </span>
              )}
              <div className="c3d-row c3d-row--between">
                {sizeMm ? (
                  <button type="button" className="ss-btn ss-btn--sm" onClick={() => setSizeMm(null)}>
                    Original Size
                  </button>
                ) : (
                  <span className="ss-muted">original size</span>
                )}
                <button type="button" className="ss-btn ss-btn--sm" onClick={resetModel}>
                  Other File
                </button>
              </div>
            </div>
          )}

          {raw && goal === 'block' && (
            <div className="c3d-section">
              <div className="ss-section-title">{step === 3 ? 'your block of wood' : 'block'}</div>
              <Field label="block size">
                <div className="size-fields">
                  <div className="size-fields__inputs">
                    <NumField label="Block width" adorn="W" value={block.x} units={units} onCommit={(v) => v > 0 && setBlock((b) => ({ ...b, x: v }))} />
                    <NumField label="Block length" adorn="L" value={block.y} units={units} onCommit={(v) => v > 0 && setBlock((b) => ({ ...b, y: v }))} />
                    <NumField label="Block thickness" adorn="T" value={block.z} units={units} onCommit={(v) => v > 0 && setBlock((b) => ({ ...b, z: v }))} />
                  </div>
                </div>
              </Field>
              {step === 3 && (
                <Field label="border around the part">
                  <NumInput value={toU(marginMm)} onChange={(v) => setMarginMm(fromU(v))} decimals={dec} suffix={units} ariaLabel="border around the part" />
                </Field>
              )}
              <Field label="model's up axis">
                <select className="ss-select" value={up} onChange={(e) => {
                    setUp(e.target.value as UpAxis)
                    setFitPick(null)
                  }}>
                  <option value="z">Z up</option>
                  <option value="y">Y up</option>
                  <option value="-y">-Y up</option>
                  <option value="x">X up</option>
                </select>
              </Field>
              <label className="ss-check">
                <input
                  type="checkbox"
                  checked={allowSide}
                  onChange={(e) => {
                    setAllowSide(e.target.checked)
                    setFitPick(null)
                  }}
                />
                may lie on its side to come out larger
              </label>
              {fitOpts.length > 0 && (
                <Field label="how it sits in the block">
                  <div className="c3d-fits" role="group" aria-label="how the model sits in the block">
                    {fitOpts.map((o, i) => {
                      const k = `${o.orient.up}|${o.orient.turn ? 1 : 0}`
                      const on = !!fit && sameOrientation(fit.orient, o.orient)
                      return (
                        <button
                          key={k}
                          type="button"
                          className={'c3d-fit' + (on ? ' is-on' : '')}
                          aria-pressed={on}
                          title={`${orientationLabel(o)}: ${L(o.size.x)} × ${L(o.size.y)} × ${L(o.size.z)}`}
                          onClick={() => setFitPick(o.orient)}
                        >
                          <span className="c3d-fit__img">{fitThumbs[k] && <img src={fitThumbs[k]} alt="" />}</span>
                          <span className="c3d-fit__name">{orientationLabel(o)}</span>
                          <span className="c3d-fit__meta">{i === 0 ? 'largest' : `${Math.round((o.scale / fitOpts[0].scale) * 100)}% as big`}</span>
                        </button>
                      )
                    })}
                  </div>
                </Field>
              )}
              {placed ? (
                <span className="c3d-need">
                  The model comes out{' '}
                  <strong>
                    {L(placed.size.x)} × {L(placed.size.y)} × {L(placed.size.z)}
                  </strong>
                </span>
              ) : (
                <span className="c3d-error">The block has no room for the model inside a {L(marginMm)} border.</span>
              )}
              {spareBlock && blank && (
                <span className={step === 4 && sideFacesOn.length ? 'c3d-warn' : 'ss-muted c3d-note'}>
                  {step === 4 && sideFacesOn.length
                    ? `The ${sideFacesOn.map((sd) => SIDE_LABEL[sd]).join(', ')} setups measure from a ${L(blank.x)} × ${L(blank.y)} blank: trim the block to that size before carving them.`
                    : `The carve takes ${L(blank.x)} × ${L(blank.y)} of the block, centred on it.`}
                </span>
              )}
              <div className="c3d-row c3d-row--between">
                <span />
                <button type="button" className="ss-btn ss-btn--sm" onClick={resetModel}>
                  Other File
                </button>
              </div>
            </div>
          )}

          {shellVoxelMm !== null && (
            <span className="ss-muted c3d-note">
              This mesh is not watertight, so its outer shell is carved. Details finer than about {L(shellVoxelMm)} are
              smoothed.
            </span>
          )}
          {otherModel && (
            <span className="c3d-warn">This file is not the size of the model this carve was made with. Your settings were kept: check them before cutting.</span>
          )}
          {onSave && raw && modelInfo && isAccountSpace() && !modelInfo.inAccount && (
            <span className="ss-muted c3d-note">
              This model is too large for your account. The carve’s settings are saved there{fitsDevice(raw) ? ' and the model stays on this device' : ''}: on another device, add the file again to carry on.
            </span>
          )}
          {error && <span className="c3d-error">{error}</span>}

          {step === 3 && (
            <div className="c3d-row c3d-row--between c3d-setupfoot">
              <button type="button" className="ss-btn ss-btn--sm" onClick={openGoals}>
                Back
              </button>
              <button type="button" className="ss-btn ss-btn--primary" disabled={!placed} onClick={finishSetup}>
                Create cut paths
              </button>
            </div>
          )}

          {step === 4 && placed && (
            <MultiSidePanel
              units={units}
              analysis={selLayer?.plan.analysis ?? analysis}
              enabled={msSides}
              onToggleSide={(s) => setMsSides((cur) => (cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s]))}
              moments={moments}
              onMoments={setMoments}
              narrowestMm={msCurrent ? msPlan?.narrowest ?? null : null}
              ownedBits={ownedPool}
              catalogue={BITS}
              allowance={msAllowance}
              engraveDepth={msEngraveDepth}
              stepDown={stepMm}
              onStepDown={(v) => v > 0 && setStepOverride(fromU(v))}
              stockMm={stockMm}
              onStock={(v) => (goal === 'block' ? v > 0 && setBlock((b) => ({ ...b, z: fromU(v) })) : setStockOverride(fromU(v)))}
              marginMm={marginMm}
              extraStock={extraStock}
              onMargin={setMarginMm}
              onAllowance={setMsAllowance}
              onEngraveDepth={setMsEngraveDepth}
              bridges={msBridges}
              onBridges={setMsBridges}
              cutout={msCutout}
              onCutout={setMsCutout}
              bridgesPlanned={bridgeLayout ? bridgeLayout.spots.length : null}
              editingBridges={bridgeEdit}
              onEditBridges={bridgeLayout ? () => (bridgeEdit ? finishBridgeEdit() : startBridgeEdit()) : null}
              layerPlan={selLayer?.plan ?? null}
              layerLabel={msPlan && msPlan.layers.length > 1 && selLayer ? `Layer ${selLayer.index + 1} of ${msPlan.layers.length}` : null}
              warnings={msPlan?.warnings ?? []}
              shapesCount={msPlan?.shapes.length ?? 0}
              layers={msLayers}
              onLayers={(n) => setMsLayers(Math.max(1, Math.min(20, Math.round(n) || 1)))}
              splitTo={msPlan?.splitTo ?? null}
              layerLimitMm={msPlan?.layerLimit ?? null}
              boardMm={Math.max(stockMm, H) / msLayers}
              holderMm={holderMm}
              onHolder={(v) => v >= 0 && setHolderMm(fromU(v))}
              planCurrent={msCurrent}
              computing={computing}
              progress={progress}
              selected={{ side: selSide?.side ?? null, stage: selStage }}
              onSelect={(side, stage) => setMsSel((cur) => ({ ...cur, side, stage }))}
              L={L}
              toU={toU}
              fromU={fromU}
              dec={dec}
            />
          )}

          {step === 4 && (
            <div className="c3d-section">
              <div className="ss-section-title">outputs</div>
              <label className="ss-check">
                <input type="checkbox" checked={outputs.contour} onChange={(e) => setOutputs({ ...outputs, contour: e.target.checked })} />
                model contours (guide)
              </label>
              <label className="ss-check">
                <input type="checkbox" checked={outputs.toolpath} onChange={(e) => setOutputs({ ...outputs, toolpath: e.target.checked })} />
                outline toolpaths (on line)
              </label>
              <label className="ss-check" title="For an Origin without Auto Pass or Bench Pilot: every cut comes as a stack of shapes, one per depth pass.">
                <input type="checkbox" checked={manualPasses} onChange={(e) => setManualPasses(e.target.checked)} />
                stack depth passes (no Auto Pass)
              </label>
              {manualPasses && (
                <>
                  <Field label="depth per pass">
                    <NumInput value={toU(passMm)} onChange={(v) => v > 0 && setPassMm(fromU(v))} decimals={dec} suffix={units} ariaLabel="depth per pass" />
                  </Field>
                  <div className="c3d-guide">
                    <strong>Cutting stacked passes on the Origin</strong>
                    <span>
                      Every cut comes as a stack of identical shapes, each {L(passMm)} deeper than the one before, so you never
                      retype a depth. Auto Pass and Bench Pilot step down by themselves — leave this off if you have them.
                    </span>
                    <ol>
                      <li>Hover the stack and press the select button: each press picks the next shape in the stack.</li>
                      <li>Watch the depth on screen and stop at the shallowest pass you haven't cut (pass 1 first).</li>
                      <li>Cut it, then select again for the next pass, until the stack's last (deepest) pass is done.</li>
                    </ol>
                  </div>
                </>
              )}

              {planError && <div className="c3d-error">{planError}</div>}
            </div>
          )}

          {step === 4 && (
            <div className="c3d-section c3d-actions">
              <div className="c3d-two">
                <button
                  type="button"
                  className="ss-btn ss-btn--primary"
                  disabled={!canUse || exporting}
                  title="One SVG per moment, numbered in cut order and named after the side and bit, plus a cut sheet. Every file of a side shares the block outline, so they line up when you change bits."
                  onClick={() => void exportFiles()}
                >
                  {exporting ? 'Saving…' : 'Export cut files'}
                </button>
                <button type="button" className="ss-btn" disabled={!canUse} title="Put every moment's paths on the studio canvas, one sheet per side" onClick={add}>
                  Add to Design
                </button>
              </div>
              {exportMsg && <span className={exportMsg.startsWith('Export failed') ? 'c3d-error' : 'ss-muted c3d-note'}>{exportMsg}</span>}
            </div>
          )}
        </aside>
        )}
      </div>
    </div>
  )
}
