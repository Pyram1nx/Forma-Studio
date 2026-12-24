// A 3D carve as it is saved: every setting the cut paths come from, a small thumbnail, and which
// model it was made with. The paths themselves are not saved: the planner works them out again
// from the same settings and model. The model is kept apart (storage/modelStore.ts): always on
// this device when it reasonably fits, in the account only when it is light. When it is on neither,
// the person adds the file again and everything else is as they left it.
import { fingerprint } from '../../storage/sync'
import { BITS, type Bit } from './bits'
import type { TabSettings } from './carvePlan'
import type { BlockOrientation } from './fitBlock'
import type { CarveGoal } from './goal'
import type { ModelUnit, UpAxis, Vec3 } from './loadModel'
import type { Moment } from './multiSide'
import type { SideId } from './sideAnalysis'
import type { PackedWood } from './wood'

export interface CarveModelInfo {
  /** File name. */
  name: string
  /** What the mesh is: its fingerprint, and its key in the model store. */
  sig: string
  /** The file's own extents, smallest first: tells whether a file added again is the same model. */
  extents: [number, number, number]
  /** The outer shell's voxel size when the file was not watertight (file units). */
  shellVoxel: number | null
  /** Light enough to be in the account too. */
  inAccount: boolean
}

export interface CarveSettings {
  wood?: PackedWood
  goal: CarveGoal | null
  setupDone: boolean
  modelUnit: ModelUnit
  up: UpAxis
  sizeMm: Vec3 | null
  lockRatio: boolean
  block: Vec3
  allowSide: boolean
  fitPick: BlockOrientation | null
  sizeTurn: boolean
  stepOverride: number | null
  stockOverride: number | null
  marginMm: number
  outputs: { contour: boolean; toolpath: boolean }
  manualPasses: boolean
  passMm: number
  sides: SideId[]
  /** A catalogue bit by id; a bit of the user's own whole, in case it leaves their gallery. */
  moments: { bitId: string; bit?: Bit; stepDown?: number }[]
  allowance: number
  engraveDepth: number
  bridges: TabSettings
  cutout: boolean
  layers: number
  holderMm: number
}

export interface CarveThumb {
  /** What it pictures (thumbKey), so opening a carve does not draw it again. */
  key: string
  url: string
}

export interface SavedCarve {
  v: 1
  model: CarveModelInfo | null
  settings: CarveSettings
  /** The picture alone, where lists look for it (features/ToolThumb.tsx). */
  thumb: string | null
  thumbKey: string | null
}

/** Meshes above this stay in memory only: a browser should not hold a pile of them. */
const MAX_LOCAL_BYTES = 40 * 1024 * 1024

export const modelKey = (sig: string) => 'carve:' + sig
export const fitsDevice = (p: Float32Array) => p.byteLength <= MAX_LOCAL_BYTES

/** A mesh's identity: the same file always gives the same one. */
export function meshSignature(p: Float32Array): string {
  const bits = new Uint32Array(p.buffer, p.byteOffset, p.length)
  let a = 0x811c9dc5
  let b = 0x9e3779b9
  for (let i = 0; i < bits.length; i++) {
    a = Math.imul(a ^ bits[i], 0x01000193)
    b = Math.imul(b ^ (bits[i] >>> 7), 0x85ebca6b) + i
  }
  return `${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}-${(p.length / 9).toString(36)}`
}

/** A model's extents along the file's axes, smallest first. */
export function extentsOf(p: Float32Array): [number, number, number] {
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < p.length; i++) {
    const v = p[i]
    if (v < lo[i % 3]) lo[i % 3] = v
    if (v > hi[i % 3]) hi[i % 3] = v
  }
  return lo.map((l, i) => hi[i] - l).sort((x, y) => x - y) as [number, number, number]
}

/** Whether a file added again is, by its size, the model the carve was made with. */
export const sameModel = (was: CarveModelInfo, now: CarveModelInfo) =>
  was.sig === now.sig || was.extents.every((e, i) => Math.abs(e - now.extents[i]) <= Math.max(was.extents[2], 1e-9) * 0.005)

export const packMoments = (moments: Moment[]): CarveSettings['moments'] =>
  moments.map((m) => ({
    bitId: m.bit.id,
    ...(BITS.some((b) => b.id === m.bit.id) ? {} : { bit: m.bit }),
    ...(m.stepDown === undefined ? {} : { stepDown: m.stepDown }),
  }))

/** The saved bits: the gallery's current version of each, else the copy saved with the carve. */
export function unpackMoments(saved: CarveSettings['moments'], custom: Bit[]): Moment[] {
  const out: Moment[] = []
  for (const m of saved) {
    const bit = [...BITS, ...custom].find((b) => b.id === m.bitId) ?? m.bit
    if (bit) out.push({ bit, ...(m.stepDown === undefined ? {} : { stepDown: m.stepDown }) })
  }
  return out
}

/** What a thumbnail shows: the finished carve, or (while setting up) the bare model. */
export const thumbKey = (sig: string, s: CarveSettings, finished: boolean) =>
  finished ? 'f' + fingerprint(sig + JSON.stringify(s)) : `m${sig}|${s.up}|${s.sizeTurn ? 1 : 0}` + (s.wood ? fingerprint(JSON.stringify([s.sizeMm, s.wood])) : '')

/** Read a saved carve; null when there is none, or it is not one. */
export function readCarve(raw: string | null): SavedCarve | null {
  if (!raw) return null
  try {
    const v = JSON.parse(raw) as SavedCarve
    if (v?.v !== 1 || !v.settings || typeof v.settings !== 'object') return null
    const s = v.settings
    const ok = Array.isArray(s.moments) && Array.isArray(s.sides) && s.block?.x > 0 && s.block.y > 0 && s.block.z > 0 && !!s.bridges
    return ok ? { ...v, model: v.model?.sig && Array.isArray(v.model.extents) ? v.model : null } : null
  } catch {
    return null
  }
}

/** The models the saved carves use (their keys in the model store). */
export const modelsUsed = (designs: { data: string | null }[]): string[] =>
  designs.flatMap((d) => {
    const m = readCarve(d.data)?.model
    return m ? [modelKey(m.sig)] : []
  })

