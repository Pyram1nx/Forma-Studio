// Systainer insert layout: where each item sits, and the pockets that hold it.
//
// Frame: the Systainer's (mm, x across, y toward the back, z up); the foam's top face is z = 0
// in item terms and an item sinks `depth` below it. A pocket is the item's silhouette below the
// foam surface, grown by the fit clearance. Where an item rests on several levels (a clamp's bolt
// below its lever, a wrench's shaft beside its handle) the pocket steps: each level is its own
// pocket, cut to the depth that level needs.
import * as THREE from 'three'
import type { Contour, CutSettings, CutType, Pt, Shape, Units } from '../../model/types'
import { shapeFromWorld, fmtLen } from '../../model/factory'
import { boolean, offsetContours, signedArea, unionNonZero } from '../../geometry/offset'
import { BITS, type Bit } from '../carve3d/bits'
import { BLOCK_R, BLOCK_ROOM, getItem, itemParams, type ItemDef, type PoseStep } from './catalog'
import { baseDepth, insertOutline, lidZ, SYS_FLOOR, sysSpec, type SysSize } from './systainerModel'
import { silhouette, silhouetteAt, silhouetteRaster } from './silhouette'
import type { TracedShape } from './traced'
import { kerfFootprint, type SvgShape } from './svgItems'
import type { SysLook } from './look'
import type { UploadedModel } from './uploaded'

export { silhouette }

export interface Placed {
  uid: string
  item: string
  x: number
  y: number
  /** Turn about the up axis, degrees counter-clockwise seen from above. */
  rot: number
  /** Index into the item's poses. */
  pose: number
  /** How deep it sits, mm; null = the pose's default. */
  depth: number | null
  params?: Record<string, number>
  /** Seed for the display-only spin of each roll (items with `randomSpin`); absent: derived from uid. */
  spinSeed?: number
  /**
   * The bit (bit library id) picked for its on-line cuts (ItemDef.onLine). Its diameter is
   * `params.bit`, which alone shapes the cut; absent: a diameter typed in, or the file's bit.
   */
  lineBit?: string
}

export type Fit = 'standard' | 'roomy' | 'loose'
/**
 * Gap added round every pocket, mm per side. Standard is the unmodified outline
 * traced from the source SVG; the other choices deliberately add clearance.
 */
export const FIT_CLEARANCE: Record<Fit, number> = { standard: 0, roomy: 0.75, loose: 1.5 }

export interface Layout {
  size: SysSize
  /** Insert thickness, mm; null = Shaper's stock foam (SHAPER_FOAM). */
  thickness: number | null
  fit: Fit
  /** Flat bit that cuts the insert. */
  bitId: string
  items: Placed[]
  /** Outlines traced from the user's drawings, the items they back (see traced.ts). */
  traced?: TracedShape[]
  /** Shapes from the user's imported SVG files, the items they back (see svgItems.ts). */
  svgShapes?: SvgShape[]
  /** The user's uploaded 3D models, the items they back (see uploaded.ts; meshes in modelStore.ts). */
  models?: UploadedModel[]
  /**
   * Plan's changes to single cuts, by cut key (see cutKey). They change the cut file only: Design's
   * 3D and 2D views still show the layout as placed, so Plan warns before making one.
   */
  cuts?: Record<string, CutOverride>
  /** The Systainer's colours and lid art (Customize; see look.ts). Absent = the default case. */
  look?: SysLook
}

/** A cut's settings changed in Plan, away from what the layout gives it. Absent fields follow the layout. */
export interface CutOverride {
  type?: CutType
  depth?: number
  offset?: number
}

/** The key of one cut in the insert: the outline, or one step of a placed item's pocket. */
export const OUTLINE_CUT = 'outline'
export const cutKey = (itemUid: string, step: number) => `${itemUid}#${step}`
/** The key of a placed item's on-line cut (its SVG lines). */
export const lineCutKey = (itemUid: string) => `${itemUid}#line`
/** The placed item a cut key belongs to (null: the outline). */
export const cutItem = (key: string) => (key === OUTLINE_CUT ? null : key.slice(0, key.lastIndexOf('#')))

/** Foam always left under the deepest pocket. */
export const MIN_FLOOR = 4
/** Narrowest foam wall kept against the Systainer. */
const MIN_EDGE = 2
const DEG = Math.PI / 180

export const CUTTING_BITS: Bit[] = BITS.filter((b) => b.type === 'flat')
export const DEFAULT_CUTTING_BIT = (CUTTING_BITS.find((b) => b.inBox && b.diameter > 6) ?? CUTTING_BITS[0]).id

export function defaultLayout(): Layout {
  return { size: 1, thickness: null, fit: 'standard', bitId: DEFAULT_CUTTING_BIT, items: [] }
}

