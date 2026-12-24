import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { buildCarvePlan, type CarvePlan } from '../src/features/carve3d/carvePlan'
import { defaultBit, type Bit } from '../src/features/carve3d/bits'
import { CarveAnimation } from '../src/features/carve3d/carveAnimation'
import { buildReplay } from '../src/features/carve3d/replay'
import { buildMultiSidePlan } from '../src/features/carve3d/multiSide'
import { placeModel } from '../src/features/carve3d/loadModel'
import { BITS } from '../src/features/carve3d/bits'
import { AUTO_PASS_PITCH, buildRoute, planCuts, routeLength, routeOf } from '../src/features/carve3d/toolRoute'
import { createHeightfield, worldRect } from '../src/features/carve3d/heightfield'
import type { Contour } from '../src/model/types'

/** Hemisphere of radius R on z=0 (closed with a base disc). */
function dome(R = 20, nu = 72, nv = 24): Float32Array {
  const t: number[] = []
  const P = (u: number, v: number) => {
    const th = (u / nu) * 2 * Math.PI
    const ph = (v / nv) * (Math.PI / 2)
    return [R * Math.cos(ph) * Math.cos(th), R * Math.cos(ph) * Math.sin(th), R * Math.sin(ph)]
  }
  for (let u = 0; u < nu; u++)
    for (let v = 0; v < nv; v++) {
      const a = P(u, v), b = P(u + 1, v), c = P(u + 1, v + 1), d = P(u, v + 1)
      t.push(...a, ...b, ...c, ...a, ...c, ...d)
    }
  for (let u = 0; u < nu; u++) t.push(0, 0, 0, ...P(u + 1, 0), ...P(u, 0))
  return new Float32Array(t)
}

async function makePlan(): Promise<{ plan: CarvePlan; bit: Bit }> {
  const bit = defaultBit()
  const plan = await buildCarvePlan(dome(10, 48, 12), 10, {
    bit, stepDown: 2, stockThickness: 10, margin: 5, throughCut: false,
    outputs: { contour: false, toolpath: true, pocket: false }, units: 'mm',
  })
  return { plan, bit }
}

/** Even-odd point-in-polygon over a set of closed design-space contours. */
function inside(x: number, y: number, cs: Contour[]): boolean {
  let hit = false
  for (const c of cs) {
    if (!c.closed) continue
    const p = c.pts
    for (let a = 0, b = p.length - 1; a < p.length; b = a++) {
      if (p[a].y > y !== p[b].y > y && x < ((p[b].x - p[a].x) * (y - p[a].y)) / (p[b].y - p[a].y) + p[a].x) hit = !hit
    }
  }
  return hit
}

/** Distance from a point to the nearest edge of any contour. */
function edgeDistance(x: number, y: number, cs: Contour[]): number {
  let best = Infinity
  for (const c of cs) {
    const p = c.pts
    for (let a = 0, b = p.length - 1; a < p.length; b = a++) {
      const ex = p[a].x - p[b].x
      const ey = p[a].y - p[b].y
      const len2 = ex * ex + ey * ey || 1
      const u = Math.max(0, Math.min(1, ((x - p[b].x) * ex + (y - p[b].y) * ey) / len2))
      best = Math.min(best, Math.hypot(p[b].x + u * ex - x, p[b].y + u * ey - y))
    }
  }
  return best
}

