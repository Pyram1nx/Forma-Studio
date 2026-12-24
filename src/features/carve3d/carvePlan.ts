// 2.5D carving plan: for every layer, the region the bit centre must avoid, and the geometry
// that results from it (guide contour, compensated toolpath, pocket region).
//
// Notation: depth d is measured down from the model top (z = H − d). S(d) is the model's
// section at depth d (material that must remain there). A bit with tip at depth d has,
// at height h above the tip, a section of radius reachRadius(bit, h) which sits at depth d − h.
//
//   Forbidden_i = ⋃ over sampled δ ≤ d_i of offset(S(δ), reachRadius(bit, d_i − δ))
//
// The bit centre must stay outside Forbidden_i: every shallower piece of material, however
// wide, is accounted for, so undercuts and V-bit flanks cannot gouge the shoulders above.
//
//   toolpath = boundary of Forbidden_i (the on-line centre path; not clipped to the stock).
//   pocket   = stock − offset(Forbidden_i, −r_top) − S(d_i)
//
// Pocket reasoning: a point p is removable in this layer iff some allowed centre c (c ∉
// Forbidden_i) lies within the bit's reach of p. The widest the bit gets inside the layer is
// r_top = reachRadius(bit, t) at the top of the layer (t = layer thickness; for flat, V and
// ball profiles the radius is non-decreasing in height, so the top is the widest). Hence
// p is reachable iff disk(p, r_top) is not contained in Forbidden_i, i.e. p ∉ erode(Forbidden_i,
// r_top). erode(F, r) = offset(F, −r). The kept material S(d_i) is subtracted explicitly so the
// pocket can never cover material that must stay, even where Forbidden does not reach far
// enough around it.
import type { Contour, Pt, Shape, Units } from '../../model/types'
import { fmtLen, shapeFromWorld } from '../../model/factory'
import { boolean, offsetContours, signedArea, splitRegions, strokeOutline } from '../../geometry/offset'
import { coneHeight, radiusAtHeight, type Bit } from './bits'
import { sliceDetailed, yieldFrame, type SliceResult } from './slicer'

export interface TabSettings {
  /** Number of uncut bridges around the through-cut outline (0 = none). */
  count: number
  /** Bridge width along the outline, mm. */
  width: number
  /** Height of material left at the bridge, mm. */
  height: number
  /**
   * Let the planner pick the number of bridges from the outline's length (count is ignored) and
   * place them (see bridgeLayout.ts). Default false.
   */
  auto?: boolean
  /**
   * Bridge centres the user placed, model-frame x/y (mm). They win over count and auto: the
   * multi-sided planner snaps each onto the cut-out path. Default: none.
   */
  spots?: [number, number][]
  /**
   * Arc-length centres of the bridges along the main (largest) loop of the cut-out's centre path,
   * from its first point. Resolved by the planner from the above; when set, `count` is its length.
   */
  at?: number[]
}

export interface CarveSettings {
  bit: Bit
  /** Step-down per layer, mm. */
  stepDown: number
  /** Stock thickness, mm. Capped at the model height. */
  stockThickness: number
  /** Margin around the model footprint, mm. Raised to the bit's reach + 1 mm if smaller. */
  margin: number
  throughCut: boolean
  tabs?: TabSettings
  outputs: { contour: boolean; toolpath: boolean; pocket: boolean }
  units: Units
  /** Depth the plan starts at (a previous stage already carved above it), mm. Default 0. */
  startDepth?: number
  /**
   * The whole block below the plan top, mm, when this plan only carves part of it (a stage of
   * a multi-sided setup). Previews draw the block this deep. Default: the carve depth.
   */
  blockDepth?: number
  /**
   * Radial stock to leave on every wall, mm (a roughing pass leaves it for the finishing bit).
   * The bit centre keeps this much further from the material. Default 0.
   */
  leave?: number
  /**
   * Deepest tip depth `leave` applies to, mm: as deep as the finishing bits after this one reach.
   * Below it nothing comes to take the allowance off, so this bit cuts to the true wall. Default:
   * all the way down.
   */
  leaveTo?: number
  /**
   * Depth the manual passes of the first layer start from, mm, when the wood above `startDepth` is
   * still there (the block margin over a side face). Default: startDepth.
   */
  passFrom?: number
  /**
   * What the cut-out's channel cuts anyway (design space). Pockets and toolpaths that lie wholly
   * inside it are left out. Default: none.
   */
  channel?: Contour[]
  /**
   * Extra material the bit must not touch, besides the model: regions (design space) present
   * from depth `from` to `to`. The multi-sided planner keeps its bridges here so no setup cuts
   * them.
   */
  keepOut?: KeepOut[]
  /** Outline for the through-cut. Default: the union of the layer sections. */
  throughOutline?: Contour[]
  /**
   * The through-cut's centre path already split at the bridges (see bridgeSplit). The
   * multi-sided planner passes it so the bridges the other faces leave standing are exactly
   * where the cut-out leaves them. Default: split here.
   */
  throughSplit?: { through: Contour[]; tabs: Contour[] }
  /** Depth of the through-cut, mm. Default: the carve depth. */
  throughDepth?: number
  /**
   * Depth each bridge piece of the through-cut is cut to, mm, parallel to the split's tabs (the
   * multi-sided planner seats every bridge at the part's own edge). Default: the through depth
   * less the bridge height for all of them (bridges at the far side).
   */
  bridgeDepths?: number[]
  /** Prepended to every shape name, e.g. "Top · Rough" for a multi-sided plan. */
  labelPrefix?: string
  /**
   * This plan is one face of a multi-sided (flip) job: undercut warnings are meaningless (the
   * flip reaches them) and their scan is skipped. Default false.
   */
  multiSide?: boolean
  /** Identifies the inputs this plan was made from. The dialog compares it with its current key. */
  key?: string
  /**
   * Plans of the coarser bits that already ran on this face, in the same frame (rest machining).
   * Pockets then cover only the rest material: what none of those bits could reach. Toolpaths
   * are unchanged — the walls still need this bit's pass to take off the allowance left there.
   */
  rest?: CarvePlan[]
  /** false = plain step-downs, no extra layers at the model's flat faces. Default true. */
  flats?: boolean
  /**
   * Look for waste this bit (and the `rest` plans before it) cannot reach: slots, holes and
   * acute corners narrower than the bit. Set on a face's finest straight moment. Default false.
   */
  reachCheck?: boolean
  /** The reach check only looks at layers deeper than this, mm (finer bits check the rest). */
  reachFrom?: number
  /**
   * Regions (design space) whose waste falls out by itself: through-openings the cut-out cuts all
   * the way round, through the whole block, as inside loops. Once that loop is cut the plug inside
   * drops out, so toolpaths and pockets that lie wholly inside one are left out. Default: none.
   */
  dropOut?: Contour[]
  /**
   * Manual depth passes, mm (for an Origin without Auto Pass): every cut is repeated as a stack of
   * shapes, each one `passStep` deeper than the one before, down to its own depth. The user steps
   * through the stack with Origin's select button and cuts each in turn. 0 / undefined = one shape
   * per cut at its final depth (Auto Pass steps down by itself).
   */
  passStep?: number
  /**
   * false = no bridge-release cut (the channel cut from the face opposite the cut-out only goes
   * down to the bridges; the release is the cut-out's). Default true.
   */
  release?: boolean
}

