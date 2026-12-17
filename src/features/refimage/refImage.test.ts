import { describe, expect, it } from 'vitest'
import { bake, worldContours } from '../../geometry/transform'
import { exportSVG } from '../../io/svgExport'
import { parseDoc, serialize } from '../../io/projectFile'
import type { Shape, StudioDoc } from '../../model/types'
import { imageFrame, imageMatrix, isAxisRect, isFullQuad, makeRefImageShape, storedQuad } from './refImage'

const data = {
  name: 'Sheet',
  src: 'data:image/png;base64,AAAA',
  orig: 'data:image/jpeg;base64,BBBB',
  quad: [
    { x: 0.1, y: 0.2 },
    { x: 0.9, y: 0.15 },
    { x: 0.95, y: 0.9 },
    { x: 0.05, y: 0.85 },
  ],
  sizeMode: 'a4',
  landscape: false,
  opacity: 0.5,
  wMm: 210,
  hMm: 297,
}

const doc = (shapes: Shape[]): StudioDoc => ({
  app: 'FormaStudio',
  version: 1,
  id: 'd',
  name: 'Test',
  units: 'mm',
  shapes,
  groups: [],
  settings: { smartAlignment: true, showPosition: true, originAnchor: false, cutPathDisplay: false },
  createdAt: '',
  updatedAt: '',
})

describe('reference image shapes', () => {
  it('maps the unit square onto the corners at real size', () => {
    const s = makeRefImageShape(data, { x: 100, y: 50 })
    expect(s.kind).toBe('image')
    expect(imageMatrix(worldContours(s))).toBe('matrix(210 0 0 297 -5 -98.5)')
    const f = imageFrame(worldContours(s))!
    expect(f.center).toEqual({ x: 100, y: 50 })
    expect(f.w).toBeCloseTo(210)
    expect(f.h).toBeCloseTo(297)
  })

  it('keeps the picture on its corners through a rotation that is baked in', () => {
    const s = makeRefImageShape(data, { x: 0, y: 0 }, 30)
    const before = imageFrame(worldContours(s))!
    const after = imageFrame(worldContours(bake(s)))!
    expect(bake(s).kind).toBe('image')
    expect(after.rotation).toBeCloseTo(30)
    expect(after.w).toBeCloseTo(before.w)
    expect(after.center.x).toBeCloseTo(before.center.x)
  })

  it('stores and reads back its crop', () => {
    const s = makeRefImageShape(data, { x: 0, y: 0 })
    expect(storedQuad(s)).toEqual(data.quad)
    expect(storedQuad({ ...s, params: { ...s.params, quad: 'nonsense' } })).toBeNull()
  })

  it('survives a save and reopen', () => {
    const s = makeRefImageShape(data, { x: 10, y: 20 })
    const back = parseDoc(serialize(doc([s]))).shapes[0]
    expect(back.kind).toBe('image')
    expect(back.params?.src).toBe(data.src)
    expect(back.params?.orig).toBe(data.orig)
    expect(imageMatrix(worldContours(back))).toBe(imageMatrix(worldContours(s)))
  })

  it('is never written to the cut file', () => {
    const s = makeRefImageShape(data, { x: 0, y: 0 })
    const svg = exportSVG(doc([s]), undefined, { includeReference: true })
    expect(svg).not.toContain('data:image')
    expect(svg).not.toContain('<path')
  })
})

describe('crop helpers', () => {
  it('tells a whole-image crop and an upright crop apart from a perspective crop', () => {
    const full = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 50 },
      { x: 0, y: 50 },
    ]
    expect(isFullQuad(full, 100, 50)).toBe(true)
    expect(isAxisRect(full)).toBe(true)
    const tilted = full.map((p, i) => (i === 1 ? { x: 90, y: 5 } : p))
    expect(isFullQuad(tilted, 100, 50)).toBe(false)
    expect(isAxisRect(tilted)).toBe(false)
  })
})
