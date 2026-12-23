// Multi-sided carving: the planner that flips the block.
//
// A model inside a stock block is carved from several of the block's six faces; between setups
// the block is flipped, and bridges keep the part sitting in the block at the same position the
// whole time. Which faces need work comes from analyzeSides (each face's waste
// columns, see sideAnalysis.ts). Each face is then carved in PROCESS STAGES: a roughing bit with a large
// step-down clears the bulk and leaves a finish allowance on every wall and floor, a finer bit
// takes the finishing pass over the whole face down to the final surface (it also reaches
// whatever the roughing bit was too big for), and an engraving V-bit adds the finest detail near
// the bottom. Every stage is a CarvePlan over its own depth range (carvePlan.startDepth), so the
// shape outputs stay per-layer and can be previewed and animated exactly like a single-sided plan.
//
// Depths of every setup are measured from that setup's STOCK face: the plan top sits `faceOffset`
// above the model face (the block margin on the four side faces, the extra stock thickness under
// the model on the bottom face).
//
// The part is cut out of the block exactly once, by a cut-out stage on the last carved vertical
// face: an outside cut along the model's silhouette through the whole block, with bridges at the
// far side. The bridges are reserved before any setup is planned and are keep-out material for
// every setup, so no later pass (or earlier one, on the opposite face) cuts them.
import type { Contour, Shape, Units } from '../../model/types'
import { fmtLen, shapeFromWorld } from '../../model/factory'
import { boolean, offsetContours, signedArea, strokeOutline } from '../../geometry/offset'
import { coneHeight, reachDepth, BITS, ORIGIN_MAX_DEPTH, type Bit } from './bits'
import {
  buildCarvePlan,
  CarveCancelled,
  depthGrid,
  samplesPerLayer,
  bridgeSplit,
  releaseCuts,
  type CarvePlan,
  type KeepOut,
  type PlanContext,
  type TabSettings,
} from './carvePlan'
import type { PlacedModel } from './loadModel'
import { autoCount, bestPlaces, mainLoopIndex, pointAt, project, toLoop } from './bridgeLayout'
import { analyzeSides, SIDE_LABEL, SIDE_ORDER, rotateToSide, sideFrame, type SideAnalysis, type SideId } from './sideAnalysis'
import { createMeshSlicer, yieldFrame, type SliceResult } from './slicer'

export { SIDE_LABEL, SIDE_ORDER }
export type { SideId }

/**
 * 'cutout' frees the part (on the last top/bottom face). 'channel' is the same cut from the face
 * opposite it: the cut-out's slots, cut down to the underside of the bridges (and to meet the
 * cut-out when that can't reach through the block).
 */
export type StageRole = 'rough' | 'refine' | 'detail' | 'engrave' | 'cutout' | 'channel'

export const STAGE_LABEL: Record<StageRole, string> = { rough: 'Rough', refine: 'Refine', detail: 'Detail', engrave: 'Engrave', cutout: 'Cut out', channel: 'Channel' }

/** The stages that cut the cut-out's channel (no layers of their own). */
export const isChannelCut = (role: StageRole) => role === 'cutout' || role === 'channel'

/**
 * One MOMENT of the process: a bit and how it steps down. A face is carved moment by moment, fat
 * bit first: it clears the bulk, each finer bit after it takes what the coarser ones could not
 * reach, and V-bits engrave last. The bit travels with the settings (not just its id), so bits
 * the user defined themselves plan exactly like catalogue bits.
 */
export interface Moment {
  bit: Bit
  /** Step-down for this moment, mm. Default: the job's step-down (the first moment goes coarser). */
  stepDown?: number
}

/** Bit ids per stage role; null = stage off. The old three-slot form, kept for callers. */
export interface StageBits {
  rough: string | null
  detail: string | null
  engrave: string | null
}

const isV = (b: Bit) => b.type === 'vbit'
const usable = (b: Bit | null | undefined): b is Bit => !!b && b.carvable && b.type !== 'undercut'

/**
 * Default moments from a bit pool: the biggest flat clears, then each next flat at most about
 * half the previous one's size (up to `maxStraight` straight moments), then the sharpest V-bit.
 */
function pickMoments(pool: Bit[], maxStraight: number): Moment[] {
  const carvable = pool.filter(usable)
  const flats = carvable.filter((b) => b.type === 'flat').sort((a, b) => b.diameter - a.diameter)
  const out: Moment[] = []
  for (const b of flats) {
    if (out.length >= maxStraight) break
    const prev = out[out.length - 1]?.bit
    if (!prev || b.diameter <= prev.diameter * 0.55) out.push({ bit: b })
  }
  // A single flat that is not tiny still gets a finer partner if the pool has any smaller flat.
  if (out.length === 1 && maxStraight > 1) {
    const finer = flats.find((b) => b.diameter < out[0].bit.diameter)
    if (finer) out.push({ bit: finer })
  }
  const v = carvable.filter(isV).sort((a, b) => (b.angle ?? 90) - (a.angle ?? 90))[0]
  if (v) out.push({ bit: v })
  return out
}

/**
 * Sensible default moments: fattest flat clears, a finer flat finishes, the sharpest V engraves.
 * From the user's bit gallery when given (they cannot cut with bits they do not have); a role no
 * owned bit can fill falls back to the full catalogue.
 */
export function autoMoments(preferred?: Bit[], maxStraight = 2): Moment[] {
  const full = pickMoments(BITS, maxStraight)
  if (!preferred?.length) return full
  const mine = pickMoments(preferred, maxStraight)
  const straight = mine.filter((m) => !isV(m.bit))
  const vee = mine.filter((m) => isV(m.bit))
  return [...(straight.length ? straight : full.filter((m) => !isV(m.bit))), ...(vee.length ? vee : full.filter((m) => isV(m.bit)))]
}

/** The three-slot defaults (see autoMoments). */
export function autoStageBits(preferred?: Bit[]): StageBits {
  return momentsToStageBits(autoMoments(preferred))
}

/** Three-slot selection → moments (catalogue bits only). */
export function momentsFromStageBits(sel: StageBits): Moment[] {
  const get = (id: string | null) => (id ? BITS.find((b) => b.id === id) : undefined)
  return [get(sel.rough), get(sel.detail), get(sel.engrave)].filter(usable).map((bit) => ({ bit }))
}

function momentsToStageBits(ms: Moment[]): StageBits {
  const straight = ms.filter((m) => !isV(m.bit))
  return {
    rough: straight[0]?.bit.id ?? null,
    detail: straight[1]?.bit.id ?? null,
    engrave: ms.find((m) => isV(m.bit))?.bit.id ?? null,
  }
}

/** Accept either form. */
const toMoments = (m: Moment[] | StageBits): Moment[] => (Array.isArray(m) ? m.filter((x) => usable(x.bit)) : momentsFromStageBits(m))

/**
 * Faces to switch on for a fresh analysis: every face with work, plus the top when neither
 * vertical face has any — the part still has to be cut out of the block from one of them.
 */
export function defaultSides(a: Record<SideId, SideAnalysis>): SideId[] {
  const on = SIDE_ORDER.filter((s) => a[s].needed)
  if (!a.top.needed && !a.bottom.needed) on.unshift('top')
  return on
}

export interface SideStage {
  role: StageRole
  bit: Bit
  /** 1-based moment this stage carries out (0 for the cut-out). */
  moment: number
  /**
   * Depth range from the model's own face in this side's frame, mm (0 = the face itself, negative
   * = above it: the extra stock under the model that the bottom face clears).
   */
  depthFrom: number
  depthTo: number
  stepDown: number
  /** Radial stock left on the walls for the next stage, mm. */
  leave: number
}

/** A stage shallower than this is not worth switching bits for (mm). */
export const MIN_STAGE = 0.2

