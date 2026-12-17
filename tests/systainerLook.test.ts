// Customize's look for the Systainer: part colours and lid art (src/features/systainer/look.ts).
import { describe, expect, it } from 'vitest'
import { signedArea } from '../src/geometry/offset'
import type { Contour } from '../src/model/types'
import { polygonPen } from '../src/geometry/curves'
import { cssHex, flattenRelief, shapeAt, shapeColor, shapesIn, svgItems, type ReliefItem, type SvgArt } from '../src/features/systainer/lidRelief'
import { COLOR_PRESETS, presetFor } from '../src/features/systainer/colorPresets'
import { artBytes, MAX_ART_BYTES, MAX_SVG_BYTES, artFor, withShapeColors, type LidArtLayer, cleanLook, defaultArt, LID_FIELDS, partColor, snapBox, snapLines, withArt, withColor } from '../src/features/systainer/look'

describe('lid fields', () => {
  it('traces the top recess as measured: straight front, arced back peaking at y 8', () => {
    const { outline, x0, x1, y0, y1 } = LID_FIELDS.top
    const xs = outline.map((p) => p.x)
    const ys = outline.map((p) => p.y)
    expect(Math.min(...xs)).toBeCloseTo(x0, 3)
    expect(Math.max(...xs)).toBeCloseTo(x1, 3)
    expect(Math.min(...ys)).toBeCloseTo(y0, 3)
    expect(Math.max(...ys)).toBeCloseTo(y1, 1)
    // Counter-clockwise, as the decal's ShapeGeometry wants it.
    expect(signedArea(outline)).toBeGreaterThan(0)
    // The back edge is an arc: lower at the sides than on the centreline (measured x 100.9 at y 2).
    const backAt = (x: number) => Math.max(...outline.filter((p) => Math.abs(p.x - x) < 6).map((p) => p.y))
    expect(backAt(100)).toBeGreaterThan(1)
    expect(backAt(100)).toBeLessThan(3.5)
  })

  it('keeps the front panel field a plain rectangle left of the latch', () => {
    const f = LID_FIELDS.front
    expect(f.outline).toHaveLength(4)
    expect(f.x1).toBeLessThan(-95)
    expect(signedArea(f.outline)).toBeGreaterThan(0)
  })
})

describe('look', () => {
  it('drops anything malformed when read back', () => {
    const look = cleanLook({
      colors: { base: '#AABBCC', lid: 'red', handle: '#12345' },
      art: {
        top: [
          { id: 'a', kind: 'svg', svg: '<svg/>', aspect: 2, x: 0, y: 0, h: 10 },
          { id: 'b', kind: 'svg', x: 0, y: 0, h: 10 },
          { id: 'c', kind: 'forma', x: 0, y: 0, h: -1 },
        ],
        front: 'nope',
      },
    })
    expect(look?.colors).toEqual({ base: '#aabbcc' })
    expect(look?.art?.top?.map((l) => l.id)).toEqual(['a'])
    expect(look?.art?.front).toBeUndefined()
    expect(cleanLook(null)).toBeUndefined()
    expect(cleanLook({ colors: { lid: 'x' } })).toBeUndefined()
  })

  it('sets and resets colours, the pins following the base until picked', () => {
    let look = withColor(undefined, 'base', '#112233')
    expect(partColor(look, 'pins', true)).toBe('#112233')
    look = withColor(look, 'pins', '#FFAA00')
    expect(partColor(look, 'pins', true)).toBe('#ffaa00')
    look = withColor(withColor(look, 'pins', null), 'base', null)
    expect(look).toBeUndefined()
    expect(partColor(undefined, 'lid', false)).toBe('#c9ccd2')
  })

  it('defaults each field to the FORMA lettering, and an empty field stays empty', () => {
    expect(artFor(undefined, 'top')).toEqual(defaultArt('top'))
    const look = withArt(undefined, 'front', [])
    expect(artFor(look, 'front')).toEqual([])
    expect(artFor(look, 'top')).toEqual(defaultArt('top'))
    expect(withArt(look, 'front', null)).toBeUndefined()
  })
})

