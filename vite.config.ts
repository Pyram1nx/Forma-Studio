import react from '@vitejs/plugin-react'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import { accountsGuardPlugin, accountsProxy, accountsSetup } from './vite.accounts.ts'

// Accounts on a local copy work out of the box: /api/* is forwarded to the live site, so people
// sign in with their normal account (see vite.accounts.ts). To change that, set one of these in
// .env.development.local, which is git-ignored:
//
//   FORMA_LOCAL_API=memory   Run the accounts API (server/app.js) inside the dev server with an
//                            in-memory database. Zero setup; accounts vanish on restart.
//   FORMA_LOCAL_API=db       Same, against DATABASE_URL (e.g. your own free Neon database or a
//                            Neon dev branch) with SESSION_SECRET.
//   FORMA_API_TARGET=<url>   Forward /api/* to another deployed copy. `off` turns accounts off.
//
// `vite build` is unaffected (VITE_API_URL decides), except in `--mode localhost`, which makes a
// build for `npm run preview` with accounts on.
export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const pick = (k: string) => process.env[k] || env[k]
  const { localApi, target } = accountsSetup(pick, { serving: command === 'serve', test: mode === 'test' })
  const accountsOn = !!localApi || !!target || (command === 'build' && mode === 'localhost')
  return {
    plugins: [
      react(),
      ...(localApi ? [localApiPlugin(localApi, { DATABASE_URL: pick('DATABASE_URL'), SESSION_SECRET: pick('SESSION_SECRET') })] : []),
      ...(target ? [accountsGuardPlugin(target)] : []),
    ],
    // The client finds the API at /api whenever accounts are on.
    define: accountsOn ? { 'import.meta.env.VITE_API_URL': JSON.stringify('/api') } : {},
    server: {
      // Allow Cloudflare quick tunnels (dev sharing).
      allowedHosts: ['.trycloudflare.com'],
      // `vite preview` uses the same proxy.
      ...(target ? { proxy: accountsProxy(target) } : {}),
    },
    build: {
      // three.js (3D Carve) is code-split into its own chunk; it's large by nature.
      chunkSizeWarningLimit: 800,
    },
  }
})

/** Serve /api/* from server/app.js inside the Vite dev server. */
function localApiPlugin(kind: string, dbEnv: { DATABASE_URL?: string; SESSION_SECRET?: string }): Plugin {
  return {
    name: 'forma-local-api',
    apply: 'serve',
    async configureServer(server) {
      const { createHandler } = await import('./server/app.js')
      const { createMemoryDb, createNeonDb } = await import('./server/db.js')
      const memory = kind === 'memory'
      if (!memory && !dbEnv.DATABASE_URL) throw new Error('FORMA_LOCAL_API=db needs DATABASE_URL (and SESSION_SECRET) in .env.development.local')
      const handle = createHandler({
        // No email leaves a dev machine: read the reset code in the terminal.
        sendMail: async (m) => server.config.logger.info(`\n  ✉  To ${m.to}: ${m.subject}\n${m.text}`),
        db: memory ? createMemoryDb() : createNeonDb(dbEnv.DATABASE_URL!),
        env: { SESSION_SECRET: dbEnv.SESSION_SECRET || 'local-dev-only-secret-not-for-production' },
      })
      server.config.logger.info(`  ➜  Accounts API: /api (${memory ? 'in-memory database, reset on restart' : 'DATABASE_URL'})`)
      server.middlewares.use('/api', (req: IncomingMessage & { originalUrl?: string }, res: ServerResponse) => {
        void (async () => {
          const chunks: Buffer[] = []
          for await (const c of req) chunks.push(c as Buffer)
          const headers = new Headers()
          for (const [k, v] of Object.entries(req.headers)) if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(', ') : v)
          const method = req.method ?? 'GET'
          const out = await handle(
            new Request(`http://${req.headers.host}${req.originalUrl ?? req.url}`, {
              method,
              headers,
              body: method === 'GET' || method === 'HEAD' || !chunks.length ? undefined : Buffer.concat(chunks),
            }),
          )
          res.statusCode = out.status
          out.headers.forEach((v: string, k: string) => res.setHeader(k, v))
          res.end(Buffer.from(await out.arrayBuffer()))
        })().catch((err) => {
          server.config.logger.error(String(err))
          res.statusCode = 500
          res.end()
        })
      })
    },
  }
}