/**
 * The foam insert Shaper ships in its customizable SYS 1, 2 in (50.8 mm): Sam's "Workstation
 * Accessories Kit A" cuts it in a jig of 1/2 in ply on 1.5 in supports, its top flush with the ply,
 * and a 50 mm pocket in it stops "a hair from going through". The ShaperHub depths are cut in it.
 */
export const SHAPER_FOAM = 50.8

/** The thickness that fills a size's base to the rim (whole mm). */
export const fillThickness = (size: SysSize) => Math.floor(baseDepth(size))

/** Insert thickness for a layout: the user's, or Shaper's stock foam. */
export function insertThickness(l: Pick<Layout, 'size' | 'thickness'>): number {
  const max = lidZ(l.size) - SYS_FLOOR
  return Math.min(max, Math.max(10, l.thickness ?? SHAPER_FOAM))
}

// ---------- Posed models ----------

export interface Posed {
  /** The model turned into the pose: centred on x and y, resting on z = 0. Shared: clone to place. */
  object: THREE.Group
  height: number
  /** Footprint size in this pose (x, y). */
  w: number
  d: number
  /** Triangles in the posed frame, 9 floats each. */
  tris: Float32Array
  /** Heights of the faces it rests on (downward faces), lowest first. */
  rests: number[]
  /** Slits narrower than twice this are closed in its pocket outlines (ItemDef.closeGaps). */
  closeGaps?: number
  /** Its outlines are drawn on a bitmap of this pixel size, mm (ItemDef.rasterFootprint). */
  rasterPx?: number
  /** Its cut blocks (ItemDef.blocks) turned into the pose, in the same frame as `tris`. */
  blocks?: PosedBlock[]
}

/** One of an item's cut blocks in the posed frame: its plan (convex, counter-clockwise), its floor and top, and its pocket's room and corner radius. */
export interface PosedBlock {
  plan: Pt[]
  z0: number
  z1: number
  room: number
  r: number
}

const posedCache = new Map<string, Posed>()
const posedKey = (def: ItemDef, pose: number, params: Record<string, number>) => `${def.id}|${pose}|${Object.values(params).join(',')}`

export function posed(def: ItemDef, poseIdx: number, params: Record<string, number> = itemParams(def)): Posed {
  const pose = def.poses[poseIdx] ?? def.poses[0]
  const key = posedKey(def, poseIdx, params)
  const hit = posedCache.get(key)
  if (hit) return hit

  const model = def.build(params)
  const inner = new THREE.Group()
  inner.add(model)
  inner.rotation.set(pose.rot[0] * DEG, pose.rot[1] * DEG, pose.rot[2] * DEG)
  const object = new THREE.Group()
  object.add(inner)
  object.updateMatrixWorld(true)

  const out: number[] = []
  const v = new THREE.Vector3()
  // Deco meshes (a tape roll's printed dominoes and loose end) show, but don't count toward the
  // footprint, so the pocket stays the shape the hub inserts cut.
  model.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh || mesh.userData.deco) return
    const pos = mesh.geometry.getAttribute('position')
    const idx = mesh.geometry.getIndex()
    const n = idx ? idx.count : pos.count
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(mesh.matrixWorld)
      out.push(v.x, v.y, v.z)
    }
  })
  const box = new THREE.Box3()
  for (let i = 0; i < out.length; i += 3) box.expandByPoint(v.set(out[i], out[i + 1], out[i + 2]))
  const dx = -(box.min.x + box.max.x) / 2
  const dy = -(box.min.y + box.max.y) / 2
  const dz = -box.min.z
  inner.position.set(dx, dy, dz)
  object.updateMatrixWorld(true)
  const tris = new Float32Array(out.length)
  for (let i = 0; i < out.length; i += 3) {
    tris[i] = out[i] + dx
    tris[i + 1] = out[i + 1] + dy
    tris[i + 2] = out[i + 2] + dz
  }

  // Resting levels: heights of faces that point down.
  const rests = new Set<number>([0])
  for (let i = 0; i < tris.length; i += 9) {
    const ax = tris[i + 3] - tris[i]
    const ay = tris[i + 4] - tris[i + 1]
    const az = tris[i + 5] - tris[i + 2]
    const bx = tris[i + 6] - tris[i]
    const by = tris[i + 7] - tris[i + 1]
    const bz = tris[i + 8] - tris[i + 2]
    const nx = ay * bz - az * by
    const ny = az * bx - ax * bz
    const nz = ax * by - ay * bx
    const len = Math.hypot(nx, ny, nz)
    // Either winding: a face is horizontal when its normal is (anti)parallel to z. A face is a
    // rest if the solid is above it; for flat horizontal faces we keep both, the step merge sorts it.
    if (len > 1e-9 && Math.abs(nz) / len > 0.97) rests.add(Math.floor(Math.min(tris[i + 2], tris[i + 5], tris[i + 8]) * 100) / 100)
  }
  // Cut blocks: each turned with the model (its corners through the same matrix); in the posed frame
  // its plan is the convex hull of its corners seen from above and its floor their lowest point. A
  // block drawn a hair past the model's underside floors at the model's lowest point (z = 0).
  const blocks = def.blocks?.map((b): PosedBlock => {
    const pts: Pt[] = []
    let z0 = Infinity
    let z1 = -Infinity
    for (const q of b.plan)
      for (const z of b.z) {
        v.set(q.x, q.y, z).applyMatrix4(inner.matrixWorld)
        pts.push({ x: v.x, y: v.y })
        z0 = Math.min(z0, v.z)
        z1 = Math.max(z1, v.z)
      }
    return { plan: convexHull(pts), z0: Math.max(0, z0), z1, room: b.room ?? BLOCK_ROOM, r: b.r ?? BLOCK_R }
  })
  const p: Posed = {
    object,
    height: box.max.z - box.min.z,
    w: box.max.x - box.min.x,
    d: box.max.y - box.min.y,
    tris,
    rests: [...rests].sort((a, b) => a - b),
    closeGaps: def.closeGaps,
    rasterPx: def.rasterFootprint,
    ...(blocks && { blocks }),
  }
  posedCache.set(key, p)
  return p
}