describe('snapping', () => {
  it('catches the nearest edge or centre within reach', () => {
    const { xs } = snapLines('front', [])
    // Left edge 1 mm in from the field's left: snaps out to it.
    expect(snapBox(-178, -150, xs, 2)).toEqual({ d: -1, at: -179 })
    // Centre near the field's centre.
    const mid = (LID_FIELDS.front.x0 + LID_FIELDS.front.x1) / 2
    expect(snapBox(mid - 10.5, mid + 9.5, xs, 2).at).toBeCloseTo(mid)
    // Out of reach: stays.
    expect(snapBox(-170, -150, xs, 2)).toEqual({ d: 0, at: null })
  })

  it('snaps to other art on the field', () => {
    const { ys } = snapLines('top', [{ x0: -10, x1: 10, y0: -40, y1: -20 }])
    expect(snapBox(-19.4, 0, ys, 1)).toEqual({ d: expect.closeTo(-0.6), at: -20 })
  })
})

describe('relief', () => {
  const sq = (x0: number, y0: number, x1: number, y1: number): Contour[] => [{ closed: true, pts: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }] }]
  const area = (cs: Contour[]) => Math.abs(cs.reduce((s, c) => s + signedArea(c.pts), 0))

  it('shows each paint only where nothing later covers it, clipped to the field', () => {
    const items: ReliefItem[] = [
      { paint: '#ff0000', region: sq(-20, -40, 20, -20) },
      { paint: '#0000ff', region: sq(0, -40, 40, -20) },
      // Hangs 10 mm off the field's left edge (x −117.5).
      { paint: '#ff0000', region: sq(-127.5, -40, -107.5, -20) },
    ]
    const out = flattenRelief('top', items)
    expect(out.map((p) => p.paint)).toEqual(['#ff0000', '#0000ff'])
    // Red: its left half (the rest is under blue) plus the part of the third square on the field.
    expect(area(out[0].region)).toBeCloseTo(20 * 20 + 10 * 20, 0)
    expect(area(out[1].region)).toBeCloseTo(40 * 20, 0)
  })

  it('places SVG shapes in the layer box, y flipped, fill then stroke', () => {
    const art: SvgArt = {
      vb: { x: 0, y: 0, w: 10, h: 10 },
      paths: [{ idx: 0, pen: [polygonPen([{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 5 }, { x: 0, y: 5 }])], fill: '#112233', fillRule: 'nonzero', stroke: '#445566', strokeWidth: 1 }],
    }
    const items = svgItems(art, { id: 's', kind: 'svg', svg: '', aspect: 1, x: 0, y: -50, h: 20 })
    expect(items.map((i) => i.paint)).toEqual(['#112233', '#445566'])
    // The viewBox's top-left quarter: x −10..0, y −50..−40 on the field.
    const pts = items[0].region.flatMap((c) => c.pts)
    expect(Math.min(...pts.map((p) => p.x))).toBeCloseTo(-10)
    expect(Math.max(...pts.map((p) => p.x))).toBeCloseTo(0)
    expect(Math.min(...pts.map((p) => p.y))).toBeCloseTo(-50)
    expect(Math.max(...pts.map((p) => p.y))).toBeCloseTo(-40)
    // A 1-unit stroke is 2 mm wide here.
    expect(area(items[1].region)).toBeGreaterThan(4 * 10 * 2 - 1)
  })

  it('reads computed colours as hex', () => {
    expect(cssHex('rgb(255, 0, 16)')).toBe('#ff0010')
    expect(cssHex('rgba(0, 0, 0, 0)')).toBeNull()
    expect(cssHex('none')).toBeNull()
  })
})