describe('tool route', () => {
  it('reaches every layer depth, keeps the bit centre out of each layer region, and only travels above the model between contours', async () => {
    const { plan } = await makePlan()
    const route = buildRoute(plan)
    expect(route.length).toBeGreaterThan(0)

    for (const layer of plan.layers) {
      const tip = plan.modelH - layer.depth
      expect(route.some((p) => !p.rapid && Math.abs(p.z - tip) < 1e-9)).toBe(true)
    }

    for (let i = 1; i < route.length; i++) {
      const a = route[i - 1]
      const b = route[i]
      const horizontal = Math.hypot(b.x - a.x, b.y - a.y) > 1e-9
      if (b.rapid && horizontal) expect(b.z).toBeGreaterThanOrEqual(plan.modelH - 1e-9)
    }

    // Cutting points sit at one layer's tip height; check each against that layer's toolpath.
    let violations = 0
    for (const layer of plan.layers) {
      const tip = plan.modelH - layer.depth
      for (const p of route) {
        if (p.rapid || Math.abs(p.z - tip) > 1e-9) continue
        // Design space is y-down, the route is world (y up).
        const x = p.x
        const y = -p.y
        if (inside(x, y, layer.toolpath) && edgeDistance(x, y, layer.toolpath) > 0.05) violations++
      }
    }
    expect(violations).toBe(0)
    expect(routeLength(route)).toBeGreaterThan(0)
  })

  it('a route with no cuts is empty', () => {
    const empty = { layers: [], throughCut: false, modelH: 10, carveDepth: 0, stock: [], outline: [] } as unknown as CarvePlan
    expect(buildRoute(empty)).toEqual([])
  })
})

describe('carve animation', () => {
  it('carves to the deepest tip, keeps the model top, fires onComplete, and disposes cleanly', async () => {
    const { plan, bit } = await makePlan()
    const hf = createHeightfield(worldRect(plan.stock), plan.modelH, plan.modelH - plan.stockThickness, 20000)
    const parent = new THREE.Group()
    const mats = [new THREE.MeshStandardMaterial(), new THREE.MeshStandardMaterial()]
    const anim = new CarveAnimation({ parent, route: buildRoute(plan), bit, hf, solidMaterials: mats })
    let completed = 0
    anim.onComplete = () => completed++
    anim.setSpeed(50)
    anim.play()
    expect(anim.playing).toBe(true)

    for (let i = 0; i < 5000 && completed === 0; i++) anim.update(0.05)
    expect(completed).toBe(1)
    expect(anim.progress).toBe(1)
    expect(anim.playing).toBe(false)

    // Deepest tip is modelH − carveDepth (= 0 here); the stock outside the model reaches it.
    let minH = Infinity
    for (let k = 0; k < hf.h.length; k++) minH = Math.min(minH, hf.h[k])
    // Within one layer (stepDown = 2 mm) of the deepest tip.
    expect(Math.abs(minH - (plan.modelH - plan.carveDepth))).toBeLessThanOrEqual(2)

    // The model's apex was never cut.
    const i0 = Math.round((0 - hf.x0) / hf.dx)
    const j0 = Math.round((0 - hf.y0) / hf.dy)
    expect(Math.abs(hf.h[j0 * hf.nx + i0] - plan.modelH)).toBeLessThan(0.5)

    anim.dispose()
    expect(parent.children.length).toBe(0)
  })
})

