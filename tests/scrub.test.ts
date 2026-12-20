import { describe, expect, it } from 'vitest'
import { atEdge, lockedDx, mirrorSlide, scrubMove, scrubStep, scrubTravel, wrapX } from '../src/ui/scrub'
import { takeScrubSnapshot } from '../src/state/scrubRestore'
import { useStore } from '../src/state/store'
import { resizeSelection, selectionBBox } from '../src/editor/ops'
import { createBasic } from '../src/editor/shapeFactory'

describe('scrubbing a number field', () => {
  it('slides up to the right and down to the left', () => {
    expect(scrubMove(10, 4, false, scrubStep('mm')).value).toBe(12)
    expect(scrubMove(10, -4, false, scrubStep('mm')).value).toBe(8)
  })

  it('moves a tenth as fast with Shift, and keeps its place when Shift changes mid-drag', () => {
    const step = scrubStep('mm')
    const fine = scrubMove(10, scrubTravel(4, true), true, step)
    expect(fine.value).toBe(10.2)
    expect(scrubMove(fine.raw, scrubTravel(4, false), false, step).value).toBe(12)
  })

  it('adds up slow movement smaller than one step', () => {
    const step = scrubStep('count')
    let raw = 3
    let value = 3
    for (let i = 0; i < 10; i++) ({ raw, value } = scrubMove(raw, 1, false, step))
    expect(value).toBe(4)
  })

  it('locks the pointer only when heading into a side of the window', () => {
    expect(atEdge(500, 8, 1000)).toBe(false)
    expect(atEdge(990, 8, 1000)).toBe(true)
    expect(atEdge(990, -8, 1000)).toBe(false)
    expect(atEdge(10, -8, 1000)).toBe(true)
  })

  it('drops the wild jumps reported while locked', () => {
    expect(lockedDx(12, 8)).toBe(12)
    expect(lockedDx(120, 90)).toBe(120)
    expect(lockedDx(640, 8)).toBe(0)
    expect(lockedDx(-640, 0)).toBe(0)
    expect(lockedDx(-90, 8)).toBe(0)
    expect(lockedDx(-6, 8)).toBe(-6)
    // A real quick turn is only held back for its first movement.
    expect(lockedDx(-90, -90)).toBe(-90)
  })

  it('flips once each time a size slides through zero', () => {
    expect(mirrorSlide(3, 1)).toEqual({ size: 3, sign: 1, flip: false })
    expect(mirrorSlide(0, 1)).toEqual({ size: 0, sign: 1, flip: false })
    expect(mirrorSlide(-2, 1)).toEqual({ size: 2, sign: -1, flip: true })
    expect(mirrorSlide(-4, -1)).toEqual({ size: 4, sign: -1, flip: false })
    expect(mirrorSlide(0, -1)).toEqual({ size: 0, sign: -1, flip: false })
    expect(mirrorSlide(1, -1)).toEqual({ size: 1, sign: 1, flip: true })
  })

  it('brings a shape back from the smallest size, mirrored or not', () => {
    const shape = createBasic('rect', 0, 0)
    useStore.getState().addShapes([shape])
    const size = () => {
      const b = selectionBBox(useStore.getState().doc.shapes.filter((s) => s.id === shape.id))!
      return [b.maxX - b.minX, b.maxY - b.minY]
    }
    const [w, h] = size()
    resizeSelection([shape.id], 0.01, (h * 0.01) / w, 'mc')
    resizeSelection([shape.id], -w, h, 'mc')
    const [w2, h2] = size()
    expect(w2).toBeCloseTo(w, 6)
    expect(h2).toBeCloseTo(h, 6)
  })

  it('wraps the drawn cursor round the window', () => {
    expect(wrapX(1030, 1000)).toBe(30)
    expect(wrapX(-30, 1000)).toBe(970)
  })

  it('puts the design and its undo history back after a cancelled drag', () => {
    const restore = takeScrubSnapshot()
    const { doc, past, dirty } = useStore.getState()
    useStore.getState().checkpoint()
    useStore.setState({ doc: { ...doc, name: 'dragged' }, dirty: true })
    restore()
    expect(useStore.getState().doc).toBe(doc)
    expect(useStore.getState().past).toBe(past)
    expect(useStore.getState().dirty).toBe(dirty)
  })

  it('keeps counts whole with Shift', () => {
    expect(Number.isInteger(scrubMove(3, scrubTravel(27, true), true, scrubStep('count')).value)).toBe(true)
  })
})