// ---------- Silhouettes ----------

export interface Step {
  /** Footprint in the posed frame (before turning and clearance). */
  contours: Contour[]
  /** Pocket depth below the foam surface. */
  depth: number
}

/**
 * Steps by footprint key and sink to 0.1 mm. They hold each step's floor height (`level`), not its
 * depth: two sinks that share a key (24.2 and 24.24) share the outlines, but each gets its own depth.
 */
const stepCache = new Map<string, { contours: Contour[]; level: number }[]>()
const atSink = (steps: { contours: Contour[]; level: number }[], sink: number): Step[] => steps.map((s) => ({ contours: s.contours, depth: sink - s.level }))
/** A silhouette's pocket outline (gaps closed, holes kept or not), per silhouette array. */
const stepOutlines = new WeakMap<Contour[], Map<string, Contour[]>>()
function stepOutline(sil: Contour[], key: string, make: () => Contour[]): Contour[] {
  let m = stepOutlines.get(sil)
  if (!m) stepOutlines.set(sil, (m = new Map()))
  let c = m.get(key)
  if (!c) m.set(key, (c = make()))
  return c
}

const area = (cs: Contour[]) => cs.reduce((s, c) => s + signedArea(c.pts), 0)

/**
 * The pocket steps for an item sunk `sink` mm: one per level it rests on below the surface,
 * deepest first, three at most. Levels closer than 2 mm (or 12 % of the sink) merge into the
 * lower one, so a curved underside doesn't become a staircase; merging only makes a pocket deeper.
 */
export function pocketSteps(p: Posed, key: string, sink: number, keepIslands = false, straight = false): Step[] {
  const k = `${key}|${sink.toFixed(1)}|${keepIslands}|${straight}`
  const hit = stepCache.get(k)
  if (hit) return atSink(hit, sink)
  const gap = Math.max(2, sink * 0.12)
  const levels: number[] = []
  // A straight pocket (Pose.straight) is one step: the footprint at the surface, straight down.
  for (const r of straight ? [] : p.rests) {
    if (r >= sink - 1) break
    if (!levels.length || r - levels[levels.length - 1] >= gap) levels.push(r)
  }
  if (!levels.length) levels.push(0)
  const capped = levels.slice(0, 3)
  const steps: { contours: Contour[]; level: number }[] = []
  let prevArea = 0
  for (let i = 0; i < capped.length; i++) {
    const top = i + 1 < capped.length ? capped[i + 1] - 0.05 : sink
    const sil = p.rasterPx ? silhouetteRaster(p.tris, top, p.rasterPx) : silhouetteAt(p.tris, top)
    const g = p.closeGaps
    // silhouetteAt hands back the same array for the same outline: so does this, so a depth step
    // that leaves the outline alone leaves the placed pocket and the foam slabs alone too.
    const contours = stepOutline(sil, `${g ?? 0}|${keepIslands}`, () => shapeHoles(g ? offsetContours(offsetContours(sil, g), -g) : sil, keepIslands))
    const a = Math.abs(area(contours))
    if (!contours.length || a < 0.5) continue
    // Same footprint as the deeper step: nothing new at this level.
    if (steps.length && a - prevArea < Math.max(1, prevArea * 0.01)) continue
    steps.push({ contours, level: capped[i] })
    prevArea = a
  }
  stepCache.set(k, steps)
  return atSink(steps, sink)
}

/** The pocket outline of a set of blocks (their plans, with room and rounded corners, united), per posed model. */
const blockOutlines = new WeakMap<Posed, Map<string, Contour[]>>()