/** An on-line cut as it goes into the files: the loops cut to one depth. */
export interface CarveCut {
  /** Tip depth below the plan top, mm. */
  depth: number
  /** 1-based layer whose path this is (the deepest layer of a stack of identical paths). */
  layer: number
  contours: Contour[]
  /** Per contour, the depth its manual passes start from, mm (see passDepths). */
  from: number[]
}

/** A pocket as it goes into the files: a terrace cleared to one floor. */
export interface CarvePocket {
  /** Floor depth below the plan top, mm. */
  depth: number
  /** 1-based layer whose floor this is. */
  layer: number
  /** Depth its manual passes start from, mm (see passDepths). */
  from: number
  region: Contour[]
}

/** Waste no bit of the face reached (see CarveSettings.reachCheck). */
export interface Unreached {
  /** Separate areas at the layer that has the most of them. */
  count: number
  /** Width of the narrowest of them, mm: a bit this wide or finer would get in. */
  width: number
  /** Depth of the layer the narrowest one was found at, mm. */
  depth: number
}

export interface KeepOut {
  regions: Contour[]
  /** Depth band the regions occupy, mm from the plan top. */
  from: number
  to: number
}

export interface CarveLayer {
  index: number
  /** Tip depth below the model top, mm. */
  depth: number
  /** Side offset of the bit centre at the top of the layer, mm (the reach at that height). */
  sideOffset: number
  /** Number of guide contours in the material that remains at this depth. */
  contours: number
  /** Chains that did not close at this depth (mesh not watertight). */
  openLoops: number
  /** Real slice outline S(d), design space (y down). */
  guide: Contour[]
  /**
   * Region the bit centre must stay out of (its boundary is the centre path), design space. Can
   * hold loops far off the stock — the outer edge of a kept frame — so draw and cut `path`.
   */
  toolpath: Contour[]
  /** The centre path the bit actually follows: the loops of `toolpath` that touch the stock. */
  path: Contour[]
}

export interface CarvePlan {
  /** Settings key this plan was computed for. */
  key: string
  /** The bit the plan was made for (the finished surface and animation cut with it). */
  bit: Bit
  layers: CarveLayer[]
  shapes: Omit<Shape, 'id'>[]
  warnings: string[]
  info: Record<string, number | string>
  /**
   * z of the plan top, mm: the face depths are measured from. The model top for a single-sided
   * plan; the stock face of a multi-sided setup (above the model when the block has margin there).
   */
  modelH: number
  /** Stock thickness as set, mm (not capped at the model height). */
  stockThickness: number
  /** Depth actually carved, mm (min of model height and stock thickness). */
  carveDepth: number
  /** Depth of the through-cut, mm (the carve depth unless set otherwise). */
  throughDepth: number
  /** The whole block below the plan top, mm, when deeper than this plan carves (see CarveSettings). */
  blockDepth?: number
  /** Stock block footprint, design space. */
  stock: Contour[]
  /** Union of all kept contours: the model's footprint, design space. */
  outline: Contour[]
  /** True when the piece is cut out along the outline. */
  throughCut: boolean
  /**
   * Through-cut split (bit centre paths): pieces cut all the way, bridges cut to their own depth
   * (`bridgeDepths[k]`; `bridgeDepth` is the shallowest). `release` is the bridge-release cut:
   * per bridge a closed there-and-back path over it, cut to `releaseDepth` to take the bridge
   * away (see releasePaths). Null without a through-cut.
   */
  tabs: { through: Contour[]; bridges: Contour[]; bridgeDepth: number; bridgeDepths: number[]; release: Contour[]; releaseDepth: number } | null
  /** The pockets as they are cut, shallow first. Empty without pocket output. */
  pockets: CarvePocket[]
  /** Manual depth passes the shapes are stacked with, mm; 0 = one shape per cut, for Auto Pass. */
  passStep: number
  /** The `cuts` go into the files (toolpath output is on). */
  online: boolean
  /** Waste left standing because it is narrower than the bits (only with reachCheck). */
  unreached?: Unreached | null
  /**
   * The on-line toolpaths as they are cut: a path that runs unchanged through several layers
   * comes once, at the deepest of them, and paths inside drop-out openings are left out. What the
   * preview draws and the animation follows; `layers[].path` keeps every layer's full path.
   */
  cuts: CarveCut[]
}

/** Thrown when a run is cancelled through the AbortSignal. */
export class CarveCancelled extends Error {
  constructor() {
    super('carve plan cancelled')
    this.name = 'CarveCancelled'
  }
}

/** Work shared between the stage plans of one side (see buildMultiSidePlan). */
export interface PlanContext {
  /**
   * Shared slice cache, keyed by rounded depth. Multi-side planning slices the rotated mesh
   * once per grid depth and hands the results to every stage of that side, instead of each
   * stage slicing the mesh again.
   */
  slices?: Map<number, SliceResult>
  /** Cap on per-layer depth samples; lower keeps V-bit stage grids light. Default 40. */
  sampleCap?: number
}

const round2 = (v: number) => Math.round(v * 100) / 100

/** Depth we actually carve: the stock thickness, but never deeper than the model. */
export function carveDepth(modelH: number, stockT: number): number {
  return Math.max(0, Math.min(modelH, stockT))
}

/**
 * How deep the stock under the plan top is, mm: what a preview of the plan draws. A stage of a
 * multi-sided setup carves only part of its block, and the rest is still there below it.
 */
export function stockDepth(plan: Pick<CarvePlan, 'stockThickness' | 'carveDepth' | 'throughDepth' | 'blockDepth'>): number {
  return Math.max(plan.stockThickness, plan.carveDepth, plan.throughDepth, plan.blockDepth ?? 0)
}

/** Number of layers needed to reach `depth` with step `step`, starting at `from` (default 0). */
export function layerCount(depth: number, step: number, from = 0): number {
  if (depth <= from + 1e-9 || step <= 0) return 0
  return Math.max(1, Math.ceil((depth - from) / step - 1e-6))
}

/** Tip depth of every layer: min(from + i·s, depth). */
export function layerDepths(depth: number, step: number, from = 0): number[] {
  const n = layerCount(depth, step, from)
  return Array.from({ length: n }, (_, i) => Math.min(from + (i + 1) * step, depth))
}

/**
 * Tool radius at height h above the tip. Above the flutes the cutter is the shank, so the
 * radius is the larger of shank and cutter (conservative when the shank is smaller).
 */
export function reachRadius(bit: Bit, h: number): number {
  const R = bit.diameter / 2
  const shankR = (bit.shankDiameter ?? bit.diameter) / 2
  if (h > bit.fluteLength + 1e-9) return Math.max(R, shankR)
  return radiusAtHeight(bit, h)
}

/**
 * Intermediate depth samples per layer: never more than SECTION_SPACING apart (the model's
 * sections), and, below `cap` (40), close enough that the tool radius changes by at most 0.02 mm
 * between two samples (V and ball bits).
 */
