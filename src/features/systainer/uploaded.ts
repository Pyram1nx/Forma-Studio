// The user's own 3D models in the insert: an STL, OBJ, GLB or GLTF file becomes a cutout, pocketed
// from its own shape below the foam, and it can be flipped, turned, sunk and sized. Like the
// Cutouts tab's shapes (bit slots, finger slot) it shows as a see-through blue ghost of the hole it
// makes rather than as a solid object, and other items may sit in it without an overlap warning. Files are read with 3D Carve's model loader (carve3d/loadModel.ts), so both tools take
// the same formats the same way.
//
// The item's footprint (what the pockets are traced from) is a hidden copy of the mesh, simplified
// only when it is huge, and its outlines are drawn on a fine bitmap and traced back to contours
// (silhouetteRaster), so a finely detailed scan still pockets in well under a second; the full mesh
// is what shows. Meshes are stored in IndexedDB (modelStore.ts); the layout only carries each
// model's id, name and size.
import * as THREE from 'three'
import { defaultsFor, MODEL_ACCEPT, placeModel, readModelFile } from '../carve3d/loadModel'
import { registerItem, type ItemDef } from './catalog'
import { G, M } from './models'

export { MODEL_ACCEPT }

export interface UploadedModel {
  /** Item id, `model:…`. */
  id: string
  name: string
  /** Longest side as uploaded, mm: the `size` param scales from it. */
  natural: number
}

export const MODEL_PREFIX = 'model:'
export const isUploaded = (itemId: string) => itemId.startsWith(MODEL_PREFIX)

/** More triangles than this and the file is refused: too much for the browser to show and pocket. */
const MAX_TRIS = 3_000_000
/**
 * The footprint is simplified to about this many triangles at most: its outlines are drawn on a
 * bitmap (FOOTPRINT_PX), so this only bounds memory and time, not how accurate they are.
 */
const FOOTPRINT_TRIS = 400_000
/** Pixel size the footprint's pocket outlines are drawn at, mm. */
const FOOTPRINT_PX = 0.2

const meshes = new Map<string, { visual: THREE.BufferGeometry; footprint: THREE.BufferGeometry }>()
/** The model's mesh is loaded, so its item can be built. */
export const hasModelMesh = (id: string) => meshes.has(id)

function geometry(p: Float32Array): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(p, 3))
  g.computeVertexNormals()
  return g
}

/** Vertex clustering: every vertex snapped to a `cell` grid, collapsed and repeated triangles dropped. */
function cluster(p: Float32Array, cell: number): Float32Array {
  // Grid vertices as numbers (2^17 cells a side is far beyond any insert), triangles as their ids.
  const B = 131072
  const ids = new Map<number, number>()
  const verts: number[] = []
  const vid = (x: number, y: number, z: number) => {
    const ix = Math.round(x / cell)
    const iy = Math.round(y / cell)
    const iz = Math.round(z / cell)
    const key = ((ix + B / 2) * B + (iy + B / 2)) * B + (iz + B / 2)
    let id = ids.get(key)
    if (id === undefined) {
      id = verts.length / 3
      ids.set(key, id)
      verts.push(ix * cell, iy * cell, iz * cell)
    }
    return id
  }
  const out: number[] = []
  const seen = new Set<string>()
  for (let i = 0; i < p.length; i += 9) {
    const a = vid(p[i], p[i + 1], p[i + 2])
    const b = vid(p[i + 3], p[i + 4], p[i + 5])
    const c = vid(p[i + 6], p[i + 7], p[i + 8])
    if (a === b || b === c || a === c) continue
    const key = a < b ? (b < c ? `${a},${b},${c}` : a < c ? `${a},${c},${b}` : `${c},${a},${b}`) : a < c ? `${b},${a},${c}` : b < c ? `${b},${c},${a}` : `${c},${b},${a}`
    if (seen.has(key)) continue
    seen.add(key)
    for (const v of [a, b, c]) out.push(verts[v * 3], verts[v * 3 + 1], verts[v * 3 + 2])
  }
  return new Float32Array(out)
}

/** Total surface area, mm². */
function areaOf(p: Float32Array): number {
  let s = 0
  for (let i = 0; i < p.length; i += 9) {
    const ux = p[i + 3] - p[i]
    const uy = p[i + 4] - p[i + 1]
    const uz = p[i + 5] - p[i + 2]
    const vx = p[i + 6] - p[i]
    const vy = p[i + 7] - p[i + 1]
    const vz = p[i + 8] - p[i + 2]
    s += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2
  }
  return s
}

