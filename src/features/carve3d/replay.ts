// What the cutting animation of one step starts from: the stock as every cut before it left it, and
// the path of the bit through this step's own cuts.
//
// The stock is a height map in the step's own view: a surface seen from above and, once another
// face has been cut, an underside. Steps on the same face are cut straight into it. Steps on other
// faces are cut into a block of their own, which is then carried over column by column; a hollow
// closed off from both above and below (a bore from the side) cannot be shown and is left out.
import type { Bit } from './bits'
import { CarveCancelled, stockDepth, type CarvePlan } from './carvePlan'
import { bitProfile, cloneHeightfield, createHeightfield, stampBit, worldRect, type BitProfile, type Heightfield } from './heightfield'
import type { PlacedModel } from './loadModel'
import type { SideResult } from './multiSide'
import { sideFrame } from './sideAnalysis'
import { yieldFrame } from './slicer'
import { planCuts, routeOf, type RouteCut, type RoutePoint } from './toolRoute'

export interface Replay {
  /** The stock before the step. */
  hf: Heightfield
  route: RoutePoint[]
}

/** Longest stretch of work between two breaths for the page, ms. */
const SLICE_MS = 12
/** A step-down pass that takes less than this off, mm³, cuts air. */
const AIR = 0.5

const blockOf = (plan: CarvePlan, maxSamples: number) =>
  createHeightfield(worldRect(plan.stock), plan.modelH, plan.modelH - stockDepth(plan), maxSamples)

/** Spacing of the bit positions along a path. A flat bit's scallops stay under a quarter sample. */
const spacing = (hf: Heightfield, bit: Bit) => {
  const cell = Math.min(hf.dx, hf.dy)
  return bit.type === 'flat' ? Math.max(cell, Math.min(bit.diameter / 4, Math.sqrt(bit.diameter * cell))) : cell
}

/** Cut one pass into the stock; returns the volume removed, mm³. */
function stampCut(hf: Heightfield, prof: BitProfile, step: number, { contour, tipZ }: RouteCut): number {
  const { pts, closed } = contour
  let removed = stampBit(hf, prof, pts[0].x, -pts[0].y, tipZ)
  for (let i = 1; i < pts.length + (closed ? 1 : 0); i++) {
    const a = pts[i - 1]
    const b = pts[i % pts.length]
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step))
    for (let k = 1; k <= n; k++) removed += stampBit(hf, prof, a.x + ((b.x - a.x) * k) / n, -(a.y + ((b.y - a.y) * k) / n), tipZ)
  }
  return removed
}

/** Height of the highest wood the bit meets along a path, world z (`tipZ` when there is none). */
function woodAlong(hf: Heightfield, R: number, step: number, { contour, tipZ }: RouteCut): number {
  const { pts, closed } = contour
  let top = tipZ
  const look = (x: number, y: number) => {
    const j0 = Math.max(0, Math.ceil((y - R - hf.y0) / hf.dy))
    const j1 = Math.min(hf.ny - 1, Math.floor((y + R - hf.y0) / hf.dy))
    const i0 = Math.max(0, Math.ceil((x - R - hf.x0) / hf.dx))
    const i1 = Math.min(hf.nx - 1, Math.floor((x + R - hf.x0) / hf.dx))
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const k = j * hf.nx + i
        // A column cut through has no wood left, whatever height it is kept at.
        if (hf.h[k] > top && hf.h[k] > (hf.floor ? hf.floor[k] : hf.bottom) + 0.01 && Math.hypot(hf.x0 + i * hf.dx - x, hf.y0 + j * hf.dy - y) <= R) top = hf.h[k]
      }
  }
  look(pts[0].x, -pts[0].y)
  for (let i = 1; i < pts.length + (closed ? 1 : 0); i++) {
    const a = pts[i - 1]
    const b = pts[i % pts.length]
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step))
    for (let k = 1; k <= n; k++) look(a.x + ((b.x - a.x) * k) / n, -(a.y + ((b.y - a.y) * k) / n))
  }
  return top
}

