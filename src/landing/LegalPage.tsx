import { useEffect } from 'react'
import * as Ic from '../ui/icons'
import '../styles/landing.css'
import { AFFILIATION_NOTICE } from './legalText'

/** The legal notice, at /legal. It deliberately holds no names, addresses or contact details. */
export default function LegalPage() {
  useEffect(() => {
    document.title = 'Forma Studio | Legal'
  }, [])

  return (
    <div className="landing">
      <header className="landing-nav">
        <a className="landing-brand" href="/">
          <Ic.FormaLogo size={28} />
          <span className="forma-wordmark">Forma Studio</span>
        </a>
        <nav aria-label="Main">
          <a className="ss-btn ss-btn--primary" href="/studio">Open studio</a>
        </nav>
      </header>

      <main className="landing-legal">
        <h1>Legal</h1>

        <h2>Affiliation and trademarks</h2>
        <p>{AFFILIATION_NOTICE}</p>

        <h2>Licences</h2>
        <p>
          The Forma Studio source code is licensed under the{' '}
          <a href="https://www.gnu.org/licenses/agpl-3.0.html" target="_blank" rel="noreferrer">GNU Affero General Public License</a>.
          Third-party material keeps its own licence. In particular, the Systainer 3D models are adapted from third-party
          reference models and are licensed under{' '}
          <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/" target="_blank" rel="noreferrer">CC BY-NC-SA 4.0</a>, which
          does not allow commercial use.
        </p>

        <h2>No warranty</h2>
        <p>
          Forma Studio is provided as is, without warranty of any kind, to the extent the law allows. Check dimensions, depths,
          cut types and tool settings before you machine anything. You are responsible for how you use the files it produces.
        </p>

        <h2>Privacy</h2>
        <p>
          You can use Forma Studio without an account. Your designs and settings are then kept in your browser or on your device.
        </p>
        <p>
          If you create an account, the server stores your email address, a salted hash of your password (never the password
          itself) and what you save to the account, so it can sync between your devices. You can delete the account, and its
          data with it, from the Account page. IP addresses are used for a short time to limit repeated sign-up and sign-in
          attempts. If you ask to reset your password, your email address goes to Brevo, the email service that delivers the code.
        </p>
        <p>
          The website counts visits with Vercel Web Analytics, which sets no cookies. The hosting provider processes technical
          request data, such as your IP address, to deliver the site. Some features load files from other services, which then
          receive your IP address too.
        </p>
      </main>

      <footer className="landing-footer">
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