export function samplesPerLayer(bit: Bit, step: number, cap = 40): number {
  const K = 200
  let slope = 0
  for (let k = 0; k < K; k++) {
    const h0 = (step * k) / K
    const h1 = (step * (k + 1)) / K
    slope = Math.max(slope, Math.abs(reachRadius(bit, h1) - reachRadius(bit, h0)) / (h1 - h0))
  }
  // The model must be sampled densely too, whatever the bit: a feature that lives between two
  // samples (a blade edge between the faces of an 8 mm roughing step) is invisible to the
  // forbidden region, and the bit cuts straight through it.
  const bySection = Math.ceil(step / SECTION_SPACING - 1e-9)
  return Math.min(Math.max(cap, bySection), Math.max(1, bySection, Math.ceil((slope * step) / 0.02 - 1e-9)))
}

/** Widest gap between two model sections the forbidden region is built from, mm. */
export const SECTION_SPACING = 0.5

/** Sorted, de-duplicated depth samples in [0, T]: layer boundaries plus n−1 samples per layer. */
export function depthGrid(T: number, step: number, n: number): number[] {
  const N = layerCount(T, step)
  const raw: number[] = [0]
  for (let i = 0; i < N; i++) for (let k = 1; k <= n; k++) raw.push(Math.min(T, i * step + (k * step) / n))
  const out: number[] = []
  for (const v of raw.sort((a, b) => a - b)) if (!out.length || v - out[out.length - 1] > 1e-9) out.push(v)
  return out
}

/** Footprint bbox of the placed model in design coordinates (y down). */
function footprint(positions: Float32Array) {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i]
    const y = -positions[i + 1]
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
  return { minX, minY, maxX, maxY }
}

const absArea = (cs: Contour[]) => Math.abs(cs.reduce((a, c) => a + (c.closed ? signedArea(c.pts) : 0), 0))

/**
 * Split closed outline contours at `count` bridge positions of length `width`. Returns the pieces
 * that are cut through and the bridge pieces (cut only to the bridge depth). With no tabs the
 * outline comes back unchanged. Holes (loops wound against the outer boundary) are cut through
 * whole: what is inside a hole is waste, and a bridge there would only hold the plug in place.
 */
export function splitTabs(contours: Contour[], count: number, width: number, places?: number[]): { through: Contour[]; tabs: Contour[] } {
  if ((places ? places.length : count) <= 0 || width <= 0) return { through: contours, tabs: [] }
  // `places` (arc lengths) place the bridges of the main (largest) loop; the other outer loops
  // spread `count`.
  let main = -1
  if (places) {
    let big = 0
    contours.forEach((c, i) => {
      const a = c.closed && c.pts.length >= 3 ? Math.abs(signedArea(c.pts)) : 0
      if (a > big) {
        big = a
        main = i
      }
    })
  }
  const through: Contour[] = []
  const tabs: Contour[] = []
  const areas = contours.map((c) => (c.closed && c.pts.length >= 3 ? signedArea(c.pts) : 0))
  const outerSign = Math.sign(areas.reduce((m, a) => (Math.abs(a) > Math.abs(m) ? a : m), 0))
  for (let ci = 0; ci < contours.length; ci++) {
    const c = contours[ci]
    if (!c.closed || c.pts.length < 3 || Math.sign(areas[ci]) !== outerSign) {
      through.push(c)
      continue
    }
    const pts: Pt[] = [...c.pts, c.pts[0]]
    const cum: number[] = [0]
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y))
    const P = cum[cum.length - 1]
    if (P <= 0) continue
    const centres = ci === main && places ? places.map((s) => ((s % P) + P) % P) : Array.from({ length: Math.max(0, count) }, (_, k) => ((k + 0.5) * P) / count)
    if (!centres.length) {
      through.push(c)
      continue
    }
    const w = Math.min(width, (0.9 * P) / centres.length)
    const at = (s: number): Pt => {
      let j = 0
      while (j < cum.length - 2 && cum[j + 1] < s) j++
      const seg = cum[j + 1] - cum[j] || 1
      const f = (s - cum[j]) / seg
      return { x: pts[j].x + f * (pts[j + 1].x - pts[j].x), y: pts[j].y + f * (pts[j + 1].y - pts[j].y) }
    }
    const piece = (s0: number, s1: number): Contour => {
      const out: Pt[] = [at(s0)]
      for (let j = 0; j < pts.length; j++) if (cum[j] > s0 + 1e-9 && cum[j] < s1 - 1e-9) out.push(pts[j])
      out.push(at(s1))
      return { closed: false, pts: out }
    }
    const ivs: [number, number][] = []
    for (const centre of centres) {
      const a = centre - w / 2
      const b = centre + w / 2
      // A bridge across the loop's first point is still one piece: its end runs on from the start.
      const across = (from: number, to: number): Contour => ({ closed: false, pts: [...piece(from, P).pts, ...piece(0, to).pts.slice(1)] })
      if (a < 0) {
        ivs.push([0, b], [a + P, P])
        tabs.push(across(a + P, b))
      } else if (b > P) {
        ivs.push([a, P], [0, b - P])
        tabs.push(across(a, b - P))
      } else {
        ivs.push([a, b])
        tabs.push(piece(a, b))
      }
    }
    ivs.sort((x, y) => x[0] - y[0])
    const runs: Contour[] = []
    let cursor = 0
    for (const [a, b] of ivs) {
      if (a > cursor + 1e-6) runs.push(piece(cursor, a))
      cursor = Math.max(cursor, b)
    }
    if (cursor < P - 1e-6) runs.push(piece(cursor, P))
    // The runs either side of the loop's first point are one cut, unless a bridge sits there.
    const first = runs[0]
    const last = runs[runs.length - 1]
    if (runs.length > 1 && ivs.length && ivs[0][0] > 1e-6 && cursor < P - 1e-6) {
      runs.pop()
      runs[0] = { closed: false, pts: [...last.pts, ...first.pts.slice(1)] }
    }
    through.push(...runs)
  }
  return { through, tabs }
}

/**
 * The through-cut's bit centre path (one bit radius `R` outside the outline), split at the
 * bridges. The bit cuts a radius past each end of a through piece, so the gap left on the centre
 * path is the bridge width plus the bit diameter: the wood left standing is the bridge width.
 */
export function bridgeSplit(outline: Contour[], R: number, tabs: TabSettings): { through: Contour[]; tabs: Contour[] } {
  const centre = offsetContours(outline, R)
  return splitTabs(centre, tabs.count, tabs.width > 0 ? tabs.width + 2 * R : 0, tabs.at)
}

/** How far the bridge-release cut runs past each end of a bridge, mm. */
export const RELEASE_RUN_ON = 2

/**
 * The bridge-release cut: per bridge, its piece of the through-cut's centre path, a little longer
 * than the gap the cut-out leaves (RELEASE_RUN_ON past each end), as a CLOSED there-and-back
 * path — forward along the curve and back over itself. Shaper's Auto Pass plunges a closed path
 * progressively while it goes back and forth, so the bit works down through the bridge instead
 * of cutting it at full depth in one go (an open path is cut once, start to end).
 */
