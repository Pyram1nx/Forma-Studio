import type { Bit } from '../carve3d/bits'
import type { PreviewRequest } from './previewWorker'
import { shadingKey, shadePreview, type BitPixels, type PreviewFrame } from './renderBit'

// One worker per open editor. At most one frame is being shaded and one
// requested. Continuous scrubbing can neither starve the preview nor build
// a backlog of obsolete slider positions.
export function livePreview(paint: (bit: Bit, pixels: BitPixels) => void) {
  let worker: Worker | undefined
  let previous: PreviewFrame | undefined
  let active: Bit | undefined
  let latest: Bit | undefined
  let animation: number | undefined

  function display(bit: Bit, pixels: BitPixels) {
    previous = { bit, pixels }
    paint(bit, pixels)
  }

  function render() {
    if (!latest || active || animation != null) return
    const bit = latest
    if (previous && shadingKey(previous.bit) === shadingKey(bit)) {
      // The unmarked buffer is unchanged. Only the laser etching may differ.
      if (previous.bit.overallLength !== bit.overallLength) display(bit, previous.pixels)
      return
    }

    if (!worker) {
      animation = requestAnimationFrame(() => {
        animation = undefined
        if (latest) display(latest, shadePreview(latest, previous))
      })
      return
    }
    active = bit
    try {
      // The canvas already has the last result. Transfer ownership of the
      // same buffer back for the next frame.
      const request: PreviewRequest = { bit, previous }
      worker.postMessage(request, previous ? [previous.pixels.buffer] : [])
      previous = undefined
    } catch {
      fallback()
    }
  }

  function fallback() {
    worker?.terminate()
    worker = undefined
    active = undefined
    previous = undefined
    render()
  }

  try {
    worker = new Worker(new URL('./previewWorker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<BitPixels>) => {
      if (!active || !latest) return
      // Publish progress during a long drag, then jump to the newest value.
      const bit = shadingKey(active) === shadingKey(latest) ? latest : active
      active = undefined
      display(bit, data)
      if (bit !== latest) render()
    }
    worker.onerror = worker.onmessageerror = fallback
  } catch {
    // Workers may be disabled in an embedded webview. Use the same shader.
    fallback()
  }

  return {
    update(bit: Bit) {
      latest = bit
      render()
    },
    dispose() {
      latest = undefined
      active = undefined
      previous = undefined
      worker?.terminate()
      if (animation != null) cancelAnimationFrame(animation)
    },
  }
}
