import { describe, expect, it } from 'vitest'
import * as R from './region'
import {
  CUSTOM_BIT,
  DEFAULT_FIT,
  fingerJoint,
  finePinJoint,
  jointParts,
  knappJoint,
  pickBit,
  resolveFinePin,
  resolveFinger,
  resolveKnapp,
  type FingerDraft,
  type FinePinDraft,
  type JointModel,
  type KnappDraft,
} from './joints'

const fmt = (mm: number) => `${+mm.toFixed(2)} mm`
const custom = (diameter: number, cutLength: number) => ({ id: CUSTOM_BIT, custom: { diameter, cutLength } })

const fine = (patch: Partial<FinePinDraft> = {}): FinePinDraft => ({
  width: 150,
  tailThick: 12,
  pinThick: 12,
  pins: null,
  pinWidth: null,
  slope: 6,
  edgePin: null,
  tailBit: custom(2, 15),
  pinBit: pickBit(6.35, 13),
  fit: { ...DEFAULT_FIT.mm },
  ...patch,
})

const knapp = (patch: Partial<KnappDraft> = {}): KnappDraft => ({
  width: 100,
  sideThick: 12,
  frontThick: 19,
  pins: null,
  dowel: null,
  dowelLength: 0,
  cove: null,
  style: 'cove',
  margin: null,
  dowelPos: null,
  hidden: false,
  skin: 2,
  sideBit: pickBit(3.175, 12),
  frontBit: pickBit(3.175, 12),
  fit: { ...DEFAULT_FIT.mm },
  ...patch,
})

const finger = (patch: Partial<FingerDraft> = {}): FingerDraft => ({
  width: 150,
  aThick: 12,
  bThick: 12,
  count: null,
  start: 'a',
  fingerWidth: null,
  ratio: 1,
  edgeWidth: null,
  graduate: 0,
  aCut: 'upright',
  aBit: pickBit(6.35, 25),
  bBit: pickBit(6.35, 25),
  fit: { ...DEFAULT_FIT.mm },
  ...patch,
})

/** Overlap of the two boards inside the joint, mm². */
function clash(m: JointModel): number {
  const tail = m.tail.layers[m.tail.layers.length - 1].region
  const pin = m.pin.layers[0].region
  return R.area(R.offset(R.inter(tail, pin), -0.025))
}

describe('region', () => {
  it('opening rounds a square corner by the bit radius', () => {
    const sq = R.rect(0, 0, 10, 10)
    const cut = R.opening(sq, 1)
    // A square loses (4 − π) r² to its rounded corners.
    expect(R.area(cut)).toBeCloseTo(100 - (4 - Math.PI), 1)
  })

  it('opening drops a slot narrower than the bit', () => {
    expect(R.area(R.opening(R.rect(0, 0, 1.5, 20), 1))).toBe(0)
  })

  it('pieces keeps holes with their outer ring', () => {
    const ring = R.diff(R.rect(0, 0, 10, 10), R.rect(3, 3, 7, 7))
    const ps = R.pieces(ring)
    expect(ps.length).toBe(1)
    expect(ps[0].holes.length).toBe(1)
    expect(R.contains(ring, { x: 5, y: 5 })).toBe(false)
    expect(R.contains(ring, { x: 1, y: 5 })).toBe(true)
  })
})

describe('fine-pin dovetails', () => {
  it('auto layout: finest pins for the bit, five pins on 150 mm', () => {
    const r = resolveFinePin(fine())
    expect(r.pins).toBe(5)
    // 2 mm bit + slot clearance + taper over the 0.5 mm proud.
    expect(r.pinWidth).toBeGreaterThanOrEqual(2.15)
    expect(r.pinWidth).toBeLessThan(2.5)
    expect(r.angle).toBeCloseTo(9.46, 1)
  })

  it('cuts cleanly: the boards only touch, and every socket has a pocket', () => {
    const m = finePinJoint(fine(), fmt)
    expect(m.ok).toBe(true)
    expect(m.warnings).toEqual([])
    expect(clash(m)).toBeLessThan(0.05)
    expect(m.layouts.tail.cuts.length).toBe(7)
    expect(m.layouts.pin.cuts.length).toBe(6)
  })

  it('round corners: the pins lose their sharp inside corners; chisel keeps them', () => {
    const round = finePinJoint(fine(), fmt)
    const sharp = finePinJoint(fine({ fit: { ...DEFAULT_FIT.mm, corners: 'chisel' } }), fmt)
    expect(R.area(round.pin.layers[0].region)).toBeLessThan(R.area(sharp.pin.layers[0].region))
    expect(clash(sharp)).toBeLessThan(0.05)
  })

  it('refuses pins finer than the tail bit', () => {
    const m = finePinJoint(fine({ pinWidth: 1 }), fmt)
    expect(resolveFinePin(fine({ pinWidth: 1 })).pinWidth).toBeGreaterThan(2)
    expect(m.warnings.some((w) => w.includes('no finer'))).toBe(true)
  })

  it('caps the pin count where the pin-board bit still fits between them', () => {
    const r = resolveFinePin(fine({ pins: 999 }))
    expect(r.pins).toBe(r.maxPins)
    const m = finePinJoint(fine({ pins: 999 }), fmt)
    expect(m.ok).toBe(true)
    expect(clash(m)).toBeLessThan(0.05)
  })

  it('imports two anchored groups', () => {
    const parts = jointParts(finePinJoint(fine(), fmt))
    expect(parts.length).toBe(2)
    expect(parts[0].shapes[0].cut.type).toBe('guide')
    expect(parts[1].shapes.slice(1).every((s) => s.cut.type === 'pocket' && s.cut.depth === 12.5)).toBe(true)
  })
})

