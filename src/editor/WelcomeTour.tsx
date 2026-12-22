// The welcome tour: four slides shown over the studio the first time it opens on a device.
// Closing it (Get started, or Escape) records that it was seen, so it never shows again.
// The artwork is in public/images/welcome: animated SVGs that loop, so a slide can show them mid-loop.
import { useEffect, useState, type ReactNode } from 'react'
import { REPO_URL } from '../ui/repo'
import '../styles/welcome.css'

const SEEN_KEY = 'formastudio:welcome-seen'

/** True once the tour has been closed on this device (or when storage is blocked: no nagging). */
export function welcomeSeen(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) !== null
  } catch {
    return true
  }
}

export function markWelcomeSeen() {
  try {
    localStorage.setItem(SEEN_KEY, new Date().toISOString())
  } catch {
    // Storage blocked: the tour shows again next time, which is harmless.
  }
}

interface Slide {
  title: string
  subtitle?: string
  art: string
  /** 'side' sits beside the text; 'bleed' runs off the card's bottom and right edges. */
  layout: 'side' | 'bleed'
  body: ReactNode
}

const ART = '/images/welcome/'

const SLIDES: Slide[] = [
  {
    title: 'Welcome to Forma Studio',
    subtitle: 'a straightforward design tool for people who make things',
    art: ART + 'welcome.svg',
    layout: 'side',
    body: (
      <>
        <p>Why keep it simple?</p>
        <p>
          Full CAD and vector programs can do almost anything, but that reach comes with crowded toolbars and a long climb
          before you feel at home.
        </p>
        <p>
          Designing a shelf, a sign, a jig or a piece of art shouldn’t mean becoming a software expert first. Forma Studio
          gives you the tools the job needs, and keeps everything else out of the way.
        </p>
      </>
    ),
  },
  {
    title: 'Made for making',
    art: ART + 'fabrication.svg',
    layout: 'side',
    body: (
      <p>
        Forma Studio is built for <strong>makers</strong> who work with digital fabrication tools: handheld routers like
        Shaper Origin, laser cutters, vinyl cutters, plotters and more. Draw it here, export it, and cut it in the shop.
      </p>
    ),
  },
  {
    title: 'Always getting better',
    art: ART + 'improving.svg',
    layout: 'bleed',
    body: (
      <>
        <p>Forma Studio is under active development. New tools and fixes land all the time, possibly while you’re reading this.</p>
        <p>
          Every feature is designed, tested and refined with one aim: making digital design easier. To keep the studio
          approachable, something only ships once it’s simple to pick up.
        </p>
      </>
    ),
  },
  {
    title: 'Open source, built together',
    art: ART + 'support.svg',
    layout: 'side',
    body: (
      <>
        <p>
          Forma Studio is open source, and its home is on GitHub. That’s where the code lives, where development happens,
          and where you can get help.
        </p>
        <p>
          Found a bug or have an idea? Open an issue in the repository’s <strong>Issues</strong> tab and tell us what
          happened or what you’d like to see. Steps to reproduce and a screenshot help a lot.
        </p>
        <p>Want to pitch in? Contributions of every size are welcome, from fixing a typo to building a whole new tool.</p>
        <div className="welcome__links">
          <a className="welcome__btn welcome__btn--primary" href={REPO_URL} target="_blank" rel="noreferrer">
            GitHub
          </a>
          <a className="welcome__btn welcome__btn--primary" href={REPO_URL + '/issues'} target="_blank" rel="noreferrer">
            Open an issue
          </a>
          <a className="welcome__btn welcome__btn--primary" href={REPO_URL + '/blob/main/CONTRIBUTING.md'} target="_blank" rel="noreferrer">
            Contribute
          </a>
        </div>
      </>
    ),
  },
]

export function WelcomeTour() {
  const [open, setOpen] = useState(() => !welcomeSeen())
  const [index, setIndex] = useState(0)
  const last = index === SLIDES.length - 1
  const close = () => {
    markWelcomeSeen()
    setOpen(false)
  }

  // Fetch every slide's artwork up front so Next never waits on a download.
  useEffect(() => {
    if (!open) return
    for (const s of SLIDES) new Image().src = s.art
  }, [open])

  // The editor behind the tour gets no keys. Escape closes it, the arrow keys page through it,
  // and Tab, Enter and Space stay with its own buttons and links.
  useEffect(() => {
    if (!open) return
    const key = (e: KeyboardEvent) => {
      e.stopImmediatePropagation()
      if (e.key === 'Escape') {
        e.preventDefault()
        close()
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        setIndex((i) => Math.min(i + 1, SLIDES.length - 1))
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        setIndex((i) => Math.max(i - 1, 0))
      }
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [open])

  if (!open) return null

  const slide = SLIDES[index]
  return (
    <div className="modal-backdrop welcome">
      <div className={`welcome__card welcome__card--${slide.layout}`} role="dialog" aria-modal="true" aria-labelledby="welcome-title">
        <img key={slide.art} className="welcome__art" src={slide.art} alt="" draggable={false} />
        <div key={index} className="welcome__text">
          <h2 className="welcome__title" id="welcome-title">
            {slide.title}
          </h2>
          {slide.subtitle && <p className="welcome__subtitle">{slide.subtitle}</p>}
          <div className="welcome__body">{slide.body}</div>
        </div>
        <div className="welcome__nav">
          {index > 0 && (
            <button className="welcome__btn" onClick={() => setIndex(index - 1)}>
              Back
            </button>
          )}
          <button className="welcome__btn welcome__btn--primary" autoFocus onClick={last ? close : () => setIndex(index + 1)}>
            {last ? 'Get started' : 'Next'}
          </button>
        </div>
      </div>
    </div>
  )
}
