import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { goToStudioDialog } from '../features/toolRoutes'
import type { FeatureId, HeroScene } from './hero/HeroScene'
import { HERO_FEATURES } from './features'

/**
 * The home page hero: the headline on one side, and every feature as a 3D model floating beside
 * it. The scene (three.js and the catalogue models) loads after the page; until then, or without
 * WebGL, the labels show as a plain row of links.
 */
export default function FeatureHero({ children }: { children: ReactNode }) {
  const hostRef = useRef<HTMLElement>(null)
  const textRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const labelRefs = useRef<Partial<Record<FeatureId, HTMLAnchorElement | null>>>({})
  const [mode, setMode] = useState<'loading' | 'live' | 'static'>('loading')

  useEffect(() => {
    let scene: HeroScene | null = null
    let cancelled = false
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    import('./hero/HeroScene')
      .then(({ HeroScene }) => {
        if (cancelled || !hostRef.current || !textRef.current || !canvasRef.current) return
        const labels = labelRefs.current as Record<FeatureId, HTMLAnchorElement>
        scene = new HeroScene({
          host: hostRef.current,
          text: textRef.current,
          canvas: canvasRef.current,
          labels,
          order: HERO_FEATURES.map((f) => f.id),
          reducedMotion,
          onOpen: (id) => labels[id]?.click(),
        })
        setMode('live')
      })
      .catch((err) => {
        console.warn('Hero scene unavailable', err)
        if (!cancelled) setMode('static')
      })
    return () => {
      cancelled = true
      scene?.dispose()
    }
  }, [])

  const onLabelClick = (id: FeatureId) => (e: MouseEvent<HTMLAnchorElement>) => {
    if (id === 'trace') {
      e.preventDefault()
      goToStudioDialog('trace')
    } else if (id === 'caliper') {
      e.preventDefault()
      document.getElementById('caliper')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  }

  return (
    <section ref={hostRef} className="landing-hero" data-mode={mode}>
      <canvas ref={canvasRef} className="landing-hero-canvas" aria-hidden="true" />
      <div ref={textRef} className="landing-hero-text">
        {children}
      </div>
      <nav className="landing-hero-features" aria-label="Features">
        {HERO_FEATURES.map((f, i) => (
          <a
            key={f.id}
            ref={(el) => {
              labelRefs.current[f.id] = el
            }}
            className="landing-hero-chip"
            href={f.href}
            onClick={onLabelClick(f.id)}
          >
            <span className="landing-hero-chip-num">{String(i + 1).padStart(2, '0')}</span>
            <span className="landing-hero-chip-name">{f.name}</span>
            <span className="landing-hero-chip-tag">{f.tag}</span>
          </a>
        ))}
      </nav>
      {mode === 'live' && <p className="landing-hero-hint" aria-hidden="true">Drag to spin · click to open</p>}
    </section>
  )
}