/** The convex hull of points (Andrew's monotone chain), counter-clockwise. */
function convexHull(p: Pt[]): Pt[] {
  const pts = [...p].sort((a, b) => a.x - b.x || a.y - b.y)
  const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)
  const chain = (q: Pt[]) => {
    const out: Pt[] = []
    for (const r of q) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], r) <= 1e-9) out.pop()
      out.push(r)
    }
    out.pop()
    return out
  }
  return [...chain(pts), ...chain(pts.reverse())]
}

/** A block's pocket outline in plan: its plan grown by its room, with its corners rounded to `r` (grown less and then back out by r). */
function blockOutline(b: PosedBlock): Contour[] {
  const plan: Contour = { closed: true, pts: b.plan }
  const rounded = b.r > 0 ? offsetContours(offsetContours([plan], b.room - b.r), b.r) : []
  return rounded.length ? rounded : offsetContours([plan], b.room)
}

/**
 * The pocket steps of an item cut from its blocks (`ItemDef.blocks`), sunk `sink` mm: one per
 * floor a block has below the surface, deepest first, each the union of the plans of every block
 * reaching below the next floor up (so the steps nest, like `pocketSteps`'). Floors within half a
 * millimetre share a step; a block that dips less than half a millimetre is left out.
 */
export function blockSteps(p: Posed, key: string, sink: number): Step[] {
  const k = `${key}|${sink.toFixed(1)}|blocks`
  const hit = stepCache.get(k)
  if (hit) return atSink(hit, sink)
  // Only blocks that dip at least half a millimetre: one that just grazes the surface cuts nothing,
  // rather than being swept into the step below it and cut to that step's full depth.
  const blocks = (p.blocks ?? []).filter((b) => b.z0 < sink - 0.5)
  const levels: number[] = []
  for (const z of blocks.map((b) => b.z0).sort((a, b) => a - b)) if (!levels.length || z - levels[levels.length - 1] > 0.5) levels.push(z)
  let outlines = blockOutlines.get(p)
  if (!outlines) blockOutlines.set(p, (outlines = new Map()))
  const steps: { contours: Contour[]; level: number }[] = []
  let prevArea = 0
  for (let i = 0; i < levels.length; i++) {
    const top = i + 1 < levels.length ? levels[i + 1] - 0.05 : sink
    const idx = blocks.map((b, j) => (b.z0 < top ? j : -1)).filter((j) => j >= 0)
    const id = idx.join(',')
    let contours = outlines.get(id)
    if (!contours) {
      const plans = idx.flatMap((j) => blockOutline(blocks[j]))
      outlines.set(id, (contours = plans.length > 1 ? unionNonZero(plans) : plans))
    }
    // A block wholly inside the deeper step's plan (the wrench's lower head half over its upper, flat side down) adds no pocket.
    const a = Math.abs(area(contours))
    if (steps.length && a - prevArea < Math.max(1, prevArea * 0.01)) continue
    steps.push({ contours, level: levels[i] })
    prevArea = a
  }
  stepCache.set(k, steps)
  return atSink(steps, sink)
}

/**
 * A pose's traced Hub pockets (`Pose.pockets`) as steps for an item sunk `sink` mm, deepest first.
 * The shapes stay as the Hub draws them (a shallower one need not contain a deeper one).
 */
function tracedSteps(steps: PoseStep[], sink: number): Step[] {
  return steps
    .map((s) => ({ contours: s.contours, depth: sink - s.level }))
    .filter((s) => s.depth > 0.05)
    .sort((a, b) => b.depth - a.depth)
}

// ---------- Evaluation ----------

export interface Pocket {
  uid: string
  /** Step index, 0 = deepest. */
  step: number
  depth: number
  contours: Contour[]
}

export interface PlacedEval {
  uid: string
  def: ItemDef
  posed: Posed
  /** How deep it actually sits. */
  sink: number
  /** The pose's default depth. */
  autoSink: number
  /** The sinks it may take at this thickness (see depthRange). */
  sinkRange: { min: number; max: number }
  /** How far it stands above the foam (negative: sunk below it, in an insert thicker than the reference). */
  above: number
  /** The most it should stand above the foam (the pose's maxAbove), if the pose sets one. */
  maxAbove?: number
  /** Its pocket may cut right through the insert (the pose's throughCut). */
  throughCut?: boolean
  pockets: Pocket[]
  /**
   * Its on-line cuts (ItemDef.onLine), placed: the centrelines, the areas pocketed with them
   * (clearance added) and the bit's diameter. Its pocket is their kerf, so Design shows that.
   */
  onLine?: { lines: Contour[]; regions: Contour[]; bitDia: number }
  problems: string[]
}

export interface Evaluation {
  outline: Contour
  thickness: number
  /** Deepest a pocket may go. */
  maxDepth: number
  /** Room between the foam top and the closed lid. */
  lidRoom: number
  /** Foam top, in Systainer z. */
  foamTop: number
  clearance: number
  bit: Bit
  items: PlacedEval[]
  /** All pockets, deepest first within each item. */
  pockets: Pocket[]
}

