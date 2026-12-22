import { expect, it } from 'vitest'
import * as THREE from 'three'
import { systainerCase } from '../src/landing/hero/systainerCase'

it('builds the inline SYS 2 preview with an articulated lid and a small triangle budget', () => {
  const { body, hinge } = systainerCase()
  let triangles = 0
  body.traverse(obj => {
    if (!(obj instanceof THREE.Mesh)) return
    const { index, attributes } = obj.geometry
    expect(Math.max(...index.array)).toBeLessThan(attributes.position.count)
    if (obj.name === 'lidFoam') return
    triangles += index.count / 3
    const edges = new Set<number>()
    for (let i = 0; i < index.count; i += 3) {
      for (let j = 0; j < 3; j++) {
        const a = index.getX(i + j), b = index.getX(i + (j + 1) % 3)
        if (!edges.delete(b * 65536 + a)) edges.add(a * 65536 + b)
      }
    }
    expect(edges.size).toBe(0)
  })
  expect(triangles).toBeLessThan(10000)
  const foam = hinge.getObjectByName('lidFoam')!
  const open = foam.getWorldPosition(new THREE.Vector3())
  const size = () => new THREE.Box3().setFromObject(body).getSize(new THREE.Vector3())
  expect(size().x).toBeCloseTo(3.6, 1)
  expect(size().y).toBeGreaterThan(3.5)
  const base = new THREE.Box3().setFromObject(body.children[0])
  expect(base.max.y).toBeCloseTo(3.6 * 133 / 396, 3)
  const pivot = hinge.getWorldPosition(new THREE.Vector3())
  hinge.rotation.x = 0
  expect(foam.getWorldPosition(new THREE.Vector3()).y).toBeLessThan(open.y)
  expect(hinge.getWorldPosition(new THREE.Vector3())).toEqual(pivot)
  expect(size().y).toBeLessThan(2)
})
