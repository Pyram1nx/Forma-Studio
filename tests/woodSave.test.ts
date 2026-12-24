import { describe, expect, it } from 'vitest'
import { DEFAULT_WOOD, packWood, readWood, WOODS } from '../src/features/carve3d/wood'
import { mergeWoods } from '../src/storage/mergeWoods'

describe('saved woods', () => {
  it('saves nothing for the default and only the name for a preset', () => {
    expect(packWood(undefined)).toBeUndefined()
    expect(packWood(DEFAULT_WOOD)).toBeUndefined()
    expect(JSON.stringify(packWood(WOODS[1]))).toBe('{"species":"Black walnut"}')
  })

  it('saves only what was changed, and reads it back whole', () => {
    const edited = { ...WOODS[1], angle: 30, finish: 'gloss' as const }
    expect(packWood(edited)).toEqual({ species: 'Black walnut', angle: 30, finish: 'gloss' })
    const all = [...WOODS, edited, { ...WOODS[5], species: 'My pine', seed: 7 }, { ...DEFAULT_WOOD, cut: 'end' as const }]
    for (const w of all) {
      expect(readWood(JSON.parse(JSON.stringify(packWood(w) ?? null)))).toEqual(w)
      expect(JSON.stringify(packWood(w) ?? null).length).toBeLessThan(250)
    }
  })

  it('still reads a wood saved whole', () => {
    expect(readWood(JSON.parse(JSON.stringify(WOODS[3])))).toEqual(WOODS[3])
  })

  it('merges presets saved on two devices', () => {
    const w = (species: string, angle = 0) => ({ species, angle })
    const merge = (b: object[] | null, m: object[], t: object[]) => JSON.parse(mergeWoods(b && JSON.stringify(b), JSON.stringify(m), JSON.stringify(t)))
    expect(merge(null, [w('a')], [w('b')])).toEqual([w('a'), w('b')])
    // Deleted here; deleted there; changed there; changed here.
    expect(merge([w('a'), w('b')], [w('b')], [w('a'), w('b')])).toEqual([w('b')])
    expect(merge([w('a'), w('b')], [w('a'), w('b')], [w('a')])).toEqual([w('a')])
    expect(merge([w('a')], [w('a')], [w('a', 5)])).toEqual([w('a', 5)])
    expect(merge([w('a')], [w('a', 9)], [w('a', 5)])).toEqual([w('a', 9)])
    expect(merge([w('a')], [], [w('a', 5)])).toEqual([w('a', 5)])
  })
})
