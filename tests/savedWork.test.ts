// What is kept of a 3D carve, and the packed models, bit-kit merges and tape options it all rests on.
import { describe, expect, it } from 'vitest'
import { extentsOf, meshSignature, modelsUsed, packMoments, readCarve, sameModel, unpackMoments, type CarveModelInfo } from '../src/features/carve3d/carveSave'
import { BITS, type Bit } from '../src/features/carve3d/bits'
import { mergeBits } from '../src/storage/mergeBits'
import { MAX_PACKED_MODEL, packMesh, unpackMesh } from '../src/storage/meshCodec'
import { cleanTapeOptions, sameTape } from '../src/features/tape/tapeStore'
import { DEFAULT_TAPE_OPTIONS } from '../src/features/tape/tapeGeometry'

/** A bumpy closed-ish grid surface with n × n × 2 triangles. */
function surface(n: number): Float32Array {
  const at = (i: number, j: number) => [i * (120 / n), j * (80 / n), 10 * Math.sin((Math.PI * i) / n) * Math.sin((Math.PI * j) / n)]
  const out: number[] = []
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) out.push(...at(i, j), ...at(i + 1, j), ...at(i + 1, j + 1), ...at(i, j), ...at(i + 1, j + 1), ...at(i, j + 1))
  return new Float32Array(out)
}

describe('packed models', () => {
  it('come back the same shape to a few microns, much smaller', async () => {
    const p = surface(60)
    const packed = (await packMesh(p))!
    expect(packed.length).toBeLessThan(p.byteLength / 5)
    const back = await unpackMesh(packed)
    expect(back.length).toBe(p.length)
    let worst = 0
    for (let i = 0; i < p.length; i++) worst = Math.max(worst, Math.abs(p[i] - back[i]))
    expect(worst).toBeLessThan(0.002)
  })

  it('are refused when too large for the account, or damaged', async () => {
    expect(await packMesh(surface(230))).toBeNull()
    expect(await packMesh(surface(40), 500)).toBeNull()
    expect((await packMesh(surface(80)))!.length).toBeLessThanOrEqual(MAX_PACKED_MODEL)
    await expect(unpackMesh('bm90IGEgbWVzaA==')).rejects.toThrow()
  })
})

describe('saved carves', () => {
  const info = (p: Float32Array): CarveModelInfo => ({ name: 'a.stl', sig: meshSignature(p), extents: extentsOf(p), shellVoxel: null, inAccount: false })

  it('know their model when its file is added again', () => {
    const p = surface(10)
    expect(sameModel(info(p), info(p.slice()))).toBe(true)
    expect(meshSignature(p)).toMatch(/^[\w-]{1,70}$/)
    // Exported again with other triangles, but the same size: fine. A different size is not.
    expect(sameModel(info(p), info(surface(12)))).toBe(true)
    expect(sameModel(info(p), info(p.map((v) => v * 1.2)))).toBe(false)
  })

  it('keep a custom bit even after it leaves the gallery', () => {
    const own = { ...BITS[0], id: 'custom-mine', name: 'Mine' } as Bit
    const saved = JSON.parse(JSON.stringify(packMoments([{ bit: BITS[1], stepDown: 2 }, { bit: own }])))
    expect(saved[0]).toEqual({ bitId: BITS[1].id, stepDown: 2 })
    expect(unpackMoments(saved, []).map((m) => m.bit.id)).toEqual([BITS[1].id, 'custom-mine'])
    // The gallery's version wins while it is there.
    expect(unpackMoments(saved, [{ ...own, name: 'Renamed' }])[1].bit.name).toBe('Renamed')
  })

  it('are read back only when they are carves', () => {
    expect(readCarve(null)).toBeNull()
    expect(readCarve('{"v":1}')).toBeNull()
    expect(readCarve('nope')).toBeNull()
    const settings = { moments: [], sides: [], block: { x: 1, y: 1, z: 1 }, bridges: { count: 1, width: 1, height: 1 } }
    const raw = JSON.stringify({ v: 1, model: info(surface(3)), settings, thumb: null, thumbKey: null })
    expect(readCarve(raw)?.model?.name).toBe('a.stl')
    expect(modelsUsed([{ data: raw }, { data: null }])).toEqual(['carve:' + info(surface(3)).sig])
  })
})

describe('merging bit kits', () => {
  const bit = (id: string, name = id) => ({ id, name })
  const kit = (custom: object[], owned: object = {}) => JSON.stringify({ owned, custom })
  const ids = (s: string) => (JSON.parse(s).custom as { id: string }[]).map((b) => b.id)

  it('keeps both when two devices give different bits one id', () => {
    const out = mergeBits(kit([]), kit([bit('custom-x', 'mine')], { 'custom-x': 1 }), kit([bit('custom-x', 'theirs')], { 'custom-x': 2 }))
    expect(JSON.parse(out)).toEqual({ owned: { 'custom-x': 1, 'custom-x-2': 2 }, custom: [bit('custom-x', 'mine'), { id: 'custom-x-2', name: 'theirs' }] })
  })

  it('takes the other device’s edit of a bit untouched here, and nothing as deleted without a base', () => {
    const base = kit([bit('custom-a', 'old')])
    expect(JSON.parse(mergeBits(base, base, kit([bit('custom-a', 'new')]))).custom[0].name).toBe('new')
    expect(ids(mergeBits(null, kit([bit('custom-a')]), kit([bit('custom-b')])))).toEqual(['custom-b', 'custom-a'])
    expect(ids(mergeBits(base, base, kit([])))).toEqual([])
  })
})

describe('tape options', () => {
  it('fall back to the defaults, field by field', () => {
    expect(cleanTapeOptions(null)).toEqual(DEFAULT_TAPE_OPTIONS)
    expect(cleanTapeOptions({ page: 'a4', margin: 'x', mode: 'nope', start: 460, footer: false })).toEqual({ ...DEFAULT_TAPE_OPTIONS, page: 'a4', start: 8, footer: false })
  })

  it('are the same tape whichever sheet of it is up', () => {
    expect(sameTape(DEFAULT_TAPE_OPTIONS, { ...DEFAULT_TAPE_OPTIONS, start: 24 })).toBe(true)
    expect(sameTape(DEFAULT_TAPE_OPTIONS, { ...DEFAULT_TAPE_OPTIONS, rowGap: 3 })).toBe(false)
  })
})