/**
 * Split a face's carve depth [0, faceDepth] into one stage per moment. Straight (flat / ball)
 * moments run in the given order, coarse to fine, each over the whole depth: each but the last
 * leaves an allowance on the walls, shrinking from `finishAllowance` for the first to nothing for
 * the last, so every finer bit has a little to take off and the final one cuts the true surface.
 * Floors get no allowance: the plan puts a layer at every flat face, so a flat bit leaves them
 * exact, and the big bit clears big floors in one go (the finer ones only take the rest). The first of several takes a coarse step-down (its own scale, within its flutes).
 * V-bit moments then re-cut the last `engraveDepth` with their fine tip. The final stage always
 * reaches the face depth.
 */
export function buildStages(
  faceDepth: number,
  moments: Moment[] | StageBits,
  opts: { finishAllowance: number; engraveDepth: number; stepDown: number },
): SideStage[] {
  const ms = toMoments(moments)
  const out: SideStage[] = []
  const straight = ms.map((m, i) => ({ m, i })).filter(({ m }) => !isV(m.bit))
  const vees = ms.map((m, i) => ({ m, i })).filter(({ m }) => isV(m.bit))
  const n = straight.length
  const A = Math.max(0, opts.finishAllowance)

  straight.forEach(({ m, i }, k) => {
    const last = k === n - 1
    const leave = n > 1 ? (A * (n - 1 - k)) / (n - 1) : 0
    if (faceDepth <= MIN_STAGE) return
    const coarse = k === 0 && n > 1
    const step =
      m.stepDown && m.stepDown > 0
        ? Math.min(m.stepDown, m.bit.fluteLength)
        : coarse
        ? Math.min(m.bit.fluteLength, Math.max(opts.stepDown, m.bit.diameter / 2))
        : opts.stepDown
    const role: StageRole = n === 1 || k === 0 ? 'rough' : last ? 'detail' : 'refine'
    out.push({ role, bit: m.bit, moment: i + 1, depthFrom: 0, depthTo: faceDepth, stepDown: step, leave: last ? 0 : leave })
  })

  for (const { m, i } of vees) {
    if (faceDepth <= 1) continue
    // Keep the V-bit inside its cone, where it is actually finer than the straight bits.
    const d = Math.min(opts.engraveDepth, coneHeight(m.bit), faceDepth - 1e-6)
    if (d <= MIN_STAGE) continue
    const step = m.stepDown && m.stepDown > 0 ? m.stepDown : opts.stepDown
    out.push({
      role: 'engrave',
      bit: m.bit,
      moment: i + 1,
      depthFrom: Math.max(0, faceDepth - d),
      depthTo: faceDepth,
      stepDown: Math.max(MIN_STAGE, Math.min(step, d)),
      leave: 0,
    })
  }

  if (out.length && out[out.length - 1].depthTo < faceDepth - 1e-6) out[out.length - 1].depthTo = faceDepth
  return out
}

/**
 * The bit for the cut-out: a straight moment bit that reaches through the block (reachDepth),
 * flat before ball, the finer one first (a narrower channel needs less margin). Falls back to
 * the deepest reach.
 */
export function cutoutBit(moments: Moment[] | StageBits, depth: number, holder?: number): { bit: Bit | null; reaches: boolean } {
  const cands = toMoments(moments)
    .map((m) => m.bit)
    .filter((b) => !isV(b))
  const rank = (b: Bit) => (b.type === 'flat' ? 0 : 1)
  const reach = cands.filter((b) => reachDepth(b, holder) >= depth - 1e-6).sort((a, b) => rank(a) - rank(b) || a.diameter - b.diameter)
  if (reach.length) return { bit: reach[0], reaches: true }
  const longest = [...cands].sort((a, b) => reachDepth(b, holder) - reachDepth(a, holder))[0] ?? null
  return { bit: longest, reaches: false }
}

/**
 * Thickest board these bits can fully process, mm: every vertical face's carve and the cut-out
 * through the board must stay within reach. A block thicker than this needs splitting into
 * layers (see layers.ts). Infinity when no straight bit is chosen.
 */
export function layerLimit(moments: Moment[] | StageBits, holder?: number): number {
  const straight = toMoments(moments)
    .map((m) => m.bit)
    .filter((b) => !isV(b))
  if (!straight.length) return Infinity
  // The deepest-reaching straight bit both finishes the deepest floor and makes the cut-out.
  return Math.max(...straight.map((b) => reachDepth(b, holder)))
}

export interface MultiSideSettings {
  sides: SideId[]
  /** The moments, fat bit first (or the old three-slot selection). */
  bits: Moment[] | StageBits
  /** Material the first moment leaves for the finer ones, mm. */
  finishAllowance: number
  /** How deep the engraving stage works into the final surface, mm. */
  engraveDepth: number
  stepDown: number
  margin: number
  stockThickness: number
  /**
   * x/y extent the block is built around, model frame (mm), when that is more than this model: a
   * board of a layered job is as wide as the whole model, whatever piece of it the board holds.
   * Default: the model's own extent.
   */
  board?: { min: { x: number; y: number }; max: { x: number; y: number } }
  /** Bit length lost to the collet and spindle, mm (see bits.HOLDER_ALLOWANCE). */
  holderAllowance?: number
  /** Bridges that hold the part in the block after the cut-out. */
  bridges: TabSettings
  /**
   * false = leave the cut-out moment out: the part stays in its block, held by the frame and the
   * bridges (still kept by every face), for cutting free by hand. Default true.
   */
  cutout?: boolean
  outputs: { contour: boolean; toolpath: boolean; pocket: boolean }
  units: Units
  /**
   * Manual depth passes, mm (no Auto Pass): every cut comes as a stack of shapes `passStep` apart
   * (see CarveSettings.passStep). 0 / undefined = one shape per cut, Auto Pass steps down.
   */
  passStep?: number
  /** Identifies the inputs this plan was made from. */
  key?: string
}

export interface SideResult {
  side: SideId
  label: string
  /** The model in this side's frame (rotate to face up). */
  placed: PlacedModel
  /** Deepest waste column from the model face, mm. */
  cutDepth: number
  /** Stock face → model face distance, mm (the plan top sits this far above the model). */
  faceOffset: number
  /** Total carve depth from the stock face, mm. */
  faceDepth: number
  /** Block extent along this side's axis, mm (stock face to the opposite face). */
  blockDepth: number
  /** True when this side cuts the part out of the block (and leaves the bridges). */
  freeing: boolean
  /** Depth from the stock face the chosen bits fall short of, mm (0 = everything in reach). */
  shortBy: number
  stages: SideStage[]
  plans: CarvePlan[]
  warnings: string[]
}

export interface MultiSidePlan {
  key: string
  sides: SideResult[]
  /** Every side's shapes, laid out side by side (one "sheet" per side). */
  shapes: Omit<Shape, 'id'>[]
  warnings: string[]
  info: Record<string, number | string>
  /** The stock block in the original model frame (mm): model ± margin, stock top on the model top. */
  block: { min: [number, number, number]; max: [number, number, number] } | null
  /** The face analysis the plan was made from. */
  analysis: Record<SideId, SideAnalysis>
  /** Deepest shortfall on a top/bottom face or the cut-out, mm: what layers would fix. */
  verticalShort: number
  /** Height of the tallest side sheet on the canvas, mm (layers stack their rows by it). */
  sheetHeight?: number
  /** Width of the narrowest spot the bits could not reach, mm; null when they reach everything. */
  narrowest?: number | null
  /** Where the bridges went, model frame (for showing and sliding them); null without bridges. */
  bridgeLayout?: BridgeLayout | null
}

/**
 * The bridges on the cut-out, in the model frame seen from above (mm, y up): the part's outline,
 * the cut-out's bit-centre loop (bridges slide along its main loop, `main`), and each bridge's
 * centre on it.
 */
export interface BridgeLayout {
  outline: [number, number][][]
  path: [number, number][][]
  main: number
  spots: [number, number][]
  /** Bridge width along the path, mm (the stretch the bit leaves standing). */
  width: number
  /** True when the user placed them. */
  custom: boolean
}

