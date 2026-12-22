import { shadePreview, type PreviewFrame } from './renderBit'
import type { Bit } from '../carve3d/bits'

export interface PreviewRequest {
  bit: Bit
  previous?: PreviewFrame
}

self.onmessage = ({ data }: MessageEvent<PreviewRequest>) => {
  const pixels = shadePreview(data.bit, data.previous)
  self.postMessage(pixels, { transfer: [pixels.buffer] })
}
