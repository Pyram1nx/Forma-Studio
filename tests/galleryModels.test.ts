import { afterAll, expect, it, vi } from 'vitest'
import * as T from 'three'
import { createShot } from '../src/landing/galleryStage'
import { HERO_FEATURES } from '../src/landing/features'
import { articulatedCaliper } from '../src/features/systainer/caliper'

// Only texture painting requires a DOM. Use real model vertices and transforms.
const context: object = new Proxy({
  measureText: () => ({ width: 100, actualBoundingBoxAscent: 80 }),
}, { get: (target, key) => Reflect.get(target, key) ?? (() => context) })
vi.stubGlobal('document', {
  createElement: () => ({ getContext: () => context }),
  fonts: { check: () => true },
})
vi.stubGlobal('window', { innerWidth: 1000, innerHeight: 900 })
vi.stubGlobal('Image', class {})
afterAll(() => vi.unstubAllGlobals())

it('moves the rear inside jaw with the housing and keeps the front jaw on the beam', () => {
  const { object, slider } = articulatedCaliper()
  slider.position.x = 24.5
  object.updateMatrixWorld()
  const tips = new T.Box3()
  const outsideTips = new T.Box3()
  const point = new T.Vector3()
  object.traverse(o => {
    if (!(o instanceof T.Mesh)) return
    const position = o.geometry.getAttribute('position')
    for (let i = 0; i < position.count; i++) {
      point.fromBufferAttribute(position, i).applyMatrix4(o.matrixWorld)
      if (point.y < -56) outsideTips.expandByPoint(point)
      if (point.y < 26) continue
      tips.expandByPoint(point)
      if (point.z < 0) expect(point.x).toBeGreaterThan(0)
      if (point.z > 0) expect(point.x).toBeLessThan(0)
    }
  })
  expect(tips.min.x).toBeCloseTo(-9)
  expect(tips.max.x).toBeCloseTo(24.5 - 9.02)
  expect(outsideTips.min.x).toBeCloseTo(0)
  expect(outsideTips.max.x).toBeCloseTo(24.5)
})

for (const { id } of HERO_FEATURES) {
  if (id === 'studio' || id === 'bits') continue // SVG and pre-rendered cutters.
  it(`keeps the ${id} model inside its gallery camera throughout the loop`, () => {
    const { pivot, camera, update } = createShot(id)
    const bounds = new T.Box3()
    for (let n = 0; n < 80; n++) {
      update(n / 8)
      pivot.updateMatrixWorld()
      pivot.traverseVisible(o => {
        if (o instanceof T.Mesh && !('isLine2' in o)) bounds.expandByObject(o, true)
      })
    }
    expect(bounds.isEmpty()).toBe(false)
    expect(bounds.min.x).toBeGreaterThan(camera.left)
    expect(bounds.max.x).toBeLessThan(camera.right)
    expect(bounds.min.y).toBeGreaterThan(camera.bottom)
    expect(bounds.max.y).toBeLessThan(camera.top)
  })
}