function transform(cs: Contour[], x: number, y: number, rot: number): Contour[] {
  const c = Math.cos(rot * DEG)
  const s = Math.sin(rot * DEG)
  return cs.map((k) => ({ closed: k.closed, pts: k.pts.map((p) => ({ x: x + p.x * c - p.y * s, y: y + p.x * s + p.y * c })) }))
}

/** Outer boundaries only, or with islands kept when they are big enough to be worth leaving. */
function shapeHoles(cs: Contour[], keepIslands: boolean): Contour[] {
  if (!cs.length) return cs
  const big = cs.reduce((a, b) => (Math.abs(signedArea(b.pts)) > Math.abs(signedArea(a.pts)) ? b : a))
  const outerSign = Math.sign(signedArea(big.pts))
  return cs.filter((c) => {
    const a = signedArea(c.pts)
    if (Math.sign(a) === outerSign) return true
    return keepIslands && Math.abs(a) > 300
  })
}

interface BBox {
  x0: number
  y0: number
  x1: number
  y1: number
}
function bboxOf(cs: Contour[]): BBox {
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }
  for (const c of cs)
    for (const p of c.pts) {
      b.x0 = Math.min(b.x0, p.x)
      b.y0 = Math.min(b.y0, p.y)
      b.x1 = Math.max(b.x1, p.x)
      b.y1 = Math.max(b.y1, p.y)
    }
  return b
}
const touch = (a: BBox, b: BBox) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1

/** The outer (shallowest, widest) pocket of an item. */
const outerPocket = (e: PlacedEval) => e.pockets[e.pockets.length - 1]

// ---------- Evaluation caches ----------
//
// A drag or a depth slide changes one item per update, yet the evaluation runs on the whole
// layout. Everything below is keyed on what shapes the result, so an unchanged item hands back
// the very same contour arrays — and the checks keyed on those arrays (walls, cutter, overlaps)
// and the viewer's foam slabs (keyed on them too) are reused instead of recomputed. Results are
// exactly the ones computed before; only repeats are skipped.

/** Bounded memo: drops the oldest entries past `max`. */
function memo<V>(max: number) {
  const m = new Map<string, V>()
  return (key: string, make: () => V): V => {
    const hit = m.get(key)
    if (hit !== undefined) return hit
    const v = make()
    m.set(key, v)
    if (m.size > max) m.delete(m.keys().next().value!)
    return v
  }
}

/** A pocket step's footprint turned, moved and grown by the clearance, by footprint and placement. */
const placedContours = memo<Contour[]>(600)
/** An on-line item's placed lines, regions and kerf, by lines, placement, clearance and bit. */
const placedLine = memo<{ lines: Contour[]; regions: Contour[]; kerf: Contour[] }>(200)
/** A notch's placed shape, by placement. */
const placedNotch = memo<Contour[]>(200)
/** A posed model's full silhouette (notches), per posed model. */
const fullSilhouette = new WeakMap<Posed, Contour[]>()

/** Per-contour-array memo of a derived value (the arrays are immutable once evaluated). */
function weakMemo<K extends object, V>() {
  const m = new WeakMap<K, Map<string | number, V>>()
  return (k: K, sub: string | number, make: () => V): V => {
    let inner = m.get(k)
    if (!inner) m.set(k, (inner = new Map()))
    if (inner.has(sub)) return inner.get(sub)!
    const v = make()
    inner.set(sub, v)
    return v
  }
}
/** Contours reach past the insert's inner edge (runs into the Systainer wall). */
const wallHit = weakMemo<Contour[], boolean>()
/** A pocket set has room for a cutter of this radius. */
const bitFits = weakMemo<Contour[], boolean>()
/** Two contour sets overlap by more than 1 mm² (keyed a → b, b's id as the sub-key). */
const overlapMemo = weakMemo<Contour[], boolean>()
const ids = new WeakMap<object, number>()
let nextId = 1
/** A stable id for an object (contour arrays, for cache keys here and in the viewer). */
export function objectId(o: object): number {
  let id = ids.get(o)
  if (id === undefined) ids.set(o, (id = nextId++))
  return id
}
const overlaps = (a: Contour[], b: Contour[]) => overlapMemo(a, objectId(b), () => Math.abs(area(boolean('intersection', a, b))) > 1)

/** The insert's inner edge (outline less the narrowest wall); the outline never changes. */
let innerEdge: Contour[] | null = null

