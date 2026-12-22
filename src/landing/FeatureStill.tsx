import { useEffect, useRef, useState } from 'react'
import type { FeatureId } from './hero/heroModels'

/**
 * A section picture drawn from the feature's hero model: rendered once, when it first nears the
 * screen, so the 3D code only loads for readers who scroll that far.
 */
export default function FeatureStill({ id, alt }: { id: FeatureId; alt: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [src, setSrc] = useState<string | null>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    let cancelled = false
    let url: string | null = null
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return
        io.disconnect()
        const { width, height } = el.getBoundingClientRect()
        import('./hero/stills')
          .then(({ renderStill }) => renderStill(id, Math.max(320, Math.round(width)), Math.max(240, Math.round(height))))
          .then((u) => {
            if (cancelled) URL.revokeObjectURL(u)
            else setSrc((url = u))
          })
          .catch((err) => console.warn('Feature still unavailable', err))
      },
      { rootMargin: '400px 0px' },
    )
    io.observe(el)
    return () => {
      cancelled = true
      io.disconnect()
      if (url) URL.revokeObjectURL(url)
    }
  }, [id])

  return (
    <div ref={ref} className="landing-showcase-still" data-ready={src ? '' : undefined}>
      {src && <img src={src} alt={alt} />}
    </div>
  )
}