/**
 * Resolve the bridge settings on this outline (cut-out face frame, design space): how many and
 * where along the main loop of the bit-centre path (radius R outside the part). The user's spots
 * snap to the nearest point of that loop; otherwise a count (auto: from the loop's length) is
 * spread by bestPlaces. Null when there are no bridges to place.
 */
function placeBridges(
  outline: Contour[],
  R: number,
  want: TabSettings,
  side: SideId,
  placed: PlacedModel,
): { tabs: TabSettings; layout: BridgeLayout } | null {
  if (want.width <= 0 || want.height <= 0) return null
  const spots = want.spots?.filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1])) ?? []
  if (!spots.length && !want.auto && want.count <= 0) return null
  const centre = offsetContours(outline, R)
  const mi = mainLoopIndex(centre)
  if (mi === null) return null
  const loop = toLoop(centre[mi])
  const { toSide, fromSide } = sideFrame(side, placed)
  // Design space is y-down; the model frame seen from above is y-up.
  const toModel = (p: { x: number; y: number }): [number, number] => {
    const q = fromSide(p.x, -p.y, 0)
    return [q[0], q[1]]
  }
  const span = want.width + 2 * R
  const at = spots.length
    ? apart(
        spots
          .map(([x, y]) => {
            const q = toSide(x, y, 0)
            return project(loop, { x: q[0], y: -q[1] })
          })
          .sort((a, b) => a - b),
        span,
        loop.length,
      )
    : bestPlaces(loop, want.auto ? autoCount(loop.length) : want.count, span)
  return {
    tabs: { ...want, count: at.length, at },
    layout: {
      outline: outline.map((c) => c.pts.map(toModel)),
      path: centre.map((c) => c.pts.map(toModel)),
      main: mi,
      spots: at.map((s) => toModel(pointAt(loop, s))),
      width: want.width,
      custom: spots.length > 0,
    },
  }
}

/** Sorted places on a loop of length P, dropping any that would overlap the one before (bridges `span` long). */
function apart(at: number[], span: number, P: number): number[] {
  const out: number[] = []
  for (const s of at) if (!out.length || s - out[out.length - 1] >= span) out.push(s)
  // Across the seam: the last against the first.
  while (out.length > 1 && out[0] + P - out[out.length - 1] < span) out.pop()
  return out
}

/** Per-side setup facts shared by stage building and planning. */
interface SideSetup {
  side: SideId
  placed: PlacedModel
  analysis: SideAnalysis
  /** Stock face → model face distance in this side's frame (mm). */
  faceOffset: number
  /** z of the stock face in this side's frame: the plan top (mm). */
  top: number
  /** Stock extent along this side's axis, from the stock face to the opposite face (mm). */
  blockDepth: number
  /** What the block's margin goes around, seen from this side (mm, y up). See MultiSideSettings.board. */
  board: { min: { x: number; y: number }; max: { x: number; y: number } }
  stages: SideStage[]
  /** This face has something to carve: the model's own waste, or extra stock under the model. */
  work: boolean
  /** Deepest model-face depth the stages reach after the reach limits, mm. */
  reached: number
  /** Stages left out because their bit cannot reach the depth they work at. */
  dropped: SideStage[]
}

/**
 * Union of every stage's depth grid for one side, ascending — the slice pass below runs once
 * over this, and each stage plan then finds its depths already in the shared cache.
 */
function sideGrid(setup: SideSetup, cap: number): number[] {
  const keys = new Set<number>()
  for (const stage of setup.stages) {
    if (isChannelCut(stage.role)) continue
    const T = Math.min(setup.top, setup.faceOffset + stage.depthTo)
    const n = samplesPerLayer(stage.bit, stage.stepDown, cap)
    for (const d of depthGrid(T, stage.stepDown, n)) keys.add(Math.round(d * 1e6))
  }
  return [...keys].sort((a, b) => a - b)
}

function setupSide(placed: PlacedModel, side: SideId, a: SideAnalysis, st: MultiSideSettings, blockZ: number): SideSetup {
  const S = rotateToSide(placed, side)
  const vertical = side === 'top' || side === 'bottom'
  // The top stock face sits on the model top; stock thicker than the model hangs below it, so
  // the bottom face starts that much below the model bottom. The four side faces keep the
  // block margin above the model face, plus whatever a board stands out past its piece.
  const b = st.board ?? placed.bbox
  const { toSide } = sideFrame(side, placed)
  const p0 = toSide(b.min.x, b.min.y, 0)
  const p1 = toSide(b.max.x, b.max.y, placed.size.z)
  const lo = p0.map((v, k) => Math.min(v, p1[k]))
  const hi = p0.map((v, k) => Math.max(v, p1[k]))
  const faceOffset = side === 'top' ? 0 : side === 'bottom' ? Math.max(0, blockZ - placed.size.z) : st.margin + Math.max(0, hi[2] - S.size.z)
  // Stock thicker than the model: the bottom face takes the extra off the model's underside, so
  // its work starts at the stock face. With nothing else to do there one bit is enough.
  const extra = side === 'bottom' && faceOffset > MIN_STAGE ? faceOffset : 0
  const moments = toMoments(st.bits)
  const facing = moments.filter((m) => !isV(m.bit)).slice(0, 1)
  const built =
    a.needed || extra
      ? buildStages((a.needed ? a.cutDepth : 0) + extra, a.needed ? moments : facing, {
          finishAllowance: st.finishAllowance,
          engraveDepth: st.engraveDepth,
          stepDown: st.stepDown,
        }).map((s) => ({ ...s, depthFrom: s.depthFrom - extra, depthTo: s.depthTo - extra }))
      : []
  // No stage goes past its bit's reach (Shaper's max depth, Origin's Z travel), counted from the
  // stock face. A stage cut short still does what it can; one with nothing left is dropped.
  const stages: SideStage[] = []
  const dropped: SideStage[] = []
  let reached = -extra
  for (const stage of built) {
    const limit = reachDepth(stage.bit, st.holderAllowance) - faceOffset
    const to = Math.min(stage.depthTo, limit)
    if (to - stage.depthFrom < MIN_STAGE) {
      dropped.push(stage)
      continue
    }
    stages.push({ ...stage, depthTo: to })
    reached = Math.max(reached, to)
  }
  const work = a.needed || extra > 0
  return {
    side,
    placed: S,
    analysis: a,
    faceOffset,
    top: S.size.z + faceOffset,
    blockDepth: vertical ? blockZ : hi[2] - lo[2] + 2 * st.margin,
    board: { min: { x: lo[0], y: lo[1] }, max: { x: hi[0], y: hi[1] } },
    stages,
    work,
    reached,
    dropped,
  }
}

/**
 * The model's silhouette seen from this setup: union of its sections down the whole model. The
 * sections themselves come back too (`levels`, bottom up), for placing the bridges.
 */
async function silhouette(
  setup: SideSetup,
  slicer: ReturnType<typeof createMeshSlicer>,
  step: number,
  signal?: AbortSignal,
): Promise<{ outline: Contour[]; levels: { z: number; cs: Contour[] }[] }> {
  const H = setup.placed.size.z
  const K = Math.min(200, Math.max(8, Math.ceil(H / Math.min(1, Math.max(step, 0.1)))))
  let out: Contour[] = []
  const levels: { z: number; cs: Contour[] }[] = []
  // From a hair inside one face to a hair inside the other: the widest section is often a flat
  // face (a rim, a base), and a sample half a step in from it misses it by the slope.
  const eps = Math.min(0.01, H / 4)
  for (let k = 0; k <= K; k++) {
    if (signal?.aborted) throw new CarveCancelled()
    if (k % 8 === 0) await yieldFrame()
    const z = Math.min(H - eps, Math.max(eps, (H * k) / K))
    const cs = slicer.slice(z).contours
    levels.push({ z, cs })
    if (cs.length) out = out.length ? boolean('union', out, cs) : cs
  }
  return { outline: out, levels }
}

