import { readFileSync } from 'node:fs'
import { expect, it, vi } from 'vitest'
import { loadSystainerParts, SYS_SIZES, systainerGeometry } from '../src/features/systainer/systainerModel'
import { LID_FOAM, lidFoamGeometry } from '../src/features/systainer/lidFoam'

it('loads only the requested base and shares the assembly without accumulating pivot offsets', async () => {
  const request = vi.fn(async (url: string) => new Response(readFileSync('public' + url)))
  vi.stubGlobal('fetch', request)
  try {
    const baseCounts = [149052, 153708, 154794, 155826, 156846]
    for (const { size, stretch } of SYS_SIZES) {
      const meshes = systainerGeometry(await loadSystainerParts(size), size)
      expect(request).toHaveBeenCalledTimes(size + 1)
      expect(meshes.map((m) => m.name)).toEqual([`base${size}`, 'lid', 'handle', 'hingePin', 'latchTurn'])
      const counts = [baseCounts[size - 1], 147063, 49902, 10560, 141372]
      meshes.forEach(({ geometry }, i) => {
        expect(geometry.index!.count).toBe(counts[i])
        expect(geometry.attributes.position.count).toBeLessThan(counts[i] / 2)
        expect(geometry.attributes.normal.count).toBe(geometry.attributes.position.count)
        geometry.computeBoundingBox()
        expect(Number.isFinite(geometry.boundingBox!.max.z)).toBe(true)
      })
      const pins = meshes[3].geometry.boundingBox!
      expect((pins.min.z + pins.max.z) / 2 - stretch).toBeCloseTo(61.5, 1)
    }
    await loadSystainerParts(5)
    expect(request).toHaveBeenCalledTimes(6)
  } finally {
    vi.unstubAllGlobals()
  }
})

it('keeps the simplified foam back watertight and facing up', () => {
  const g = lidFoamGeometry(LID_FOAM.w, LID_FOAM.d)
  const p = g.attributes.position
  const ids = Array.from({ length: p.count }, (_, i) => [p.getX(i), p.getY(i), p.getZ(i)].join(','))
  const edges = new Set<string>()
  let back = 0
  for (let i = 0; i < g.index!.count; i += 3) {
    const tri = [0, 1, 2].map((j) => g.index!.getX(i + j))
    if (tri.every((v) => p.getZ(v) === 0)) {
      expect(g.attributes.normal.getZ(tri[0])).toBeCloseTo(1)
      back++
    }
    tri.forEach((v, j) => {
      const a = ids[v], b = ids[tri[(j + 1) % 3]]
      if (!edges.delete(a + '/' + b)) edges.add(b + '/' + a)
    })
  }
  expect(edges.size).toBe(0)
  expect(back).toBe(512)
})
