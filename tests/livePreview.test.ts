import { afterEach, describe, expect, it, vi } from 'vitest'
import { BITS, type Bit } from '../src/features/carve3d/bits'
import { livePreview } from '../src/features/bitlibrary/livePreview'
import type { PreviewRequest } from '../src/features/bitlibrary/previewWorker'
import { FULL, shadeBit, shadePreview, type BitPixels, type PreviewFrame } from '../src/features/bitlibrary/renderBit'

const bit = BITS.find(b => b.id === 'SF1-8-6F3')!

// Hold each request until the test completes it, transferring the underlying
// storage the way a browser worker would (the sender loses access).
class TestWorker {
  requests: PreviewRequest[] = []
  onmessage!: (event: { data: BitPixels }) => void
  onerror!: () => void
  terminate = vi.fn()
  postMessage(request: PreviewRequest, transfer: ArrayBuffer[]) {
    this.requests.push(structuredClone(request, { transfer }))
  }
  finish() {
    const request = this.requests.shift()!
    const pixels = shadePreview(request.bit, request.previous)
    this.onmessage({ data: structuredClone(pixels, { transfer: [pixels.buffer] }) })
  }
}

afterEach(() => vi.unstubAllGlobals())

describe('live bit rendering', () => {
  it('paints progress and goes straight to the last slider position using the same full-size buffer', () => {
    const worker = new TestWorker()
    vi.stubGlobal('Worker', vi.fn(function () { return worker }))
    const painted: number[] = []
    const preview = livePreview((tool, pixels) => {
      painted.push(tool.fluteLength)
      expect(pixels.length).toBe(FULL.width * FULL.height * 4)
    })
    preview.update(bit)
    for (let i = 1; i <= 50; i++) preview.update({ ...bit, fluteLength: 30 + i / 10 })
    expect(worker.requests).toHaveLength(1)
    worker.finish()
    expect(worker.requests[0].previous?.bit.fluteLength).toBe(30)
    expect(worker.requests[0].bit.fluteLength).toBe(35)
    worker.finish()
    expect(painted).toEqual([30, 35])
    expect(worker.requests).toHaveLength(0)
    preview.dispose()
    expect(worker.terminate).toHaveBeenCalledOnce()
  })

  it('skips metadata edits and only repaints the mark for an overall length edit', () => {
    const worker = new TestWorker()
    vi.stubGlobal('Worker', vi.fn(function () { return worker }))
    const paint = vi.fn()
    const preview = livePreview(paint)
    preview.update(bit)
    worker.finish()
    preview.update({ ...bit, name: 'Renamed', maxDepth: 10 })
    expect(paint).toHaveBeenCalledOnce()
    preview.update({ ...bit, overallLength: 90 })
    expect(paint).toHaveBeenCalledTimes(2)
    expect(paint.mock.calls[1][1]).toBe(paint.mock.calls[0][1])
    expect(worker.requests).toHaveLength(0)
    preview.dispose()
  })

  it('falls back to the full renderer on worker failure and cancels pending work on close', () => {
    const worker = new TestWorker()
    vi.stubGlobal('Worker', vi.fn(function () { return worker }))
    const schedule = vi.fn(() => 123)
    vi.stubGlobal('requestAnimationFrame', schedule)
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    const paint = vi.fn()
    const preview = livePreview(paint)
    preview.update(bit)
    worker.onerror()
    const final = { ...bit, diameter: 7 }
    preview.update(final)
    expect(schedule).toHaveBeenCalledOnce()
    const callback = vi.mocked(requestAnimationFrame).mock.calls[0][0]
    callback(0)
    expect(paint.mock.calls[0][0]).toBe(final)
    expect(paint.mock.calls[0][1].length).toBe(FULL.width * FULL.height * 4)
    preview.update(bit)
    preview.dispose()
    expect(cancelAnimationFrame).toHaveBeenCalledWith(123)
  })

  it('preserves every channel across incremental edits, including changes in scale and profile', () => {
    const taper = BITS.find(b => b.type === 'taperedball')!
    const edits: Bit[] = [
      bit, { ...bit, fluteLength: 20 }, { ...bit, shankDiameter: 4, look: { shoulder: 'straight' } },
      { ...bit, usableLength: 58 }, { ...bit, diameter: 7 }, { ...bit, look: { helixAngle: 45 } },
      taper, { ...taper, fluteLength: 19 }, BITS.find(b => b.subtype === 't-slot')!,
    ]
    let previous: PreviewFrame | undefined
    for (const tool of edits) {
      const pixels = shadePreview(tool, previous)
      const expected = shadeBit(tool, FULL, true)
      expect(pixels.every((value, i) => value === expected[i])).toBe(true)
      if (previous) expect(pixels).toBe(previous.pixels)
      previous = { bit: tool, pixels }
    }
  })
})