export function releasePaths(outline: Contour[], R: number, tabs: TabSettings): Contour[] {
  if (tabs.count <= 0 || tabs.width <= 0) return []
  const pieces = bridgeSplit(outline, R, { ...tabs, width: tabs.width + 2 * RELEASE_RUN_ON }).tabs.map((c) => c.pts)
  // A bridge across the start of its loop comes as two pieces: join them back up.
  const same = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y) < 1e-6
  for (let i = 0; i < pieces.length; i++)
    for (let j = 0; j < pieces.length; j++) {
      if (i === j || !pieces[i].length || !pieces[j].length) continue
      if (same(pieces[i][pieces[i].length - 1], pieces[j][0])) {
        pieces[i] = [...pieces[i], ...pieces[j].slice(1)]
        pieces[j] = []
      }
    }
  return pieces
    .filter((pts) => pts.length >= 2)
    .map((pts) => ({ closed: true, pts: [...pts, ...pts.slice(1, -1).reverse()] }))
}

/**
 * The bridge-release cuts of a cut-out plan: one entry per depth (several with manual passes),
 * each over all of `plan.tabs.release`. They come after everything else, so they are not among
 * the plan's own shapes. `label` is the face they are cut from.
 */
export function releaseCuts(plan: CarvePlan, label: string, units: Units, passStep?: number): { name: string; depth: number }[] {
  if (!plan.tabs?.release.length) return []
  const ds = passDepths(0, plan.tabs.releaseDepth, passStep)
  return ds.map((depth, i) => ({
    name: `${label} · Bridge release${ds.length > 1 ? ` · pass ${i + 1}/${ds.length}` : ''} · ${fmtLen(depth, units)}`,
    depth,
  }))
}

/**
 * Room an inside-cut slot of the cut-out leaves beside the bit, mm: the bit runs up the part's
 * side and back down the frame's side this far apart, so the slot is never exactly one bit wide
 * (an inside cut of a slot as wide as the bit has no path left).
 */
export const SLOT_PLAY = 0.5

/** An open polyline shortened by `by` at both ends ([] when nothing is left). */
export function trimEnds(pts: Pt[], by: number): Pt[] {
  if (by <= 0 || pts.length < 2) return pts
  const cut = (ps: Pt[]): Pt[] => {
    let left = by
    for (let i = 0; i < ps.length - 1; i++) {
      const a = ps[i]
      const b = ps[i + 1]
      const L = Math.hypot(b.x - a.x, b.y - a.y)
      if (L > left) {
        const f = left / L
        return [{ x: a.x + f * (b.x - a.x), y: a.y + f * (b.y - a.y) }, ...ps.slice(i + 1)]
      }
      left -= L
    }
    return []
  }
  const head = cut(pts)
  return head.length >= 2 ? cut(head.reverse()).reverse() : []
}

/**
 * The cut-out as closed inside-cut shapes. Each piece of the bit-centre path (radius R outside the
 * part) becomes the region it sweeps, a little wider (SLOT_PLAY) on the frame's side: its inner
 * edge is the part's own outline, its ends are round like the bit, and Origin's inside cut runs
 * the bit round it — along the part, round the end, back along the frame. An open piece (the run
 * between two bridges) is first shortened by the play at both ends, so its round end sits where
 * the bit's own edge would: the bridge stays as wide as set. A closed loop round an opening
 * through the part becomes the opening itself; its plug falls out.
 */
export function slotRegions(pieces: Contour[], outline: Contour[], R: number, trim = true): Contour[] {
  const out: Contour[] = []
  for (const c of pieces) {
    const pts = c.closed ? c.pts : trim ? trimEnds(c.pts, SLOT_PLAY) : c.pts
    if (pts.length < 2) continue
    const band = offsetContours([{ closed: c.closed, pts }], R + SLOT_PLAY)
    out.push(...(outline.length ? boolean('difference', band, outline) : band))
  }
  return out
}

/**
 * Depths of the manual passes that take a cut from `from` down to `to`, `step` apart: from + step,
 * from + 2·step, … and `to` itself last. One pass (`to`) without a step or when there is nothing
 * above it to step through.
 */
export function passDepths(from: number, to: number, step: number | undefined): number[] {
  if (!step || !(step > 0) || to <= from + 1e-6) return [to]
  const n = Math.max(1, Math.ceil((to - from) / step - 1e-6))
  return Array.from({ length: n }, (_, k) => (k === n - 1 ? to : from + (k + 1) * step))
}

/** Two layers' paths closer than this everywhere are the same cut, mm. */
export const STACK_TOL = 0.05

const segDist = (p: Pt, a: Pt, b: Pt) => {
  const ex = b.x - a.x
  const ey = b.y - a.y
  const L2 = ex * ex + ey * ey
  const t = L2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.y - a.y) * ey) / L2)) : 0
  return Math.hypot(p.x - a.x - t * ex, p.y - a.y - t * ey)
}

/** Every vertex of `a` lies within `tol` of the closed polyline `b`. */
function within(a: Pt[], b: Pt[], tol: number): boolean {
  const n = b.length
  let j = 0 // the segment that was nearest last time: neighbouring vertices usually share it
  for (const p of a) {
    if (segDist(p, b[j], b[(j + 1) % n]) <= tol) continue
    let hit = false
    for (let k = 0; k < n; k++) {
      if (segDist(p, b[k], b[(k + 1) % n]) <= tol) {
        j = k
        hit = true
        break
      }
    }
    if (!hit) return false
  }
  return true
}

interface Box2 {
  x0: number
  y0: number
  x1: number
  y1: number
}

const boxOf = (pts: Pt[]): Box2 => {
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }
  for (const p of pts) {
    b.x0 = Math.min(b.x0, p.x)
    b.y0 = Math.min(b.y0, p.y)
    b.x1 = Math.max(b.x1, p.x)
    b.y1 = Math.max(b.y1, p.y)
  }
  return b
}

/** Closed loops that run within `tol` of each other all the way round (vertex to edge, both ways). */
export function sameLoop(a: Contour, b: Contour, tol = STACK_TOL, ba = boxOf(a.pts), bb = boxOf(b.pts)): boolean {
  if (!a.closed || !b.closed || a.pts.length < 3 || b.pts.length < 3) return false
  if (Math.abs(ba.x0 - bb.x0) > tol || Math.abs(ba.y0 - bb.y0) > tol || Math.abs(ba.x1 - bb.x1) > tol || Math.abs(ba.y1 - bb.y1) > tol) return false
  return within(a.pts, b.pts, tol) && within(b.pts, a.pts, tol)
}

/** Room for the bit centre narrower than this is no room, mm (Origin is not that accurate). */
export const SLIVER = 0.1

/**
 * The forbidden region with its slivers filled: holes (room for the bit centre) narrower than
 * SLIVER all along. They are what is left where two forbidden pieces nearly meet — the part and
 * the frame beside an upright wall — and a path there would cut nothing the paths around it
 * don't, while its pocket would be a bit-wide groove.
 */
export function fillSlivers(F: Contour[]): Contour[] {
  if (F.length < 2) return F
  const areas = F.map((c) => (c.closed && c.pts.length >= 3 ? signedArea(c.pts) : 0))
  const outer = Math.sign(areas.reduce((m, a) => (Math.abs(a) > Math.abs(m) ? a : m), 0))
  const thin = F.filter((c, i) => areas[i] !== 0 && Math.sign(areas[i]) !== outer && !offsetContours([c], -SLIVER / 2).length)
  return thin.length ? boolean('union', F, thin.map((c) => ({ closed: true, pts: [...c.pts].reverse() }))) : F
}

