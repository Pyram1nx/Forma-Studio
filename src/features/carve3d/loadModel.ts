// Model import and placement (units, up axis, sizing, centring).
//
// Import takes whatever a person is likely to have: STL (binary or ASCII), OBJ, GLB / GLTF
// (including Draco- and meshopt-compressed ones, and a .gltf with its .bin and textures dropped
// together), 3MF, PLY, FBX, Collada (.dae), 3DS and AMF, or a .zip holding any of those (how most
// model sites ship them). Only geometry is read: materials and textures are dropped before
// parsing, so a model with missing or exotic textures still loads. Every mesh in the file is
// merged in world space, instanced meshes once per instance; triangles with NaN corners or no
// area are dropped. A file with an unknown extension is recognised by its content.
import * as THREE from 'three'
export type ModelUnit = 'mm' | 'cm' | 'in' | 'm'
export type UpAxis = 'z' | 'y' | '-y' | 'x'

export interface Vec3 {
  x: number
  y: number
  z: number
}

export interface Bbox3 {
  min: Vec3
  max: Vec3
}

export interface PlacedModel {
  /** Flat xyz triangle list, mm, Z up, min Z = 0, XY centred on origin. */
  positions: Float32Array
  bbox: Bbox3
  size: Vec3
}

export const UNIT_MM: Record<ModelUnit, number> = { mm: 1, cm: 10, in: 25.4, m: 1000 }

/** Row-major 3x3 rotations taking a model's up direction to +Z. */
const ORIENT: Record<UpAxis, number[]> = {
  z: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  y: [1, 0, 0, 0, 0, -1, 0, 1, 0], // +Y is up
  '-y': [1, 0, 0, 0, 0, 1, 0, -1, 0], // -Y is up
  x: [0, 1, 0, 0, 0, 1, 1, 0, 0], // +X is up
}

/** Collect every mesh in `root` as a non-indexed triangle list in world space. */
export function collectTriangles(root: THREE.Object3D): Float32Array {
  root.updateMatrixWorld(true)
  type Part = { pos: THREE.BufferAttribute | THREE.InterleavedBufferAttribute; index: THREE.BufferAttribute | null; matrices: THREE.Matrix4[]; count: number }
  const parts: Part[] = []
  let total = 0
  root.traverse((o) => {
    const mesh = o as THREE.Mesh
    // Points and lines (OBJ "p"/"l", point-cloud PLY) are not surfaces.
    if (!mesh.isMesh || !mesh.geometry) return
    const pos = mesh.geometry.getAttribute('position')
    if (!pos || pos.itemSize < 3) return
    const index = mesh.geometry.getIndex()
    const count = index ? index.count : pos.count
    if (count < 3) return
    const matrices: THREE.Matrix4[] = []
    const inst = o as THREE.InstancedMesh
    if (inst.isInstancedMesh) {
      const m = new THREE.Matrix4()
      for (let k = 0; k < inst.count; k++) {
        inst.getMatrixAt(k, m)
        matrices.push(mesh.matrixWorld.clone().multiply(m))
      }
    } else matrices.push(mesh.matrixWorld.clone())
    parts.push({ pos, index, matrices, count: count - (count % 3) })
    total += (count - (count % 3)) * matrices.length
  })
  const out = new Float32Array(total * 3)
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  const ab = new THREE.Vector3()
  const ac = new THREE.Vector3()
  let w = 0
  for (const m of parts) {
    const vc = m.pos.count
    const at = (i: number) => (m.index ? m.index.getX(i) : i)
    for (const matrix of m.matrices) {
      for (let i = 0; i < m.count; i += 3) {
        const ia = at(i)
        const ib = at(i + 1)
        const ic = at(i + 2)
        if (ia >= vc || ib >= vc || ic >= vc) continue
        a.fromBufferAttribute(m.pos, ia).applyMatrix4(matrix)
        b.fromBufferAttribute(m.pos, ib).applyMatrix4(matrix)
        c.fromBufferAttribute(m.pos, ic).applyMatrix4(matrix)
        if (!Number.isFinite(a.x + a.y + a.z + b.x + b.y + b.z + c.x + c.y + c.z)) continue
        // No area: a sliver or a repeated corner adds nothing and only confuses the slicer.
        if (ab.subVectors(b, a).cross(ac.subVectors(c, a)).lengthSq() === 0) continue
        out[w++] = a.x
        out[w++] = a.y
        out[w++] = a.z
        out[w++] = b.x
        out[w++] = b.y
        out[w++] = b.z
        out[w++] = c.x
        out[w++] = c.y
        out[w++] = c.z
      }
    }
  }
  return w === out.length ? out : out.slice(0, w)
}