export function evaluate(layout: Layout): Evaluation {
  const outline = insertOutline()
  const thickness = insertThickness(layout)
  const maxDepth = Math.max(1, thickness - MIN_FLOOR)
  const foamTop = SYS_FLOOR + thickness
  const lidRoom = lidZ(layout.size) - foamTop
  const clearance = FIT_CLEARANCE[layout.fit]
  const bit = CUTTING_BITS.find((b) => b.id === layout.bitId) ?? CUTTING_BITS[0]

  const items: PlacedEval[] = []
  for (const pl of layout.items) {
    const def = getItem(pl.item)
    if (!def) continue
    const params = itemParams(def, pl.params)
    const poseIdx = Math.min(def.poses.length - 1, Math.max(0, pl.pose))
    const p = posed(def, poseIdx, params)
    const pose = def.poses[poseIdx]
    const h = p.height
    // The standard depth is the pose's specified surface offset (a Hub label may sit an item a
    // little below the surface), or flush.
    const base = pose.sink ? pose.sink(h) : h
    // Deepest that makes sense: fully sunk, or the standard depth if that is deeper. At least 1 mm
    // in, so it never ends up wholly above the foam.
    // A through-cut pose may go all the way down to the Systainer floor.
    // A traced Hub pocket may reach below the item (the support arm's post rectangle): keep that within the floor too.
    const below = pose.pockets ? Math.max(0, ...pose.pockets.map((s) => -s.level)) : 0
    // Every item may be lowered right down to the Systainer floor, cutting through the insert, but
    // never past it: a pose whose default sink is deeper than the insert stops on the floor.
    const itemMax = thickness - below
    const sinkRange = { min: 1, max: Math.max(1, itemMax) }
    const clampSink = (s: number) => Math.min(sinkRange.max, Math.max(sinkRange.min, s))
    // Depths are always measured down from the foam's top face. Changing the insert thickness moves
    // the item and its cutout with that face; it must not silently alter the requested depth.
    const autoSink = def.notch ? 0 : clampSink(base)
    const sink = def.notch ? 0 : pl.depth != null ? clampSink(pl.depth) : autoSink
    // A shape that is the cut (an SVG) spans the cut from the foam's face down: nothing stands above it.
    const above = def.fillsCut ? 0 : h - sink
    // A step's placed outline depends on its footprint and the placement, not on the depth: a traced
    // pocket keeps its outline as the item is raised or lowered (only the depth changes).
    const place = (cs: Contour[]) => placedContours(`${objectId(cs)}|${pl.x}|${pl.y}|${pl.rot}|${clearance}|${!!def.islands}`, () => shapeHoles(offsetContours(transform(cs, pl.x, pl.y, pl.rot), clearance), !!def.islands))
    // Where the pocket comes from: the pose's traced Hub shapes, else the item's cut blocks (unless the
    // pose keeps the model's outline), else the model's silhouette at its resting levels.
    // On-line cuts: the kerf their bit leaves along the lines, with the areas pocketed beside them.
    const line = def.onLine?.(params)
    if (line) {
      const bitDia = params.bit
      const at = placedLine(`${objectId(line.lines)}|${pl.x}|${pl.y}|${pl.rot}|${clearance}|${bitDia}`, () => {
        const lines = transform(line.lines, pl.x, pl.y, pl.rot)
        const regions = line.regions.length ? shapeHoles(offsetContours(transform(line.regions, pl.x, pl.y, pl.rot), clearance), !!def.islands) : []
        return { lines, regions, kerf: shapeHoles(kerfFootprint(regions, lines, bitDia), !!def.islands) }
      })
      const pockets: Pocket[] = at.kerf.length ? [{ uid: pl.uid, step: 0, depth: sink, contours: at.kerf }] : []
      items.push({ uid: pl.uid, def, posed: p, sink, autoSink, sinkRange, above, maxAbove: pose.maxAbove, throughCut: pose.throughCut, pockets, onLine: { lines: at.lines, regions: at.regions, bitDia }, problems: [] })
      continue
    }
    const steps = pose.pockets
      ? tracedSteps(pose.pockets, sink)
      : p.blocks && !pose.outline
        ? blockSteps(p, posedKey(def, poseIdx, params), sink)
        : pocketSteps(p, posedKey(def, poseIdx, params), sink, !!def.islands, !!pose.straight)
    const pockets: Pocket[] = def.notch
      ? []
      : steps.map((s, i) => ({
          uid: pl.uid,
          step: i,
          depth: s.depth,
          contours: place(s.contours),
        }))
    items.push({ uid: pl.uid, def, posed: p, sink, autoSink, sinkRange, above, maxAbove: pose.maxAbove, throughCut: pose.throughCut, pockets, problems: [] })
  }

  // Notches take the depth of the deepest pocket they overlap.
  for (const e of items) {
    if (!e.def.notch) continue
    const pl = layout.items.find((x) => x.uid === e.uid)!
    const posedP = e.posed
    const shape = placedNotch(`${objectId(posedP)}|${pl.x}|${pl.y}|${pl.rot}`, () => {
      let sil = fullSilhouette.get(posedP)
      if (!sil) fullSilhouette.set(posedP, (sil = posedP.rasterPx ? silhouetteRaster(posedP.tris, Infinity, posedP.rasterPx) : silhouette(posedP.tris, Infinity)))
      return transform(sil, pl.x, pl.y, pl.rot)
    })
    const bb = bboxOf(shape)
    let deepest = 0
    for (const o of items) {
      if (o.def.notch) continue
      for (const pk of o.pockets) if (pk.depth > deepest && touch(bb, bboxOf(pk.contours)) && overlaps(shape, pk.contours)) deepest = pk.depth
    }
    e.sinkRange = { min: 1, max: maxDepth }
    const clampSink = (s: number) => Math.min(maxDepth, Math.max(1, s))
    const auto = deepest || clampSink(20)
    e.autoSink = auto
    e.sink = pl.depth != null ? clampSink(pl.depth) : auto
    e.above = 0
    e.pockets = [{ uid: e.uid, step: 0, depth: e.sink, contours: shape }]
  }

  // Problems: walls, overlaps, the lid, the cutter.
  const inner = (innerEdge ??= offsetContours([outline], -MIN_EDGE))
  const bitR = bit.diameter / 2
  for (const e of items) {
    const outer = outerPocket(e)
    if (!outer) {
      e.problems.push('Nothing to cut: it sits above the foam.')
      continue
    }
    if (wallHit(outer.contours, 0, () => Math.abs(area(boolean('difference', outer.contours, inner))) > 1)) e.problems.push('Runs into the Systainer wall.')
    if (e.above > lidRoom + 0.01) e.problems.push(`Stands ${+(e.above - lidRoom).toFixed(1)} mm too tall: the lid won’t close.`)
    const maxAbove = e.maxAbove
    if (maxAbove != null && e.above > maxAbove + 0.5) {
      const want = e.posed.height - maxAbove
      e.problems.push(
        want <= e.sinkRange.max + 0.01
          ? `Stands ${+e.above.toFixed(1)} mm up, more than ${maxAbove} mm: sink it ${+want.toFixed(1)} mm.`
          : `Stands ${+e.above.toFixed(1)} mm up, more than ${maxAbove} mm: it needs a ${+(want + (e.throughCut ? 0 : MIN_FLOOR)).toFixed(1)} mm insert.`,
      )
    }
    // The insert's cutter clears the pockets; on-line cuts have their own bit, so only the areas beside them count.
    const cleared = e.onLine ? (e.onLine.regions.length ? [e.onLine.regions] : []) : e.pockets.map((pk) => pk.contours)
    if (!e.def.notch && cleared.length && cleared.every((cs) => !bitFits(cs, bitR, () => offsetContours(cs, -bitR + 0.05).length > 0))) e.problems.push(`Too narrow for the ${+bit.diameter.toFixed(2)} mm cutter.`)
  }
  for (let i = 0; i < items.length; i++)
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i]
      const b = items[j]
      // Finger cutouts and slot cutouts are meant to overlap what they serve.
      if (a.def.notch || b.def.notch || a.def.cutout || b.def.cutout) continue
      const pa = outerPocket(a)
      const pb = outerPocket(b)
      if (!pa || !pb || !touch(bboxOf(pa.contours), bboxOf(pb.contours))) continue
      if (overlaps(pa.contours, pb.contours)) {
        const ma = `Overlaps ${b.def.short.toLowerCase()}.`
        const mb = `Overlaps ${a.def.short.toLowerCase()}.`
        if (!a.problems.includes(ma)) a.problems.push(ma)
        if (!b.problems.includes(mb)) b.problems.push(mb)
      }
    }

  return { outline, thickness, maxDepth, lidRoom, foamTop, clearance, bit, items, pockets: items.flatMap((e) => e.pockets) }
}

