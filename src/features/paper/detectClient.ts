// Runs sheet detection in its own worker (see detectWorker.ts), falling back to
// the main thread where workers are unavailable. Each Detector owns one worker
// and one job at a time: the live camera preview simply skips frames while a
// detection is still running, so work never queues up.
import { detectPaperRgba, type DetectOptions, type DetectResult } from './detect'
import type { DetectRequest } from './detectWorker'

/** How long the worker gets to load before detection moves to the main thread. */
const WORKER_LOAD_MS = 5000

export class Detector {
  private worker: Worker | null = null
  private broken = false
  /** True once the worker has said its script loaded (detectWorker.ts posts { ready }). */
  private loaded = false
  private loadTimer: ReturnType<typeof setTimeout> | undefined
  private nextId = 1
  private pending: { id: number; resolve: (r: DetectResult) => void; reject: (e: Error) => void } | null = null

  /** True while a detection is running. */
  get busy(): boolean {
    return this.pending !== null
  }

  private getWorker(): Worker | null {
    if (this.broken || typeof Worker === 'undefined') return null
    if (!this.worker) {
      try {
        this.worker = new Worker(new URL('./detectWorker.ts', import.meta.url), { type: 'module' })
        this.worker.onmessage = (e: MessageEvent) => {
          if (e.data?.ready) {
            this.loaded = true
            clearTimeout(this.loadTimer)
            return
          }
          const p = this.pending
          if (!p || e.data.id !== p.id) return
          this.pending = null
          if (e.data.ok) p.resolve(e.data.result)
          else p.reject(new Error(e.data.error))
        }
        this.worker.onerror = () => this.fail()
      } catch {
        this.broken = true
        return null
      }
    }
    return this.worker
  }

  /** The worker failed or never loaded: from now on detection runs on the main thread. */
  private fail(): void {
    clearTimeout(this.loadTimer)
    const p = this.pending
    this.pending = null
    this.broken = true
    this.worker?.terminate()
    this.worker = null
    p?.reject(new Error('detect worker failed'))
  }

  /** Detect the sheet in RGBA pixels. The buffer is transferred to the worker (do not reuse it). */
  detect(rgba: Uint8ClampedArray, w: number, h: number, opts: DetectOptions = {}): Promise<DetectResult> {
    const wk = this.getWorker()
    if (!wk) return Promise.resolve(detectPaperRgba(rgba, w, h, opts))
    this.cancel()
    const id = this.nextId++
    return new Promise<DetectResult>((resolve, reject) => {
      this.pending = { id, resolve, reject }
      // A worker whose script never arrives may never fire an error: don't wait forever.
      if (!this.loaded && this.loadTimer === undefined) this.loadTimer = setTimeout(() => !this.loaded && this.fail(), WORKER_LOAD_MS)
      const req: DetectRequest = { id, rgba, w, h, opts }
      wk.postMessage(req, [rgba.buffer])
    })
  }

  /**
   * Detect the sheet on a canvas (copies its pixels). If the worker fails, the
   * detection runs on the main thread instead.
   */
  async detectCanvas(c: HTMLCanvasElement, opts: DetectOptions = {}): Promise<DetectResult> {
    const ctx = c.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error('no 2d context')
    const grab = () => ctx.getImageData(0, 0, c.width, c.height).data
    try {
      return await this.detect(grab(), c.width, c.height, opts)
    } catch (err) {
      if (!this.broken) throw err
      return detectPaperRgba(grab(), c.width, c.height, opts)
    }
  }

  /** Abandon the running job (its promise rejects). */
  cancel(): void {
    const p = this.pending
    if (!p) return
    this.pending = null
    p.reject(new Error('cancelled'))
  }

  dispose(): void {
    clearTimeout(this.loadTimer)
    this.cancel()
    this.worker?.terminate()
    this.worker = null
  }
}
