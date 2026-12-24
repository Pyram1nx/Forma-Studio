// Customize's brand presets (src/features/systainer/brandPresets.ts) and the lid logo library
// they draw on (lidLogos.ts, public/images/lid-logos).
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { BRAND_PRESETS, inkFor, logoBox, presetColors, presetOf, searchPresets } from '../src/features/systainer/brandPresets'
import { LID_LOGOS } from '../src/features/systainer/lidLogos'
import { cleanLook, LID_FIELDS, LOOK_PARTS, MAX_SVG_BYTES, roundSvgNumbers } from '../src/features/systainer/look'
import { elementPen, UNIT_MM } from '../src/io/svgSource'
import { flattenPen } from '../src/geometry/pen'
import { signedArea } from '../src/geometry/offset'

const LOGO_DIR = join(__dirname, '../public/images/lid-logos')
const HEX = /^#[0-9a-f]{6}$/

describe('lid logo library', () => {
  it('lists every file in the folder once', () => {
    const files = readdirSync(LOGO_DIR).filter((f) => f.endsWith('.svg'))
    expect(LID_LOGOS.map((l) => l.file).sort()).toEqual(files.sort())
    expect(new Set(LID_LOGOS.map((l) => l.id)).size).toBe(LID_LOGOS.length)
  })

  it('ships compact vector artwork for every logo', () => {
    for (const l of LID_LOGOS) {
      const svg = readFileSync(join(LOGO_DIR, l.file), 'utf8')
      expect(svg.length, l.id).toBeLessThan(MAX_SVG_BYTES)
      expect(svg, l.id).not.toMatch(/<(image|text)\b/)
      expect(svg, l.id).toContain('<path')
    }
  })

  it('keeps negative space in the relief of reverse-printed wordmarks', () => {
    // Each of these files consists of paths under one shared transform. Compare their areas in
    // that local frame, before any recolouring, so painting a slab the lid colour cannot hide it.
    for (const id of ['makita', 'metabo', 'hilti', 'hikoki', 'mirka', 'bott', 'stier', 'otto-chemie', 'dewalt']) {
      const svg = readFileSync(join(LOGO_DIR, id + '.svg'), 'utf8')
      expect(svg, id).not.toMatch(/<(rect|polygon)\b/)
      const outlines = [...svg.matchAll(/\sd="([^"]+)"/g)].flatMap(([, d]) =>
        elementPen('path', (k) => k === 'd' ? d : null, UNIT_MM.px).map((c) => flattenPen(c).pts),
      )
      const pts = outlines.flat()
      const xs = pts.map((p) => p.x)
      const ys = pts.map((p) => p.y)
      const box = (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys))
      const largest = Math.max(...outlines.map((c) => Math.abs(signedArea(c))))
      expect(largest, id).toBeGreaterThan(0)
      expect(largest / box, id).toBeLessThan(0.8)
    }
  })

  it('preserves implicit coordinate separators in compact paths when saving lid art', () => {
    expect(roundSvgNumbers('M.25.375l1-.001-.2.5Z', 2)).toBe('M0.25 0.38l1 0-0.2 0.5Z')
  })

  it('says where each logo came from', () => {
    for (const l of LID_LOGOS) {
      expect(l.source, l.id).toBeTruthy()
      expect(l.license, l.id).toBeTruthy()
    }
  })
})

