import fs from 'node:fs'
import path from 'node:path'
import * as THREE from 'three'
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { MeshoptEncoder } from 'meshoptimizer/encoder'

// Reproduce the original viewer rounding before deriving normals. Even tiny changes
// in the STL coordinates can change which faces meet the 35 degree threshold.
function geometry({ q, scale, idx }) {
  const geo = new THREE.BufferGeometry()
  const positions = Float32Array.from(q, (v) => v * Math.fround(scale))
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geo.setIndex(new THREE.BufferAttribute(idx, 1))
  return geo
}

function pins(right) {
  const left = right.clone().scale(-1, 1, 1)
  const idx = left.index.array
  for (let i = 0; i < idx.length; i += 3) {
    const b = idx[i + 1]
    idx[i + 1] = idx[i + 2]
    idx[i + 2] = b
  }
  return mergeGeometries([right, left])
}

// Share only identical position/normal pairs. A position on a hard edge
// deliberately retains separate vertices on the two sides.
function pack(name, geo) {
  const shaded = toCreasedNormals(geo, 35 * Math.PI / 180)
  const { position, normal } = shaded.attributes
  const indices = new Uint32Array(position.count)
  const ids = new Map()
  for (let i = 0; i < position.count; i++) {
    const key = [position.getX(i), position.getY(i), position.getZ(i),
      normal.getX(i), normal.getY(i), normal.getZ(i)].join(',')
    if (!ids.has(key)) ids.set(key, ids.size)
    indices[i] = ids.get(key)
  }
  const original = indices.slice()
  const [remap] = MeshoptEncoder.reorderMesh(indices, true, false)
  const streams = [position, normal].map((attr) => {
    const data = new Float32Array(ids.size * 3)
    for (let i = 0; i < original.length; i++) {
      const offset = remap[original[i]] * 3
      data[offset] = attr.getX(i)
      data[offset + 1] = attr.getY(i)
      data[offset + 2] = attr.getZ(i)
    }
    return MeshoptEncoder.encodeVertexBuffer(new Uint8Array(data.buffer), ids.size, 12)
  })
  streams.push(MeshoptEncoder.encodeIndexBuffer(new Uint8Array(indices.buffer), indices.length, 4))
  console.log(name, position.count, '->', ids.size, 'vertices')
  // SYM2 records: name length + ASCII name, five little-endian uint32s, three streams.
  const header = Buffer.alloc(20)
  ;[ids.size, indices.length, ...streams.map((s) => s.length)].forEach((v, i) => header.writeUInt32LE(v, i * 4))
  return Buffer.concat([Buffer.from([name.length]), Buffer.from(name), header, ...streams])
}

export async function writeModels(parts, dir) {
  await MeshoptEncoder.ready
  fs.mkdirSync(dir, { recursive: true })
  const meshes = Object.fromEntries(parts.map((p) => [p.name, geometry(p)]))
  const write = (name, ...records) => fs.writeFileSync(path.join(dir, name + '.bin'), Buffer.concat([Buffer.from('SYM2'), ...records]))
  for (const [name, mesh] of Object.entries(meshes)) {
    if (name.startsWith('base')) write(name, pack(name, mesh))
  }
  write('assembly', pack('lid', meshes.lid), pack('handle', meshes.handle),
    pack('hingePin', pins(meshes.hingePin)), pack('latchTurn', mergeGeometries([meshes.latch, meshes.latchCover])))
}
