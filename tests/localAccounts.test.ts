import { createServer as createHttpServer, request, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { createServer, type ViteDevServer } from 'vite'
import { accountsGuardPlugin, accountsProxy, accountsSetup, isLoopbackHost, LIVE_SITE, safeTarget } from '../vite.accounts'

const setup = (env: Record<string, string>, on = { serving: true, test: false }) => accountsSetup((k) => env[k], on)

describe('where a local copy sends /api', () => {
  it('uses the live site unless told otherwise', () => {
    expect(setup({})).toEqual({ target: LIVE_SITE })
    expect(setup({ VITE_API_URL: '/api' })).toEqual({ target: LIVE_SITE })
    expect(setup({ FORMA_LOCAL_API: 'memory' })).toEqual({ localApi: 'memory' })
    expect(setup({ FORMA_API_TARGET: 'https://other.test/api' })).toEqual({ target: 'https://other.test' })
    expect(setup({ FORMA_API_TARGET: 'off' })).toEqual({})
  })

  it('stays out of builds, tests and copies with their own API', () => {
    expect(setup({}, { serving: false, test: false })).toEqual({})
    expect(setup({}, { serving: true, test: true })).toEqual({})
    expect(setup({ VITE_API_URL: 'https://own.test/api' })).toEqual({})
  })

  it('never sends passwords unencrypted over a network', () => {
    expect(() => safeTarget('http://other.test')).toThrow()
    expect(() => safeTarget('nonsense')).toThrow()
    expect(safeTarget('http://localhost:3000')).toBe('http://localhost:3000')
  })

  it('knows which hosts are this computer', () => {
    for (const h of ['localhost:5173', 'LOCALHOST', '127.0.0.1:5173', '[::1]:5173', 'app.localhost']) expect(isLoopbackHost(h)).toBe(true)
    for (const h of [undefined, '', 'x.trycloudflare.com', '192.168.1.5:5173', 'localhost.evil.test', 'evil-localhost']) expect(isLoopbackHost(h)).toBe(false)
  })
})

describe('the local proxy', () => {
  let upstream: Server
  let vite: ViteDevServer
  let seen: IncomingMessage[] = []

  const start = async () => {
    seen = []
    upstream = createHttpServer((req, res) => {
      seen.push(req)
      res.end('{}')
    })
    await new Promise<void>((r) => upstream.listen(0, '127.0.0.1', r))
    const target = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`
    vite = await createServer({
      configFile: false,
      logLevel: 'silent',
      optimizeDeps: { noDiscovery: true },
      plugins: [accountsGuardPlugin(target)],
      server: { host: '127.0.0.1', port: 0, ws: false, watch: null, allowedHosts: ['.trycloudflare.com'], proxy: accountsProxy(target) },
    })
    await vite.listen()
  }
  const send = (path: string, host: string) =>
    new Promise<number>((resolve, reject) => {
      const { port } = vite.httpServer!.address() as AddressInfo
      const req = request({ host: '127.0.0.1', port, path, method: 'POST', headers: { host, cookie: 'other=project', authorization: 'Bearer t' } }, (res) => {
        res.resume()
        res.on('end', () => resolve(res.statusCode!))
      })
      req.on('error', reject)
      req.end('{}')
    })

  afterEach(async () => {
    await vite.close()
    upstream.close()
  })

  it('forwards sign-in from localhost without cookies, and refuses it from a tunnel', async () => {
    await start()
    expect(await send('/api/auth/login', 'localhost:5173')).toBe(200)
    expect(seen).toHaveLength(1)
    expect(seen[0].url).toBe('/api/auth/login')
    expect(seen[0].headers.authorization).toBe('Bearer t')
    expect(seen[0].headers.cookie).toBeUndefined()

    expect(await send('/api/auth/login', 'abc.trycloudflare.com')).toBe(403)
    expect(await send('/api/icons/../auth/login', 'abc.trycloudflare.com')).toBe(403)
    expect(seen).toHaveLength(1)
  })
})
