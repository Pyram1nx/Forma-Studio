import { describe, expect, it } from 'vitest'
import { hexToHsv, hsvToHex } from '../src/features/bitlibrary/hsv'
import { createBitLibrary, customBitFromInput, myColors, type CustomBitInput } from '../src/features/bitlibrary/library'
import { shadeBit, shadingKey, THUMB } from '../src/features/bitlibrary/renderBit'

const dovetail: CustomBitInput = { name: 'd', type: 'undercut', subtype: 'dovetail', diameter: 12.7, shankDiameter: 6.35, fluteLength: 12.7 }
const red = { color: '#cc2020', finish: 'matte' } as const

const reddish = (pixels: Uint8ClampedArray) => {
  let n = 0
  for (let i = 0; i < pixels.length; i += 4) if (pixels[i + 3] > 200 && pixels[i] > pixels[i + 1] * 2.5) n++
  return n
}

describe('custom bit body colour', () => {
  it.each(['dovetail', 't-slot'])('paints the %s body and changes the render key', (subtype) => {
    const plain = customBitFromInput({ ...dovetail, subtype }, 'custom-a')
    const painted = customBitFromInput({ ...dovetail, subtype, look: { body: red } }, 'custom-a')
    expect(reddish(shadeBit(plain, THUMB, true))).toBe(0)
    expect(reddish(shadeBit(painted, THUMB, true))).toBeGreaterThan(200)
    const polished = customBitFromInput({ ...dovetail, subtype, look: { body: { ...red, finish: 'polished' } } }, 'custom-a')
    expect(shadingKey(polished)).not.toBe(shadingKey(painted))
  })

  it('is ignored on cutters without a steel body', () => {
    const flat: CustomBitInput = { name: 'f', type: 'flat', diameter: 6, fluteLength: 20 }
    expect(shadingKey(customBitFromInput({ ...flat, look: { body: red } }, 'custom-f'))).toBe(shadingKey(customBitFromInput(flat, 'custom-f')))
  })

  it('lists the saved colours newest first, once each', () => {
    const store = createBitLibrary()
    for (const color of ['#111111', '#222222', '#111111']) store.getState().addCustomBit({ ...dovetail, look: { body: { color, finish: 'matte' } } })
    store.getState().addCustomBit(dovetail)
    expect(myColors(store.getState().custom)).toEqual(['#111111', '#222222'])
  })

  it('round-trips hex through HSV', () => {
    for (const hex of ['#000000', '#ffffff', '#cc2020', '#20cc7f', '#3344ee']) expect(hsvToHex(hexToHsv(hex))).toBe(hex)
  })
})
