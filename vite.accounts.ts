// Accounts on a locally hosted copy: which API /api/* reaches, and the rules that keep it safe.
//
// By default the local server forwards /api/* to the live site over HTTPS, so people sign in
// with their normal account. Nothing secret is needed on this side: the live API checks the
// password, limits guessing and only ever answers for the signed-in account, exactly as it does
// for the website. The database URL and session secret stay on Vercel.
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin, ProxyOptions } from 'vite'

/** The live site. Public, not a secret. */
export const LIVE_SITE = 'https://forma-studio-oss.vercel.app'

export interface AccountsSetup {
  /** Run the API in the dev server ('memory' or 'db'). */
  localApi?: string
  /** Forward /api/* to this origin. */
  target?: string
}

/** Work out where /api goes from the environment. See CONTRIBUTING.md for the options. */
export function accountsSetup(pick: (key: string) => string | undefined, { serving, test }: { serving: boolean; test: boolean }): AccountsSetup {
  if (!serving || test) return {}
  const localApi = pick('FORMA_LOCAL_API')
  if (localApi) return { localApi }
  const chosen = pick('FORMA_API_TARGET')
  if (chosen === 'off') return {}
  if (chosen) return { target: safeTarget(chosen) }
  // A copy that names its own API keeps it: never send its passwords to the live site instead.
  const own = pick('VITE_API_URL')
  if (own && own !== '/api') return {}
  return { target: LIVE_SITE }
}

const LOOPBACK = /^(localhost|[a-z0-9-]+(\.[a-z0-9-]+)*\.localhost|127\.0\.0\.1|\[::1\])$/

/** True when a Host header names this computer, so the traffic never crosses a network. */
export const isLoopbackHost = (host: string | undefined): boolean => LOOPBACK.test((host ?? '').toLowerCase().replace(/:\d+$/, ''))

/** The origin of an API to forward to. Passwords go there, so it must be HTTPS (or this computer). */
export function safeTarget(raw: string): string {
  if (!URL.canParse(raw)) throw new Error(`FORMA_API_TARGET is not a web address: ${raw}`)
  const url = new URL(raw)
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopbackHost(url.host))) throw new Error('FORMA_API_TARGET must start with https://')
  return url.origin
}

export function accountsProxy(target: string): Record<string, ProxyOptions> {
  return {
    '^/api/': {
      target,
      changeOrigin: true,
      configure(proxy) {
        // Browsers share cookies between everything on localhost, whatever the port. The API uses
        // none, so other projects' cookies must not leave this computer.
        proxy.on('proxyReq', (req) => req.removeHeader('cookie'))
      },
    },
  }
}

// Icon search needs no sign-in. Exact paths only: a prefix would let `/api/icons/../auth/login` by.
const PUBLIC_ROUTES = /^\/api\/icons\/(search|svg|sets)(\?|$)/

/**
 * Only forward account requests from this computer's own browser. Opened through a tunnel or over
 * the local network, someone else's password would pass through this machine, possibly unencrypted.
 */
export function guardAccounts(req: Pick<IncomingMessage, 'url' | 'headers'>, res: Pick<ServerResponse, 'writeHead' | 'end'>, next: () => void): void {
  const url = req.url ?? ''
  if (!/^\/api\//i.test(url) || PUBLIC_ROUTES.test(url) || isLoopbackHost(req.headers.host)) return next()
  res.writeHead(403, { 'content-type': 'application/json', 'cache-control': 'no-store' })
  res.end(JSON.stringify({ error: `To keep your password safe, signing in to a local copy only works at localhost. Use ${LIVE_SITE} instead.` }))
}

/** Puts the guard in front of the proxy, for both `vite` and `vite preview`. */
export function accountsGuardPlugin(target: string): Plugin {
  return {
    name: 'forma-accounts-guard',
    configureServer(server) {
      server.config.logger.info(`  ➜  Accounts: ${target} (real accounts; see CONTRIBUTING.md for a test database)`)
      server.middlewares.use(guardAccounts)
    },
    configurePreviewServer(server) {
      server.middlewares.use(guardAccounts)
    },
  }
}
