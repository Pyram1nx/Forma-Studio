import { afterAll, expect, it, vi } from 'vitest'
import * as T from 'three'
import { createShot } from '../src/landing/galleryStage'
import { HERO_FEATURES } from '../src/landing/features'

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