/** Distance from a point to the nearest edge of closed contours (design space). */
function distToContours(px: number, py: number, cs: Contour[]): number {
  let best = Infinity
  for (const c of cs) {
    const n = c.pts.length
    for (let i = 0; i < n; i++) {
      const a = c.pts[i]
      const b = c.pts[(i + 1) % n]
      const ex = b.x - a.x
      const ey = b.y - a.y
      const L2 = ex * ex + ey * ey
      const t = L2 > 0 ? Math.max(0, Math.min(1, ((px - a.x) * ex + (py - a.y) * ey) / L2)) : 0
      best = Math.min(best, Math.hypot(px - (a.x + t * ex), py - (a.y + t * ey)))
    }
  }
  return best
}

/**
 * Height band of each bridge in the cut-out face's frame: where the part actually reaches out to
 * its outline at that tab, so the bridge joins the part's own edge. A bridge at the far face of
 * the block would hold a column of waste above (or below) a thinner part there, and that column
 * — the faces have to stay clear of the bridge — would be left on the part as chips. Where the
 * part's edge is a straight wall over a height range, the bridge sits at the far end of it (the
 * last the cut-out reaches); on a rounded edge it is centred on the widest section. Where the
 * wall allows it the bridge stays above `zReach`, the deepest the cut-out's bit gets.
 */
function bridgeBands(levels: { z: number; cs: Contour[] }[], tabs: Contour[], height: number, zMin: number, zMax: number, zReach: number): [number, number][] {
  return tabs.map((t) => {
    const mid = t.pts[Math.floor(t.pts.length / 2)] ?? t.pts[0]
    if (!mid) return [zMin, Math.min(zMax, zMin + height)]
    const d = levels.map((l) => (l.cs.length ? distToContours(mid.x, mid.y, l.cs) : Infinity))
    const best = Math.min(...d)
    if (!Number.isFinite(best)) return [zMin, Math.min(zMax, zMin + height)]
    // Sections within a hair of the closest one all touch the outline here.
    const near = levels.filter((_, k) => d[k] <= best + 0.2).map((l) => l.z)
    const hi = Math.max(...near)
    const low = Math.min(...near)
    const lo = hi >= zReach + height ? Math.max(low, zReach) : low
    let a = hi - lo >= height ? lo : (lo + hi) / 2 - height / 2
    a = Math.max(zMin, Math.min(zMax - height, a))
    return [a, Math.min(zMax, a + height)]
  })
}

/** Axis-aligned box in the original model frame (mm). */
interface Box3 {
  min: [number, number, number]
  max: [number, number, number]
}

/**
 * One bridge, in the original model frame: the exact footprint (polygons in model x/y — the
 * piece of cut-out channel at the tab, outside the model) and its bounding box with the bridge
 * height at the far side of the cut-out face.
 */
interface Bridge {
  footprint: [number, number][][]
  box: Box3
}

/**
 * The bridges of the cut-out: at each tab, the part of the cut-out channel (outside the outline)
 * the bit leaves standing. Only the channel — the part itself is model material anyway, and
 * reserving it would shadow real work under the bridge.
 */
function buildBridges(
  outline: Contour[],
  tabs: Contour[],
  R: number,
  bands: [number, number][],
  toModel: (x: number, y: number, z: number) => [number, number, number],
): Bridge[] {
  // The bridge as the faces must leave it: the channel (two radii out from the part) along the
  // bridge's own stretch of the centre path, with ROUND ends one radius past it. The wood the
  // cut-out really leaves has hollow ends (the bit's last bite), but a keep-out with hollow ends
  // gives the faces' paths beside it needle points; the round ends only reach into what the
  // cut-out's slots cut anyway.
  const strip = boolean('difference', offsetContours(outline, 2 * R), outline)
  const out: Bridge[] = []
  for (let k = 0; k < tabs.length; k++) {
    const t = tabs[k]
    const [zFrom, zTo] = bands[k]
    if (t.pts.length < 2) continue
    const piece = boolean('intersection', strip, offsetContours([t], R))
    if (!piece.length) continue
    out.push(toFootprint(piece, zFrom, zTo, toModel))
  }
  return out
}

/** Regions in a setup's design space, as a model-frame footprint over the z band zFrom..zTo of that setup. */
function toFootprint(regions: Contour[], zFrom: number, zTo: number, toModel: (x: number, y: number, z: number) => [number, number, number]): Bridge {
  const zMid = (zFrom + zTo) / 2
  const box: Box3 = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }
  // Design space is y-down: the frame's y is −y.
  const footprint = regions.map((c) =>
    c.pts.map((p) => {
      for (const z of [zFrom, zTo]) {
        const q = toModel(p.x, -p.y, z)
        for (let k = 0; k < 3; k++) {
          box.min[k] = Math.min(box.min[k], q[k])
          box.max[k] = Math.max(box.max[k], q[k])
        }
      }
      const q = toModel(p.x, -p.y, zMid)
      return [q[0], q[1]] as [number, number]
    }),
  )
  return { footprint, box }
}

/**
 * The block's frame: everything further than `channel` outside the part's outline, through the
 * whole block. The top and bottom faces keep it — they only clear the channel the cut-out runs
 * in — so the bridges have something to hold on to and the part stays seated in the block
 * until they are cut. Reaches well past the block, so nothing outside the stock gets cut.
 */
function buildFrame(
  setup: SideSetup,
  outline: Contour[],
  channel: number,
  margin: number,
  blockZ: number,
  toModel: (x: number, y: number, z: number) => [number, number, number],
): Bridge | null {
  const fp = setup.board
  const m = margin + 100
  const outer: Contour = {
    closed: true,
    pts: [
      { x: fp.min.x - m, y: -(fp.max.y + m) },
      { x: fp.max.x + m, y: -(fp.max.y + m) },
      { x: fp.max.x + m, y: -(fp.min.y - m) },
      { x: fp.min.x - m, y: -(fp.min.y - m) },
    ],
  }
  const ring = boolean('difference', [outer], offsetContours(outline, channel))
  if (!ring.length) return null
  return toFootprint(ring, setup.top - blockZ - 1, setup.top + 1, toModel)
}

/**
 * The block's CAGE: a wireframe of thick beams the four side faces leave standing, so the block
 * stays a rigid box with straight faces to clamp however much waste they take away. Four posts
 * on the vertical corners, a rim of bars round the top and the bottom of the block, and at every
 * bridge's height a strut from the bridge out to the block's wall and along it to a corner post.
 * The cut-out's channel (the part's own outline plus the bit) still runs through the beams where
 * the part reaches their margin; the beams are as thick as the margin lets them.
 * Everything is axis-aligned, so a side face sees each piece as exactly the box it is.
 */