/** One run of identical paths through consecutive layers: cut once, to the deepest of them. */
interface Stack {
  contour: Contour
  box: Box2
  /** Index (0-based) of the deepest layer of the run: its depth is the cut's depth. */
  last: number
  /** Index of the shallowest layer of the run. */
  first: number
}

/**
 * Collapse every run of identical paths through consecutive layers into one cut at the run's
 * deepest layer. The forbidden region only grows with depth, so the deepest copy of a path is
 * also safe at every depth above it: with Auto Pass the Origin steps down along it from the
 * surface, and the copies above it would only cut the same line again.
 */
export function stackPaths(perLayer: Contour[][], tol = STACK_TOL): Stack[] {
  const stacks: Stack[] = []
  /** The previous (deeper) layer's loops, each with the stack it belongs to. */
  let below: { c: Contour; s: Stack }[] = []
  for (let i = perLayer.length - 1; i >= 0; i--) {
    const here: { c: Contour; s: Stack }[] = []
    const used = new Set<Stack>()
    for (const c of perLayer[i]) {
      if (!c.closed || c.pts.length < 3) continue
      const box = boxOf(c.pts)
      // Compared with the stack's own path (the one cut), so small steps can't add up.
      const match = below.find(({ s }) => !used.has(s) && sameLoop(c, s.contour, tol, box, s.box))
      if (match) {
        used.add(match.s)
        match.s.first = i
        here.push({ c, s: match.s })
        continue
      }
      const s: Stack = { contour: c, box, last: i, first: i }
      stacks.push(s)
      here.push({ c, s })
    }
    below = here
  }
  return stacks
}

/**
 * Depths (from the plan top `top`) of the model's flat, upward-facing faces: floors, ledges and
 * plateaus. Fixed step-downs put such a face between two layers, so the carve leaves a step
 * above it (or misses it); a layer exactly at its depth cuts it flat. Faces are kept when they
 * hold at least `minShare` of all the upward flat area (and at least 1 mm²), at most `max`.
 */
export function flatDepths(positions: Float32Array, top: number, minShare = 0.02, max = 24): number[] {
  const byZ = new Map<number, { area: number; z: number }>()
  let total = 0
  for (let t = 0; t < positions.length; t += 9) {
    const ax = positions[t], ay = positions[t + 1], az = positions[t + 2]
    const bx = positions[t + 3] - ax, by = positions[t + 4] - ay, bz = positions[t + 5] - az
    const cx = positions[t + 6] - ax, cy = positions[t + 7] - ay, cz = positions[t + 8] - az
    const nx = by * cz - bz * cy
    const ny = bz * cx - bx * cz
    const nz = bx * cy - by * cx
    const len = Math.hypot(nx, ny, nz)
    if (len < 1e-12 || nz / len < 0.995) continue
    // All three corners at one height (within 0.02 mm): a truly flat face.
    if (Math.abs(bz) > 0.02 || Math.abs(cz) > 0.02) continue
    const area = len / 2
    const z = Math.max(az, positions[t + 5], positions[t + 8])
    const key = Math.round(z * 50) // 0.02 mm bins
    // The bin stands for its highest face, exactly: a layer even a hair below a face has that face
    // in its section, and would leave all the wood above it standing.
    const bin = byZ.get(key)
    if (bin) {
      bin.area += area
      bin.z = Math.max(bin.z, z)
    } else byZ.set(key, { area, z })
    total += area
  }
  const min = Math.max(1, total * minShare)
  return [...byZ.entries()]
    .map(([, b]) => b)
    .filter((b) => b.area >= min)
    .sort((a, b) => b.area - a.area)
    .slice(0, max)
    .map((b) => top - b.z)
    .filter((d) => d > 1e-3)
    .sort((a, b) => a - b)
}

/** Closest two layers may sit, mm. */
const MIN_LAYER_GAP = 0.3

/**
 * Layer depths with the flat faces added: every flat depth inside (from, depth) becomes a layer,
 * and a regular layer within a quarter step of one is dropped (the flat one takes its place).
 */
export function layerDepthsWithFlats(depth: number, step: number, from: number, flats: number[]): number[] {
  const regular = layerDepths(depth, step, from)
  // Flats closer than this to the stage start or each other are not worth a layer of their own
  // (Origin's own Z accuracy is about a tenth of a millimetre). Of two close flats the shallower
  // one is kept, so the layer never cuts into the other. A flat just above the bottom does need
  // its layer: the bottom layer steers clear of it, which would leave a whole step-down on it.
  const inside: number[] = []
  for (const f of [...flats].sort((a, b) => a - b))
    if (f > from + MIN_LAYER_GAP && f < depth - 1e-4 && !inside.some((g) => f - g < MIN_LAYER_GAP)) inside.push(f)
  if (!inside.length) return regular
  const near = Math.max(step / 4, MIN_LAYER_GAP)
  const kept = regular.filter((d, i) => i === regular.length - 1 || !inside.some((f) => Math.abs(f - d) < near))
  const out: number[] = []
  for (const v of [...kept, ...inside].sort((a, b) => a - b)) if (!out.length || v - out[out.length - 1] > 1e-3) out.push(v)
  return out
}

/**
 * Region an earlier (coarser) plan has certainly cleared all the way down to depth `d`, design
 * space. Its first layer at or below `d` decides: there the bit centre ran everywhere outside that
 * layer's forbidden region F, and its body (radius r at the height of `d` above the tip) swept
 * the stock outside erode(F, r). (Where the allowance ends, see leaveTo, a deeper layer reaches a
 * little further than this one: the estimate then errs on the safe side.) Taking r at depth `d` — the narrowest the bit is anywhere in the
 * slab above — keeps the estimate on the safe side for V and ball bits. Empty when the earlier
 * plan never got that deep.
 */
export function clearedBy(prior: CarvePlan, d: number): Contour[] {
  const layer = prior.layers.find((l) => l.depth >= d - 1e-6)
  if (!layer) return []
  const r = reachRadius(prior.bit, Math.max(0, layer.depth - d))
  if (!layer.toolpath.length) return prior.stock
  return boolean('difference', prior.stock, r > 1e-9 ? offsetContours(layer.toolpath, -r) : layer.toolpath)
}

/**
 * Build the per-layer carving geometry. `positions` is the placed model (mm, Z up, min Z = 0).
 * The model top is at z = modelH. Yields to the UI between layers and throws CarveCancelled
 * when `signal` aborts.
 */