describe('Knapp joints', () => {
  it('auto layout fits the front and leaves a lap', () => {
    const r = resolveKnapp(knapp())
    expect(r.pins).toBe(5)
    expect(r.cp + r.dowel / 2).toBeLessThanOrEqual(19 + 1e-9)
    expect(r.lap).toBeGreaterThan(1)
    expect(r.cove).toBeGreaterThanOrEqual(r.minCove)
  })

  it('cuts cleanly, with a hole per dowel and dowels standing on the front', () => {
    const m = knappJoint(knapp(), fmt)
    expect(m.warnings).toEqual([])
    expect(m.ok).toBe(true)
    expect(clash(m)).toBeLessThan(0.05)
    const holes = m.layouts.tail.cuts.filter((c) => c.name.includes('dowel hole'))
    expect(holes.length).toBe(5)
    // One pocket on the front, with the five dowels as islands.
    expect(m.layouts.pin.cuts.length).toBe(1)
    expect(m.layouts.pin.cuts[0].contours.length).toBe(6)
    // The dowels are part of the front.
    const r = resolveKnapp(knapp())
    expect(R.contains(m.pin.layers[0].region, { x: r.margin, y: r.cp })).toBe(true)
  })

  it('hidden: a skin on the side, the front stops behind it', () => {
    const m = knappJoint(knapp({ hidden: true, skin: 3 }), fmt)
    expect(m.ok).toBe(true)
    expect(m.tail.layers.length).toBe(2)
    expect(m.pin.layers[0].b0).toBe(3)
    expect(m.layouts.pin.cuts[0].depth).toBe(9)
  })

  it('straight style and slot dowels', () => {
    const m = knappJoint(knapp({ style: 'straight', dowelLength: 6 }), fmt)
    expect(resolveKnapp(knapp({ dowelLength: 6 })).pins).toBe(4)
    expect(m.warnings).toEqual([])
    expect(m.ok).toBe(true)
    expect(clash(m)).toBeLessThan(0.05)
    expect(m.layouts.tail.cuts.every((c) => c.name.includes('dowel hole'))).toBe(true)
  })

  it('warns when the front bit cannot get around the dowels', () => {
    const m = knappJoint(knapp({ cove: 5, frontBit: pickBit(6.35) }), fmt)
    expect(m.warnings.length).toBeGreaterThan(0)
  })
})

