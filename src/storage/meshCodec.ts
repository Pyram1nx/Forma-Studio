// A 3D model packed small enough to keep in the account: shared vertices on a 16-bit grid over
// the model's own size (under 0.01 mm on a 300 mm part), deflated, as base64. Models that do not
// fit the limit are not kept there at all; the person adds the file again on another device.

/** Largest packed model kept in the account, characters of base64 (about 25-40k triangles). */
export const MAX_PACKED_MODEL = 300_000
/** Not worth trying above this: even a well-packed triangle takes a few bytes. */
const MAX_TRIS = 90_000

const pipe = async (bytes: Uint8Array, t: CompressionStream | DecompressionStream) =>
  new Uint8Array(await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(t)).arrayBuffer())

function toBase64(b: Uint8Array): string {
  let s = ''
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000))
  return btoa(s)
}

const fromBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

/** Triangles (9 floats each) packed, or null when they come out larger than `max`. */
export async function packMesh(p: Float32Array, max = MAX_PACKED_MODEL): Promise<string | null> {
  if (typeof CompressionStream === 'undefined' || !p.length || p.length % 9 || p.length / 9 > MAX_TRIS) return null
  const min = [Infinity, Infinity, Infinity]
  const top = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < p.length; i++) {
    const a = i % 3
    if (!Number.isFinite(p[i])) return null
    if (p[i] < min[a]) min[a] = p[i]
    if (p[i] > top[a]) top[a] = p[i]
  }
  const step = min.map((m, a) => (top[a] - m) / 65535)

  const ids = new Map<number, number>()
  const verts: number[] = []
  const faces: number[] = []
  for (let i = 0; i < p.length; i += 9) {
    const t = [0, 3, 6].map((o) => {
      const q = [0, 1, 2].map((a) => (step[a] ? Math.round((p[i + o + a] - min[a]) / step[a]) : 0))
      const key = (q[0] * 65536 + q[1]) * 65536 + q[2] // under 2^48, exact in a double
      let id = ids.get(key)
      if (id === undefined) {
        id = ids.size
        ids.set(key, id)
        verts.push(...q)
      }
      return id
    })
    // Smaller than the grid: the edge it closed up on is shared, so no hole is left.
    if (t[0] !== t[1] && t[1] !== t[2] && t[0] !== t[2]) faces.push(...t)
  }
  const nv = verts.length / 3
  // Differences from the one before, one axis at a time: small, repetitive numbers deflate well.
  const deltas = new Int32Array(nv * 3 + faces.length)
  let k = 0
  for (let a = 0; a < 3; a++) for (let v = 0; v < nv; v++) deltas[k++] = verts[v * 3 + a] - (v ? verts[v * 3 + a - 3] : 0)
  for (let i = 0; i < faces.length; i++) deltas[k++] = faces[i] - (i ? faces[i - 1] : 0)

  const out = new Uint8Array(32 + deltas.length * 5)
  const head = new DataView(out.buffer)
  head.setUint32(0, nv, true)
  head.setUint32(4, faces.length, true)
  for (let a = 0; a < 3; a++) {
    head.setFloat32(8 + a * 4, min[a], true)
    head.setFloat32(20 + a * 4, step[a], true)
  }
  let n = 32
  for (const d of deltas) {
    let z = ((d << 1) ^ (d >> 31)) >>> 0
    while (z > 127) {
      out[n++] = (z & 127) | 128
      z >>>= 7
    }
    out[n++] = z
  }
  const packed = await pipe(out.subarray(0, n), new CompressionStream('deflate-raw'))
  return Math.ceil(packed.length / 3) * 4 > max ? null : toBase64(packed)
}

/** The triangles of a packed model. Throws when it is not one. */
export async function unpackMesh(s: string): Promise<Float32Array> {
  const b = await pipe(fromBase64(s), new DecompressionStream('deflate-raw'))
  const head = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const nv = head.getUint32(0, true)
  const nf = head.getUint32(4, true)
  if (nf % 3 || nv * 3 + nf > b.length) throw new Error('Damaged model')
  let n = 32
  const read = () => {
    let z = 0
    let shift = 0
    for (;;) {
      const c = b[n++]
      if (c === undefined) throw new Error('Damaged model')
      z |= (c & 127) << shift
      if (c < 128) break
      shift += 7
    }
    return (z >>> 1) ^ -(z & 1)
  }
  const verts = new Float32Array(nv * 3)
  for (let a = 0; a < 3; a++) {
    const min = head.getFloat32(8 + a * 4, true)
    const step = head.getFloat32(20 + a * 4, true)
    for (let v = 0, q = 0; v < nv; v++) verts[v * 3 + a] = min + (q += read()) * step
  }
  const out = new Float32Array(nf * 3)
  for (let i = 0, id = 0; i < nf; i++) {
    id += read()
    if (id < 0 || id >= nv) throw new Error('Damaged model')
    out.set(verts.subarray(id * 3, id * 3 + 3), i * 3)
  }
  return out
}