function buildCage(
  setup: SideSetup,
  outline: Contour[],
  tabs: Contour[],
  bands: [number, number][],
  width: number,
  margin: number,
  blockZ: number,
  toModel: (x: number, y: number, z: number) => [number, number, number],
): Bridge[] {
  const fp = setup.board
  // The block in the cut-out face's design space (y down).
  const x0 = fp.min.x - margin
  const x1 = fp.max.x + margin
  const y0 = -(fp.max.y + margin)
  const y1 = -(fp.min.y - margin)
  const zLo = setup.top - blockZ
  const zHi = setup.top
  const rect = (ax: number, ay: number, bx: number, by: number): Contour[] => [
    { closed: true, pts: [{ x: ax, y: ay }, { x: bx, y: ay }, { x: bx, y: by }, { x: ax, y: by }] },
  ]
  const out: Bridge[] = []
  const add = (r: Contour[], a: number, b: number) => {
    if (r.length && b - a > 1e-6) out.push(toFootprint(r, a, b, toModel))
  }
  const c = Math.min(margin, (x1 - x0) / 3, (y1 - y0) / 3)
  // Posts on the four vertical edges.
  for (const [px, py] of [[x0, y0], [x1 - c, y0], [x0, y1 - c], [x1 - c, y1 - c]]) add(rect(px, py, px + c, py + c), zLo, zHi)
  // A ring of four bars round the block over a z band.
  const ring = (a: number, b: number, t: number) => {
    add(rect(x0, y0, x1, y0 + t), a, b)
    add(rect(x0, y1 - t, x1, y1), a, b)
    add(rect(x0, y0 + t, x0 + t, y1 - t), a, b)
    add(rect(x1 - t, y0 + t, x1, y1 - t), a, b)
  }
  const h = Math.min(c, blockZ / 5)
  ring(zHi - h, zHi, c)
  ring(zLo, zLo + h, c)
  // Struts: from each bridge straight out along the nearer axis to the block's wall at its height.
  tabs.forEach((t, k) => {
    const [a, b] = bands[k] ?? [zLo, zLo + h]
    if (t.pts.length < 2) return
    const P = t.pts[Math.floor(t.pts.length / 2)]
    const A = t.pts[0]
    const B = t.pts[t.pts.length - 1]
    let nx = -(B.y - A.y)
    let ny = B.x - A.x
    const len = Math.hypot(nx, ny)
    if (len < 1e-9) return
    nx /= len
    ny /= len
    // Outward: the side of the path farther from the part.
    if (distToContours(P.x + nx * 2, P.y + ny * 2, outline) < distToContours(P.x - nx * 2, P.y - ny * 2, outline)) {
      nx = -nx
      ny = -ny
    }
    const hw = Math.max(width, 4) / 2
    const alongX = Math.abs(nx) >= Math.abs(ny)
    const strip = alongX
      ? nx > 0 ? rect(P.x, P.y - hw, x1, P.y + hw) : rect(x0, P.y - hw, P.x, P.y + hw)
      : ny > 0 ? rect(P.x - hw, P.y, P.x + hw, y1) : rect(P.x - hw, y0, P.x + hw, P.y)
    add(boolean('difference', strip, outline), a, b)
    // …and along the block's wall to the nearer corner post, so the strut ends in a beam.
    if (alongX) {
      const wx0 = nx > 0 ? x1 - c : x0
      const toward = P.y - y0 < y1 - P.y ? y0 : y1
      add(rect(wx0, Math.min(P.y - hw, toward), wx0 + c, Math.max(P.y + hw, toward)), a, b)
    } else {
      const wy0 = ny > 0 ? y1 - c : y0
      const toward = P.x - x0 < x1 - P.x ? x0 : x1
      add(rect(Math.min(P.x - hw, toward), wy0, Math.max(P.x + hw, toward), wy0 + c), a, b)
    }
  })
  return out
}

/**
 * The bridges as keep-out regions of one setup (design space, depths from its stock face). Top
 * and bottom see the exact footprint; a side face sees the bridge's bounding box.
 */
function keepOutFor(setup: SideSetup, bridges: Bridge[], toSide: (x: number, y: number, z: number) => [number, number, number]): KeepOut[] {
  const out: KeepOut[] = []
  const vertical = setup.side === 'top' || setup.side === 'bottom'
  for (const { footprint, box: b } of bridges) {
    const lo = [Infinity, Infinity, Infinity]
    const hi = [-Infinity, -Infinity, -Infinity]
    for (const x of [b.min[0], b.max[0]])
      for (const y of [b.min[1], b.max[1]])
        for (const z of [b.min[2], b.max[2]]) {
          const q = toSide(x, y, z)
          for (let k = 0; k < 3; k++) {
            lo[k] = Math.min(lo[k], q[k])
            hi[k] = Math.max(hi[k], q[k])
          }
        }
    // A tip resting on the kept material's near face does not cut it: a layer exactly there (the
    // plate top a bridge is level with) may still run.
    const from = Math.max(0, setup.top - hi[2] + KEEP_CONTACT)
    const to = setup.top - lo[2]
    if (to <= 0) continue
    const zMid = (b.min[2] + b.max[2]) / 2
    const regions: Contour[] = vertical
      ? footprint.map((poly) => ({
          closed: true,
          pts: poly.map(([x, y]) => {
            const q = toSide(x, y, zMid)
            return { x: q[0], y: -q[1] }
          }),
        }))
      : [
          {
            closed: true,
            pts: [
              { x: lo[0], y: -hi[1] },
              { x: hi[0], y: -hi[1] },
              { x: hi[0], y: -lo[1] },
              { x: lo[0], y: -lo[1] },
            ],
          },
        ]
    out.push({ regions, from, to })
  }
  return out
}

/**
 * Build the full multi-sided plan: analyse the faces (unless `analysis` is given), then carve
 * each enabled face in stages and cut the part out. Yields between stages and throws
 * CarveCancelled when `signal` aborts.
 */
