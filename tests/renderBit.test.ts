import { describe, expect, it } from 'vitest'
import { BITS } from '../src/features/carve3d/bits'
import { customBitFromInput } from '../src/features/bitlibrary/library'
import { FULL, THUMB, framing, lookOf, shadeBit, shadePreview, shadingKey, type RenderSize } from '../src/features/bitlibrary/renderBit'
import { bitProfile } from '../src/features/bitlibrary/bitProfile'

const SMALL: RenderSize = { width: 205, height: 180 }

/** Columns (x) that are not background in one pixel row. */
function span(px: Uint8ClampedArray, w: number, y: number): [number, number] | null {
  let lo = -1
  let hi = -1
  for (let x = 0; x < w; x++) {
    if (px[(y * w + x) * 4] < 250) {
      if (lo < 0) lo = x
      hi = x
    }
  }
  return lo < 0 ? null : [lo, hi]
}

describe('metallic bit renderer', () => {
  it('keeps the entire T-slot insert bare, including its leg, and paints only the steel', () => {
    const ref = BITS.find(b => b.id === 'SF1-8-TSC')!
    const body = { color: '#ed7316', finish: 'polished' as const }
    const single = { ...ref, look: { body } }
    const pair = { ...single, flutes: 2 }
    const { top, scale } = framing(single, FULL)
    const first = shadePreview(single)
    // Sample at physical positions relative to the tip. Orange distinguishes
    // the body from carbide regardless of studio reflections.
    const orange = (pixels: Uint8ClampedArray, x: number, h: number) => {
      const i = (Math.floor(top + h * scale) * FULL.width + Math.floor(FULL.width / 2 + x * scale)) * 4
      expect(pixels[i + 3]).toBe(255)
      return pixels[i] - pixels[i + 2] > 45
    }
    expect(lookOf(single).flutes).toBe(1)
    expect(orange(first, -4, 2)).toBe(false)
    for (const h of [2, 4.8, 5.2, 8, 12.7]) expect(orange(first, -2, h)).toBe(false)
    expect(orange(first, 4, 2)).toBe(true)
    expect(orange(first, 2, 9)).toBe(true)
    expect(orange(first, -2, 14)).toBe(true)
    expect(orange(first, 0, 23)).toBe(false)
    expect(shadingKey(pair)).not.toBe(shadingKey(single))
    // The incremental renderer writes in place. Keep the reference for comparison.
    const second = shadePreview(pair, { bit: single, pixels: first.slice() })
    for (const sign of [-1, 1]) {
      expect(orange(second, sign * 5.08, 2)).toBe(false)
      expect(orange(second, sign * 2.36, 8)).toBe(false)
      expect(orange(second, sign * 3, 2)).toBe(true)
    }
    const third = shadePreview({ ...pair, flutes: 3 })
    expect(orange(second, 1.25, 8)).toBe(true)
    expect(orange(third, 1.25, 8)).toBe(false)

    // Compare the inner and outer face and the stem in mm. Average over
    // several rows to keep the brushed grain out of the comparison.
    const tone = (pixels: Uint8ClampedArray, x: number, h: number) => {
      const col = Math.floor(FULL.width / 2 + x * scale)
      const row = Math.floor(top + h * scale)
      let total = 0
      for (let y = row; y < row + 10; y++) total += pixels[(y * FULL.width + col) * 4 + 1]
      return total / 10
    }
    const inner = tone(first, -2, 2)
    const outer = tone(first, -4.4, 2)
    const stem = tone(first, -2, 8)
    expect(outer - inner).toBeGreaterThan(25)
    const checkFinish = (pixels: Uint8ClampedArray, a: number, b: number, leg: number) => {
      expect(Math.abs(tone(pixels, a, 2) - inner)).toBeLessThan(14)
      expect(Math.abs(tone(pixels, b, 2) - outer)).toBeLessThan(14)
      expect(Math.abs(tone(pixels, leg, 8) - stem)).toBeLessThan(14)
    }
    checkFinish(second, -4.95, -5.2, -2.32)
    checkFinish(second, 4.4, 5.1, 2.26)
    checkFinish(third, 2.3, 2.95, 1.25)
  })

  it('keeps both engraving angle limits visible with a sharp tip', () => {
    const ref = BITS.find(b => b.id === 'SE1-2500-V60E')!
    const { top, scale } = framing(ref, THUMB)
    const at = (Math.floor(top + 2 * scale) * THUMB.width + THUMB.width / 2) * 4 + 3
    for (const angle of [0, 180]) {
      const bit = customBitFromInput({ ...ref, subtype: 'engraving', angle }, 'engraving')
      expect(bit.angle).toBe(angle)
      const pixels = shadeBit(bit, THUMB, true)
      expect(pixels[at]).toBeGreaterThan(100)
      expect(pixels[at + 4 * 10]).toBe(angle === 0 ? 0 : 255)
    }
  })

  it('renders the coving preset with a circular cutting edge, a steel body and no spiral', () => {
    const bit = BITS.find(b => b.id === 'SF1-8-REC')!
    expect(bit).toMatchObject({ diameter: 19.4, fluteLength: 11, overallLength: 41, shankDiameter: 8, flutes: 2 })
    expect(bit.inferred).toContain('tipRadius')
    const shape = bitProfile(bit)
    expect(shape.at(0)).toBe(0)
    expect(shape.at(4.85)).toBeCloseTo(9.7 * Math.sqrt(0.75))
    expect(shape.at(11)).toBeCloseTo(9.7)
    expect(shape.at(shape.shaftStart)).toBe(4)
    const custom = customBitFromInput({ ...bit, look: { body: { color: '#ec6711', finish: 'matte' } } }, 'custom-cove')
    expect(lookOf(custom).direction).toBe(0)
    const pixels = shadeBit(custom, FULL, true)
    const { top, scale } = framing(custom, FULL)
    const row = (Math.floor(top + 10 * scale) * FULL.width + FULL.width / 2) * 4
    expect(pixels[row] - pixels[row + 2]).toBeGreaterThan(100)
    for (const off of [-9.3, 9.3]) {
      const i = row + 4 * Math.round(off * scale)
      expect(pixels[i + 3]).toBe(255)
      expect(Math.abs(pixels[i] - pixels[i + 2])).toBeLessThan(12)
    }
    const ball = { ...custom, subtype: 'ball nose' }
    const updated = shadePreview(custom, { bit: ball, pixels: shadePreview(ball) })
    expect(updated.every((v, i) => v === pixels[i])).toBe(true)
  })

  it('draws the 6 × 30 cutter with a 15 mm neck before the 8 mm shank', () => {
    const bit = BITS.find((b) => b.id === 'SF1-8-6F3')!
    expect(bit).toMatchObject({ fluteLength: 30, usableLength: 45, overallLength: 80 })
    const profile = bitProfile(bit)
    expect(profile.at(45)).toBe(3)
    expect(profile.at(45.85)).toBeCloseTo(3.5)
    const { top, scale } = framing(bit, FULL)
    const px = shadeBit(bit, FULL, true)
    const widthAt = (mm: number) => {
      let width = 0
      const row = Math.floor(top + scale * mm) * FULL.width
      for (let x = 0; x < FULL.width; x++) if (px[(row + x) * 4 + 3] > 128) width++
      return width
    }
    expect(widthAt(37)).toBe(Math.round(6 * scale))
    expect(widthAt(55)).toBe(Math.round(8 * scale))
  })

  it('matches the three-flute photo repeat and tightens the spiral without changing the crop', () => {
    const input = { name: '6 × 30', type: 'flat' as const, diameter: 6, shankDiameter: 8, fluteLength: 30,
      usableLength: 45, overallLength: 80, flutes: 3 }
    const bit = customBitFromInput(input, 'custom-6x30')
    const tighter = customBitFromInput({ ...input, look: { helixAngle: 30 } }, 'custom-tight')
    expect(framing(tighter, FULL)).toEqual(framing(bit, FULL))
    expect(lookOf({ ...bit, look: { helix: 'straight', helixAngle: 30 } }).helixAngle).toBe(0)
    expect(lookOf({ ...bit, flutes: 2 }).helixAngle).toBe(30)
    // Measure the first repeat of the highlights in the rendered pixels, in cutter diameters.
    const repeat = (b: typeof bit) => {
      const pixels = shadeBit(b, FULL)
      const { top, scale } = framing(b, FULL)
      let best = Infinity
      let period = 0
      for (let shift = 70; shift < 190; shift++) {
        let error = 0
        for (let y = top + 18; y < top + 72; y += 2) {
          for (let x = -17; x <= 17; x += 2) {
            const i = (y * FULL.width + FULL.width / 2 + x) * 4 + 1
            error += Math.abs(pixels[i] - pixels[i + shift * FULL.width * 4])
          }
        }
        if (error < best) { best = error; period = shift }
      }
      return period / (scale * bit.diameter)
    }
    expect(repeat(bit)).toBeCloseTo(3.04, 1)
    expect(repeat(tighter)).toBeCloseTo(1.81, 1)
  })

  it('lets the gallery background show through, including at the shadow and antialiased edge', () => {
    const bit = BITS.find((b) => b.id === 'SE1-2500-1000C')!
    const white = shadeBit(bit, SMALL)
    const alpha = shadeBit(bit, SMALL, true)
    expect(alpha[3]).toBe(0)
    expect(alpha[((SMALL.height - 1) * SMALL.width + 102) * 4 + 3]).toBe(255)
    let partial = 0
    let error = 0
    for (let i = 0; i < alpha.length; i += 4) {
      const a = alpha[i + 3] / 255
      if (a > 0 && a < 1) partial++
      const onWhite = alpha[i + 1] * a + 255 * (1 - a)
      error = Math.max(error, Math.abs(onWhite - white[i + 1]))
    }
    expect(partial).toBeGreaterThan(0)
    expect(error).toBeLessThan(3)
  })

  it('shows the dovetail side angle and the T-slot head, neck and flared collar', () => {
    const dove = BITS.find((b) => b.id === 'SF1-8-DC15')!
    const slot = BITS.find((b) => b.id === 'SF1-8-TSC')!
    const d = bitProfile(dove)
    const t = bitProfile(slot)
    expect(d.at(0)).toBeCloseTo(6.9)
    expect(d.at(13.5)).toBeCloseTo(6.9 - 13.5 * Math.tan(Math.PI / 12))
    expect(t.at(4.99)).toBe(5.25)
    expect(t.at(5.01)).toBe(2.5)
    expect(t.at(13)).toBe(2.5)
    expect(t.at(t.shaftStart - 1)).toBeGreaterThan(4)
    expect(t.at(t.shaftStart)).toBe(4)
    for (const bit of [dove, slot]) {
      const px = shadeBit(bit, THUMB, true)
      const widthAt = (y: number) => {
        let w = 0
        for (let x = 0; x < THUMB.width; x++) if (px[(y * THUMB.width + x) * 4 + 3] > 128) w++
        return w
      }
      expect(widthAt(bit === dove ? 131 : 108)).toBeGreaterThan(widthAt(THUMB.height - 1))
      expect(widthAt(bit === dove ? 184 : 150)).toBeLessThan(widthAt(THUMB.height - 1))
    }
  })

  it.each([[16, 8], [8, 16]])('draws all three shoulders from Ø%i to Ø%i', (diameter, shankDiameter) => {
    const input = { name: 'Test', type: 'flat' as const, diameter, shankDiameter, fluteLength: 16 }
    const profiles = (['straight', 'chamfer', 'fillet'] as const).map((shoulder) =>
      bitProfile(customBitFromInput({ ...input, look: { shoulder } }, 'custom-test')))
    const [straight, chamfer, fillet] = profiles
    expect(straight.at(16)).toBe(diameter / 2)
    expect(straight.at(16.001)).toBe(shankDiameter / 2)
    expect(chamfer.at(19.4)).toBeCloseTo(6)
    expect(fillet.at(18)).toBeCloseTo(8 - Math.sqrt(12))
    for (const profile of profiles) expect(profile.at(24)).toBe(shankDiameter / 2)
  })

  it('draws a metallic bit on white, tip up, shank off the bottom', () => {
    const bit = BITS.find((b) => b.id === 'SE1-2500-1000C')!
    const px = shadeBit(bit, SMALL)
    expect(px.length).toBe(SMALL.width * SMALL.height * 4)
    expect(span(px, SMALL.width, 2)).toBeNull() // air above the tip
    const bottom = span(px, SMALL.width, SMALL.height - 1)!
    expect(bottom).not.toBeNull()
    // Centred, with visible reflections even in a small preview.
    expect((bottom[0] + bottom[1]) / 2).toBeCloseTo(SMALL.width / 2, -1)
    const values = new Set<number>()
    for (let x = bottom[0]; x <= bottom[1]; x++) values.add(px[((SMALL.height - 1) * SMALL.width + x) * 4])
    expect(values.size).toBeGreaterThan(4)
  })

  it('follows the profile: a V-bit narrows to a point at the tip', () => {
    const v = BITS.find((b) => b.type === 'vbit')!
    const px = shadeBit(v, SMALL)
    const top = Math.floor(SMALL.height * 0.25) + 3
    const near = span(px, SMALL.width, top)!
    const far = span(px, SMALL.width, top + 30)!
    expect(near[1] - near[0]).toBeLessThan(far[1] - far[0])
  })

  it.each([FULL, THUMB])('keeps the photographed shank reflections at $width px', (size) => {
    const bit = customBitFromInput({ name: 'Flat', type: 'flat', diameter: 6.35, fluteLength: 25.4 }, 'custom-flat')
    const px = shadeBit(bit, size)
    // Offsets and green-channel levels sampled on the SE1-2500-1000C shank.
    // Average several rows to allow for grain and subpixel alignment.
    const band = (offset: number) => {
      const x = size.width / 2 + Math.floor(offset * size.width / 840)
      let total = 0
      for (let y = size.height - 20; y < size.height; y++) total += px[(y * size.width + x) * 4 + 1]
      return total / 20
    }
    for (const [offset, level] of [[-24, 162], [-5, 115], [4, 216], [19, 58], [28, 156]]) {
      expect(Math.abs(band(offset) - level)).toBeLessThan(20)
    }
  })

  it('matches the warm steel and the contrast across the spiral in the quarter-inch photo', () => {
    const bit = BITS.find((b) => b.id === 'SE1-2500-1000C')!
    const px = shadeBit(bit, FULL)
    // This strip stays inside the silhouette throughout a full flute turn.
    const levels: number[] = []
    let warmth = 0
    for (let y = 200; y < 450; y++) {
      for (let x = FULL.width / 2 - 14; x < FULL.width / 2 + 14; x++) {
        const i = (y * FULL.width + x) * 4
        levels.push(px[i + 1])
        warmth += px[i] - px[i + 2]
      }
    }
    levels.sort((a, b) => a - b)
    // Photo percentiles allow some latitude for the rotation of the flute.
    for (const [fraction, level] of [[0.1, 112], [0.5, 160], [0.9, 227]]) {
      expect(Math.abs(levels[Math.floor(fraction * levels.length)] - level)).toBeLessThan(20)
    }
    expect(Math.abs(warmth / levels.length - 12)).toBeLessThan(4)
  })

  it('gold finish is warmer than bare carbide', () => {
    const mk = (finish: 'carbide' | 'gold') =>
      customBitFromInput({ name: 'x', type: 'flat', diameter: 6, fluteLength: 20, look: { finish } }, 'custom-x')
    const mean = (px: Uint8ClampedArray, ch: number) => {
      let s = 0
      let n = 0
      for (let i = 0; i < px.length; i += 4) {
        if (px[i] >= 250 && px[i + 2] >= 250) continue
        s += px[i + ch]
        n++
      }
      return s / n
    }
    const gold = shadeBit(mk('gold'), SMALL)
    const steel = shadeBit(mk('carbide'), SMALL)
    expect(mean(gold, 0) - mean(gold, 2)).toBeGreaterThan(mean(steel, 0) - mean(steel, 2) + 20)
  })
})