/**
 * The triangles pockets are traced from: the mesh itself when it is light enough, else clustered
 * on a grid fine enough to keep the outline (never finer than a thousandth of the model) and coarse
 * enough to come in under FOOTPRINT_TRIS: a clustered surface has about 2·area / cell² triangles.
 */
export function footprintTris(p: Float32Array, longest: number): Float32Array {
  if (p.length / 9 <= FOOTPRINT_TRIS) return p
  let cell = Math.max(0.05, longest / 1000, Math.sqrt((2 * areaOf(p)) / FOOTPRINT_TRIS))
  for (;;) {
    const out = cluster(p, cell)
    if (out.length / 9 <= FOOTPRINT_TRIS || cell > longest / 20) return out
    cell *= 1.25
  }
}

function modelDef(m: UploadedModel): ItemDef {
  const natural = Math.max(1, Math.round(m.natural * 10) / 10)
  return {
    id: m.id,
    name: m.name,
    short: m.name,
    cats: [],
    note: 'Your model, cut as its shape. If it came in at the wrong size, set its real longest side; flip it if it lies the wrong way.',
    cutout: true,
    params: [{ key: 'size', label: 'Longest side', def: natural, min: 1, max: 1000 }],
    rasterFootprint: FOOTPRINT_PX,
    poses: [
      { id: 'up', label: 'As modelled', rot: [0, 0, 0] },
      { id: 'side', label: 'On its side', rot: [90, 0, 0] },
      { id: 'end', label: 'On its end', rot: [0, 90, 0] },
      { id: 'over', label: 'Upside down', rot: [180, 0, 0] },
    ],
    build: (p) => {
      const g = meshes.get(m.id)
      if (!g) return G()
      const k = p.size / m.natural
      // Shown, but not counted for the footprint (see posed): the full-detail mesh, as a
      // see-through ghost like the other cutouts.
      const visual = M(g.visual, 'ghost')
      visual.scale.setScalar(k)
      visual.userData.deco = true
      // Counted, but never drawn: the simplified copy the pockets are traced from.
      const footprint = M(g.footprint, 'hidden')
      footprint.scale.setScalar(k)
      return G(visual, footprint)
    },
  }
}

/** Make a model's item known to the catalogue, with its mesh (mm, z up, see StoredModel). */
export function registerModel(m: UploadedModel, positions: Float32Array): void {
  meshes.set(m.id, { visual: geometry(positions), footprint: geometry(footprintTris(positions, m.natural)) })
  registerItem(modelDef(m))
}

/** "spanner_v2.stl" → "spanner_v2", kept short enough for the list and the drag chip. */
function nameOf(file: string): string {
  const base = file.replace(/\.[^.]+$/, '').trim() || 'My model'
  return base.length > 28 ? base.slice(0, 27) + '…' : base
}

const longestOf = (s: { x: number; y: number; z: number }) => Math.max(s.x, s.y, s.z)

/**
 * Read a model file as an uploaded model: mm, z up (GLB / GLTF are metres and y up by their spec;
 * STL and OBJ are taken as mm), resting on z = 0 and centred. Throws a message fit to show.
 */
export async function readUploadedModel(file: File, newId: () => string): Promise<{ model: UploadedModel; positions: Float32Array }> {
  const raw = await readModelFile(file)
  if (raw.length / 9 > MAX_TRIS) throw new Error(`That model has ${Math.round(raw.length / 9 / 1000)}k triangles. Export it with under ${MAX_TRIS / 1e6} million.`)
  const d = defaultsFor(file.name)
  let placed = placeModel(raw, d.unit, d.up, null)
  // STL and OBJ carry no units: one under 2 mm across was surely drawn in metres.
  if (d.unit === 'mm' && longestOf(placed.size) < 2) placed = placeModel(raw, 'm', d.up, null)
  const natural = longestOf(placed.size)
  if (!(natural > 0)) throw new Error('That model is flat or empty: there is nothing to pocket.')
  return { model: { id: MODEL_PREFIX + newId(), name: nameOf(file.name), natural }, positions: placed.positions }
}

/** The catalogue's "Your 3D model" tile: it opens a file picker rather than placing a model (shown as the upload icon). */
export const UPLOAD_TILE: ItemDef = {
  id: 'upload-3d-model',
  name: 'Your 3D model',
  short: 'Your 3D model',
  cats: [],
  poses: [{ id: 'flat', label: 'Flat', rot: [0, 0, 0] }],
  build: () => G(),
}
