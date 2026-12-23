// Cut planning end to end: nothing left standing on the part, no cut past the bit's reach, no
// cutting the cut-out's channel twice, and the bridges released last.
import { describe, expect, it } from 'vitest'
import { BITS, reachDepth } from '../src/features/carve3d/bits'
import { flatDepths, layerDepthsWithFlats, type CarvePlan } from '../src/features/carve3d/carvePlan'
import { buildCutFiles } from '../src/features/carve3d/cutFiles'
import { buildLayeredPlan, type LayeredSettings } from '../src/features/carve3d/layers'
import { placeModel } from '../src/features/carve3d/loadModel'
import { signedArea } from '../src/geometry/offset'

function box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): number[] {
  const p = [
    [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
    [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1],
  ]
  const quads = [
    [0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7],
  ]
  return quads.flatMap(([a, b, c, d]) => [a, b, c, a, c, d].flatMap((i) => p[i]))
}
/** A w × w block with a square hole of width h in its middle over z0..z1 (overlapping boxes). */
const ring = (w: number, h: number, z0: number, z1: number) => {
  const a = (w - h) / 2
  const b = (w + h) / 2
  return [...box(0, 0, z0, w, a, z1), ...box(0, b, z0, w, w, z1), ...box(0, a - 1, z0, a, b + 1, z1), ...box(b, a - 1, z0, w, b + 1, z1)]
}

const bit = (id: string) => BITS.find((b) => b.id === id)!
const EIGHT = { bit: bit('SF1-8-8DP') }
const THREE = { bit: bit('SF1-8-3U') }
const V60 = { bit: bit('SF1-8-V60E') }

const plan = async (raw: number[], over: Partial<LayeredSettings>) => {
  const model = placeModel(new Float32Array(raw), 'mm', 'z', null)
  const p = await buildLayeredPlan(model, {
    sides: ['top'], bits: [EIGHT], finishAllowance: 1, engraveDepth: 1.5, stepDown: 2, margin: 12,
    stockThickness: model.size.z, bridges: { count: 2, width: 10, height: 4 },
    outputs: { contour: false, toolpath: true, pocket: true }, units: 'mm', key: 't', layers: 1, ...over,
  })
  return { p, model }
}
const deepest = (p: CarvePlan) => Math.max(...p.shapes.map((s) => s.cut.depth ?? 0))
const pocketArea = (p: CarvePlan) =>
  p.shapes.filter((s) => s.cut.type === 'pocket').reduce((a, s) => a + Math.abs(s.contours.reduce((t, c) => t + signedArea(c.pts), 0)), 0)

describe('flat faces', () => {
  it('a layer is never below the face it is for, whatever its height', () => {
    for (const z of [10.004, 10.007, 10.013, 10.33]) {
      const [d] = flatDepths(new Float32Array(box(0, 0, 0, 20, 20, z)), 15)
      expect(d).toBeCloseTo(15 - z, 4)
      expect(d).toBeLessThanOrEqual(15 - Math.fround(z) + 1e-9)
    }
  })

  it('a floor just above the deepest one still gets its layer', () => {
    const d = layerDepthsWithFlats(10, 2, 0, [9.8])
    expect(d).toContain(9.8)
    expect(d[d.length - 1]).toBe(10)
  })
})

describe('stock thicker than the model', () => {
  const recess = [...box(0, 0, 5, 60, 60, 15), ...ring(60, 20, 0, 6)]

  it('the bottom face clears the extra, down to the underside and into the recess', async () => {
    const { p } = await plan(recess, { sides: ['bottom'], stockThickness: 21 })
    const bottom = p.layers[0].plan.sides[0]
    const ds = bottom.plans[0].layers.map((l) => l.depth)
    expect(ds.some((d) => Math.abs(d - 6) < 1e-3)).toBe(true)
    expect(ds[ds.length - 1]).toBeCloseTo(11, 3)
    // The pocket down to the underside covers the part's 60 × 60 face less the recess.
    const at6 = bottom.plans[0].shapes.filter((s) => s.cut.type === 'pocket' && Math.abs(s.cut.depth! - 6) < 1e-3)
    expect(at6.length).toBeGreaterThan(0)
    expect(pocketArea(bottom.plans[0])).toBeGreaterThan(3600)
  })

  it('a flat underside is cleared too, with one bit; with Bottom off the plan says the extra stays', async () => {
    const stepped = [...box(0, 0, 0, 60, 30, 10), ...box(0, 0, 9, 30, 30, 15)]
    const on = await plan(stepped, { sides: ['top', 'bottom'], bits: [EIGHT, THREE], stockThickness: 21 })
    const bottom = on.p.layers[0].plan.sides.find((s) => s.side === 'bottom')!
    expect(bottom.stages.map((s) => s.role)).toEqual(['rough', 'cutout'])
    expect(deepest(bottom.plans[0])).toBeCloseTo(6, 3)
    const off = await plan(stepped, { sides: ['top'], stockThickness: 21 })
    expect(off.p.warnings.some((w) => w.includes('Turn on Bottom'))).toBe(true)
  })
})

describe('bits of different reach', () => {
  it('below the fine bit, the rough one leaves no allowance', async () => {
    const pocket = [...box(0, 0, 0, 70, 70, 6), ...ring(70, 42, 5, 24)]
    const { p } = await plan(pocket, { bits: [EIGHT, THREE] })
    const [rough, fine] = p.layers[0].plan.sides[0].plans
    expect(deepest(fine)).toBeLessThanOrEqual(reachDepth(THREE.bit) + 1e-6)
    const width = (depth: number) => {
      const cut = rough.cuts.find((c) => Math.abs(c.depth - depth) < 1e-3)!
      const xs = cut.contours.flatMap((c) => c.pts.map((q) => q.x))
      return Math.max(...xs) - Math.min(...xs) + EIGHT.bit.diameter
    }
    expect(width(18)).toBeCloseTo(42, 1)
    // Where the fine bit does get, the allowance is still there for it.
    const shallow = Math.max(...rough.cuts.map((c) => c.depth).filter((d) => d <= 10 + 1e-6))
    expect(width(shallow)).toBeCloseTo(40, 1)
  })

  it('no bridge is cut deeper than the bit reaches', async () => {
    const { p } = await plan([...box(0, 0, 0, 75, 25, 40), ...box(0, 0, 39, 25, 25, 50)], {})
    const cut = p.layers[0].plan.sides[0].plans.at(-1)!
    expect(cut.tabs!.bridges.length).toBe(2)
    expect(deepest(cut)).toBeLessThanOrEqual(reachDepth(EIGHT.bit) + 1e-6)
    // The part's wall allows it, so the bridges sit where the release cut gets through them.
    for (const d of cut.tabs!.bridgeDepths) expect(d).toBeCloseTo(cut.tabs!.releaseDepth - 4, 1)
  })
})

describe('the cut-out channel is cut once', () => {
  const recess = [...box(0, 0, 0, 70, 70, 21), ...ring(70, 42, 20, 24)]

  it('a bit narrower than the cut-out bit leaves the channel to the cut-out', async () => {
    const { p } = await plan(recess, { bits: [EIGHT, THREE] })
    const fine = p.layers[0].plan.sides[0].plans[1]
    // Everything it cuts lies in the recess (±21), not round the part (±35).
    for (const s of fine.shapes) for (const c of s.contours) for (const q of c.pts) expect(Math.abs(q.x + s.x)).toBeLessThan(21.1)
    expect(fine.shapes.length).toBeGreaterThan(0)
  })

  it('a V-bit does not pocket the floor the flat bits cleared', async () => {
    const { p } = await plan(recess, { bits: [EIGHT, V60] })
    const side = p.layers[0].plan.sides[0]
    const v = side.plans[side.stages.findIndex((s) => s.role === 'engrave')]
    expect(pocketArea(v)).toBeLessThan(50)
    expect(v.shapes.some((s) => s.cut.type === 'online')).toBe(true)
  })
})

/** A wide base (up to z 19) with a narrower tower on it that has a slot open to the front. */
const slotted = [
  ...box(0, 0, 0, 80, 80, 19),
  ...box(20, 20, 18, 60, 60, 26), ...box(20, 20, 25, 28, 60, 35), ...box(52, 20, 25, 60, 60, 35),
  ...box(20, 35, 25, 60, 60, 35), ...box(20, 20, 34, 60, 60, 40),
]

describe('side faces', () => {
  it('on a board wider than its piece, depths count from the board', async () => {
    const { p } = await plan(slotted, { sides: ['top', 'front'], layers: 2 })
    const front = p.layers[0].plan.sides.find((s) => s.side === 'front')!
    // 12 mm margin, and the tower stands 20 mm behind the base's front.
    expect(front.faceOffset).toBeCloseTo(32)
    expect(front.blockDepth).toBeCloseTo(104)
    // The slot runs 15 mm into the tower: 47 mm from the board's face, past the bit's 43.
    const ds = front.plans[0].layers.map((l) => l.depth)
    expect(Math.min(...ds)).toBeGreaterThan(32)
    expect(Math.max(...ds)).toBeCloseTo(43)
    expect(front.shortBy).toBeCloseTo(4, 0)
  })

  it('manual passes start at the stock face, through the margin', async () => {
    const { p } = await plan(slotted, { sides: ['top', 'front'], passStep: 3 })
    const front = p.layers[0].plan.sides.find((s) => s.side === 'front')!
    expect(Math.min(...front.plans[0].shapes.map((s) => s.cut.depth ?? Infinity))).toBeLessThanOrEqual(3 + 1e-6)
  })
})

describe('bridge release', () => {
  it('is the last file, after the side faces, and the last sheet on the canvas', async () => {
    const { p, model } = await plan(slotted, { sides: ['top', 'front'] })
    const files = buildCutFiles(p, { baseName: 't', margin: 12, units: 'mm', model })
    const names = files.slice(1).map((f) => f.name)
    expect(names.at(-1)).toContain('Top · Bridge release')
    expect(names.at(-2)).toContain('Front')
    expect(files[0].text).toContain('Flip the block back: Top face up')
    expect(names.map((n) => n.slice(0, 2))).toEqual(names.map((_, i) => String(i + 1).padStart(2, '0')))

    const rel = p.shapes.filter((s) => s.name.includes('Bridge release'))
    expect(rel.filter((s) => s.cut.type === 'online')).toHaveLength(1)
    expect(p.shapes.slice(-rel.length)).toEqual(rel)
    const right = Math.max(...p.shapes.filter((s) => !rel.includes(s)).flatMap((s) => s.contours.flatMap((c) => c.pts.map((q) => q.x + s.x))))
    const left = Math.min(...rel.flatMap((s) => s.contours.flatMap((c) => c.pts.map((q) => q.x + s.x))))
    expect(left).toBeGreaterThan(right)
  })
})
