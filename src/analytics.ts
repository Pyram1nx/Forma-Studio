// Visitor counting for the hosted web app, with Vercel Web Analytics. It sets no cookies and
// stores nothing in the browser: Vercel tells visitors apart by a hash of the request that it
// discards after a day, so reloads and moving between pages still count as one visitor.
// Switched on in the Vercel dashboard (see docs/deployment.md).
import { inject } from '@vercel/analytics'
import { isDesktop } from './desktop/runtime'

/** Only the page is reported, never a query string or fragment. */
export const pageOnly = (url: string): string => url.split(/[?#]/)[0]

export function installAnalytics(): void {
  // Not in development, and not in the desktop app, which is not the website.
  if (!import.meta.env.PROD || isDesktop()) return
  inject({ mode: 'production', beforeSend: (event) => ({ ...event, url: pageOnly(event.url) }) })
}
