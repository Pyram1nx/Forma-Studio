// "Fit it to my block": scale a model as large as it goes in a block of wood the user already
// has. The block keeps a border (the carve margin) on its four sides for the cut-out channel and
// the bridges; the model's top sits on the block's top face and it may use the full thickness.
// The model keeps its proportions; what may change is how it sits in the block — turned a
// quarter turn on the bench, and (if allowed) laid on a side — and every way is offered, largest
// first.
import { orientedSize, type ModelUnit, type UpAxis, type Vec3 } from './loadModel'

export interface BlockOrientation {
  up: UpAxis
  /** A quarter turn about Z: the model's width runs along the block's length. */
  turn: boolean
}

export interface FitOption {
  orient: BlockOrientation
  /** Standing the way the model was drawn (its own up axis up), only maybe turned. */
  upright: boolean
  /** The fitted model's size in mm (W = x, L = y, H = z), in the block's frame. */
  size: Vec3
  /** Fitted size over the file's natural size. */
  scale: number
}

/** Which axis of the file an up-axis setting stands up ('-y' stands the same axis as 'y'). */
const AXIS: Record<UpAxis, 'x' | 'y' | 'z'> = { z: 'z', y: 'y', '-y': 'y', x: 'x' }
const UP_FOR_AXIS: Record<'x' | 'y' | 'z', UpAxis> = { z: 'z', y: 'y', x: 'x' }

export const sameOrientation = (a: BlockOrientation, b: BlockOrientation) => a.up === b.up && a.turn === b.turn

/**
 * Largest uniform scale that puts a model of `natural` size inside the block, keeping `margin`
 * free around its four sides. 0 when the block has no room left inside the margin.
 * An axis the model has no extent along (a flat part) does not limit the scale.
 */
export function fitScale(natural: Vec3, block: Vec3, margin: number): number {
  const room = { x: block.x - 2 * margin, y: block.y - 2 * margin, z: block.z }
  if (!(room.x > 0 && room.y > 0 && room.z > 0)) return 0
  let k = Infinity
  for (const a of ['x', 'y', 'z'] as const) if (natural[a] > 1e-9) k = Math.min(k, room[a] / natural[a])
  // Shave a hair so floating point never puts the model a micron past the block.
  return Number.isFinite(k) ? k * (1 - 1e-9) : 0
}

/**
 * Every way the model can sit in the block, largest fit first. Ties keep the model upright and
 * unturned. `up` is the model's own up axis; `allowSide` adds the two ways of laying it down.
 * Each orientation's natural size comes from `sizeOf` (the loader's orientedSize by default).
 */
export function fitOptions(
  raw: Float32Array,
  unit: ModelUnit,
  up: UpAxis,
  block: Vec3,
  margin: number,
  allowSide: boolean,
  sizeOf: (up: UpAxis) => Vec3 = (u) => orientedSize(raw, unit, u),
): FitOption[] {
  const ups: UpAxis[] = [up]
  if (allowSide) for (const a of ['z', 'y', 'x'] as const) if (a !== AXIS[up]) ups.push(UP_FOR_AXIS[a])
  const out: FitOption[] = []
  for (const u of ups) {
    const n = sizeOf(u)
    for (const turn of [false, true]) {
      const nat = turn ? { x: n.y, y: n.x, z: n.z } : n
      // A turn of a model as wide as it is long changes nothing: offer it once.
      if (turn && Math.abs(n.x - n.y) <= 1e-6 * Math.max(n.x, n.y, 1)) continue
      const k = fitScale(nat, block, margin)
      if (!(k > 0)) continue
      out.push({ orient: { up: u, turn }, upright: u === up, size: { x: nat.x * k, y: nat.y * k, z: nat.z * k }, scale: k })
    }
  }
  // Stable sort: candidates were pushed upright-first and unturned-first, so ties keep that order.
  return out.sort((a, b) => (b.scale - a.scale > 1e-9 * Math.max(a.scale, b.scale) ? 1 : a.scale - b.scale > 1e-9 * Math.max(a.scale, b.scale) ? -1 : 0))
}

/** Short words for how a fit option sits in the block. */
export function orientationLabel(o: FitOption): string {
  const how = o.upright ? 'Upright' : 'On its side'
  return o.orient.turn ? `${how}, turned` : how
}
