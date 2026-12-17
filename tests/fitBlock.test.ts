import { describe, expect, it } from 'vitest'
import { fitOptions, fitScale } from '../src/features/carve3d/fitBlock'
import { placeModel, orientedSize } from '../src/features/carve3d/loadModel'

/** An axis-aligned box as a triangle soup (12 triangles), file units, min corner at the origin. */
function box(x: number, y: number, z: number): Float32Array {
  const v = [
    [0, 0, 0], [x, 0, 0], [x, y, 0], [0, y, 0],
    [0, 0, z], [x, 0, z], [x, y, z], [0, y, z],
  ]
  const f = [
    [0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4],
    [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7],
  ]
  return new Float32Array(f.flatMap((t) => t.flatMap((i) => v[i])))
}

describe('fitScale', () => {
  it('keeps the margin free on the four sides and uses the full thickness', () => {
    // 100 x 50 x 20 model in a 212 x 124 x 30 block with a 6 mm margin: room 200 x 112 x 30.
    const k = fitScale({ x: 100, y: 50, z: 20 }, { x: 212, y: 124, z: 30 }, 6)
    expect(k).toBeCloseTo(1.5, 6) // thickness limits: 30 / 20
  })
  it('is 0 when the margin leaves no room', () => {
    expect(fitScale({ x: 10, y: 10, z: 10 }, { x: 20, y: 100, z: 50 }, 10)).toBe(0)
  })
  it('ignores an axis a flat model has no extent along', () => {
    expect(fitScale({ x: 10, y: 10, z: 0 }, { x: 40, y: 60, z: 5 }, 0)).toBeCloseTo(4, 6)
  })
})

describe('fitOptions', () => {
  const raw = box(40, 100, 20)
  const block = { x: 224, y: 124, z: 50 } // room 200 x 100 x 50 with a 12 mm margin

  it('turns the model so its long side runs along the block, largest first', () => {
    const opts = fitOptions(raw, 'mm', 'z', block, 12, false)
    expect(opts.map((o) => o.orient)).toEqual([
      { up: 'z', turn: true },
      { up: 'z', turn: false },
    ])
    // Turned: 100 x 40 x 20 → the length limits it, 200 / 100 = 2 (the thickness would allow 2.5).
    expect(opts[0].scale).toBeCloseTo(2, 6)
    expect(opts[0].size.x).toBeCloseTo(200, 3)
    expect(opts[0].size.y).toBeCloseTo(80, 3)
    expect(opts[0].size.z).toBeCloseTo(40, 3)
    // Unturned: 40 x 100 → 100 / 100 = 1.
    expect(opts[1].scale).toBeCloseTo(1, 6)
  })

  it('the fitted placement fills the block exactly on the limiting axis', () => {
    const [best] = fitOptions(raw, 'mm', 'z', block, 12, false)
    const placed = placeModel(raw, 'mm', best.orient.up, best.size, best.orient.turn)
    expect(placed.size.x).toBeCloseTo(200, 3)
    expect(placed.size.y).toBeCloseTo(80, 3)
    expect(placed.size.x + 24).toBeLessThanOrEqual(block.x + 1e-6)
    expect(placed.size.z).toBeLessThanOrEqual(block.z)
  })

  it('may lay the model on its side when allowed, and stays upright on a tie', () => {
    // A tall post: 20 x 20 x 200 in a 224 x 44 x 30 board. Upright it is limited by the
    // thickness (30 / 200); lying down it runs the length of the board.
    const post = box(20, 20, 200)
    const board = { x: 224, y: 44, z: 30 }
    const upright = fitOptions(post, 'mm', 'z', board, 12, false)
    expect(upright).toHaveLength(1) // square footprint: the turn changes nothing
    expect(upright[0].scale).toBeCloseTo(0.15, 6)
    const any = fitOptions(post, 'mm', 'z', board, 12, true)
    expect(any[0].upright).toBe(false)
    expect(any[0].size.x).toBeCloseTo(200, 3)
    expect(any[0].scale).toBeCloseTo(1, 6)
  })

  it('offers nothing when the block is too small for the margin', () => {
    expect(fitOptions(raw, 'mm', 'z', { x: 20, y: 20, z: 20 }, 12, true)).toEqual([])
  })
})

describe('placeModel turn', () => {
  it('a quarter turn swaps width and length', () => {
    const raw = box(40, 100, 20)
    expect(orientedSize(raw, 'mm', 'z', true)).toEqual({ x: 100, y: 40, z: 20 })
    const p = placeModel(raw, 'mm', 'z', null, true)
    expect(p.size.x).toBeCloseTo(100, 6)
    expect(p.size.y).toBeCloseTo(40, 6)
    expect(p.bbox.min.z).toBeCloseTo(0, 6)
  })
})