export async function buildCarvePlan(
  positions: Float32Array,
  modelH: number,
  st: CarveSettings,
  onProgress?: (fraction: number) => void,
  signal?: AbortSignal,
  ctx?: PlanContext,
): Promise<CarvePlan> {
  const { bit, units } = st
  if (bit.carvable === false || bit.type === 'undercut') throw new Error(bit.carveReason ?? 'This bit cannot carve top-down.')
  const s = st.stepDown
  const T = carveDepth(modelH, st.stockThickness)
  // Stages after the first start below material a previous stage already carved away. A start
  // at or below the carve depth leaves no layers (an outline-only cut-out stage).
  const d0 = Math.max(0, st.startDepth ?? 0)
  const passFrom = st.passFrom ?? d0
  // Flat faces of the model get a layer of their own, so floors and ledges come out flat.
  const flats = st.flats === false ? [] : flatDepths(positions, modelH)
  const depths = layerDepthsWithFlats(T, s, d0, flats)
  const N = depths.length
  const R = bit.diameter / 2
  const maxReach = Math.max(R, (bit.shankDiameter ?? bit.diameter) / 2)
  const fmt = (mm: number) => fmtLen(mm, units)
  const pad = Math.max(2, String(N).length)
  const L = (i: number) => `L${String(i).padStart(pad, '0')}`
  const prefix = st.labelPrefix ? `${st.labelPrefix} · ` : ''
  const label = (i: number, role: string, d: number) => `${prefix}${L(i)} · ${role} · ${fmt(d)}`

  const fp = footprint(positions)
  const m = Math.max(st.margin, maxReach + 1)
  const stockRect: Contour[] = [
    {
      closed: true,
      pts: [
        { x: fp.minX - m, y: fp.minY - m },
        { x: fp.maxX + m, y: fp.minY - m },
        { x: fp.maxX + m, y: fp.maxY + m },
        { x: fp.minX - m, y: fp.maxY + m },
      ],
    },
  ]

  const [sx0, sx1, sy0, sy1] = [fp.minX - m, fp.maxX + m, fp.minY - m, fp.maxY + m]

  // S(d): one slice per distinct depth, shared by neighbouring layers — and, via the context,
  // by the other stages carved on the same face of the block.
  const slices = ctx?.slices ?? new Map<number, SliceResult>()
  const keepAt = (d: number): SliceResult => {
    const key = Math.round(d * 1e6)
    const hit = slices.get(key)
    if (hit) return hit
    // d = 0 sits exactly on the top face; sample just below it instead.
    const res = sliceDetailed(positions, modelH - Math.max(d, 1e-4))
    slices.set(key, res)
    return res
  }

  const n = samplesPerLayer(bit, s, ctx?.sampleCap)
  const keepOut = (st.keepOut ?? []).filter((k) => k.regions.length && k.to > k.from && k.from < T)
  // Keep-out bands thinner than a layer must still be sampled: add their edges to the grid.
  // Every flat face is sampled just below its top even when it has no layer of its own, so no
  // layer cuts into it between two samples.
  const flatSamples = flats.filter((f) => f > 0 && f + 0.01 < T).map((f) => f + 0.01)
  const extra = [...depths, ...flatSamples, ...keepOut.flatMap((k) => [Math.max(0, k.from), Math.min(T, k.to)])]
  const grid = [...new Set([...depthGrid(T, s, n), ...extra])].sort((a, b) => a - b).filter((v, i, a) => i === 0 || v - a[i - 1] > 1e-9)
  const leaveAt = (d: number) => (d <= (st.leaveTo ?? Infinity) + 1e-6 ? Math.max(0, st.leave ?? 0) : 0)

  const forbiddenAt = (d: number): Contour[] => {
    // Sections that the bit meets at the same radius (all of a flat bit's flute length) are
    // united first and offset once: the dense section grid costs a union each, not an offset.
    const byRadius = new Map<number, Contour[]>()
    const leave = leaveAt(d)
    for (const delta of grid) {
      if (delta > d + 1e-9) break
      let set = keepAt(delta).contours
      for (const k of keepOut) if (delta >= k.from - 1e-9 && delta <= k.to + 1e-9) set = set.length ? boolean('union', set, k.regions) : k.regions
      if (!set.length) continue
      const r = Math.round((reachRadius(bit, Math.max(0, d - delta)) + leave) * 1e4) / 1e4
      const cur = byRadius.get(r)
      byRadius.set(r, cur ? boolean('union', cur, set) : set)
    }
    let F: Contour[] = []
    for (const [r, set] of byRadius) {
      const grown = r > 1e-9 ? offsetContours(set, r) : set
      F = F.length ? boolean('union', F, grown) : grown
    }
    return F
  }

  const warnings: string[] = []
  let undercutAt: number | null = null
  let scanned = 0 // grid index of the shallow end of the next undercut check
  // In a multi-sided job the flip itself reaches undercuts, so the single-face check is off.
  const checkUndercuts = !st.multiSide
  const cut = (type: 'guide' | 'online' | 'pocket' | 'outside' | 'inside', depth: number) => ({ type, depth, offset: 0, bitDia: bit.diameter })
  const note = (d: number) => `tip depth ${fmt(d)} (${bit.name})`
  const passStep = st.passStep && st.passStep > 0 ? st.passStep : 0
  /**
   * One cut as shapes: a single shape at `depth`, or with manual passes a stack of identical
   * shapes from `from` down to `depth`, `passStep` apart (pass 1 the shallowest).
   */
  const emit = (
    out: Omit<Shape, 'id'>[],
    base: string,
    contours: Contour[],
    type: 'online' | 'pocket' | 'inside',
    depth: number,
    from: number,
    meta: NonNullable<Shape['meta']>,
  ) => {
    // Nothing to cut at (or above) the face.
    if (depth <= 0.01 || !contours.length) return
    const ds = passDepths(from, depth, passStep)
    ds.forEach((d, k) => {
      const many = ds.length > 1
      out.push(
        shapeFromWorld('slice', many ? `${base} · pass ${k + 1}/${ds.length} · ${fmt(d)}` : `${base} · ${fmt(d)}`, contours, {
          cut: cut(type, d),
          meta: many ? { ...meta, note: `pass ${k + 1} of ${ds.length} down to ${fmt(depth)} · ${meta.note ?? ''}` } : meta,
        }),
      )
    })
  }
  /** Drop-out openings, a hair larger so paths running on their edge still count as inside. */
  const dropGrown = st.dropOut?.length ? offsetContours(st.dropOut, STACK_TOL) : []
  /** Everything within `r` of `region` lies inside a drop-out opening: its waste falls out anyway. */
  const fallsOut = (region: Contour[], r: number) => {
    if (!dropGrown.length || !region.length) return false
    const reach = r > 1e-9 ? offsetContours(region, r) : region
    return reach.length > 0 && absArea(boolean('difference', reach, dropGrown)) < 0.5
  }

  /** The cut-out's channel, a hair larger for the same reason. */
  const channel = st.channel?.length ? offsetContours(st.channel, STACK_TOL) : []
  /** A path whose whole cut (the bit at the surface, its widest) lies in the cut-out's channel. */
  const pathInChannel = (c: Contour, d: number) =>
    channel.length > 0 && absArea(boolean('difference', strokeOutline([c], 2 * radiusAtHeight(bit, d)), channel)) < 0.5
  /**
   * Drops a pocket piece the cut-out's channel clears anyway. A piece with room for the bit
   * outside the channel stays whole: cut off at the part's outline it would leave the part's
   * corners standing. What is left in a corner too tight for the bit is the toolpath's work.
   */
  const outsideChannel = (piece: Contour[]): Contour[][] => {
    if (!channel.length) return [piece]
    const rest = boolean('difference', piece, channel)
    if (absArea(rest) < 0.5) return []
    if (absArea(rest) > absArea(piece) - 0.5) return [piece]
    return offsetContours(rest, -0.95 * R).length ? [piece] : []
  }

  const layers: CarveLayer[] = []
  const shapes: Omit<Shape, 'id'>[] = []
  const pockets: { i: number; d: number; region: Contour[] }[] = []
  /** Union of every section down to the current depth: material that shadows what is under it. */
  let shadow: Contour[] = []
  let shadowAt = 0
  let unreached: Unreached | null = null
  /**
   * Waste at depth d that is not cleared: inside erode(F, r) (no bit centre gets within reach),
   * not shadowed by material above (that is another face's work), and not cleared by a coarser
   * moment either. Opened by a fifth of the bit radius, which drops the fillets every round bit
   * leaves in a concave corner; tiny bits are ignored.
   */
  const unreachedAt = (F: Contour[], r: number, shade: Contour[], d: number): Omit<Unreached, 'depth'> | null => {
    if (!F.length || r <= 0) return null
    let u = offsetContours(F, -r)
    if (shade.length && u.length) u = boolean('difference', u, shade)
    for (const prior of st.rest ?? []) {
      if (!u.length) break
      const c = clearedBy(prior, d)
      if (c.length) u = boolean('difference', u, c)
    }
    if (!u.length) return null
    const open = 0.22 * r
    u = offsetContours(offsetContours(u, -open), open)
    const minArea = Math.max(1, 0.25 * r * r)
    const outers = u.filter((c) => c.closed && c.pts.length >= 3 && signedArea(c.pts) > 0 === (signedArea(u[0].pts) > 0) && Math.abs(signedArea(c.pts)) >= minArea)
    if (!outers.length) return null
    let width = Infinity
    for (const c of outers) {
      // Inscribed radius by bisection: the largest inset that still leaves something.
      let lo = open
      let hi = 2 * r + 1
      for (let k = 0; k < 10; k++) {
        const mid = (lo + hi) / 2
        if (offsetContours([c], -mid).length) lo = mid
        else hi = mid
      }
      width = Math.min(width, 2 * lo)
    }
    return { count: outers.length, width }
  }
  const guideShapes: Omit<Shape, 'id'>[] = []
  /** Per layer, the centre paths that are cut (drop-out openings taken out). */
  const cutPaths: Contour[][] = []
  let outline: Contour[] = []
  let prevDepth = 0

  for (let i = 1; i <= N; i++) {
    if (signal?.aborted) throw new CarveCancelled()
    onProgress?.((i - 1) / N)
    await yieldFrame()
    if (signal?.aborted) throw new CarveCancelled()

    const d = depths[i - 1]
    const t = d - prevDepth
    prevDepth = d
    const keepRes = keepAt(d)
    const keep = keepRes.contours

    // Undercut check: S(shallow) must sit inside S(deep) (0.05 mm tolerance).
    while (checkUndercuts && undercutAt === null && scanned + 1 < grid.length && grid[scanned + 1] <= d + 1e-9) {
      const a = grid[scanned]
      const b = grid[scanned + 1]
      const Sa = keepAt(a).contours
      const Sb = keepAt(b).contours
      if (Sa.length) {
        const over = Sb.length ? boolean('difference', Sa, offsetContours(Sb, 0.05)) : Sa
        if (absArea(over) > 0.01) undercutAt = a
      }
      scanned++
    }

    const forbidden = fillSlivers(forbiddenAt(d))
    const rTop = reachRadius(bit, t) // widest the bit gets inside this layer
    if (st.reachCheck) {
      while (shadowAt < grid.length && grid[shadowAt] <= d + 1e-9) {
        const delta = grid[shadowAt]
        // Kept on purpose (the cut-out's bridges) is no more waste than the model is — nor is a
        // gap narrower than the bit between a bridge and the part: it breaks off with the bridge.
        const kept = keepOut.filter((k) => delta >= k.from - 1e-9 && delta <= k.to + 1e-9).flatMap((k) => k.regions)
        const sec = [...keepAt(delta).contours, ...(kept.length ? offsetContours(kept, bit.diameter) : [])]
        if (sec.length) shadow = shadow.length ? boolean('union', shadow, sec) : boolean('union', sec, [])
        shadowAt++
      }
      const u = d > (st.reachFrom ?? 0) + 1e-6 ? unreachedAt(forbidden, rTop, shadow, d) : null
      const prev = unreached as Unreached | null
      if (u) {
        unreached = {
          count: Math.max(prev?.count ?? 0, u.count),
          width: Math.min(prev?.width ?? Infinity, u.width),
          depth: !prev || u.width < prev.width ? d : prev.depth,
        }
      }
    }
    const open = keepRes.openChains
    if (open) warnings.push(`${open} open loop${open > 1 ? 's' : ''} at depth ${fmt(d)} (mesh isn't watertight)`)

    // A loop entirely outside the stock (the outer edge of a kept frame) is never cut.
    // Loops with no area to speak of are clipper crumbs, not paths.
    const onStock = forbidden.filter(
      (c) => c.pts.some((p) => p.x > sx0 && p.x < sx1 && p.y > sy0 && p.y < sy1) && !(c.closed && Math.abs(signedArea(c.pts)) < SLIVER * SLIVER),
    )
    outline = outline.length ? boolean('union', outline, keep) : keep
    layers.push({
      index: i,
      depth: d,
      sideOffset: rTop,
      contours: keep.length,
      openLoops: open,
      guide: keep,
      toolpath: forbidden,
      path: onStock,
    })
    // A loop with the bit inside it (a hole of the forbidden region) whose whole reach lies in
    // a drop-out opening only cuts waste that falls out once the cut-out has gone round it.
    let outerSign = 0
    if (dropGrown.length) {
      let big = 0
      for (const c of forbidden) {
        const a = c.closed && c.pts.length >= 3 ? signedArea(c.pts) : 0
        if (Math.abs(a) > Math.abs(big)) big = a
      }
      outerSign = Math.sign(big)
    }
    cutPaths.push(
      onStock.filter(
        (c) => !(dropGrown.length && c.closed && Math.sign(signedArea(c.pts)) !== outerSign && fallsOut([c], rTop)) && !pathInChannel(c, d),
      ),
    )
    if (st.outputs.pocket) {
      let pk = boolean('difference', stockRect, forbidden.length ? offsetContours(forbidden, -rTop) : [])
      if (keep.length && pk.length) pk = boolean('difference', pk, keep)
      for (const prior of st.rest ?? []) {
        if (!pk.length) break
        const cleared = clearedBy(prior, d)
        if (cleared.length) pk = boolean('difference', pk, cleared)
      }
      pockets.push({ i, d, region: pk })
    }
    if (st.outputs.contour && keep.length) {
      guideShapes.push(
        shapeFromWorld('slice', label(i, 'contour', d), keep, {
          cut: cut('guide', d),
          meta: { source: '3d', layer: i, role: 'contour', bitId: bit.id, note: note(d) },
        }),
      )
    }
    onProgress?.(i / N)
  }

  // Terraces, not stacked pockets: each pocket keeps only the area that is NOT also cleared one
  // layer deeper, and is cut straight to its own floor. The area under it is cut by the deeper
  // pocket (Origin steps down to a pocket's depth itself), so every bit of waste is cleared
  // once instead of once per layer above its floor. The reach regions shrink with depth (the
  // forbidden region only grows), so the terraces tile the full pocket of the first layer.
  const pocketShapes: Omit<Shape, 'id'>[] = []
  const cutPockets: CarvePocket[] = []
  for (let k = 0; k < pockets.length; k++) {
    const { i, d, region } = pockets[k]
    const deeper = pockets[k + 1]
    const terrace = deeper && deeper.region.length ? boolean('difference', region, deeper.region) : region
    // Slivers thinner than a hair are what is left where two layers' regions coincide.
    let tidy = terrace.length ? offsetContours(offsetContours(terrace, -0.02), 0.02) : []
    // Crumbs are no pocket, and pieces inside a drop-out opening fall out with its plug.
    if (tidy.length) tidy = splitRegions(tidy).filter((piece) => absArea(piece) >= 0.5 && !fallsOut(piece, 0)).flatMap(outsideChannel).flat()
    if (!tidy.length || absArea(tidy) < 0.5) continue
    cutPockets.push({ depth: d, layer: i, from: passFrom, region: tidy })
    // A terrace is cut from the top of the stage down to its own floor.
    emit(pocketShapes, `${prefix}${L(i)} · pocket`, tidy, 'pocket', d, passFrom, { source: '3d', layer: i, role: 'pocket', bitId: bit.id, note: `${note(d)} · terrace: clear to this floor` })
  }

  // The on-line paths: each run of identical paths through consecutive layers is cut once, to the
  // run's deepest layer (Auto Pass steps down along it). Paths that change from layer to layer —
  // the terraces of a slope or a dome — stay one per layer.
  const cuts: CarveCut[] = []
  const byLayer = new Map<number, Stack[]>()
  for (const s of stackPaths(cutPaths)) byLayer.set(s.last, [...(byLayer.get(s.last) ?? []), s])
  /** Manual passes start where the run of identical paths starts: above it the path was another. */
  const runFrom = (first: number) => (first > 0 ? depths[first - 1] : passFrom)
  for (const [k, ss] of [...byLayer.entries()].sort((a, b) => a[0] - b[0])) {
    const i = k + 1
    const d = depths[k]
    cuts.push({ depth: d, layer: i, contours: ss.map((s) => s.contour), from: ss.map((s) => runFrom(s.first)) })
    if (!st.outputs.toolpath) continue
    // With manual passes one stack per starting depth, without them one shape per layer.
    const groups = new Map<number, Stack[]>()
    for (const s of ss) {
      const g = passStep ? s.first : k
      groups.set(g, [...(groups.get(g) ?? []), s])
    }
    for (const [first, g] of [...groups.entries()].sort((a, b) => a[0] - b[0])) {
      const from = runFrom(first)
      const span = passStep && first < k ? ` · same path from ${L(first + 1)}` : ''
      emit(shapes, `${prefix}${L(i)} · toolpath`, g.map((s) => s.contour), 'online', d, from, { source: '3d', layer: i, role: 'toolpath', bitId: bit.id, note: `${note(d)}${span}` })
    }
  }

  if (undercutAt !== null) warnings.push(`Model has undercuts at depth ${fmt(undercutAt)} — they can't be carved from the top`)
  if (bit.type === 'vbit' && !st.multiSide && T > coneHeight(bit)) {
    warnings.push(`Below ${fmt(coneHeight(bit))} this V-bit is at full Ø and cuts a flat-bottomed groove`)
  }

  const throughShapes: Omit<Shape, 'id'>[] = []
  if (st.throughOutline) outline = st.throughOutline
  const throughCut = st.throughCut && outline.length > 0
  const throughDepth = st.throughDepth ?? T
  let tabPlan: CarvePlan['tabs'] = null
  if (throughCut) {
    const tabs = st.tabs ?? { count: 0, width: 0, height: 0 }
    // The bit centre runs one radius outside the part (and one radius in from the edge of every
    // opening through it). Split into pieces for the bridges those are open paths, which Origin
    // can only cut on the line — so the line is the centre path, never the part's own edge.
    const centre = offsetContours(outline, R)
    const holes = (cs: Contour[]) => {
      const a = cs.filter((c) => c.closed && c.pts.length >= 3).map((c) => signedArea(c.pts))
      const big = a.reduce((m, x) => (Math.abs(x) > Math.abs(m) ? x : m), 0)
      return a.filter((x) => Math.sign(x) !== Math.sign(big)).length
    }
    const lost = holes(outline) - holes(centre)
    if (lost > 0)
      warnings.push(
        `${lost} opening${lost > 1 ? 's' : ''} through the part ${lost > 1 ? 'are' : 'is'} narrower than the cut-out bit (${bit.name}) and can't be cut through with it`,
      )
    const { through, tabs: bridges } = st.throughSplit ?? bridgeSplit(outline, R, tabs)
    const farDepth = Math.max(0, throughDepth - tabs.height)
    // Depths set by the multi-sided planner are its own (the face opposite the cut-out cuts down
    // to the bridges' underside, deeper than its through-cut); the default sits under the through depth.
    const bridgeDepths = bridges.map((_, k) => Math.max(0, st.bridgeDepths?.[k] ?? Math.min(throughDepth, farDepth)))
    const bridgeDepth = bridgeDepths.length ? Math.min(...bridgeDepths) : farDepth
    const release = bridges.length && st.release !== false ? releasePaths(outline, R, tabs) : []
    tabPlan = { through, bridges, bridgeDepth, bridgeDepths, release, releaseDepth: throughDepth }
    // Inside cuts: the slots between the bridges (their inner edge the part's outline, their ends
    // round) and the openings through the part. Cut from the face itself: Auto Pass steps all the
    // way down.
    emit(throughShapes, `${prefix}Through-cut`, slotRegions(through, outline, R), 'inside', throughDepth, 0, {
      source: '3d',
      role: 'outline',
      bitId: bit.id,
      note: 'inside cut: the slot along the part between the bridges, and every opening through it',
    })
    // Bridges at the same depth share a shape (one per depth, shallow first).
    const byDepth = new Map<number, { d: number; cs: Contour[] }>()
    bridges.forEach((c, k) => {
      const key = Math.round(bridgeDepths[k] * 1000)
      const g = byDepth.get(key) ?? { d: bridgeDepths[k], cs: [] }
      g.cs.push(c)
      byDepth.set(key, g)
    })
    for (const { d, cs } of [...byDepth.values()].sort((a, b) => a.d - b.d)) {
      emit(throughShapes, `${prefix}Through-cut bridges`, slotRegions(cs, outline, R, false), 'inside', d, 0, {
        source: '3d',
        role: 'outline',
        bitId: bit.id,
        note: `${cs.length} bridge${cs.length > 1 ? 's' : ''} ${fmt(tabs.width)} wide, ${fmt(tabs.height)} of material left at the part's edge`,
      })
    }
  }

  onProgress?.(1)
  return {
    key: st.key ?? '',
    bit,
    layers,
    // Order: the terraced pockets (shallow first) clear the waste, then the per-layer toolpaths
    // finish the walls, then the through-cut, then the guides last.
    shapes: [...pocketShapes, ...shapes, ...throughShapes, ...guideShapes],
    warnings,
    info: {
      bit: bit.name,
      layers: N,
      stepDown: round2(s),
      stock: round2(T),
      margin: round2(m),
      samples: n,
    },
    modelH,
    stockThickness: st.stockThickness,
    carveDepth: T,
    throughDepth,
    blockDepth: st.blockDepth,
    stock: stockRect,
    outline,
    throughCut,
    tabs: tabPlan,
    pockets: cutPockets,
    passStep,
    online: st.outputs.toolpath,
    unreached,
    cuts,
  }
}