/** Bring the cuts made on other faces into `hf`, which is seen from `side`. */
export function carryOver(hf: Heightfield, side: SideResult['side'], placed: PlacedModel, others: { side: SideResult['side']; hf: Heightfield }[]) {
  if (!others.length) return
  const here = sideFrame(side, placed)
  const floor = new Float32Array(hf.h.length).fill(hf.bottom)
  /** Height of another face's stock at the nearest sample; Infinity beside its block. */
  const at = (o: Heightfield, x: number, y: number) => {
    const i = Math.round((x - o.x0) / o.dx)
    const j = Math.round((y - o.y0) / o.dy)
    return i < 0 || j < 0 || i >= o.nx || j >= o.ny ? Infinity : o.h[j * o.nx + i]
  }
  const maps = others.map((o) => {
    const { toSide } = sideFrame(o.side, placed)
    const to = (x: number, y: number, z: number) => toSide(...here.fromSide(x, y, z))
    return { hf: o.hf, to, opposite: to(0, 0, 1)[2] - to(0, 0, 0)[2] < -0.5 }
  })
  const facing = maps.filter((m) => m.opposite)
  const lateral = maps.filter((m) => !m.opposite)
  const step = Math.max(hf.dx, hf.dy)
  for (let j = 0; j < hf.ny; j++)
    for (let i = 0; i < hf.nx; i++) {
      const k = j * hf.nx + i
      const x = hf.x0 + i * hf.dx
      const y = hf.y0 + j * hf.dy
      let lo = hf.bottom
      let hi = hf.h[k]
      for (const m of facing) {
        const q = m.to(x, y, 0)
        const h = at(m.hf, q[0], q[1])
        // Cut through from there: nothing is left of the column.
        if (h <= m.hf.bottom + 0.01) lo = hi
        else if (h < m.hf.top - 1e-3) lo = Math.max(lo, q[2] - h)
      }
      if (lateral.length) {
        const gone = (z: number) =>
          lateral.some((m) => {
            const q = m.to(x, y, z)
            return q[2] > at(m.hf, q[0], q[1])
          })
        while (hi > lo && gone(hi - step / 2)) hi -= step
        while (lo < hi && gone(lo + step / 2)) lo += step
      }
      floor[k] = Math.min(lo, hf.top)
      hf.h[k] = Math.max(hi, floor[k])
    }
  hf.floor = floor
}

/**
 * The replay of stage `stage` of side `side`: `sides` are the board's sides in the order they are
 * cut, `placed` the board's own model (what the sides were turned from). Yields to the page as it goes
 * and throws CarveCancelled when aborted.
 */
export async function buildReplay(sides: SideResult[], side: number, stage: number, placed: PlacedModel, signal?: AbortSignal, maxSamples = 160_000): Promise<Replay> {
  let clock = performance.now()
  const breathe = async () => {
    if (performance.now() - clock > SLICE_MS) {
      await yieldFrame()
      clock = performance.now()
    }
    if (signal?.aborted) throw new CarveCancelled()
  }
  const cutAll = async (hf: Heightfield, plans: CarvePlan[]) => {
    for (const p of plans) {
      const prof = bitProfile(p.bit)
      const step = spacing(hf, p.bit)
      // Only the outcome matters here, so the passes on the way down are skipped.
      for (const c of planCuts(p)) {
        if (!c.final) continue
        stampCut(hf, prof, step, c)
        await breathe()
      }
    }
  }

  const cur = sides[side]
  const plan = cur.plans[stage]
  const hf = blockOf(plan, maxSamples)
  await cutAll(hf, cur.plans.slice(0, stage))
  const others: { side: SideResult['side']; hf: Heightfield }[] = []
  for (const s of sides.slice(0, side)) {
    if (!s.plans.length) continue
    const o = blockOf(s.plans[0], maxSamples)
    await cutAll(o, s.plans)
    others.push({ side: s.side, hf: o })
  }
  carryOver(hf, cur.side, placed, others)

  // Manual passes start at the top of a cut; where the wood there is gone already they only cut
  // air, so the replay goes straight to the first one that takes something off. Auto Pass winds
  // down to each cut from the wood that is still there.
  const test = cloneHeightfield(hf)
  const prof = bitProfile(plan.bit)
  const step = spacing(hf, plan.bit)
  const cuts: RouteCut[] = []
  for (const c of planCuts(plan)) {
    // Just inside the bit's edge, so a wall it only brushes past does not count.
    if (!plan.passStep) c.woodZ = woodAlong(test, Math.max(0, prof.radius - Math.max(hf.dx, hf.dy)), step, c)
    const removed = stampCut(test, prof, step, c)
    if (c.final || removed > AIR) cuts.push(c)
    await breathe()
  }
  return { hf, route: routeOf(cuts, plan.modelH) }
}
