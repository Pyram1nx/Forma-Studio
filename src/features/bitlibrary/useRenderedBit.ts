import { useEffect, useState } from 'react'
import type { Bit } from '../carve3d/bits'
import { renderBitDataUrl, type RenderSize } from './renderBit'

export function useRenderedBit(bit: Bit, size: RenderSize) {
  const [url, setUrl] = useState<string | null | undefined>(undefined)
  // Let the page paint first and coalesce edits.
  useEffect(() => {
    const t = setTimeout(() => setUrl(renderBitDataUrl(bit, size)), 30)
    return () => clearTimeout(t)
  }, [bit, size])
  return url
}