describe('brand presets', () => {
  it('have unique ids, real logos and plain colours', () => {
    expect(new Set(BRAND_PRESETS.map((p) => p.id)).size).toBe(BRAND_PRESETS.length)
    const logos = new Set(LID_LOGOS.map((l) => l.id))
    for (const p of BRAND_PRESETS) {
      expect(p.logo && logos.has(p.logo), `${p.id}'s logo`).toBe(true)
      expect(Object.values(p.ink?.map ?? {}), p.id).not.toContain('lid')
      for (const c of [p.base, p.lid, p.handle, p.latch]) if (c) expect(c, p.id).toMatch(HEX)
      for (const c of [p.ink?.all, ...Object.entries(p.ink?.map ?? {}).flat()]) if (c && c !== 'lid') expect(c, p.id).toMatch(HEX)
    }
  })

  it('matches the Shaper Origin case and green-handled Festool T-Loc variant', () => {
    const colors = (id: string) => presetColors(BRAND_PRESETS.find((p) => p.id === id)!)
    expect(colors('shaper')).toMatchObject({ base: '#282828', lid: '#f4f4f4', handle: '#f4f4f4', latch: '#f4f4f4' })
    expect(colors('festool')).toMatchObject({ handle: '#57a639', latch: '#57a639' })
    expect(colors('starmix')).toMatchObject({ handle: '#e2000f', latch: '#e2000f' })
    expect(inkFor(BRAND_PRESETS.find((p) => p.id === 'makita')!, '#ec1b24')).toBe('#ffffff')
  })

  it('colour every part, handle and catch falling back to the case', () => {
    const heco = BRAND_PRESETS.find((p) => p.id === 'heco')!
    const c = presetColors(heco)
    expect(Object.keys(c).sort()).toEqual(LOOK_PARTS.map((p) => p.id).sort())
    expect(c.lid).toBe(heco.base)
    expect(c.handle).toBe(heco.handle)
    const plain = BRAND_PRESETS.find((p) => !p.handle && !p.latch && !p.lid)!
    expect(presetColors(plain).handle).toBe(plain.base)
    expect(presetColors(plain).latch).toBe(plain.base)
    // HiKOKI's HIT-CASE: a green lid on a black case.
    const hikoki = presetColors(BRAND_PRESETS.find((p) => p.id === 'hikoki')!)
    expect(hikoki.lid).not.toBe(hikoki.base)
  })

  it('recolours a logo by its own colours: the map, then all, with the lid for "lid"', () => {
    const p = { id: 't', brand: 'T', base: '#111111', ink: { all: '#ffffff', map: { '#ff0000': 'lid', '#00ff00': '#0000ff' } }, source: '' }
    expect(inkFor(p, '#FF0000')).toBe('#111111')
    expect(inkFor(p, '#00ff00')).toBe('#0000ff')
    expect(inkFor(p, '#123456')).toBe('#ffffff')
    expect(inkFor({ ...p, ink: undefined }, '#123456')).toBe('#123456')
  })

  it('fits the logo on the lid top, centred and inside the field', () => {
    const f = LID_FIELDS.top
    for (const aspect of [0.5, 1, 2.5, 8]) {
      const b = logoBox(aspect)
      expect(b.x).toBe(0)
      expect(b.h * aspect).toBeLessThanOrEqual(f.x1 - f.x0)
      expect(b.y - b.h / 2).toBeGreaterThanOrEqual(f.y0)
      expect(b.y + b.h / 2).toBeLessThanOrEqual(f.y1)
    }
  })

  it('search ignores case and accents and finds product lines', () => {
    expect(searchPresets('wurth').map((p) => p.id)).toContain('wuerth')
    expect(searchPresets('LAGLER').map((p) => p.id)).toContain('laegler')
    expect(searchPresets('makpac').map((p) => p.id)).toEqual(['makita'])
    expect(searchPresets('  ')).toHaveLength(BRAND_PRESETS.length)
    expect(searchPresets('zzzz')).toHaveLength(0)
  })

  it('knows the preset a look still is, and stops once a colour is changed', () => {
    const ligna = BRAND_PRESETS.find((p) => p.id === 'lignatool')!
    const look = cleanLook({
      colors: presetColors(ligna),
      art: { top: [{ id: 'preset-lignatool', kind: 'svg', svg: '<svg/>', aspect: 9, x: 0, y: -60, h: 20 }], front: [] },
    })
    expect(presetOf(look)?.id).toBe('lignatool')
    expect(presetOf(cleanLook({ ...look, colors: { ...look!.colors, handle: '#123456' } }))).toBeUndefined()

    const heco = BRAND_PRESETS.find((p) => p.id === 'heco')!
    const withLogo = cleanLook({
      colors: presetColors(heco),
      art: { top: [{ id: 'preset-heco', kind: 'svg', svg: '<svg/>', aspect: 1.5, x: 0, y: -60, h: 40 }], front: [] },
    })
    expect(presetOf(withLogo)?.id).toBe('heco')
    expect(presetOf(undefined)).toBeUndefined()
  })
})