/** Default placement for a file type: GLB/GLTF are metres and Y-up by specification. */
export function defaultsFor(name: string): { unit: ModelUnit; up: UpAxis } {
  const n = name.toLowerCase()
  if (n.endsWith('.glb') || n.endsWith('.gltf')) return { unit: 'm', up: 'y' }
  // FBX and Collada files are Y-up in practice. FBX exporters mostly write centimetres; the
  // Collada loader converts the file's own unit to metres.
  if (n.endsWith('.fbx')) return { unit: 'cm', up: 'y' }
  if (n.endsWith('.dae')) return { unit: 'm', up: 'y' }
  return { unit: 'mm', up: 'z' }
}

/**
 * The file's unit when the default makes no sense: most formats carry no unit, and a model that
 * would come out under 2 mm or over 5 m across was almost certainly meant in another one. Of
 * the units that make the longest side 5 mm–3 m, the one nearest a typical carving (~150 mm)
 * wins; a size that is plausible as it stands keeps `preferred`.
 */
export function guessUnit(raw: Float32Array, preferred: ModelUnit): ModelUnit {
  const b = bboxOf(raw)
  const longest = Math.max(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z)
  if (!(longest > 0) || !Number.isFinite(longest)) return preferred
  const mm = longest * UNIT_MM[preferred]
  if (mm >= 2 && mm <= 5000) return preferred
  // Of the units that give a plausible size, the one nearest a typical carving (~150 mm).
  const fits = (['mm', 'cm', 'in', 'm'] as ModelUnit[]).filter((u) => longest * UNIT_MM[u] >= 5 && longest * UNIT_MM[u] <= 3000)
  const off = (u: ModelUnit) => Math.abs(Math.log((longest * UNIT_MM[u]) / 150))
  return fits.sort((a, b) => off(a) - off(b))[0] ?? preferred
}

// ---- formats -------------------------------------------------------------------------------

export type ModelFormat = 'stl' | 'obj' | 'glb' | 'gltf' | '3mf' | 'ply' | 'fbx' | 'dae' | '3ds' | 'amf'

/** Formats in the order a zip's main model is chosen by. */
const FORMATS: ModelFormat[] = ['glb', 'gltf', '3mf', 'stl', 'obj', 'fbx', 'ply', 'dae', '3ds', 'amf']

export const MODEL_ACCEPT = [...FORMATS, 'zip'].map((e) => `.${e}`).join(',')

/** Human list for the drop zone. */
export const MODEL_FORMATS_LABEL = 'STL, OBJ, GLB/GLTF, 3MF, PLY, FBX, DAE, 3DS, AMF or a zip of one'

const extOf = (name: string) => name.toLowerCase().split('.').pop() ?? ''
const baseOf = (name: string) => decodeURIComponent(name.split(/[\\/]/).pop() ?? name).toLowerCase()

