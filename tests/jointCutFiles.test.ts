import { describe, expect, it } from 'vitest'
import { buildJointCutFiles } from '../src/features/dovetail/cutFiles'
import { DEFAULT_FIT, fingerJoint, pickBit } from '../src/features/dovetail/joints'

const fmt = (mm: number) => `${+mm.toFixed(2)} mm`

describe('joinery cut files', () => {
  const m = fingerJoint(
    { width: 150, aThick: 12, bThick: 12, count: 7, start: 'a', fingerWidth: null, ratio: 1, edgeWidth: null, graduate: 0, aCut: 'upright', aBit: pickBit(6.35, 13), bBit: pickBit(6.35, 13), fit: { ...DEFAULT_FIT.mm } },
    fmt,
  )
  const files = buildJointCutFiles(m, { baseName: 'Finger joint', units: 'mm' })
  const svgs = files.filter((f) => f.name.endsWith('.svg'))

  it('writes a cut sheet and an svg per board', () => {
    expect(files[0].name.endsWith('.txt')).toBe(true)
    expect(svgs.length).toBeGreaterThanOrEqual(2)
  })

  it('carries cut type, depth and the board outline as a guide', () => {
    for (const f of svgs) {
      expect(f.text).toContain('shaper:cutType="pocket"')
      expect(f.text).toMatch(/shaper:cutDepth="[\d.]+ in"/)
      expect(f.text).toContain('id="block"')
    }
  })

  it('shares one frame between the files of a board', () => {
    const frame = (t: string) => /viewBox="([^"]+)"/.exec(t)![1]
    const byBoard = new Map<string, Set<string>>()
    for (const f of svgs) {
      const board = f.name.split(' · ')[0].replace(/^\d+ /, '')
      byBoard.set(board, (byBoard.get(board) ?? new Set()).add(frame(f.text)))
    }
    for (const s of byBoard.values()) expect(s.size).toBe(1)
  })
})

describe('joinery anchor', () => {
  it('marks the board bottom-left corner in every file', () => {
    const m = fingerJoint(
      { width: 150, aThick: 12, bThick: 12, count: 7, start: 'a', fingerWidth: null, ratio: 1, edgeWidth: null, graduate: 0, aCut: 'upright', aBit: pickBit(6.35, 13), bBit: pickBit(6.35, 13), fit: { ...DEFAULT_FIT.mm } },
      fmt,
    )
    for (const f of buildJointCutFiles(m, { baseName: 'x', units: 'mm' }).filter((f) => f.name.endsWith('.svg'))) expect(f.text).toContain('id="anchor"')
  })
})
