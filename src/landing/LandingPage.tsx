import { useEffect, useState } from 'react'
import * as Ic from '../ui/icons'
import { REPO_URL } from '../ui/repo'
import '../styles/landing.css'
import FeatureHero from './FeatureHero'
import FeatureGallery from './FeatureGallery'
import { AFFILIATION_NOTICE } from './legalText'

const RELEASES_URL = REPO_URL + '/releases/latest'

const FAQ = [
  { q: 'Do I need an account?', a: 'No. Designs are saved on your device. An account is only needed if you want to sign in across devices.' },
  { q: 'Which files can I export?', a: 'SVG files that Shaper Origin reads directly, with cut types and depths preserved.' },
  { q: 'Does it work offline?', a: 'Yes. Everything runs on your device, and the desktop app works without a connection.' },
  { q: 'Can I use it on my phone?', a: 'Yes. The studio has a touch layout for phones and tablets.' },
]

/** One FAQ row. The answer animates open by growing its grid row from 0fr to 1fr. */
function FaqItem({ q, a }: { q: string; a: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="landing-faq">
      <button type="button" className="landing-faq-summary" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {q}
        <svg className="landing-faq-icon" data-open={open} width="26" height="26" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
          <path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6z" />
        </svg>
      </button>
      <div className="landing-faq-body" data-open={open}>
        <div>
          <p>{a}</p>
        </div>
      </div>
    </div>
  )
}

/** The public home page, served at the root of the site. */
export default function LandingPage() {
  useEffect(() => {
    document.title = 'Forma Studio'
  }, [])

  return (
    <div className="landing">
      <header className="landing-nav">
        <a className="landing-brand" href="/">
          <Ic.FormaLogo size={28} />
          <span className="forma-wordmark">Forma Studio</span>
        </a>
        <nav aria-label="Main">
          <a href="#features">Features</a>
          <a href="#get-started">Get started</a>
          <a href="#faq">FAQ</a>
          <a href="/account">Account</a>
          <a href={REPO_URL} target="_blank" rel="noreferrer">GitHub</a>
          <a className="ss-btn ss-btn--primary" href="/studio">Open studio</a>
        </nav>
      </header>

      <FeatureHero>
        <p className="landing-hero-eyebrow">Eight tools · one studio</p>
        <h1 className="forma-wordmark">FORMA STUDIO</h1>
        <p>Unofficial Shaper Studio alternative, free and open-source.</p>
        <div className="landing-cta">
          <a className="ss-btn ss-btn--primary landing-btn" href="/studio">Start designing</a>
          <a className="ss-btn landing-btn" href={RELEASES_URL} target="_blank" rel="noreferrer"><Ic.IconGitHub size={18} />Download</a>
        </div>
      </FeatureHero>

      <FeatureGallery />

      <section className="landing-section landing-section--gradient" id="get-started">
        <h2 className="landing-section-title">Get started</h2>
        <p className="landing-section-lead">Free in your browser. Native on your desktop.</p>
        <div className="landing-plans">
          <article className="landing-plan">
            <div className="landing-plan-head"><h3>Web</h3></div>
            <hr className="landing-plan-rule" />
            <div className="landing-plan-body">
              <div className="landing-icon-row" aria-hidden="true">
                <Ic.IconMobileOutline size={28} />
                <Ic.IconDesktopOutline size={28} />
              </div>
              <p className="landing-price">Free</p>
              <p>Open the studio instantly in any modern browser. Designs are saved on your device.</p>
            </div>
            <a className="landing-plan-bar landing-plan-bar--blue" href="/studio">Open studio</a>
          </article>
          <article className="landing-plan">
            <div className="landing-plan-head"><h3>Desktop</h3></div>
            <hr className="landing-plan-rule" />
            <div className="landing-plan-body">
              <div className="landing-icon-row" aria-hidden="true">
                <Ic.IconAppleOutline size={28} />
                <Ic.IconWindowsOutline size={28} />
                <Ic.IconLinuxOutline size={28} />
              </div>
              <p className="landing-price">Free</p>
              <p>Windows, macOS and Linux apps that work offline and update themselves.</p>
            </div>
            <a className="landing-plan-bar landing-plan-bar--white" href={RELEASES_URL} target="_blank" rel="noreferrer">Download</a>
          </article>
        </div>
      </section>

      <section className="landing-section landing-section--faq" id="faq">
        <h2 className="landing-faq-title">Frequently asked questions</h2>
        {FAQ.map((f) => (
          <FaqItem key={f.q} q={f.q} a={f.a} />
        ))}
      </section>

      <footer className="landing-footer">
        <div className="landing-footer-cols">
          <div className="landing-footer-col">
            <h6>Product</h6>
            <ul>
              <li><a href="/studio">Studio</a></li>
              <li><a href="#features">Features</a></li>
              <li><a href="#get-started">Get started</a></li>
              <li><a href="#faq">FAQ</a></li>
            </ul>
          </div>
          <div className="landing-footer-col">
            <h6>Resources</h6>
            <ul>
              <li><a href={RELEASES_URL} target="_blank" rel="noreferrer">Downloads</a></li>
              <li><a href={REPO_URL} target="_blank" rel="noreferrer">GitHub</a></li>
              <li><a href="/account">Account</a></li>
              <li><a href="/legal">Legal</a></li>
            </ul>
          </div>
        </div>
        <p className="landing-footer-notice">{AFFILIATION_NOTICE}</p>
        <div className="landing-footer-bottom">
          <a className="landing-brand" href="/">
            <Ic.FormaLogo size={22} />
            <span className="forma-wordmark">Forma Studio</span>
          </a>
          <a className="landing-footer-pill" href="/studio">Open studio</a>
        </div>
      </footer>
    </div>
  )
}