/** The format from the extension, else from the first bytes of the file. */
export function detectFormat(name: string, head: Uint8Array, size: number): ModelFormat | 'zip' | null {
  const ext = extOf(name)
  if ((FORMATS as string[]).includes(ext)) return ext as ModelFormat
  if (ext === 'zip') return 'zip'
  const text = new TextDecoder().decode(head.subarray(0, 512))
  if (text.startsWith('glTF')) return 'glb'
  if (head[0] === 0x50 && head[1] === 0x4b) return 'zip'
  if (text.startsWith('ply')) return 'ply'
  if (text.startsWith('Kaydara FBX Binary') || text.includes('FBXHeaderExtension')) return 'fbx'
  if (/^\s*\{/.test(text) && text.includes('"asset"')) return 'gltf'
  if (text.includes('<COLLADA')) return 'dae'
  if (text.includes('<amf')) return 'amf'
  if (/^\s*solid\s/.test(text) && text.includes('facet')) return 'stl'
  if (size >= 84 && head.byteLength >= 84) {
    const n = new DataView(head.buffer, head.byteOffset, head.byteLength).getUint32(80, true)
    if (84 + 50 * n === size) return 'stl'
  }
  if (/^\s*(#.*\n\s*)*(v|o|g|mtllib)\s/m.test(text)) return 'obj'
  return null
}

/** One input file: its name and bytes (a dropped file, or an entry of a zip). */
interface Entry {
  name: string
  data: Uint8Array
}

async function entriesOf(files: File[]): Promise<Entry[]> {
  const out: Entry[] = []
  for (const f of files) {
    const data = new Uint8Array(await f.arrayBuffer())
    const kind = detectFormat(f.name, data.subarray(0, 512), data.byteLength)
    if (kind !== 'zip') {
      out.push({ name: f.name, data })
      continue
    }
    const { unzipSync } = await import('three/examples/jsm/libs/fflate.module.js')
    let unzipped: Record<string, Uint8Array>
    try {
      unzipped = unzipSync(data)
    } catch {
      throw new Error(`${f.name} is not a zip file that can be opened.`)
    }
    for (const [path, bytes] of Object.entries(unzipped)) {
      if (path.endsWith('/') || path.includes('__MACOSX/') || baseOf(path).startsWith('._')) continue
      out.push({ name: path, data: bytes })
    }
  }
  return out
}

/** The main model among the entries: the first format in FORMATS order, the largest of a kind. */
function pickMain(entries: Entry[]): { entry: Entry; format: ModelFormat } | null {
  const typed = entries
    .map((e) => ({ entry: e, format: detectFormat(e.name, e.data.subarray(0, 512), e.data.byteLength) }))
    .filter((x): x is { entry: Entry; format: ModelFormat } => !!x.format && x.format !== 'zip')
  for (const f of FORMATS) {
    const hit = typed.filter((x) => x.format === f).sort((a, b) => b.entry.data.byteLength - a.entry.data.byteLength)[0]
    if (hit) return hit
  }
  return null
}

const buf = (d: Uint8Array): ArrayBuffer => (d.byteOffset === 0 && d.byteLength === d.buffer.byteLength ? (d.buffer as ArrayBuffer) : (d.slice().buffer as ArrayBuffer))
const text = (d: Uint8Array) => new TextDecoder().decode(d)

// ---- glTF: geometry only -------------------------------------------------------------------

/** Extensions that change geometry; every other one only matters to materials, lights or cameras. */
const GEOMETRY_EXT = new Set(['KHR_draco_mesh_compression', 'EXT_meshopt_compression', 'KHR_meshopt_compression', 'KHR_mesh_quantization', 'EXT_mesh_gpu_instancing'])

/**
 * Drop everything a carve does not need from a glTF document: images, textures, samplers,
 * materials (primitives fall back to the default one), and the extensions only they use. A
 * missing or undecodable texture can then never stop the model from loading.
 */
export function geometryOnlyGltf(json: Record<string, unknown>): Record<string, unknown> {
  const j = { ...json }
  delete j.images
  delete j.textures
  delete j.samplers
  delete j.materials
  const meshes = (j.meshes as { primitives?: Record<string, unknown>[] }[] | undefined) ?? []
  j.meshes = meshes.map((m) => ({ ...m, primitives: (m.primitives ?? []).map((p) => ({ ...p, material: undefined })) }))
  const keep = (list: unknown) => (Array.isArray(list) ? list.filter((e) => GEOMETRY_EXT.has(e as string)) : undefined)
  j.extensionsUsed = keep(j.extensionsUsed)
  j.extensionsRequired = keep(j.extensionsRequired)
  return j
}

const GLB_MAGIC = 0x46546c67
const CHUNK_JSON = 0x4e4f534a

/** A GLB with its JSON chunk rewritten by `edit` (the binary chunk is kept as it is). */
export function rewriteGlb(data: Uint8Array, edit: (j: Record<string, unknown>) => Record<string, unknown>): ArrayBuffer {
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength)
  if (dv.getUint32(0, true) !== GLB_MAGIC) throw new Error('Not a GLB file.')
  const jsonLen = dv.getUint32(12, true)
  if (dv.getUint32(16, true) !== CHUNK_JSON) throw new Error('The GLB file is damaged (no JSON chunk).')
  const json = edit(JSON.parse(text(data.subarray(20, 20 + jsonLen))))
  const rest = data.subarray(20 + jsonLen)
  let enc = new TextEncoder().encode(JSON.stringify(json))
  const padded = (enc.length + 3) & ~3
  if (padded !== enc.length) {
    const p = new Uint8Array(padded).fill(0x20)
    p.set(enc)
    enc = p
  }
  const out = new Uint8Array(12 + 8 + enc.length + rest.length)
  const ov = new DataView(out.buffer)
  ov.setUint32(0, GLB_MAGIC, true)
  ov.setUint32(4, 2, true)
  ov.setUint32(8, out.length, true)
  ov.setUint32(12, enc.length, true)
  ov.setUint32(16, CHUNK_JSON, true)
  out.set(enc, 20)
  out.set(rest, 20 + enc.length)
  return out.buffer
}

/**
 * A .gltf and its buffers as one GLB in memory: every buffer (a side file, a data URI) is read
 * now and packed into the binary chunk, buffer views re-pointed at it. Nothing is fetched while
 * parsing, so a model in a zip or dropped with its .bin loads the same everywhere.
 */
export function gltfToGlb(json: Record<string, unknown>, sideFile: (uri: string) => Uint8Array | null): ArrayBuffer {
  const j = { ...json }
  const buffers = (j.buffers as { uri?: string; byteLength: number }[] | undefined) ?? []
  const parts: Uint8Array[] = []
  const starts: number[] = []
  let at = 0
  for (const b of buffers) {
    let bytes: Uint8Array | null = null
    if (b.uri?.startsWith('data:')) {
      const comma = b.uri.indexOf(',')
      const bin = atob(b.uri.slice(comma + 1))
      bytes = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    } else if (b.uri) {
      bytes = sideFile(b.uri)
      if (!bytes) throw new Error(`This .gltf keeps its geometry in "${decodeURIComponent(b.uri)}". Drop that file together with the .gltf, or the whole folder as a zip.`)
    } else bytes = new Uint8Array(b.byteLength)
    starts.push(at)
    parts.push(bytes)
    at += (bytes.length + 3) & ~3
  }
  const bin = new Uint8Array(at)
  parts.forEach((p, i) => bin.set(p, starts[i]))
  const views = (j.bufferViews as { buffer: number; byteOffset?: number }[] | undefined) ?? []
  j.bufferViews = views.map((v) => ({ ...v, buffer: 0, byteOffset: (v.byteOffset ?? 0) + (starts[v.buffer] ?? 0) }))
  // Meshopt-compressed views name their source buffer in the extension too.
  for (const v of j.bufferViews as { extensions?: Record<string, { buffer: number; byteOffset?: number }> }[]) {
    for (const k of ['EXT_meshopt_compression', 'KHR_meshopt_compression']) {
      const e = v.extensions?.[k]
      if (e) v.extensions![k] = { ...e, buffer: 0, byteOffset: (e.byteOffset ?? 0) + (starts[e.buffer] ?? 0) }
    }
  }
  j.buffers = at ? [{ byteLength: at }] : []
  let enc = new TextEncoder().encode(JSON.stringify(j))
  const padded = (enc.length + 3) & ~3
  if (padded !== enc.length) {
    const p = new Uint8Array(padded).fill(0x20)
    p.set(enc)
    enc = p
  }
  const out = new Uint8Array(12 + 8 + enc.length + (at ? 8 + at : 0))
  const dv = new DataView(out.buffer)
  dv.setUint32(0, GLB_MAGIC, true)
  dv.setUint32(4, 2, true)
  dv.setUint32(8, out.length, true)
  dv.setUint32(12, enc.length, true)
  dv.setUint32(16, CHUNK_JSON, true)
  out.set(enc, 20)
  if (at) {
    dv.setUint32(20 + enc.length, at, true)
    dv.setUint32(24 + enc.length, 0x004e4942, true)
    out.set(bin, 28 + enc.length)
  }
  return out.buffer
}

async function gltfLoader(manager: THREE.LoadingManager, needsDraco: boolean) {
  const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js')
  const { MeshoptDecoder } = await import('three/examples/jsm/libs/meshopt_decoder.module.js')
  const loader = new GLTFLoader(manager)
  loader.setMeshoptDecoder(MeshoptDecoder)
  if (needsDraco) {
    const { DRACOLoader } = await import('three/examples/jsm/loaders/DRACOLoader.js')
    const js = (await import('three/examples/jsm/libs/draco/gltf/draco_wasm_wrapper.js?url')).default
    const wasm = (await import('three/examples/jsm/libs/draco/gltf/draco_decoder.wasm?url')).default
    const draco = new DRACOLoader(manager)
    ;(draco as unknown as { setDecoderPath(p: { js: string; wasm: string }): void }).setDecoderPath({ js, wasm })
    loader.setDRACOLoader(draco)
  }
  return loader
}

// ---- reading -------------------------------------------------------------------------------

/** What readModelFiles found: the merged triangles and the main file's name. */
export interface ReadModel {
  positions: Float32Array
  /** Name of the model file the triangles came from (inside a zip: its own name). */
  name: string
}

/**
 * Parse a model from one or more files (a model, a model with its side files such as a .gltf
 * and its .bin, or a zip). Returns merged world-space positions in the file's own units (most
 * formats carry no unit; the caller decides it).
 */
export async function readModelFiles(files: File[]): Promise<ReadModel> {
  if (!files.length) throw new Error('No file.')
  const entries = await entriesOf(files)
  const main = pickMain(entries)
  if (!main) {
    const names = files.map((f) => f.name).join(', ')
    throw new Error(`No 3D model found in ${names}. Use ${MODEL_FORMATS_LABEL}.`)
  }
  const { entry, format } = main

  // Side files (a .gltf's .bin, textures, an .obj's .mtl) resolve by name from the other entries.
  const urls = new Map<string, string>()
  const blobs: string[] = []
  const manager = new THREE.LoadingManager()
  manager.setURLModifier((url) => {
    if (url.startsWith('data:') || url.startsWith('blob:')) return url
    const key = baseOf(url.split(/[?#]/)[0])
    let hit = urls.get(key)
    if (!hit) {
      const e = entries.find((x) => x !== entry && baseOf(x.name) === key)
      if (e) {
        hit = URL.createObjectURL(new Blob([e.data as BlobPart]))
        blobs.push(hit)
        urls.set(key, hit)
      }
    }
    return hit ?? url
  })

  let root: THREE.Object3D
  try {
    root = await parse(entry, format, manager, entries)
  } catch (e) {
    throw new Error(friendly(e, entry.name, format))
  } finally {
    for (const u of blobs) URL.revokeObjectURL(u)
  }
  const positions = collectTriangles(root)
  if (positions.length < 9) throw new Error(`${baseOf(entry.name)} contains no surfaces to carve (no triangles${format === 'ply' || format === 'obj' ? ', only points or lines' : ''}).`)
  return { positions, name: entry.name.split(/[\\/]/).pop() ?? entry.name }
}

/** One file, the old entry point. */
export async function readModelFile(file: File): Promise<Float32Array> {
  return (await readModelFiles([file])).positions
}

async function parse(entry: Entry, format: ModelFormat, manager: THREE.LoadingManager, entries: Entry[]): Promise<THREE.Object3D> {
  const d = entry.data
  switch (format) {
    case 'stl': {
      const { STLLoader } = await import('three/examples/jsm/loaders/STLLoader.js')
      return new THREE.Mesh(new STLLoader().parse(buf(d)))
    }
    case 'obj': {
      const { OBJLoader } = await import('three/examples/jsm/loaders/OBJLoader.js')
      return new OBJLoader(manager).parse(text(d))
    }
    case 'glb': {
      const ab = rewriteGlb(d, geometryOnlyGltf)
      const head = JSON.parse(text(new Uint8Array(ab, 20, new DataView(ab).getUint32(12, true))))
      const loader = await gltfLoader(manager, (head.extensionsUsed ?? []).includes('KHR_draco_mesh_compression'))
      return (await loader.parseAsync(ab, '')).scene
    }
    case 'gltf': {
      const json = geometryOnlyGltf(JSON.parse(text(d)))
      // External buffers must have come along (dropped together, or in the zip).
      const glb = gltfToGlb(json, (uri) => entries.find((e) => e !== entry && baseOf(e.name) === baseOf(uri))?.data ?? null)
      const loader = await gltfLoader(manager, ((json.extensionsUsed as string[] | undefined) ?? []).includes('KHR_draco_mesh_compression'))
      return (await loader.parseAsync(glb, '')).scene
    }
    case '3mf': {
      const { ThreeMFLoader } = await import('three/examples/jsm/loaders/3MFLoader.js')
      return new ThreeMFLoader(manager).parse(buf(d))
    }
    case 'amf': {
      const { AMFLoader } = await import('three/examples/jsm/loaders/AMFLoader.js')
      return new AMFLoader(manager).parse(buf(d))
    }
    case 'ply': {
      const header = text(d.subarray(0, Math.min(d.byteLength, 4096)))
      const faces = /element\s+face\s+(\d+)/.exec(header)
      if (!faces || Number(faces[1]) === 0) throw new Error('This PLY file is a point cloud (no faces). Mesh it first, e.g. in MeshLab or Blender.')
      const { PLYLoader } = await import('three/examples/jsm/loaders/PLYLoader.js')
      return new THREE.Mesh(new PLYLoader(manager).parse(buf(d)))
    }
    case 'fbx': {
      const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js')
      return new FBXLoader(manager).parse(buf(d), '')
    }
    case 'dae': {
      const { ColladaLoader } = await import('three/examples/jsm/loaders/ColladaLoader.js')
      const res = new ColladaLoader(manager).parse(text(d), '')
      if (!res?.scene) throw new Error('The Collada file holds no scene.')
      return res.scene
    }
    case '3ds': {
      const { TDSLoader } = await import('three/examples/jsm/loaders/TDSLoader.js')
      return new TDSLoader(manager).parse(buf(d), '')
    }
  }
}

function friendly(e: unknown, name: string, format: ModelFormat): string {
  const msg = e instanceof Error ? e.message : String(e)
  const file = name.split(/[\\/]/).pop() ?? name
  if (/^This |^The |Drop that file/.test(msg)) return msg
  if (/draco/i.test(msg)) return `${file} is Draco-compressed and the decoder could not run here: ${msg}`
  if (/version/i.test(msg) && format === 'fbx') return `${file}: this FBX version is not supported (${msg}). Export it again as FBX 7.x binary, or as GLB/STL.`
  return `Could not read ${file} as ${format.toUpperCase()}: ${msg}`
}

function bboxOf(p: Float32Array): Bbox3 {
  const min = { x: Infinity, y: Infinity, z: Infinity }
  const max = { x: -Infinity, y: -Infinity, z: -Infinity }
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i]
    const y = p[i + 1]
    const z = p[i + 2]
    if (x < min.x) min.x = x
    if (y < min.y) min.y = y
    if (z < min.z) min.z = z
    if (x > max.x) max.x = x
    if (y > max.y) max.y = y
    if (z > max.z) max.z = z
  }
  return { min, max }
}

/**
 * Scale to mm and orient so `up` points to +Z (no fitting, no centring). `turn` then gives it a
 * quarter turn about Z (counter-clockwise from above), swapping its width and length.
 */
function orient(raw: Float32Array, unit: ModelUnit, up: UpAxis, turn = false): Float32Array {
  const s = UNIT_MM[unit]
  const m = ORIENT[up]
  const p = new Float32Array(raw.length)
  for (let i = 0; i < raw.length; i += 3) {
    const x = raw[i]
    const y = raw[i + 1]
    const z = raw[i + 2]
    const ox = s * (m[0] * x + m[1] * y + m[2] * z)
    const oy = s * (m[3] * x + m[4] * y + m[5] * z)
    p[i] = turn ? -oy : ox
    p[i + 1] = turn ? ox : oy
    p[i + 2] = s * (m[6] * x + m[7] * y + m[8] * z)
  }
  return p
}

/** Extents in mm after unit scaling and orientation: the model's natural size. */
export function orientedSize(raw: Float32Array, unit: ModelUnit, up: UpAxis, turn = false): Vec3 {
  const b = bboxOf(orient(raw, unit, up, turn))
  return { x: b.max.x - b.min.x, y: b.max.y - b.min.y, z: b.max.z - b.min.z }
}

/**
 * Scale to mm, orient so `up` points to +Z (and give it a quarter turn about Z with `turn`),
 * optionally scale each axis so the extents equal `size` (mm, in the turned frame; an axis with
 * no extent is left alone), then translate so min Z = 0 and XY is centred.
 */
export function placeModel(raw: Float32Array, unit: ModelUnit, up: UpAxis, size: Vec3 | null, turn = false): PlacedModel {
  if (raw.length < 9) throw new Error('The file contains no triangles.')
  const p = orient(raw, unit, up, turn)

  let b = bboxOf(p)
  if (size) {
    const k = (target: number, lo: number, hi: number) => (hi - lo > 1e-9 && target > 0 ? target / (hi - lo) : 1)
    const kx = k(size.x, b.min.x, b.max.x)
    const ky = k(size.y, b.min.y, b.max.y)
    const kz = k(size.z, b.min.z, b.max.z)
    for (let i = 0; i < p.length; i += 3) {
      p[i] *= kx
      p[i + 1] *= ky
      p[i + 2] *= kz
    }
    b = bboxOf(p)
  }

  const cx = (b.min.x + b.max.x) / 2
  const cy = (b.min.y + b.max.y) / 2
  const minZ = b.min.z
  for (let i = 0; i < p.length; i += 3) {
    p[i] -= cx
    p[i + 1] -= cy
    p[i + 2] -= minZ
  }
  b = bboxOf(p)
  return {
    positions: p,
    bbox: b,
    size: { x: b.max.x - b.min.x, y: b.max.y - b.min.y, z: b.max.z - b.min.z },
  }
}
