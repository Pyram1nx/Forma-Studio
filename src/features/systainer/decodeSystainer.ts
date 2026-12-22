import { MeshoptDecoder } from 'meshoptimizer/decoder'

export interface Part {
  name: string
  positions: Float32Array
  normals: Float32Array
  index: Uint16Array | Uint32Array
}

// scripts/pack-systainer.mjs stores lossless position, normal and index streams.
export async function decodeSystainer(buf: ArrayBuffer): Promise<Part[]> {
  await MeshoptDecoder.ready
  const dv = new DataView(buf)
  const text = new TextDecoder()
  let offset = 0
  function bytes(length: number) {
    const view = new Uint8Array(buf, offset, length)
    offset += length
    return view
  }
  function u32() {
    const value = dv.getUint32(offset, true)
    offset += 4
    return value
  }
  if (text.decode(bytes(4)) !== 'SYM2') throw new Error('Systainer model: bad file')
  const parts: Part[] = []
  while (offset < buf.byteLength) {
    const name = text.decode(bytes(dv.getUint8(offset++)))
    const vc = u32(), ic = u32()
    const posBytes = u32(), normalBytes = u32(), indexBytes = u32()
    const positions = new Float32Array(vc * 3)
    const normals = new Float32Array(vc * 3)
    const index = vc < 65536 ? new Uint16Array(ic) : new Uint32Array(ic)
    MeshoptDecoder.decodeVertexBuffer(new Uint8Array(positions.buffer), vc, 12, bytes(posBytes))
    MeshoptDecoder.decodeVertexBuffer(new Uint8Array(normals.buffer), vc, 12, bytes(normalBytes))
    MeshoptDecoder.decodeIndexBuffer(new Uint8Array(index.buffer), ic, index.BYTES_PER_ELEMENT, bytes(indexBytes))
    parts.push({ name, positions, normals, index })
  }
  return parts
}