describe('passes of a cut', () => {
  // A square post, upright for its whole 12 mm: the same path in all of its six layers.
  const post = async (passStep?: number) => {
    const c = [[-20, -10], [20, -10], [20, 10], [-20, 10]]
    const tris: number[] = []
    for (let i = 0; i < 4; i++) {
      const [a, b] = [c[i], c[(i + 1) % 4]]
      tris.push(...a, 0, ...b, 0, ...b, 12, ...a, 0, ...b, 12, ...a, 12)
    }
    for (const [z, o] of [[0, [0, 2, 1, 0, 3, 2]], [12, [0, 1, 2, 0, 2, 3]]] as [number, number[]][]) for (const i of o) tris.push(...c[i], z)
    return buildCarvePlan(new Float32Array(tris), 12, {
      bit: defaultBit(), stepDown: 2, stockThickness: 12, margin: 15, throughCut: false, passStep,
      outputs: { contour: false, toolpath: true, pocket: true }, units: 'mm',
    })
  }
  /** Depths the paths are cut at, in the replay and in the files. */
  const depths = (plan: CarvePlan) => {
    const own = plan.cuts.flatMap((c) => c.contours)
    return {
      replay: planCuts(plan).filter((c) => own.includes(c.contour)).map((c) => +(plan.modelH - c.tipZ).toFixed(6)),
      files: plan.shapes.filter((s) => s.meta?.role === 'toolpath').map((s) => s.cut.depth),
    }
  }

  it('with Auto Pass an upright wall is one pass at its full depth, as in the files', async () => {
    const plan = await post()
    expect(plan.layers.length).toBe(6)
    expect(depths(plan)).toEqual({ replay: [12], files: [12] })
    // Its pocket as well.
    expect(new Set(planCuts(plan).map((c) => c.tipZ))).toEqual(new Set([0]))
  })

  it('Auto Pass winds down through the wood, then goes round once at full depth', () => {
    const sq: Contour = { closed: true, pts: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }] }
    const cutting = (contour: Contour, woodZ?: number) => routeOf([{ contour, tipZ: 4, final: true, woodZ }], 12).filter((p) => !p.rapid)
    const helix = cutting(sq, 12)
    // 8 mm in three times round, then the flat one; never up, never a whole pass at once.
    expect(helix).toHaveLength(1 + 4 * 4)
    expect(helix[0].z).toBe(12)
    for (let i = 1; i < helix.length; i++) {
      expect(helix[i].z).toBeLessThanOrEqual(helix[i - 1].z + 1e-9)
      expect(helix[i - 1].z - helix[i].z).toBeLessThanOrEqual(AUTO_PASS_PITCH / 4 + 1e-9)
    }
    for (const p of helix.slice(-5)) expect(p.z).toBeCloseTo(4)
    // An open path: out and back three times, then to its far end.
    const ramp = cutting({ closed: false, pts: [{ x: 0, y: 0 }, { x: 10, y: 0 }] }, 12)
    expect(ramp).toHaveLength(1 + 3 * 2 + 1)
    expect(ramp.at(-1)).toMatchObject({ x: 10, z: 4 })
    expect(ramp.at(-2)!.z).toBeCloseTo(4)
    // Little enough wood for one pass: straight in.
    expect(cutting(sq, 6).every((p) => p.z === 4)).toBe(true)
    expect(cutting(sq).every((p) => p.z === 4)).toBe(true)
  })

  it('without Auto Pass it is the stack of passes in the files', async () => {
    expect(depths(await post(3))).toEqual({ replay: [3, 6, 9, 12], files: [3, 6, 9, 12] })
    expect(depths(await post(5))).toEqual({ replay: [5, 10, 12], files: [5, 10, 12] })
  })
})

describe('spin of the bit', () => {
  it('turns slowly while playing and scrubbing, and runs down when left alone', async () => {
    const { plan, bit } = await makePlan()
    const hf = createHeightfield(worldRect(plan.stock), plan.modelH, plan.modelH - plan.stockThickness, 5000)
    const parent = new THREE.Group()
    const mats = [new THREE.MeshStandardMaterial(), new THREE.MeshStandardMaterial()]
    const anim = new CarveAnimation({ parent, route: buildRoute(plan), bit, hf, solidMaterials: mats })
    const mesh = parent.children[1]
    /** Turn over one 60 Hz frame. */
    const frame = () => {
      const was = mesh.rotation.z
      anim.update(1 / 60)
      return mesh.rotation.z - was
    }
    expect(frame()).toBe(0)
    anim.play()
    // Clockwise from above, well under half the spacing of four flutes, or it would seem to stand still.
    const d = frame()
    expect(d).toBeLessThan(-0.05)
    expect(d).toBeGreaterThan(-Math.PI / 8)
    anim.pause()
    expect(frame()).toBeLessThan(0)
    for (let i = 0; i < 60; i++) frame()
    expect(frame()).toBe(0)
    // Paused, scrubbed either way: it turns again, without playing on.
    for (const f of [0.5, 0.2]) {
      anim.seek(f)
      expect(frame()).toBeLessThan(-0.05)
      expect(anim.playing).toBe(false)
      for (let i = 0; i < 60; i++) frame()
      expect(frame()).toBe(0)
    }
    anim.dispose()
  })
})

