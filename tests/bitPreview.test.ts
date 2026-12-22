import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { BITS } from '../src/features/carve3d/bits'
import BitPreview, { BitMeasurements } from '../src/features/bitlibrary/BitPreview'

describe('bit preview dimensions', () => {
  const bit = BITS.find((b) => b.id === 'SF1-8-6F3')!

  it('starts with the full-resolution canvas and a measurement toggle that cannot submit the form', () => {
    const html = renderToStaticMarkup(createElement(BitPreview, { bit, units: 'mm' }))
    expect(html).toContain('aria-label="Show measurements"')
    expect(html).toContain('aria-pressed="false"')
    expect(html).toContain('type="button"')
    expect(html).toContain('<canvas width="840" height="720" class="bl-form__preview-img"')
    expect(html).toContain('class="bl-dim"')
  })

  it('points to features with inline values without a second image, badges or a footer', () => {
    const html = renderToStaticMarkup(createElement(BitMeasurements, { bit, units: 'mm' }))
    const values = [['Overall length', 80], ['Shank Ø', 8], ['Cutter Ø', 6], ['Cutter length', 30], ['Usable length', 45]]
    values.forEach(([label, mm]) => {
      expect(html).toContain(`>${label}</text>`)
      expect(html).toContain(`>${mm} mm</text>`)
    })
    expect(html).toContain('bl-dim__line')
    expect(html).not.toMatch(/<image|<dl|bl-dim__badge|bl-dim__key|NaN/)
    const imperial = renderToStaticMarkup(createElement(BitMeasurements, { bit, units: 'in' }))
    expect(imperial).toContain('1.772 in')
  })

  it('does not present temporary drawing dimensions as measured values', () => {
    const html = renderToStaticMarkup(createElement(BitMeasurements, {
      bit: { ...bit, usableLength: null, overallLength: null, maxDepth: null },
      units: 'mm', draft: { diameter: null, shank: null, flute: null },
    }))
    expect(html).not.toContain(' mm</text>')
    expect(html).not.toContain('Cutter Ø')
  })

  it('shows the specific details of a custom tool in the same overlay', () => {
    const taper = BITS.find((b) => b.type === 'taperedball')!
    const html = renderToStaticMarkup(createElement(BitMeasurements, {
      bit: { ...taper, look: { helixAngle: 24 } }, units: 'mm', detail: true,
    }))
    expect(html).toContain('Tip radius')
    expect(html).toContain('Included angle')
    expect(html).toContain('24°')
  })

  it.each([['SF1-8-TSC', 1], ['SF1-8-REC', 2]] as const)('labels blades on %s', (id, count) => {
    const tool = BITS.find(b => b.id === id)!
    const html = renderToStaticMarkup(createElement(BitMeasurements, { bit: tool, units: 'mm' }))
    expect(html).toContain('>Blades</text>')
    expect(html).toContain(`>${count}</text>`)
    expect(html).not.toContain('Flutes')
  })
})