/** The sinks an item may take at the evaluated thickness, mm: at least 1 mm in, at most fully sunk or the deepest pocket the foam allows. */
export function depthRange(e: PlacedEval, ev: Evaluation): { min: number; max: number } {
  return e.sinkRange ?? { min: 1, max: ev.maxDepth }
}

/**
 * The value to store in `Placed.depth` for an item the user sets to sink `sink` mm at this
 * thickness. Stored depths are always relative to the foam surface.
 */
export function placedDepth(e: PlacedEval, ev: Evaluation, sink: number): number {
  const r = depthRange(e, ev)
  return Math.min(r.max, Math.max(r.min, sink))
}

// ---------- Export ----------

const toCanvas = (cs: Contour[]): Contour[] => cs.map((c) => ({ closed: c.closed, pts: c.pts.map((p) => ({ x: p.x, y: -p.y })) }))

/** One cut of the insert as the cut file holds it, with what the layout alone would give it. */
export interface InsertCut {
  key: string
  /** The placed item it pockets (null: the outline). */
  itemUid: string | null
  shape: Shape
  /** The cut as the layout gives it, before Plan's override. */
  base: CutSettings
  /** Plan's change to it, when it has one that differs from base. */
  override?: CutOverride
  /** An on-line cut (an SVG's lines): the bit that cuts it, by diameter and the library id picked, if one was. */
  line?: { bitDia: number; bitId?: string }
}

