# Contributing to Forma Studio

Thanks for helping. Bug reports, ideas, documentation fixes and code are all welcome.

## Reporting bugs and suggesting features

Open an [issue](https://github.com/Pyram1nx/Forma-Studio/issues/new/choose). For a bug, say what you did, what happened, and what you expected. A screenshot or an SVG that reproduces it helps a lot.

## Setting up

You need Node.js 22 (see `.nvmrc`).

```bash
git clone https://github.com/<your-username>/Forma-Studio.git
cd Forma-Studio
npm ci
npm run dev
```

The studio opens at `/studio`, the account view at `/account`, and the home page at `/`. The desktop app needs Rust and the [Tauri prerequisites](https://tauri.app/start/prerequisites/); build it with `npm run tauri dev`.

### Accounts and sync in local development

`npm run dev` has accounts on, with nothing to set up: sign in at `http://localhost:5173` with
your normal Forma Studio account. The dev server forwards `/api` to the live site over HTTPS,
so your password is checked there, and no key or database address is needed on your computer.
The production build does the same with `npm run build:local` and `npm run preview`.

- **It is your real account.** Designs you change or delete locally change everywhere. Use the
  test database below when you work on accounts, sync or storage code.
- **Only at `localhost`.** Through a tunnel or a network address, signing in is refused, because
  other people's passwords would pass through your computer.
- **Sign out when you are done** on a shared computer. The session is kept in the browser for
  `localhost:5173`, where any other project you run on that same port could read it.
- `FORMA_API_TARGET=off` in `.env.development.local` turns accounts off.

To work on accounts or sync, use a throwaway database instead. Create `.env.development.local`
(git-ignored) with:

```bash
FORMA_LOCAL_API=memory
```

and restart `npm run dev`. The accounts API (`server/app.js`) then runs inside the dev server
with an in-memory database: no setup, no keys, and accounts vanish on restart. To use a real
Postgres instead, create your own free Neon database and set `FORMA_LOCAL_API=db`,
`DATABASE_URL` and `SESSION_SECRET`. Never use the production database for development.

`npm test` covers the API (`tests/server.test.ts`) and two-device sync
(`tests/storageSync.test.ts`) without any database.

## Sending a change

1. Fork the repository and create a branch from `main`.
2. Make your change. Keep it focused: one fix or feature per pull request.
3. Run the checks:
   ```bash
   npm run lint
   npm test
   npm run build
   ```
4. Add or update tests in `tests/` when you change behavior.
5. Open a pull request against `main` and fill in the template.

The checks also run on every pull request. A change is merged once they pass and the maintainer has reviewed it. Nobody pushes to `main` directly.

## Style

Follow the code around your change: naming, comments and structure. Prefer small, readable functions, and keep comments for the why, not the what.

## Releases

Releases and deployments are made by the maintainer only. A pull request cannot publish a release, and the release workflow refuses to run for anyone else. Production deploys come from `main` on Vercel; pull requests get preview builds with accounts off, which never have access to the production database or secrets (see [docs/deployment.md](docs/deployment.md)).

## Conduct

Be kind and assume good faith. See the [Code of Conduct](CODE_OF_CONDUCT.md).

By contributing you agree that your work is released under the [GNU AGPL-3.0](LICENSE).