export async function buildMultiSidePlan(
  placed: PlacedModel,
  st: MultiSideSettings,
  onProgress?: (fraction: number) => void,
  signal?: AbortSignal,
  analysis: Record<SideId, SideAnalysis> = analyzeSides(placed),
): Promise<MultiSidePlan> {
  const warnings: string[] = []
  const skipped: string[] = []
  const H = placed.size.z
  // The block's vertical extent: the stock, or the model where the stock is thinner.
  const blockZ = Math.max(st.stockThickness, H)
  if (st.stockThickness < H - 0.05)
    warnings.push(`Stock (${fmtLen(st.stockThickness, st.units)}) is thinner than the model (${fmtLen(H, st.units)}) — the plan assumes a block at least as thick as the model.`)

  const setups: SideSetup[] = []
  // Faces the bits cannot reach all the way: the stages stop at their reach, the rest stays.
  let verticalShort = 0
  const shortBy = new Map<SideSetup, number>()
  for (const side of SIDE_ORDER) {
    if (!st.sides.includes(side)) continue
    const s = setupSide(placed, side, analysis[side], st, blockZ)
    if (s.stages.length || side === 'top' || side === 'bottom') setups.push(s)
    for (const x of s.dropped)
      warnings.push(
        `${SIDE_LABEL[side]}: moment ${x.moment} (${x.bit.name}) is left out — it works ${fmtLen(s.faceOffset + x.depthFrom, st.units)} down, deeper than it reaches (${fmtLen(reachDepth(x.bit, st.holderAllowance), st.units)}).`,
      )
    if (!s.work) continue
    if (!toMoments(st.bits).length) {
      warnings.push(`${SIDE_LABEL[side]} face has work but no stage bit is chosen — pick a bit for it`)
      continue
    }
    const depth = s.analysis.needed ? s.analysis.cutDepth : 0
    const short = depth - s.reached
    if (short <= 0.05) continue
    shortBy.set(s, short)
    const vert = s.side === 'top' || s.side === 'bottom'
    if (vert) verticalShort = Math.max(verticalShort, short)
    const need = fmtLen(s.faceOffset + depth, st.units)
    const got = fmtLen(s.faceOffset + s.reached, st.units)
    warnings.push(
      vert
        ? `${SIDE_LABEL[s.side]} needs ${need} from the stock face, but your bits reach ${got} (Origin cuts at most ${fmtLen(ORIGIN_MAX_DEPTH, st.units)}) — split the block into layers.`
        : `${SIDE_LABEL[s.side]} needs ${need} from the stock face, but your bits reach ${got}. Layers split the block top to bottom, so they don't shorten a side face — use a smaller margin or a bit that reaches deeper.`,
    )
  }

  if (blockZ - H > MIN_STAGE && !st.sides.includes('bottom'))
    warnings.push(
      `The stock is ${fmtLen(blockZ - H, st.units)} thicker than the model and the Bottom face is off: the extra stays on the part's underside. Turn on Bottom to clear it.`,
    )

  // ---- the cut-out: last vertical face with work, else the first enabled one ----------------
  // With the cut-out left out, the face is still where the bridges and the frame are reserved
  // (so the faces that meet in the middle don't free the part), but only one with work of its own.
  const doCutout = st.cutout !== false
  const vertical = setups.filter((s) => s.side === 'top' || s.side === 'bottom')
  const cutSetup = [...vertical].reverse().find((s) => s.stages.length) ?? (doCutout ? vertical[0] : null) ?? null
  // Vertical faces without work only stay as the cut-out face.
  for (let i = setups.length - 1; i >= 0; i--) if (!setups[i].stages.length && (setups[i] !== cutSetup || !doCutout)) setups.splice(i, 1)
  for (const side of SIDE_ORDER)
    if (st.sides.includes(side) && !analysis[side].needed && !setups.some((s) => s.side === side && s.work) && (side !== cutSetup?.side || !doCutout)) skipped.push(SIDE_LABEL[side])
  const cut = cutoutBit(st.bits, blockZ, st.holderAllowance)
  if (!doCutout) {
    if (cutSetup) warnings.push('Cut-out left out: the part stays in its block, held by the frame and the bridges — cut it free yourself.')
  } else if (!cutSetup) warnings.push('Turn on the Top or Bottom face: the part is cut out of the block from one of them.')
  else if (!cut.bit) warnings.push('Pick a straight rough or detail bit: the cut-out needs one.')
  else if (!cut.reaches) {
    verticalShort = Math.max(verticalShort, blockZ - reachDepth(cut.bit, st.holderAllowance))
    warnings.push(
      `The cut-out can't go through the ${fmtLen(blockZ, st.units)} block: ${cut.bit.name} reaches ${fmtLen(reachDepth(cut.bit, st.holderAllowance), st.units)} — split the block into layers.`,
    )
  }
  const cutBit = cutSetup ? cut.bit : null
  // The cut-out goes as deep as its bit reaches; short of the block, a skin keeps the part.
  const cutThrough = cutBit ? Math.min(blockZ, reachDepth(cutBit, st.holderAllowance)) : blockZ
  if (cutSetup && cutBit && doCutout) {
    cutSetup.stages.push({ role: 'cutout', bit: cutBit, moment: 0, depthFrom: cutSetup.analysis.cutDepth, depthTo: blockZ - cutSetup.faceOffset, stepDown: st.stepDown, leave: 0 })
  }

  const total = setups.reduce((n, s) => n + s.stages.length, 0)
  if (!total) {
    return {
      key: st.key ?? '',
      sides: [],
      shapes: [],
      warnings: warnings.length ? warnings : ['Nothing to carve: every enabled face is flush with the model.'],
      info: { sides: 0, stages: 0, layers: 0 },
      block: null,
      analysis,
      verticalShort,
    }
  }

  const sides: SideResult[] = []
  const shapes: Omit<Shape, 'id'>[] = []
  const info: Record<string, number | string> = { sides: setups.length, stages: total }
  const seenWarnings = new Set<string>()
  let layers = 0
  /** Narrowest uncut spot of any face, mm (Infinity = none). */
  let narrowest = Infinity
  let sheet = 0
  /** Right edge of the last sheet, and the tallest sheet's half height (mm). */
  let cursor = 0
  let sheetHalfH = 0

  // V-bit stages sample their depth densely; capping the per-layer samples keeps the shared
  // grid light at a fraction-of-a-millimetre cost in forbidden-region accuracy.
  const SAMPLE_CAP = 12 // V-bit radius samples; the model is still sampled every SECTION_SPACING

  // Work units for progress: one per shared slice, one per stage plan, one for the silhouette.
  const perSide = setups.map((setup) => {
    const slicer = createMeshSlicer(setup.placed.positions)
    const grid = sideGrid(setup, SAMPLE_CAP)
    return { setup, slicer, grid }
  })
  const totalUnits = perSide.reduce((n, s) => n + s.grid.length + s.setup.stages.length, 0) + (cutSetup ? 1 : 0)
  let done = 0

  // ---- bridges, reserved before any setup is planned -----------------------------------------
  let outline: Contour[] = []
  let boxes: Bridge[] = []
  /** The block's frame: everything outside the cut-out channel, kept by the top and bottom faces. */
  let frame: Bridge | null = null
  /** The wireframe the side faces leave standing: posts, rims, and struts out to the bridges. */
  let cage: Bridge[] = []
  /** The cut-out's centre path split at the bridges, shared with the faces that keep them. */
  let throughSplit: { through: Contour[]; tabs: Contour[] } | undefined
  /** Depth of each bridge's top from the cut-out face (the bridge pieces of the cut-out stop there). */
  let bridgeDepths: number[] | undefined
  /** Depth of each bridge's underside from the cut-out face (the opposite face cuts up to it). */
  let bridgeUnder: number[] | undefined
  /** The bridges as planned: count and places resolved from auto, a set count or the user's spots. */
  let bridges: TabSettings = { ...st.bridges, at: undefined, count: st.bridges.auto || st.bridges.spots?.length ? 0 : st.bridges.count }
  let bridgeLayout: BridgeLayout | null = null
  // The channel the cut-out runs in, outside the part: the bit plus half a millimetre each side.
  // The bridges span it.
  const channel = cutBit ? cutBit.diameter + 1 : 0
  // The cut-out cuts its channel on its own, from the face down (Auto Pass steps down along it),
  // and the face opposite it cuts the same slots up to the bridges (see 'channel'): the frame
  // starts right at the cut-out's edge, and the faces leave the channel alone instead of cutting
  // the outline again on every layer. Without a cut-out the faces still clear the channel.
  const cutsOut = !!cutBit && doCutout
  const frameGap = cutsOut ? cutBit!.diameter - FRAME_OVERLAP : channel
  /** What the cut-out's channel sweeps (cut-out face frame): the faces needn't cut it as well. */
  let swept: Contour[] = []
  /** Bands of the bridges over the cut-out face's z, one per tab. */
  let bands: [number, number][] = []
  /** Through-openings the cut-out cuts as inside loops (cut-out face frame); their plugs drop out. */
  let openings: Contour[] = []
  if (cutSetup && cutBit) {
    const cutSlicer = perSide.find((p) => p.setup === cutSetup)!.slicer
    const sil = await silhouette(cutSetup, cutSlicer, st.stepDown, signal)
    outline = sil.outline
    onProgress?.(++done / totalUnits)
    const placedBridges = placeBridges(outline, cutBit.diameter / 2, st.bridges, cutSetup.side, placed)
    if (placedBridges) {
      bridges = placedBridges.tabs
      bridgeLayout = placedBridges.layout
    }
    if (bridges.count > 0 && bridges.width > 0 && bridges.height > 0) {
      throughSplit = bridgeSplit(outline, cutBit.diameter / 2, bridges)
      const tabs = throughSplit.tabs
      // Each bridge at the part's own edge, inside the block (cut-out face frame).
      const zReach = cutSetup.top - cutThrough
      bands = bridgeBands(sil.levels, tabs, Math.min(bridges.height, blockZ), cutSetup.top - blockZ, cutSetup.top, zReach)
      // The bit stops at its reach over a bridge that lies deeper: that one just stays thicker.
      bridgeDepths = bands.map(([, hi]) => Math.min(cutThrough, Math.max(0, cutSetup.top - hi)))
      const deep = bands.filter(([lo]) => lo < zReach - 1e-6).length
      if (cutsOut && deep)
        warnings.push(
          `${deep} bridge${deep > 1 ? 's sit' : ' sits'} deeper than the cut-out bit reaches (${fmtLen(cutThrough, st.units)}): the bridge release can't cut ${deep > 1 ? 'them' : 'it'} through — saw ${deep > 1 ? 'them' : 'it'} off by hand.`,
        )
      bridgeUnder = bands.map(([lo]) => Math.max(0, cutSetup.top - lo))
      const { fromSide } = sideFrame(cutSetup.side, placed)
      boxes = buildBridges(outline, tabs, cutBit.diameter / 2, bands, fromSide)
    }
    if (st.margin < channel + MIN_FRAME)
      warnings.push(
        `The block margin (${fmtLen(st.margin, st.units)}) leaves almost no frame around the cut-out channel (${fmtLen(channel, st.units)} for ${cutBit.name}): the bridges need a frame to hold on to — use a margin of at least ${fmtLen(channel + MIN_FRAME, st.units)}.`,
      )
    frame = buildFrame(cutSetup, outline, frameGap, st.margin, blockZ, sideFrame(cutSetup.side, placed).fromSide)
    if (setups.some((s) => s.side !== 'top' && s.side !== 'bottom')) {
      const tabs = throughSplit?.tabs ?? []
      cage = buildCage(cutSetup, outline, tabs, bands, bridges.width, st.margin, blockZ, sideFrame(cutSetup.side, placed).fromSide)
    }
    if (cutsOut) {
      openings = dropOutOpenings(outline, cutBit.diameter / 2)
      swept = strokeOutline(offsetContours(outline, cutBit.diameter / 2), cutBit.diameter)
    }
  }
  /** The openings as a model-frame footprint, to map them into the other vertical face. */
  const openingsFp = openings.length && cutSetup ? toFootprint(openings, 0, 0, sideFrame(cutSetup.side, placed).fromSide) : null

  // ---- the channel from the opposite face -------------------------------------------------
  // The faces leave the cut-out's channel alone, so what the cut-out can't reach from its own
  // face is cut from the other one with the same slots: under every bridge up to its underside
  // (a bridge sits at the part's edge, often mid-block), and the rest of the way through where
  // the cut-out's bit falls short of the block.
  const opposite = cutsOut && cutSetup ? vertical.find((v) => v !== cutSetup && setups.includes(v)) ?? null : null
  let counter: { outline: Contour[]; split: { through: Contour[]; tabs: Contour[] }; depth: number; bridges: number[] } | null = null
  /** Cut-out face frame → the opposite face's. */
  const flip = (cs: Contour[]): Contour[] => {
    if (!opposite || !cutSetup) return cs
    const { fromSide } = sideFrame(cutSetup.side, placed)
    const { toSide } = sideFrame(opposite.side, placed)
    return cs.map((c) => ({
      closed: c.closed,
      pts: c.pts.map((p) => {
        const m = fromSide(p.x, -p.y, 0)
        const q = toSide(m[0], m[1], m[2])
        return { x: q[0], y: -q[1] }
      }),
    }))
  }
  if (opposite && cutSetup && cutBit) {
    const reach = reachDepth(cutBit, st.holderAllowance)
    const depth = cutThrough < blockZ - 1e-6 ? Math.min(reach, blockZ - cutThrough + CHANNEL_MEET) : 0
    const under = (bridgeUnder ?? []).map((u) => Math.min(reach, Math.max(0, blockZ - u)))
    if (depth > 0.01 || under.some((u) => u > 0.01)) {
      const split = throughSplit ?? { through: offsetContours(outline, cutBit.diameter / 2), tabs: [] }
      counter = { outline: flip(outline), split: { through: flip(split.through), tabs: flip(split.tabs) }, depth, bridges: under }
      opposite.stages.push({ role: 'channel', bit: cutBit, moment: 0, depthFrom: 0, depthTo: Math.max(depth, ...under), stepDown: st.stepDown, leave: 0 })
    }
  }

  for (const { setup, slicer, grid } of perSide) {
    if (signal?.aborted) throw new CarveCancelled()
    const label = SIDE_LABEL[setup.side]
    const freeing = setup === cutSetup && !!cutBit && doCutout
    const toSideNow = sideFrame(setup.side, placed).toSide
    const vertical = setup.side === 'top' || setup.side === 'bottom'
    const keepOut = [
      ...(boxes.length ? keepOutFor(setup, boxes, toSideNow) : []),
      ...(frame && vertical ? keepOutFor(setup, [frame], toSideNow) : []),
      ...(cage.length && !vertical ? keepOutFor(setup, cage, toSideNow) : []),
    ]
    // The cut-out goes through the block, so the openings are the same seen from either face.
    const dropOut: Contour[] =
      openingsFp && vertical
        ? openingsFp.footprint.map((poly) => ({
            closed: true,
            pts: poly.map(([x, y]) => {
              const q = toSideNow(x, y, 0)
              return { x: q[0], y: -q[1] }
            }),
          }))
        : []
    const warnings2: string[] = []
    const plans: CarvePlan[] = []

    // One slice pass over this side's whole depth grid, shared by every stage: the dominant
    // cost of planning, done once instead of once per bit.
    const shared: Map<number, SliceResult> = new Map()
    for (const key of grid) {
      if (signal?.aborted) throw new CarveCancelled()
      await yieldFrame()
      shared.set(key, slicer.slice(setup.top - Math.max(key / 1e6, 1e-4)))
      onProgress?.(++done / totalUnits)
    }
    const ctx: PlanContext = { slices: shared, sampleCap: SAMPLE_CAP }

    for (let k = 0; k < setup.stages.length; k++) {
      const stage = setup.stages[k]
      const cutout = isChannelCut(stage.role)
      const fromOpposite = stage.role === 'channel' && counter
      const straight = !cutout && stage.role !== 'engrave'
      // How deep the finer straight moments after this one get. Down to there they take off the
      // allowance this one leaves and check what nothing reached (slots, holes, corners); below it
      // this moment is the last one, so it does both itself.
      const finerTo = setup.stages.slice(k + 1).reduce((m, x) => (x.role !== 'engrave' && !isChannelCut(x.role) ? Math.max(m, x.depthTo) : m), -Infinity)
      // Rest machining: a finer moment only pockets what the coarser ones left.
      const rest = cutout ? [] : plans.filter((_, j) => setup.stages[j].role !== 'engrave' && !isChannelCut(setup.stages[j].role))
      // Depths run from the stock face: the model face sits `faceOffset` below it. The cut-out
      // has no layers (it starts at the bottom of the block) — only the through-cut.
      const plan = await buildCarvePlan(
        setup.placed.positions,
        setup.top,
        {
          bit: stage.bit,
          stepDown: stage.stepDown,
          stockThickness: cutout ? setup.blockDepth : setup.faceOffset + stage.depthTo,
          startDepth: cutout ? setup.blockDepth : setup.faceOffset + stage.depthFrom,
          blockDepth: setup.blockDepth,
          margin: st.margin,
          leave: stage.leave,
          leaveTo: setup.faceOffset + finerTo,
          // Nothing has cut the margin over a side face yet: its passes start at the stock face.
          passFrom: straight && !vertical ? 0 : undefined,
          channel: cutout || !vertical ? undefined : setup === cutSetup ? swept : flip(swept),
          keepOut: cutout ? undefined : keepOut,
          throughCut: cutout,
          throughOutline: fromOpposite ? counter!.outline : cutout ? outline : undefined,
          throughSplit: fromOpposite ? counter!.split : cutout ? throughSplit : undefined,
          bridgeDepths: fromOpposite ? counter!.bridges : cutout ? bridgeDepths : undefined,
          throughDepth: fromOpposite ? counter!.depth : cutout ? cutThrough : undefined,
          release: !fromOpposite,
          tabs: bridges,
          outputs: st.outputs,
          units: st.units,
          multiSide: true,
          rings: st.outputs.pocket,
          rest,
          reachCheck: straight && stage.depthTo > finerTo + 1e-6,
          reachFrom: setup.faceOffset + finerTo,
          dropOut: cutout ? undefined : dropOut,
          passStep: st.passStep,
          labelPrefix: `${label} · ${STAGE_LABEL[stage.role]}`,
          key: `${st.key ?? ''}|${setup.side}|${k}`,
        },
        (f) => onProgress?.((done + f) / totalUnits),
        signal,
        ctx,
      )
      plans.push(plan)
      layers += plan.layers.length
      if (plan.unreached) {
        const u = plan.unreached
        narrowest = Math.min(narrowest, u.width)
        warnings2.push(
          `${label}: ${u.count > 1 ? `${u.count} spots` : 'a spot'} narrower than ${stage.bit.name} stay${u.count > 1 ? '' : 's'} uncut (the narrowest about ${fmtLen(u.width, st.units)} wide, at ${fmtLen(u.depth, st.units)}) — add a moment with a bit of ${fmtLen(u.width, st.units)} or less.`,
        )
      }
      for (const w of plan.warnings) {
        const line = `${label} · ${STAGE_LABEL[stage.role]}: ${w}`
        if (!seenWarnings.has(line)) {
          seenWarnings.add(line)
          warnings2.push(line)
        }
      }
      onProgress?.(++done / totalUnits)
    }
    shared.clear()
    if (freeing) {
      const n = bridges.count
      const met = !!counter && opposite != null && cutThrough + counter.depth >= setup.blockDepth - 1e-6
      warnings2.push(
        met
          ? `${label} · Cut out: ${fmtLen(cutThrough, st.units)} of the ${fmtLen(setup.blockDepth, st.units)} block is in reach from this face — the ${SIDE_LABEL[opposite!.side]} face's Channel cuts the rest from the other side, along the same slots${n > 0 ? `; leave the ${n} bridge${n === 1 ? '' : 's'} (${fmtLen(bridges.width, st.units)}) so the part stays seated in the block` : ''}.`
          : cutThrough < setup.blockDepth - 1e-6
          ? `${label} · Cut out: only ${fmtLen(cutThrough, st.units)} of the ${fmtLen(setup.blockDepth, st.units)} block is in reach — the part stays attached until the block is split into layers.`
          : n > 0
          ? `${label} · Cut out: the outline is cut through the ${fmtLen(setup.blockDepth, st.units)} block — leave the ${n} bridge${n === 1 ? '' : 's'} (${fmtLen(bridges.width, st.units)}) so the part stays seated in the block for the next flip.`
          : `${label} · Cut out: no bridges — the part comes loose at the cut-out${setup !== setups[setups.length - 1] ? ', before the remaining faces are carved' : ''}.`,
      )
    }
    sides.push({
      side: setup.side,
      label,
      placed: setup.placed,
      cutDepth: setup.analysis.needed ? setup.analysis.cutDepth : 0,
      faceOffset: setup.faceOffset,
      faceDepth: setup.faceOffset + (setup.analysis.needed ? setup.analysis.cutDepth : 0),
      blockDepth: setup.blockDepth,
      freeing,
      shortBy: shortBy.get(setup) ?? 0,
      stages: setup.stages,
      plans,
      warnings: warnings2,
    })

    // Each side becomes its own sheet on the canvas, so the setups read like a job packet. The
    // sheets sit side by side with a gap, spaced by their real size: a big model never runs
    // into the next setup's paths.
    let half = { x: 0, y: 0 }
    for (const p of plans)
      for (const c of p.stock)
        for (const q of c.pts) half = { x: Math.max(half.x, Math.abs(q.x)), y: Math.max(half.y, Math.abs(q.y)) }
    const xoff = sheet === 0 ? 0 : cursor + SHEET_GAP + half.x
    cursor = xoff + half.x
    sheetHalfH = Math.max(sheetHalfH, half.y)
    for (const p of plans) for (const s of p.shapes) shapes.push({ ...s, x: s.x + xoff })
    sheet++
  }

  // The bridge release, on a sheet of its own after every setup: it is cut last of all. The block
  // outline goes with it as a guide, to line it up with the block again.
  for (const s of sides)
    for (const p of s.plans) {
      const cuts = releaseCuts(p, s.label, st.units, st.passStep)
      if (!cuts.length) continue
      const guide: Contour[] = [
        {
          closed: true,
          pts: [
            { x: s.placed.bbox.min.x - st.margin, y: -s.placed.bbox.max.y - st.margin },
            { x: s.placed.bbox.max.x + st.margin, y: -s.placed.bbox.max.y - st.margin },
            { x: s.placed.bbox.max.x + st.margin, y: -s.placed.bbox.min.y + st.margin },
            { x: s.placed.bbox.min.x - st.margin, y: -s.placed.bbox.min.y + st.margin },
          ],
        },
      ]
      const half = s.placed.size.x / 2 + st.margin
      const xoff = cursor + SHEET_GAP + half
      cursor = xoff + half
      const meta = { source: '3d' as const, role: 'outline' as const, bitId: p.bit.id }
      const add = (name: string, cs: Contour[], type: 'online' | 'guide', depth: number | null, note: string) => {
        const x = shapeFromWorld('slice', name, cs, { cut: { type, depth, offset: 0, bitDia: p.bit.diameter }, meta: { ...meta, note } })
        shapes.push({ ...x, x: x.x + xoff })
      }
      for (const c of cuts) add(c.name, p.tabs!.release, 'online', c.depth, 'cut last of all: takes the bridges away')
      add(`${s.label} · Bridge release · block outline`, guide, 'guide', null, 'line this up with the block')
    }

  warnings.push(...sides.flatMap((s) => s.warnings))
  if (skipped.length) warnings.push(`Faces with nothing to carve: ${skipped.join(', ')}`)
  info.layers = layers
  info.stages = setups.reduce((n, x) => n + x.stages.length, 0)
  info.bridges = cutBit && cutSetup ? bridges.count : 0
  info.cutout = cutBit && cutSetup && doCutout ? 1 : 0
  onProgress?.(1)
  const b = placed.bbox
  const block: MultiSidePlan['block'] = {
    min: [b.min.x - st.margin, b.min.y - st.margin, H - blockZ],
    max: [b.max.x + st.margin, b.max.y + st.margin, H],
  }
  return {
    key: st.key ?? '',
    sides,
    shapes,
    warnings,
    info,
    block,
    analysis,
    verticalShort,
    sheetHeight: 2 * sheetHalfH,
    narrowest: Number.isFinite(narrowest) ? narrowest : null,
    bridgeLayout,
  }
}