/** The override that still differs from the layout's cut (undefined when none does). */
export function liveOverride(o: CutOverride | undefined, base: CutSettings): CutOverride | undefined {
  if (!o) return undefined
  const r: CutOverride = {}
  if (o.type !== undefined && o.type !== base.type) r.type = o.type
  if (o.depth !== undefined && Math.abs(o.depth - (base.depth ?? 0)) > 1e-6) r.depth = o.depth
  if (o.offset !== undefined && Math.abs(o.offset - base.offset) > 1e-6) r.offset = o.offset
  return Object.keys(r).length ? r : undefined
}

/** Every cut of the insert: the outline (cut through) and every pocket at its depth, Plan's overrides applied. */
export function insertCuts(ev: Evaluation, layout: Layout, units: Units): InsertCut[] {
  const L = (mm: number) => fmtLen(mm, units)
  const bitDia = ev.bit.diameter
  const cut = (key: string, itemUid: string | null, name: string, contours: Contour[], base: CutSettings, note: string, line?: InsertCut['line']): InsertCut => {
    const override = liveOverride(layout.cuts?.[key], base)
    const settings = override ? { ...base, ...override } : base
    const changed = override ? ' Changed in Plan: the Design view doesn’t show this.' : ''
    const bitId = line ? line.bitId : ev.bit.id
    const shape = shapeFromWorld('path', name, contours, { cut: settings, meta: { ...(bitId && { bitId }), note: note + changed } })
    return { key, itemUid, shape, base, ...(override && { override }), ...(line && { line }) }
  }
  const cuts: InsertCut[] = [
    cut(OUTLINE_CUT, null, `Insert outline · ${sysSpec(layout.size).name}`, toCanvas([ev.outline]), { type: 'outside', depth: ev.thickness, offset: 0, bitDia }, `Cut through the ${L(ev.thickness)} insert. Fits a Festool ${sysSpec(layout.size).name} T-Loc.`),
  ]
  for (const e of ev.items) {
    const pl = layout.items.find((x) => x.uid === e.uid)
    const pose = e.def.poses[pl?.pose ?? 0] ?? e.def.poses[0]
    if (e.onLine) {
      // An SVG's lines: cut on line by their own bit, the areas beside them pocketed by the insert's.
      const pk = e.pockets[0]
      if (!pk) continue
      const d = +pk.depth.toFixed(2)
      if (e.onLine.regions.length) {
        const depth = layout.cuts?.[cutKey(e.uid, 0)]?.depth ?? d
        cuts.push(cut(cutKey(e.uid, 0), e.uid, `${e.def.short} · ${L(depth)}`, toCanvas(e.onLine.regions), { type: 'pocket', depth: d, offset: 0, bitDia }, `${e.def.name}. Pocket ${L(pk.depth)} deep.`))
      }
      const lineDepth = layout.cuts?.[lineCutKey(e.uid)]?.depth ?? d
      const lb = e.onLine.bitDia
      cuts.push(
        cut(
          lineCutKey(e.uid),
          e.uid,
          `${e.def.short} · on line · ${L(lineDepth)}`,
          toCanvas(e.onLine.lines),
          { type: 'online', depth: d, offset: 0, bitDia: lb },
          `${e.def.name}. Cut on line ${L(pk.depth)} deep with a ${L(lb)} bit, set in Design.`,
          { bitDia: lb, ...(pl?.lineBit && { bitId: pl.lineBit }) },
        ),
      )
      continue
    }
    e.pockets.forEach((pk, i) => {
      const stepped = e.pockets.length > 1
      const base: CutSettings = { type: 'pocket', depth: +pk.depth.toFixed(2), offset: 0, bitDia }
      const depth = layout.cuts?.[cutKey(e.uid, i)]?.depth ?? base.depth!
      cuts.push(
        cut(cutKey(e.uid, i), e.uid, `${e.def.short}${stepped ? ` · step ${i + 1}` : ''} · ${L(depth)}`, toCanvas(pk.contours), base, `${e.def.name}${e.def.notch ? '' : `, ${pose.label.toLowerCase()}`}. Pocket ${L(pk.depth)} deep.`),
      )
    })
  }
  return cuts
}

/** The overrides that still belong to a cut in the layout (dropped with their item). */
export function liveCuts(layout: Layout): Record<string, CutOverride> | undefined {
  if (!layout.cuts) return undefined
  const uids = new Set(layout.items.map((i) => i.uid))
  const kept = Object.entries(layout.cuts).filter(([k]) => {
    const it = cutItem(k)
    return it == null || uids.has(it)
  })
  return kept.length ? Object.fromEntries(kept) : undefined
}

/** Shapes for the editor: the insert outline (cut through) and every pocket at its depth, as Plan left them. */
export function insertShapes(ev: Evaluation, layout: Layout, units: Units): Omit<Shape, 'id'>[] {
  return insertCuts(ev, layout, units).map(({ shape: { id: _id, ...s } }) => s)
}
