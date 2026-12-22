// A bit's picture, with a three-step fallback: the copy in public/bit-images/<id>.webp (written by
// scripts/fetch-bit-images.mjs and committed), then the bit's imageUrl (Shaper's CDN, or the URL
// a user gave a custom bit), then a metallic render of the bit's own geometry (renderBit.ts).
// The flat drawn side profile is the last resort, where there is no canvas.
import { useState } from 'react'
import { IMAGES, type Bit } from '../carve3d/bits'
import { BitShape } from '../carve3d/BitGallery'
import { FULL, THUMB } from './renderBit'
import { useRenderedBit } from './useRenderedBit'

type Step = 'local' | 'remote' | 'render'

const base = import.meta.env.BASE_URL

/** Cached metallic image for static gallery tiles and detail views. */
export function BitRender({ bit, className, large }: { bit: Bit; className?: string; large?: boolean }) {
  const url = useRenderedBit(bit, large ? FULL : THUMB)
  if (url === null) return <BitShape bit={bit} className={className ? `${className} is-drawn` : undefined} />
  if (url === undefined) return <span className={`${className ?? ''} bl-render-pending`} aria-hidden="true" />
  return <img className={className} src={url} alt="" draggable={false} />
}

export default function BitPhoto({ bit, className, large }: { bit: Bit; className?: string; large?: boolean }) {
  const remote = bit.imageUrl ?? null
  // Only catalogue bits have a local copy; custom bits go straight to their own URL.
  const [step, setStep] = useState<Step>(IMAGES[bit.id] ? 'local' : remote ? 'remote' : 'render')

  if (step === 'render') return <BitRender bit={bit} className={className} large={large} />
  return (
    <img
      className={className}
      src={step === 'local' ? `${base}bit-images/${encodeURIComponent(bit.id)}.webp` : (remote ?? undefined)}
      alt=""
      loading="lazy"
      draggable={false}
      onError={() => setStep('render')}
    />
  )
}
