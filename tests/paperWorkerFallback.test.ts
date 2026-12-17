// The trace pipeline must finish even when its worker never loads. Desktop webviews
// (older WebView2 runtimes, some WebKitGTK builds) and offline pages can leave a module
// worker hanging without an error event; the trace then has to move to the main thread.
import { afterEach, describe, expect, it, vi } from 'vitest'

/** A worker whose script never arrives: it never answers and never fails. */
class SilentWorker {
  static created = 0
  constructor() {
    SilentWorker.created++
  }
  addEventListener() {}
  removeEventListener() {}
  postMessage() {}
  terminate() {}
  onmessage = null
  onerror = null
}

/** A small filled square, 40×40 px, as an ink mask. */
function squareMask(w = 40, h = 40) {
  const m = new Uint8Array(w * h)
  for (let y = 10; y < 30; y++) for (let x = 10; x < 30; x++) m[y * w + x] = 1
  return m
}

describe('trace worker fallback', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.resetModules()
    SilentWorker.created = 0
  })

  it('vectorises on the main thread when the worker never loads', async () => {
    vi.stubGlobal('Worker', SilentWorker)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { runVector } = await import('../src/features/paper/pipeline')
    let done = false
    const job = runVector(squareMask(), 40, 40, 1, 'outline')
    void job.then(() => (done = true))
    // Before the load timeout nothing can have answered.
    await vi.advanceTimersByTimeAsync(4000)
    expect(done).toBe(false)
    // Past it, the main thread takes over and finishes the trace.
    await vi.advanceTimersByTimeAsync(2000)
    const r = await job
    expect(r.groups.length).toBe(1)
    expect(SilentWorker.created).toBe(1)
  })

  it('does not retry a worker that never loaded', async () => {
    vi.stubGlobal('Worker', SilentWorker)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { runVector } = await import('../src/features/paper/pipeline')
    const first = runVector(squareMask(), 40, 40, 1, 'outline')
    await vi.advanceTimersByTimeAsync(6000)
    vi.useRealTimers()
    await first
    // The second trace goes straight to the main thread, with no new worker and no wait.
    const r = await runVector(squareMask(), 40, 40, 1, 'outline')
    expect(r.groups.length).toBe(1)
    expect(SilentWorker.created).toBe(1)
  })

  it('detects the sheet on the main thread when the detect worker never loads', async () => {
    vi.stubGlobal('Worker', SilentWorker)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { Detector } = await import('../src/features/paper/detectClient')
    const d = new Detector()
    const rgba = new Uint8ClampedArray(64 * 48 * 4).fill(255)
    const job = d.detect(rgba, 64, 48, { kind: 'paper' }).catch((e: Error) => e)
    expect(d.busy).toBe(true)
    await vi.advanceTimersByTimeAsync(6000)
    expect(String(await job)).toContain('detect worker failed')
    // Live preview frames are not stuck behind it: the detector is free, and runs inline now.
    expect(d.busy).toBe(false)
    vi.useRealTimers()
    const r = await d.detect(new Uint8ClampedArray(64 * 48 * 4).fill(255), 64, 48, { kind: 'paper' })
    expect(r).toHaveProperty('found')
    d.dispose()
  })
})
