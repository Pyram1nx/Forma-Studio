// node scripts/build-hero-systainer.mjs after rebuilding the reference models.
// The preview is a derivative under CC BY-NC-SA 4.0, see public/models/systainer/LICENSE.md.
import { readFileSync, writeFileSync } from 'node:fs'
import { ShapeUtils, Vector2, Vector3 } from 'three'
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer'
import { decodeSystainer } from '../src/features/systainer/decodeSystainer.ts'

await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready])
async function read(name) {
  const bytes = readFileSync(`public/models/systainer/${name}.bin`)
  return decodeSystainer(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))
}

const parts = [...await read('base2'), ...await read('assembly')]

// The reference lid has one open seam beside the handle. Trace its boundary
// and triangulate in plan view, retaining the original heights and winding.
function closeLid(indices, positions) {
  const edges = new Map()
  for (let i = 0; i < indices.length; i += 3) {
    for (let j = 0; j < 3; j++) {
      const a = indices[i + j], b = indices[i + (j + 1) % 3]
      if (!edges.delete(b + ',' + a)) edges.set(a + ',' + b, [a, b])
    }
  }
  if (!edges.size) return indices
  const next = new Map(edges.values())
  const loop = []
  let id = next.keys().next().value
  while (next.has(id)) {
    loop.push(id)
    const following = next.get(id)
    next.delete(id)
    id = following
  }
  if (next.size || id !== loop[0]) throw new Error('Unexpected lid boundary')
  const points = loop.map(i => new Vector2(positions[3 * i], positions[3 * i + 1]))
  const faces = ShapeUtils.triangulateShape(points, [])
  if (faces.length !== loop.length - 2) throw new Error('Incomplete lid patch')
  if (!ShapeUtils.isClockWise(points)) faces.forEach(face => face.reverse())
  return Uint32Array.from([...indices, ...faces.flat().map(i => loop[i])])
}

function pack(name, triangles) {
  const { positions, index } = parts.find(p => p.name === name)
  // Weld across the reference model's split normals. The preview uses flat shading.
  const weld = MeshoptSimplifier.generatePositionRemap(positions, 3)
  const clean = []
  // Keep the corners of broad CAD faces fixed. Moving just one endpoint of a
  // long diagonal to a nearby bevel makes a flat panel reflect as two facets.
  const locked = new Uint8Array(positions.length / 3)
  const origin = new Vector3(), u = new Vector3(), v = new Vector3()
  for (let i = 0; i < index.length; i += 3) {
    const a = weld[index[i]], b = weld[index[i + 1]], c = weld[index[i + 2]]
    if (a === b || b === c || a === c) continue
    clean.push(a, b, c)
    origin.fromArray(positions, 3 * a)
    u.fromArray(positions, 3 * b).sub(origin)
    v.fromArray(positions, 3 * c).sub(origin)
    if (u.cross(v).length() > 200) locked[a] = locked[b] = locked[c] = 1
  }
  const [reduced, error] = MeshoptSimplifier.simplifyWithAttributes(
    Uint32Array.from(clean), positions, 3, positions, 3, [], locked,
    triangles * 3, 0.8, ['Permissive', 'Prune', 'ErrorAbsolute'])
  const indices = name === 'lid' ? closeLid(reduced, positions) : reduced
  const [remap, count] = MeshoptEncoder.reorderMesh(indices, true, false)
  console.log(name, indices.length / 3, 'triangles, error', error.toFixed(2), 'mm')
  if (count > 65535 || !count || indices.length > 65535) throw new Error(name)
  // 16-bit vertex and index counts, signed coordinates in 64ths of a mm, then indices.
  const data = new Int16Array(2 + count * 3 + indices.length)
  data.set([count, indices.length])
  remap.forEach((id, i) => {
    if (id >= count) return
    for (let j = 0; j < 3; j++) data[2 + 3 * id + j] = Math.round(positions[3 * i + j] * 64)
  })
  data.set(indices, 2 + count * 3)
  return Buffer.from(data.buffer)
}

const output = Buffer.concat([pack('base2', 1500), pack('lid', 1800), pack('handle', 300), pack('latchTurn', 400)])
writeFileSync('src/landing/hero/systainer.bin', output)
console.log(output.length, 'bytes')
