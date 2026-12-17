import { describe, expect, it } from 'vitest'
import { autoCount, bestPlaces, pointAt, toLoop, MAX_AUTO_BRIDGES, MIN_AUTO_BRIDGES } from '../src/features/carve3d/bridgeLayout'
import { buildMultiSidePlan } from '../src/features/carve3d/multiSide'
import { placeModel } from '../src/features/carve3d/loadModel'
import type { TabSettings } from '../src/features/carve3d/carvePlan'

/** Axis-aligned box as 12 outward triangles. */
function box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): number[] {
  const p = [
    [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
    [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1],
  ]
  const quads = [
    [0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7],
  ]
  const out: number[] = []
  for (const [a, b, c, d] of quads) for (const tri of [[a, b, c], [a, c, d]]) for (const i of tri) out.push(...p[i])
  return out
}

/** A 300 × 80 plate with a boss on top: top-face work, and a long cut-out loop. */
const plate = () => placeModel(new Float32Array([...box(0, 0, 0, 300, 80, 8), ...box(100, 20, 8, 200, 60, 12)]), 'mm', 'z', null)

const settings = (bridges: TabSettings): Parameters<typeof buildMultiSidePlan>[1] => ({
  sides: ['top', 'bottom'],
  bits: { rough: 'SF1-8-16D', detail: 'SF1-8-6F3', engrave: null },
  finishAllowance: 1,
  engraveDepth: 1.5,
  stepDown: 5,
  margin: 12,
  stockThickness: 12,
  bridges,
  outputs: { contour: false, toolpath: true, pocket: false },
  units: 'mm',
  key: 'test',
})

/** Stadium: straights from x = -100 to 100 at y = ±30, half-circle ends. */
function stadium() {
  const pts: { x: number; y: number }[] = []
  for (let i = 0; i <= 40; i++) pts.push({ x: -100 + i * 5, y: -30 })
  for (let i = 1; i < 32; i++) {
    const a = -Math.PI / 2 + (i / 32) * Math.PI
    pts.push({ x: 100 + 30 * Math.cos(a), y: 30 * Math.sin(a) })
  }
  for (let i = 0; i <= 40; i++) pts.push({ x: 100 - i * 5, y: 30 })
  for (let i = 1; i < 32; i++) {
    const a = Math.PI / 2 + (i / 32) * Math.PI
    pts.push({ x: -100 + 30 * Math.cos(a), y: 30 * Math.sin(a) })
  }
  return toLoop({ pts, closed: true })
}

describe('bridge layout', () => {
  it('auto count: about one bridge per 200 mm of cut-out, within limits', () => {
    expect(autoCount(850)).toBe(4)
    expect(autoCount(100)).toBe(MIN_AUTO_BRIDGES)
    expect(autoCount(10000)).toBe(MAX_AUTO_BRIDGES)
  })

  it('places bridges on the straight stretches, spread round the loop', () => {
    const loop = stadium()
    const at = bestPlaces(loop, 4, 16)
    expect(at).toHaveLength(4)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
    for (const s of at) {
      const p = pointAt(loop, s)
      // On a straight, clear of the curved ends.
      expect(Math.abs(p.y)).toBeCloseTo(30, 3)
      expect(Math.abs(p.x)).toBeLessThanOrEqual(100 - 8 + 1e-6)
    }
    // Two on each long side, not bunched on one.
    expect(at.filter((s) => pointAt(loop, s).y > 0)).toHaveLength(2)
  })

  it('auto: the plan picks the count from the loop and reports where the bridges went', async () => {
    const plan = await buildMultiSidePlan(plate(), settings({ count: 0, width: 10, height: 4, auto: true }))
    const layout = plan.bridgeLayout!
    expect(layout).toBeTruthy()
    expect(layout.custom).toBe(false)
    const main = layout.path[layout.main]
    const len = toLoop({ pts: main.map(([x, y]) => ({ x, y })), closed: true }).length
    expect(layout.spots).toHaveLength(autoCount(len))
    expect(plan.info.bridges).toBe(layout.spots.length)
    const cut = plan.sides.flatMap((s) => s.plans).find((p) => p.throughCut)!
    expect(cut.tabs?.bridges.length).toBe(layout.spots.length)
    // On the plate's straight edges, clear of its rounded corners (bridge + bit either side: 16 mm).
    const xs = main.map(([x]) => x)
    const ys = main.map(([, y]) => y)
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
    for (const [x, y] of layout.spots) {
      expect(Math.min(Math.abs(x - x0), Math.abs(x - x1), Math.abs(y - y0), Math.abs(y - y1))).toBeLessThan(0.5)
      for (const [cx, cy] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) expect(Math.hypot(x - cx, y - cy)).toBeGreaterThan(8 + 3)
    }
  })

  it('hand-placed spots snap onto the cut-out path; overlapping ones merge', async () => {
    const auto = (await buildMultiSidePlan(plate(), settings({ count: 0, width: 10, height: 4, auto: true }))).bridgeLayout!
    const main = auto.path[auto.main]
    const xs = main.map(([x]) => x)
    const ys = main.map(([, y]) => y)
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2
    const top = Math.max(...ys)
    const right = Math.max(...xs)
    const cy = (Math.min(...ys) + top) / 2
    // One well above the top edge's middle, one beside the right end, and one 3 mm from the first.
    const spots: [number, number][] = [[cx, top + 40], [right + 25, cy], [cx + 3, top + 40]]
    const plan = await buildMultiSidePlan(plate(), settings({ count: 0, width: 10, height: 4, auto: true, spots }))
    const layout = plan.bridgeLayout!
    expect(layout.custom).toBe(true)
    expect(layout.spots).toHaveLength(2)
    const near = (p: [number, number], q: [number, number]) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.5
    expect(layout.spots.some((p) => near(p, [cx, top]))).toBe(true)
    expect(layout.spots.some((p) => near(p, [right, cy]))).toBe(true)
    const cut = plan.sides.flatMap((s) => s.plans).find((p) => p.throughCut)!
    expect(cut.tabs?.bridges.length).toBe(2)
    expect(cut.tabs?.release.length).toBe(2)
  })
})
