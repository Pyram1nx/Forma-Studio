// The Festool T-Loc Systainer: sizes, the usable cavity (measured from the reference CAD model)
// and the loader for the shipped mesh (public/models/systainer/, built by
// scripts/build-systainer-model.mjs).
//
// Frame (mm): x across the width, y toward the back (hinges; the latch is at −y), z up from the
// bottom of the feet, centred on the outer 396 × 296 footprint.
import * as THREE from 'three'
import { decodeSystainer, type Part } from './decodeSystainer'
import type { Contour } from '../../model/types'
import { INSERT_OUTLINE } from './hubProfiles'

export type SysSize = 1 | 2 | 3 | 4 | 5

export interface SysSpec {
  size: SysSize
  name: string
  /** Festool's nominal outer height, mm. */
  height: number
  /** How much taller the walls are than SYS1's; the lid assembly rides up by this, mm. */
  stretch: number
}

export const SYS_SIZES: SysSpec[] = [
  { size: 1, name: 'Type 105', height: 105, stretch: 0 },
  { size: 2, name: 'Type 157.5', height: 157.5, stretch: 52.5 },
  { size: 3, name: 'Type 210', height: 210, stretch: 105 },
  { size: 4, name: 'Type 315', height: 315, stretch: 210 },
  { size: 5, name: 'Type 420', height: 420, stretch: 315 },
]
export const sysSpec = (s: SysSize) => SYS_SIZES.find((x) => x.size === s) ?? SYS_SIZES[0]

/** Outer footprint of every T-Loc size. */
export const SYS_OUTER = { w: 396, d: 296 }
/** Top of the floor (its raised centre), where an insert rests. */
export const SYS_FLOOR = 13.8
/** Top of the SYS1 rim. */
const RIM_1 = 80.5
/** Underside of the SYS1 lid's centre rib, the lowest point of the closed lid. */
const LID_1 = 99.2

export const rimZ = (s: SysSize) => RIM_1 + sysSpec(s).stretch
export const lidZ = (s: SysSize) => LID_1 + sysSpec(s).stretch
/** Depth from the floor to the rim: an insert this thick fills the base. */
export const baseDepth = (s: SysSize) => rimZ(s) - SYS_FLOOR

/**
 * The insert outline (closed, y toward the back): the foam outline the ShaperHub T-Loc inserts
 * share, 387.5 × 284 mm, following the cavity's corner bumps, the front chamfers and the low rib at
 * each back corner. Placed on the cavity measured from the reference model, about 1.3 mm clear.
 */
export function insertOutline(): Contour {
  return { closed: true, pts: INSERT_OUTLINE.map((p) => ({ ...p })) }
}

/** The lid: hinge axis (parallel to x), measured on the hinge ears/posts of the reference mesh,
 * so the lid's ears revolve inside the base's two holes; and how far it opens. Past ~100° the
 * lid's back edge would swing into the base's back wall, so it rests just past vertical. */
export const LID_HINGE = { y: 135.3, z: 61.5 }
export const LID_OPEN_DEG = 95

/** The T-Loc turn axis (parallel to y, on the latch front): the whole front block spins about it. */
export const KNOB_AXIS = { x: 0, z: 94.55 }
/** How far the T-Loc block turns from locked (lid shut) to unlocked (lid open), deg — well past
 * the mechanism's 100° so the unlocked state visibly reads as open. */
export const KNOB_TURN_DEG = 135
const cache = new Map<string, Promise<Part[]>>()

function loadFile(file: string): Promise<Part[]> {
  const cached = cache.get(file)
  if (cached) return cached
  const request = fetch(`${import.meta.env.BASE_URL}models/systainer/${file}.bin`)
    .then((r) => {
      if (!r.ok) throw new Error(`Systainer model: HTTP ${r.status}`)
      return r.arrayBuffer()
    })
    .then(decodeSystainer)
  cache.set(file, request)
  request.catch(() => cache.delete(file))
  return request
}

export async function loadSystainerParts(size: SysSize): Promise<Part[]> {
  const [base, assembly] = await Promise.all([loadFile(`base${size}`), loadFile('assembly')])
  return [...base, ...assembly]
}

export function systainerGeometry(parts: Part[], size: SysSize) {
  return parts.map(({ name, positions, normals, index }) => {
    const geometry = new THREE.BufferGeometry()
    // Only the pins and lock move in local coordinates. Never translate cached arrays.
    const dz = name === 'hingePin' ? sysSpec(size).stretch : name === 'latchTurn' ? -KNOB_AXIS.z : 0
    const local = name === 'hingePin' || name === 'latchTurn'
    geometry.setAttribute('position', new THREE.BufferAttribute(local ? positions.slice() : positions, 3))
    geometry.setAttribute('normal', new THREE.BufferAttribute(local ? normals.slice() : normals, 3))
    // As in the original viewer, translate also normalizes the transformed normals.
    if (local) geometry.translate(0, 0, dz)
    geometry.setIndex(new THREE.BufferAttribute(index, 1))
    return { name, geometry }
  })
}