describe('replay of a multi-sided job', () => {
  // A mushroom: a dome above, a stem below, so both faces have work and the cut-out is in between.
  const lathe = (profile: [number, number][], n = 48) => {
    const t: number[] = []
    const P = ([r, z]: [number, number], j: number) => [r * Math.cos((j / n) * 2 * Math.PI), r * Math.sin((j / n) * 2 * Math.PI), z]
    for (let i = 0; i + 1 < profile.length; i++)
      for (let j = 0; j < n; j++) {
        const [a, b, c, d] = [P(profile[i], j), P(profile[i], j + 1), P(profile[i + 1], j + 1), P(profile[i + 1], j)]
        t.push(...a, ...b, ...c, ...a, ...c, ...d)
      }
    return new Float32Array(t)
  }
  const flat = (d: number) => BITS.filter((b) => b.type === 'flat').sort((a, b) => Math.abs(a.diameter - d) - Math.abs(b.diameter - d))[0]
  const job = async () => {
    const placed = placeModel(lathe([[0, 0], [8, 0], [8, 12], [20, 16], [20, 20], [14, 25], [0, 26]]), 'mm', 'z', null)
    const plan = await buildMultiSidePlan(placed, {
      sides: ['top', 'bottom'], bits: [{ bit: flat(8) }, { bit: flat(4) }], finishAllowance: 1, engraveDepth: 1, stepDown: 1, margin: 10,
      stockThickness: 26, bridges: { count: 2, width: 5, height: 3 }, outputs: { contour: false, toolpath: true, pocket: true }, units: 'mm',
    })
    return { placed, sides: plan.sides }
  }

  it('starts from what the earlier steps cut and only runs the passes of its own files', async () => {
    const { placed, sides } = await job()
    const b = sides.findIndex((s) => s.side === 'bottom')
    const k = sides[b].stages.findIndex((s) => s.role === 'detail')
    expect(b).toBe(1)
    expect(k).toBeGreaterThan(0)
    const plan = sides[b].plans[k]
    const rough = await buildReplay(sides, b, 0, placed, undefined, 20_000)
    const detail = await buildReplay(sides, b, k, placed, undefined, 20_000)

    // The rough step of this face is done, and the top face shows in the underside of both.
    const low = (h: Float32Array) => h.reduce((n, z) => n + (z < detail.hf.top - 1 ? 1 : 0), 0)
    expect(low(detail.hf.h)).toBeGreaterThan(low(rough.hf.h) + 100)
    expect(Math.max(...rough.hf.floor!)).toBeGreaterThan(1)
    for (let i = 0; i < detail.hf.h.length; i++) expect(detail.hf.h[i]).toBeGreaterThanOrEqual(detail.hf.floor![i])

    // Every cutting point lies on a cut of the files: nothing runs round the cut-out's channel.
    const own = planCuts(plan).map((c) => c.contour)
    const cutting = detail.route.filter((p) => !p.rapid)
    expect(cutting.length).toBeGreaterThan(0)
    for (const p of cutting) expect(edgeDistance(p.x, -p.y, own)).toBeLessThan(1e-6)
    const onFile = plan.cuts.flatMap((c) => c.contours)
    const skipped = plan.layers.flatMap((l) => l.path).filter((c) => !onFile.some((o) => edgeDistance(c.pts[0].x, c.pts[0].y, [o]) < 0.1))
    for (const c of skipped) expect(edgeDistance(c.pts[0].x, c.pts[0].y, own)).toBeGreaterThan(0.05)
  }, 60_000)

  it('the first step of the job starts from the whole block', async () => {
    const { placed, sides } = await job()
    const { hf } = await buildReplay(sides, 0, 0, placed, undefined, 5_000)
    expect(hf.floor).toBeUndefined()
    expect(hf.h.every((z) => z === hf.top)).toBe(true)
  }, 60_000)
})
