import { describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { drawnLength } from '../src/features/bitlibrary/bitProfile'
import { bitGrind, bitLighting } from '../src/features/bitlibrary/renderBit'
import { BITS, radiusAtHeight, type Bit } from '../src/features/carve3d/bits'
import { buildBitMesh } from '../src/features/carve3d/bitMesh'
import { CarveAnimation } from '../src/features/carve3d/carveAnimation'
import { createHeightfield } from '../src/features/carve3d/heightfield'

const spiral = BITS.find(b => b.id === 'SE1-2500-1000C')!

describe('3D gallery cutter', () => {
  it('keeps the lips on the stamped profile and the tip at the origin for every carvable bit', () => {
    for (const bit of BITS.filter(b => b.carvable)) {
      const { geometry, material } = buildBitMesh(bit)
      const positions = geometry.getAttribute('position')
      const radii = new Map<number, number>()
      for (let i = 0; i < positions.count; i++) {
        const h = positions.getZ(i)
        const r = Math.hypot(positions.getX(i), positions.getY(i))
        radii.set(h, Math.max(radii.get(h) ?? 0, r))
      }
      const top = Math.max(...radii.keys())
      expect(Math.min(...radii.keys()), bit.id).toBe(0)
      expect(top, bit.id).toBeCloseTo(drawnLength(bit), 4)
      expect(radii.get(top), bit.id).toBeCloseTo(bit.shankDiameter / 2, 4)
      expect(radii.get(0), bit.id).toBeCloseTo(radiusAtHeight(bit, 0), 4)
      expect(radii.get(Math.fround(bit.fluteLength)), bit.id).toBeCloseTo(radiusAtHeight(bit, bit.fluteLength), 4)
      // Check the whole curve of the nose, including the exact tangent to a taper.
      if (bit.type === 'ball' || bit.type === 'taperedball') {
        for (const [h, r] of radii) {
          if (h <= bit.fluteLength) {
            // Recessed coving faces have their own heights between the cutting edges.
            const envelope = radiusAtHeight(bit, h)
            if (bit.subtype === 'coving') expect(r).toBeLessThanOrEqual(envelope + 1e-5)
            else expect(r, bit.id).toBeCloseTo(envelope, 4)
          }
        }
      }
      expect(geometry.index!.array).toBeInstanceOf(Uint16Array)
      expect(geometry.index!.count / 3).toBeLessThan(7000)
      expect(geometry.groups).toHaveLength(0)
      geometry.dispose()
      material.dispose()
    }
  })

  it('cuts real grooves and mirrors the helix for the same custom down-cut bit', () => {
    const section = (helix: 'up' | 'down' | 'straight') => {
      const bit: Bit = { ...spiral, flutes: 3, look: { helix, helixAngle: 24 } }
      const { geometry, material } = buildBitMesh(bit)
      const p = geometry.getAttribute('position')
      const edges: number[] = []
      let inner = Infinity
      for (let i = 0; i < p.count; i++) {
        if (p.getZ(i) !== Math.fround(bit.fluteLength)) continue
        const r = Math.hypot(p.getX(i), p.getY(i))
        if (Math.abs(r - bit.diameter / 2) < 1e-5 && geometry.getAttribute('surface').getX(i) === 0)
          edges.push(Math.atan2(p.getY(i), p.getX(i)))
        inner = Math.min(inner, r)
      }
      expect(inner).toBeCloseTo(bit.diameter / 3, 5)
      expect(edges).toHaveLength(3)
      geometry.dispose()
      material.dispose()
      return edges[0] + Math.PI / 2
    }
    const up = section('up')
    const down = section('down')
    expect(Math.sin(up)).toBeCloseTo(-Math.sin(down), 5)
    expect(Math.cos(up)).toBeCloseTo(Math.cos(down), 5)
    expect(Math.sin(up)).not.toBeCloseTo(Math.sin(section('straight')), 2)
  })

  it('keeps the neck cylindrical until its specified shoulder and preserves a square ledge', () => {
    const bit: Bit = { ...spiral, usableLength: 35, shankDiameter: 8, look: { shoulder: 'straight' } }
    const { geometry, material } = buildBitMesh(bit)
    const p = geometry.getAttribute('position')
    const radii = new Set<number>()
    for (let i = 0; i < p.count; i++) {
      if (p.getZ(i) === 35) radii.add(+Math.hypot(p.getX(i), p.getY(i)).toFixed(4))
    }
    expect(radii).toEqual(new Set([3.175, 4]))
    geometry.dispose()
    material.dispose()
  })

  it('keeps the photographed highlight, dark band and gold finish in a small light map', () => {
    const map = (bit: Bit) => bitLighting(bitGrind(bit))
    const steel = map(spiral)
    const gold = map({ ...spiral, look: { finish: 'gold' } })
    const at = (nx: number) => 4 * (steel.rows * steel.width + Math.floor(steel.width * (0.5 + Math.asin(nx) / (Math.PI * 2))))
    expect(steel.data.byteLength).toBeLessThan(64 * 1024)
    expect(steel.data[at(0.12) + 1]).toBeGreaterThan(200)
    expect(steel.data[at(0.56) + 1]).toBeLessThan(70)
    expect(gold.data[at(-0.7)] - gold.data[at(-0.7) + 2]).toBeGreaterThan(80)
  })

  it('moves one mesh with the tip through play and seek, and releases its texture once', () => {
    const parent = new THREE.Group()
    const hf = createHeightfield({ minX: -10, maxX: 10, minY: -10, maxY: 10 }, 10, 0)
    const route = [{ x: 2, y: 1, z: 12, rapid: true }, { x: 2, y: 1, z: 2, rapid: false }]
    const anim = new CarveAnimation({ parent, hf, bit: spiral, route, solidMaterials: [] })
    const tool = parent.children.find(o => o instanceof THREE.Mesh && o.material instanceof THREE.ShaderMaterial) as ReturnType<typeof buildBitMesh>
    const geometry = tool.geometry
    const texture = tool.material.uniforms.studio.value
    const release = vi.fn()
    texture.addEventListener('dispose', release)
    expect(tool.position.toArray()).toEqual([2, 1, 12])
    anim.play()
    anim.update(0.01)
    const spin = tool.rotation.z
    expect(spin).toBeLessThan(0)
    anim.pause()
    anim.seek(0.8)
    anim.update(0.05)
    expect(tool.rotation.z).toBeLessThan(spin)
    expect(tool.position.toArray()).toEqual([2, 1, 4])
    expect(Math.min(...hf.h)).toBeCloseTo(tool.position.z)
    anim.seek(0.5)
    expect(tool.position.z).toBe(7)
    expect(Math.min(...hf.h)).toBeCloseTo(7)
    expect(tool.geometry).toBe(geometry)
    expect(tool.material.uniforms.studio.value).toBe(texture)
    anim.dispose()
    anim.dispose()
    expect(release).toHaveBeenCalledTimes(1)
  })
})
