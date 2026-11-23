// The user's own 3D models in the Systainer insert (src/features/systainer/uploaded.ts).
import { describe, expect, it } from 'vitest'
import { signedArea } from '../src/geometry/offset'
import { getItem } from '../src/features/systainer/catalog'
import { defaultLayout, evaluate } from '../src/features/systainer/layout'
import * as THREE from 'three'
import { readUploadedModel, registerModel } from '../src/features/systainer/uploaded'
import { silhouette, silhouetteRaster } from '../src/features/systainer/silhouette'

/** An ASCII STL of an axis-aligned box from the origin. */
function boxStl(w: number, d: number, h: number): string {
  const v = (x: number, y: number, z: number) => `vertex ${x * w} ${y * d} ${z * h}`
  const quads = [
    [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]],
    [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]],
    [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]],
    [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]],
    [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]],
    [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]],
  ]
  const tri = (a: number[], b: number[], c: number[]) => `facet normal 0 0 0\nouter loop\n${[a, b, c].map((p) => v(p[0], p[1], p[2])).join('\n')}\nendloop\nendfacet`
  return `solid box\n${quads.map((q) => tri(q[0], q[1], q[2]) + '\n' + tri(q[0], q[2], q[3])).join('\n')}\nendsolid box\n`
}

let n = 0
const newId = () => `m${++n}`

describe('uploaded 3D models', () => {
  it('reads an STL as mm and pockets it like any item', async () => {
    const { model, positions } = await readUploadedModel(new File([boxStl(100, 40, 20)], 'Spirit level.stl'), newId)
    expect(model.name).toBe('Spirit level')
    expect(model.natural).toBeCloseTo(100)
    registerModel(model, positions)
    const def = getItem(model.id)!
    const ev = evaluate({ ...defaultLayout(), models: [model], items: [{ uid: 'a', item: def.id, x: 0, y: 0, rot: 0, pose: 0, depth: null }] })
    const e = ev.items[0]
    expect(e.problems).toEqual([])
    // Flush by default: sunk its full 20 mm height.
    expect(e.sink).toBeCloseTo(20)
    expect(Math.abs(e.pockets[0].contours.reduce((s, c) => s + signedArea(c.pts), 0))).toBeCloseTo(100 * 40, -1)
  })

  it('scales with its longest side, and turns on its side', async () => {
    const { model, positions } = await readUploadedModel(new File([boxStl(100, 40, 20)], 'b.stl'), newId)
    registerModel(model, positions)
    const item = { uid: 'a', item: model.id, x: 0, y: 0, rot: 0, pose: 1, depth: null, params: { size: 50 } }
    const e = evaluate({ ...defaultLayout(), models: [model], items: [item] }).items[0]
    // Half size, on its side (x 90°): 50 long, 10 across, standing 20 high.
    expect(e.posed.w).toBeCloseTo(50)
    expect(e.posed.d).toBeCloseTo(10)
    expect(e.posed.height).toBeCloseTo(20)
  })

  it('is a see-through cutout: others may sit in it without an overlap warning', async () => {
    const { model, positions } = await readUploadedModel(new File([boxStl(100, 40, 20)], 'Tray.stl'), newId)
    registerModel(model, positions)
    const def = getItem(model.id)!
    expect(def.cutout).toBe(true)
    const shown: string[] = []
    def.build({ size: 100 }).traverse((o) => {
      const m = o as THREE.Mesh
      if (m.isMesh && (m.material as THREE.Material).visible) shown.push((m.material as THREE.MeshStandardMaterial).transparent ? 'see-through' : 'solid')
    })
    expect(shown).toEqual(['see-through'])
    const items = [
      { uid: 'a', item: model.id, x: 0, y: 0, rot: 0, pose: 0, depth: null },
      { uid: 'b', item: 'custom-box', x: 10, y: 0, rot: 0, pose: 0, depth: null, params: { w: 30, d: 20, h: 10 } },
    ]
    const ev = evaluate({ ...defaultLayout(), models: [model], items })
    expect(ev.items.flatMap((e) => e.problems)).toEqual([])
  })

  it('takes a tiny unitless model as metres', async () => {
    const { model } = await readUploadedModel(new File([boxStl(0.1, 0.04, 0.02)], 'metres.stl'), newId)
    expect(model.natural).toBeCloseTo(100)
  })

  it('refuses a file it cannot read', async () => {
    await expect(readUploadedModel(new File(['hello'], 'notes.txt'), newId)).rejects.toThrow()
  })

  it('pockets a dense model quickly and to within a few tenths of a millimetre', () => {
    // A 200 × 100 × 10 mm slab in about 410k triangles: far too many to merge one by one.
    const g = new THREE.BoxGeometry(200, 100, 10, 400, 200, 4).toNonIndexed()
    g.translate(0, 0, 5)
    const p = g.getAttribute('position').array as Float32Array
    registerModel({ id: 'model:slab', name: 'Slab', natural: 200 }, p)
    const t = performance.now()
    const e = evaluate({ ...defaultLayout(), items: [{ uid: 'a', item: 'model:slab', x: 0, y: 0, rot: 0, pose: 0, depth: null }] }).items[0]
    expect(performance.now() - t).toBeLessThan(5000)
    const pts = e.pockets[0].contours.flatMap((c) => c.pts)
    const xs = pts.map((q) => q.x)
    const ys = pts.map((q) => q.y)
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(200, 0)
    expect(Math.abs(Math.max(...ys) - Math.min(...ys) - 100)).toBeLessThan(0.4)
    expect(Math.abs(Math.max(...xs) - Math.min(...xs) - 200)).toBeLessThan(0.4)
  })

  it('draws the same outline on a bitmap as by merging, holes wound the other way', () => {
    // A washer: Ø60 with a Ø30 hole, 5 thick.
    const g = new THREE.ExtrudeGeometry(
      Object.assign(new THREE.Shape().absarc(0, 0, 30, 0, Math.PI * 2, false), { holes: [new THREE.Path().absarc(0, 0, 15, 0, Math.PI * 2, true)] }),
      { depth: 5, bevelEnabled: false, curveSegments: 64 },
    ).toNonIndexed()
    const p = g.getAttribute('position').array as Float32Array
    const merged = silhouette(p, Infinity)
    const drawn = silhouetteRaster(p, Infinity, 0.2)
    const net = (cs: { pts: { x: number; y: number }[] }[]) => Math.abs(cs.reduce((s, c) => s + signedArea(c.pts), 0))
    expect(drawn).toHaveLength(2)
    // The net area only comes out right if the hole winds against the outer loop.
    expect(net(drawn)).toBeCloseTo(net(merged), -1)
    expect(Math.abs(net(drawn) - net(merged)) / net(merged)).toBeLessThan(0.01)
  })
})