describe('shape colours', () => {
  const sqPen = (x0: number, y0: number, x1: number, y1: number) => polygonPen([{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }])
  const art: SvgArt = {
    vb: { x: 0, y: 0, w: 10, h: 10 },
    paths: [
      { idx: 0, pen: [sqPen(0, 0, 10, 10)], fill: '#ffffff', fillRule: 'nonzero', stroke: null, strokeWidth: 0 },
      { idx: 2, pen: [sqPen(2, 2, 4, 4)], fill: '#112233', fillRule: 'nonzero', stroke: '#445566', strokeWidth: 0.5 },
    ],
  }
  // 20 mm square centred on (0, −50): viewBox unit = 2 mm, y flipped.
  const layer: LidArtLayer = { id: 's', kind: 'svg', svg: '', aspect: 1, x: 0, y: -50, h: 20 }

  it('repaints a picked shape, fill and stroke, and resets it', () => {
    const l = withShapeColors(layer, [2], '#DB011C')
    expect(l.colors).toEqual({ 2: '#db011c' })
    expect(svgItems(art, l).map((i) => i.paint)).toEqual(['#ffffff', '#db011c', '#db011c'])
    expect(shapeColor(art.paths[0], l)).toBe('#ffffff')
    expect(withShapeColors(l, [2], null).colors).toBeUndefined()
  })

  it('keeps picked colours through storage, dropping bad ones', () => {
    const look = cleanLook({ art: { top: [{ ...layer, colors: { 2: '#AABBCC', x: '#000000', 3: 'red' } }] } })
    expect(look?.art?.top?.[0].colors).toEqual({ 2: '#aabbcc' })
  })

  it('picks the topmost shape under a point, and boxes whole shapes', () => {
    // viewBox (3, 3) → field (−10 + 6, −40 − 6).
    expect(shapeAt(art, layer, { x: -4, y: -46 })?.idx).toBe(2)
    expect(shapeAt(art, layer, { x: 8, y: -58 })?.idx).toBe(0)
    expect(shapeAt(art, layer, { x: 30, y: -50 })).toBeNull()
    // A box round the small square (field x −6..−2, y −48..−44) takes it alone.
    expect(shapesIn(art, layer, { x0: -7, x1: -1, y0: -49, y1: -43 }).map((p) => p.idx)).toEqual([2])
  })
})

describe('colour presets', () => {
  it('are well-formed and include the Systainer and brand colours', () => {
    const all = COLOR_PRESETS.flatMap((g) => g.colors)
    for (const c of all) expect(c.hex).toMatch(/^#[0-9a-f]{6}$/)
    expect(new Set(all.map((c) => c.name)).size).toBe(all.length)
    for (const n of ['Systainer grey', 'Systainer black', 'Festool green', 'Makita teal', 'DeWalt yellow', 'Milwaukee red', 'Metabo green']) expect(all.some((c) => c.name === n)).toBe(true)
    expect(presetFor('#008C95')?.name).toBe('Makita teal')
  })
})

describe('stored art size', () => {
  it('counts the uploaded art a design holds', () => {
    const svg = (n: number) => ({ id: String(n), kind: 'svg' as const, svg: 'x'.repeat(n), aspect: 1, x: 0, y: 0, h: 10 })
    expect(artBytes({ art: { top: [svg(1000), { id: 'f', kind: 'forma', x: 0, y: 0, h: 5 }], front: [svg(500)] } })).toBe(1500)
    expect(artBytes(undefined)).toBe(0)
    expect(MAX_SVG_BYTES).toBeLessThanOrEqual(MAX_ART_BYTES)
  })

  it('pairs each brand colour with its second colour', () => {
    const brands = COLOR_PRESETS.flatMap((g) => g.colors).filter((c) => c.brand)
    for (const b of ['Bosch', 'DeWalt', 'Milwaukee', 'Makita', 'Hilti', 'Metabo']) expect(brands.filter((c) => c.brand === b).length).toBeGreaterThanOrEqual(2)
    // A brand's colours sit together.
    const order = brands.map((c) => c.brand)
    for (const b of new Set(order)) expect(order.lastIndexOf(b) - order.indexOf(b) + 1).toBe(order.filter((x) => x === b).length)
    const hexes = COLOR_PRESETS.flatMap((g) => g.colors).map((c) => c.hex)
    expect(new Set(hexes).size).toBe(hexes.length)
  })
})

describe('lid logo library', () => {
  it('lists each logo once, with its file in public/images/lid-logos and where it came from', async () => {
    const { existsSync } = await import('node:fs')
    const { LID_LOGOS } = await import('../src/features/systainer/lidLogos')
    expect(LID_LOGOS.length).toBeGreaterThan(0)
    expect(new Set(LID_LOGOS.map((l) => l.id)).size).toBe(LID_LOGOS.length)
    for (const l of LID_LOGOS) {
      expect(existsSync(`public/images/lid-logos/${l.file}`)).toBe(true)
      expect(l.source && l.license).toBeTruthy()
    }
  })
})
