import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import type { Contour } from '../src/model/types'
import { DEFAULT_CUT } from '../src/model/types'
import { computeCutGeometry } from '../src/editor/canvas/canvasMath'
import { autoThickness, MARK_DEPTH, sheetGeometry } from '../src/editor/review/sheet'
import { newDoc } from '../src/state/store'
import { parseDoc, serialize } from '../src/io/projectFile'
import { WOODS } from '../src/features/carve3d/wood'

const box = (x: number, y: number, w: number, h: number): Contour[] => [{ closed: true, pts: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }] }]

/** Signed volume and any badly wound faces of the mesh. */
function volume(geo: THREE.BufferGeometry) {
  const p = geo.getAttribute('position')
  const n = geo.getAttribute('normal')
  const [a, b, c, m] = [0, 1, 2, 3].map(() => new THREE.Vector3())
  let v = 0
  let flipped = 0
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i)
    b.fromBufferAttribute(p, i + 1)
    c.fromBufferAttribute(p, i + 2)
    v += a.dot(m.crossVectors(b, c)) / 6
    if (b.sub(a).cross(c.sub(a)).dot(m.fromBufferAttribute(n, i)) < -1e-6) flipped++
  }
  return { v, flipped }
}

/** Height of the wood under a ray straight down at (x, y). */
function heightAt(geo: THREE.BufferGeometry, x: number, y: number) {
  const hit = new THREE.Raycaster(new THREE.Vector3(x, y, 500), new THREE.Vector3(0, 0, -1)).intersectObject(new THREE.Mesh(geo))[0]
  return hit ? hit.point.z : null
}

describe('review sheet', () => {
  it('takes each cut out to its own depth, the right way up', () => {
    const cuts = [
      { swept: box(0, 0, 20, 20), depth: 5 },
      { swept: box(80, 0, 20, 20), depth: 18 },
      { swept: box(0, 80, 20, 20), depth: null },
    ]
    const { mesh, size } = sheetGeometry(cuts, 18)
    expect(size.toArray()).toEqual([130, 130, 18])
    // Centred on (50, 50); design y runs down, the board's y up.
    expect(heightAt(mesh, -41, 39)).toBeCloseTo(13)
    expect(heightAt(mesh, 41, 39)).toBeNull()
    expect(heightAt(mesh, -41, -39)).toBeCloseTo(18 - MARK_DEPTH)
    expect(heightAt(mesh, 3, 2)).toBeCloseTo(18)
    const { v, flipped } = volume(mesh)
    expect(flipped).toBe(0)
    expect(v).toBeCloseTo(130 * 130 * 18 - 400 * (5 + 18 + MARK_DEPTH), 0)
  })

  it('cuts overlapping shapes to the deeper of the two', () => {
    const { mesh } = sheetGeometry([{ swept: box(0, 0, 60, 60), depth: 4 }, { swept: box(30, 0, 60, 60), depth: 9 }], 18)
    expect(volume(mesh).v).toBeCloseTo(120 * 90 * 18 - 30 * 60 * 4 - 60 * 60 * 9, 0)
  })

  it('leaves the part standing inside an outside cut', () => {
    const { swept } = computeCutGeometry(box(0, 0, 50, 50), { ...DEFAULT_CUT, type: 'outside', depth: 18, bitDia: 6 })
    const { mesh } = sheetGeometry([{ swept, depth: 18 }], 18)
    expect(heightAt(mesh, 1, 2)).toBeCloseTo(18)
    expect(heightAt(mesh, 28, 2)).toBeNull()
  })

  it('shows a plain board with nothing to cut, and grows for a deep cut', () => {
    expect(volume(sheetGeometry([], 18).mesh).v).toBeCloseTo(200 * 150 * 18)
    expect(autoThickness([], 'in')).toBe(19.05)
    expect(autoThickness([{ swept: [], depth: 30 }, { swept: [], depth: null }], 'mm')).toBe(30)
  })

  it('saves the sheet and its wood with the design', () => {
    const doc = newDoc()
    doc.settings.sheet = 12
    doc.settings.wood = { ...WOODS[1], angle: 30 }
    expect(parseDoc(serialize(doc)).settings).toMatchObject({ sheet: 12, wood: { species: 'Black walnut', angle: 30 } })
  })
})