describe('finger joints', () => {
  it('auto layout: an odd count of equal fingers about the board thickness', () => {
    const r = resolveFinger(finger())
    expect(r.count % 2).toBe(1)
    expect(r.fingerWidth).toBeGreaterThan(9)
    expect(r.fingerWidth).toBeLessThan(15)
    expect(r.edges[0]).toBe(0)
    expect(r.edges[r.count]).toBe(150)
    expect(r.owner[0]).toBe('a')
    expect(r.owner[r.count - 1]).toBe('a')
    expect(r.fits).toBe(true)
  })

  it('upright: square fingers, the boards only touch, a pocket per socket', () => {
    const m = fingerJoint(finger({ count: 7 }), fmt)
    expect(m.warnings).toEqual([])
    expect(m.ok).toBe(true)
    expect(clash(m)).toBeLessThan(0.05)
    // A has 4 fingers, B 3: A's 3 sockets, B's 4 (two run off the edges).
    expect(m.layouts.tail.cuts.length).toBe(3)
    expect(m.layouts.pin.cuts.length).toBe(4)
    expect(m.layouts.tail.view).toBe('end')
    // Square: the two boards fill the joint between them, up to the glue gaps.
    const tail = m.tail.layers[0].region
    const pin = m.pin.layers[0].region
    const inJoint = R.area(R.inter(R.union(tail, pin), R.rect(0, 0, 150, 12)))
    expect(inJoint).toBeGreaterThan(150 * 12 - 6 * 2 * 0.1 * 12 - 0.5)
  })

  for (const corners of ['round', 'chisel', 'dogbone', 'tbone'] as const)
    it(`flat, ${corners} corners: cuts cleanly`, () => {
      const m = fingerJoint(finger({ count: 9, aCut: 'flat', aBit: pickBit(3.175, 12), fit: { ...DEFAULT_FIT.mm, corners } }), fmt)
      expect(m.ok).toBe(true)
      expect(clash(m)).toBeLessThan(0.05)
      expect(m.layouts.tail.view).toBe('face')
      expect(m.layouts.tail.cuts.length).toBe(4)
      // Board B's inside face is untouched beside its fingers' shoulders.
      const r = resolveFinger(finger({ count: 9 }))
      const pin = m.pin.layers[0].region
      for (const k of [1, 3, 5, 7]) for (const t of [0.05, 0.3, 0.7, 0.95]) expect(R.contains(pin, { x: r.edges[k] + t * r.widths[k], y: 11.97 })).toBe(corners === 'round' ? t >= 0.3 && t <= 0.7 : true)
    })

  it('relief keeps board B square; round to match takes its shoulders', () => {
    const base = { count: 9, aCut: 'flat' as const, aBit: pickBit(6.35, 25) }
    const area = (corners: FingerDraft['fit']['corners']) => R.area(fingerJoint(finger({ ...base, fit: { ...DEFAULT_FIT.mm, corners } }), fmt).pin.layers[0].region)
    expect(area('round')).toBeLessThan(area('dogbone') - 0.5)
    expect(area('dogbone')).toBeCloseTo(area('tbone'), 1)
  })

  it('even count: a different board at each edge', () => {
    const r = resolveFinger(finger({ count: 6, start: 'b' }))
    expect(r.owner[0]).toBe('b')
    expect(r.owner[5]).toBe('a')
    expect(fingerJoint(finger({ count: 6, start: 'b' }), fmt).ok).toBe(true)
  })

  it('ratio, edge width and graduation shape the widths', () => {
    const r = resolveFinger(finger({ count: 9, ratio: 2 }))
    expect(r.widths[2] / r.widths[1]).toBeCloseTo(2, 5)
    const e = resolveFinger(finger({ count: 9, edgeWidth: 25 }))
    expect(e.widths[0]).toBe(25)
    expect(e.widths[8]).toBe(25)
    expect(e.fingerWidth).toBeCloseTo(100 / 7, 5)
    const g = resolveFinger(finger({ count: 9, graduate: 0.5 }))
    expect(g.widths[4]).toBeGreaterThan(g.widths[1])
    for (const d of [finger({ count: 9, ratio: 2 }), finger({ count: 9, edgeWidth: 25 }), finger({ count: 9, graduate: 0.5 })]) {
      const m = fingerJoint(d, fmt)
      expect(m.ok).toBe(true)
      expect(clash(m)).toBeLessThan(0.05)
    }
  })

  it('a set finger width: the edges take up the rest', () => {
    const r = resolveFinger(finger({ fingerWidth: 10 }))
    expect(r.widths[1]).toBeCloseTo(10, 6)
    expect(r.edgeWidth).toBeGreaterThanOrEqual(5)
    expect(r.edgeWidth).toBeLessThan(20)
    expect(sumOf(r.widths)).toBeCloseTo(150, 6)
  })

  it('caps the count where the bits still fit, and warns about deep sockets', () => {
    const r = resolveFinger(finger({ count: 999 }))
    expect(r.count).toBe(r.maxCount)
    expect(r.fits).toBe(true)
    const m = fingerJoint(finger({ count: 999 }), fmt)
    expect(m.ok).toBe(true)
    expect(m.warnings.some((w) => w.includes('fit'))).toBe(true)
    const deep = fingerJoint(finger({ aThick: 40, bBit: custom(6, 20) }), fmt)
    expect(deep.warnings.some((w) => w.includes('deeper'))).toBe(true)
  })

  it('imports two anchored groups', () => {
    const parts = jointParts(fingerJoint(finger({ count: 5 }), fmt))
    expect(parts.length).toBe(2)
    expect(parts[0].shapes[0].name).toBe('Board A · end')
    expect(parts[1].shapes.slice(1).every((s) => s.cut.type === 'pocket' && s.cut.depth === 12.5 && s.cut.offset === 0.1)).toBe(true)
  })
})

const sumOf = (xs: number[]) => xs.reduce((s, x) => s + x, 0)
