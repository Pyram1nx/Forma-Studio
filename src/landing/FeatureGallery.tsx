import { useEffect, useRef, useState } from 'react'
import { goToStudioDialog } from '../features/toolRoutes'
import { IconShapeShifter } from '../ui/icons'
import { HERO_FEATURES } from './features'
import type { FeatureId } from './hero/heroModels'
import './gallery.css'

const descriptions: Record<FeatureId, [string, string]> = {
  studio: [
    'See every cut before you make it',
    'Draw shapes, lettering and pen paths on a 2D canvas. Choose a bit and depth for each path, then check the shaded preview to see which areas will be cut away.',
  ],
  trace: [
    'From pencil sketch to clean cut paths',
    'Photograph a drawing on a sheet of paper or in a Shaper Trace frame. Trace straightens the image and turns your lines into editable paths at their original size.',
  ],
  joinery: [
    'Design both sides of a joint together',
    'Enter your board sizes and choose a bit. Preview how the two halves fit in 3D, pull them apart to inspect the joint, then save the cut files for both boards.',
  ],
  carve: [
    'Carve a relief one layer at a time',
    'Import an STL, OBJ or glTF model and turn it into cut paths for Shaper Origin. Preview the relief and choose bits for roughing, finishing and fine details.',
  ],
  systainer: [
    'Give every tool a place',
    'Arrange tools inside a Systainer and shape the foam around them. Add your own models or SVG outlines, adjust each pocket’s depth and leave room for your fingers.',
  ],
  bits: [
    'Set up your bits once',
    'Choose from the Shaper catalogue or save the dimensions of your own cutters. Pick a bit by name when planning a cut and Studio fills in its settings.',
  ],
  caliper: [
    'Send measurements straight to Studio',
    'Select a dimension in Studio and press send on your caliper. Studio converts the reading to your design’s units and flashes the field green to confirm it arrived.',
  ],
  tape: [
    'Print your own domino tape',
    'Generate strips with cut lines or fill a sheet of sticker paper with distinct markers. Print at full size or save the sheet as a PDF or SVG.',
  ],
}

function BitWave() {
  return (
    <div className="bit-wave" aria-hidden="true">
      {Array.from({ length: 11 }, (_, i) => (
        <span key={i} style={{ backgroundPositionX: i * 10 + '%', animationDelay: -i * 0.62 + 's' }} />
      ))}
    </div>
  )
}

/** A square and a circle as wide as it, centred on its top right corner, ShapeShifted into a square
 * with a round bite out of it. Every part runs on one loop; the keyframes are in gallery.css. */
function StudioDrawing() {
  return (
    <svg className="shift" viewBox="0 0 540 300" aria-hidden="true" fill="none">
      <defs>
        <pattern id="studio-grid" width="20" height="20" patternUnits="userSpaceOnUse">
          <circle cx="10" cy="10" r="1.25" fill="#7288af" />
        </pattern>
      </defs>
      <rect width="540" height="300" fill="url(#studio-grid)" />
      <g strokeWidth="2.5" strokeLinejoin="round">
        <rect className="shift-square" x="130" y="130" width="120" height="120" />
        <path className="shift-result" d="M130 130H190A60 60 0 0 0 250 190V250H130Z" />
        <path className="shift-offcut" d="M190 130H250V190" />
        <g className="shift-drag"><circle className="shift-circle" cx="250" cy="130" r="60" /></g>
      </g>
      <g className="shift-button">
        <circle cx="410" cy="190" r="25" />
        <IconShapeShifter x={397} y={177} size={26} />
      </g>
      <g className="shift-cursor">
        <circle className="shift-ripple" r="16" />
        <path className="shift-arrow" d="M0 0V25L6 19.5 10 29 14.5 27 10.5 18H19Z" />
      </g>
    </svg>
  )
}

export default function FeatureGallery() {
  const rows = useRef<HTMLDivElement>(null)
  const [paused, setPaused] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [available, setAvailable] = useState(true)

  useEffect(() => {
    const host = rows.current!
    let cancelled = false
    let dispose: (() => void) | undefined
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return
      observer.disconnect()
      import('./galleryStage').then(({ mountGallery }) => {
        if (!cancelled) dispose = mountGallery(host)
      }).catch((error) => {
        console.warn('Feature animations unavailable', error)
        if (!cancelled) setAvailable(false)
      })
    }, { rootMargin: '320px' })
    observer.observe(host)
    return () => {
      cancelled = true
      observer.disconnect()
      dispose?.()
    }
  }, [])

  return (
    <section className="landing-section landing-section--dark gallery" id="features" aria-labelledby="gallery-title">
      <p className="landing-eyebrow">What’s inside</p>
      <h2 id="gallery-title">From first sketch to finished cut</h2>
      <button type="button" onClick={() => setPaused(!paused)}>
        {paused ? 'Play' : 'Pause'} animations
      </button>
      <div ref={rows} className="gallery-rows" id="how" data-paused={paused}>
        {HERO_FEATURES.map(({ id, name, href }, i) => (
          <article className="gallery-row" id={id} key={id}>
            <div className="gallery-media">
              {id === 'studio' ? <StudioDrawing /> : id === 'bits' ? <BitWave /> : available && (
                <>
                  <canvas data-tool={id} aria-hidden="true" />
                  {id === 'caliper' && (
                    <div className="gallery-reading ss-input" aria-hidden="true" data-caliper="off">
                      <input readOnly tabIndex={-1} defaultValue="24.50" />
                      <span className="ss-input__adorn">mm</span>
                    </div>
                  )}
                </>
              )}
            </div>
            <div className="gallery-copy">
              <p className="landing-eyebrow">0{i + 1} &middot; {name}</p>
              <h3>{descriptions[id][0]}</h3>
              <p>{descriptions[id][1]}</p>
              <a href={id === 'caliper' ? '/studio' : href}
                onClick={id === 'trace' ? e => { e.preventDefault(); goToStudioDialog('trace') } : undefined}>
                Open {id === 'caliper' ? 'Studio' : name} <span aria-hidden="true">&rarr;</span>
              </a>
            </div>
          </article>
        ))}
      </div>
    </section>
  )
}