/** How far kept material's near face may be touched by a tip without being cut, mm. */
const KEEP_CONTACT = 0.02

/** How far the channel cut from the opposite face runs past where the cut-out stops, mm. */
const CHANNEL_MEET = 0.5

/**
 * How far the frame reaches into the cut-out's own channel, mm, when the cut-out cuts it: enough
 * that the faces find no room for their bit beside the cut-out where the part's wall is upright.
 */
const FRAME_OVERLAP = 0.05

/**
 * The through-openings of the part that the cut-out cuts as inside loops (bit radius R): what that
 * loop sweeps plus the plug inside it, which drops out once the loop is cut through the block.
 * An opening narrower than the bit is not cut by the cut-out, so it is not one of them.
 */
export function dropOutOpenings(outline: Contour[], R: number): Contour[] {
  const centre = offsetContours(outline, R)
  const areas = centre.map((c) => (c.closed && c.pts.length >= 3 ? signedArea(c.pts) : 0))
  const outer = Math.sign(areas.reduce((m, a) => (Math.abs(a) > Math.abs(m) ? a : m), 0))
  const out: Contour[] = []
  centre.forEach((c, i) => {
    if (!areas[i] || Math.sign(areas[i]) === outer) return
    out.push(...offsetContours([c], R))
  })
  // A piece of the part standing inside an opening is no plug.
  return out.length ? boolean('difference', out, outline) : out
}

/** Narrowest frame around the cut-out channel the plan is happy with, mm. */
const MIN_FRAME = 3

/** Canvas sheet pitch between two sides' shape groups (mm): the minimum, for small parts. */
export const SHEET_PITCH = 400
/** Space between two sheets on the canvas, mm. */
export const SHEET_GAP = 40
