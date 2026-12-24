# Deployment (maintainer only)

Forma Studio runs on **Vercel**: the web app is static files, and the accounts and sync
API is a handful of Vercel Functions in `api/` (all logic in `server/app.js`). Accounts and
synced designs are stored in **Neon Postgres** (serverless, free tier), connected through the
Vercel Marketplace. No secret is ever in this repository.

## How storage works

Everything is local-first. The app never waits for the network to save.

- **No account**: designs, Systainers, joints, 3D carves, traces and tape presets are saved in
  the browser's IndexedDB, and presets, the bit kit, units and the last tape setup in localStorage. They survive closing the tab and the
  browser. On the first save the app asks the browser to keep its storage persistently.
- **Storage spaces**: each browser keeps one space for "no account" (`local`) and one per
  account (`u:<account id>`). Signing in switches the page to the account's space. Designs
  made without an account stay in `local`, untouched and out of sight, and show again after
  signing out. Several accounts on one device never mix.
- **Sync**: in an account space, a background engine (`src/storage/sync.ts`) pushes local
  changes and pulls other devices' changes: on start, on focus, when back online, every 10
  minutes, and after edits: 3 seconds after the last one, at least every 20 seconds while they
  keep coming. (An idle tab asks rarely, so the free database can sleep.) Each item carries a server revision. When a design changed on
  two devices, nothing is lost: the other device's version is kept as
  "<name> (from another device)". Settings: the device in use wins,
  except the bit kit, where both devices' changes are merged.
- **3D models**: a carve always saves its settings and a small picture (256 KB at most). Its
  model goes to the account only when it packs into 300 KB (`src/storage/meshCodec.ts`), as do
  models uploaded to a Systainer. Larger ones stay on the device they were added on (up to
  40 MB); elsewhere the app asks for the file again and keeps the settings.
- **Moving designs into an account**: when signed in, the Designs page and the account page
  offer "Copy to account" for designs made without an account. The originals stay.
- **Signing out**: pending changes are pushed first. If they cannot be (offline), the person
  is asked; unsynced changes then stay on the device and sync on the next sign-in. Otherwise
  the account's copy is removed from the device (it is in the account), which suits shared
  computers.
- **Expired sessions**: the account stays selected, designs stay visible and editable, and
  syncing resumes after signing in again. Sessions refresh themselves while in use.

## One-time setup

1. **Vercel project.** At vercel.com (signed in as the repository owner), *Add New → Project*,
   import `Pyram1nx/Forma-Studio`. Vercel reads `vercel.json`; keep the defaults.
2. **Database.** In the project: *Storage → Create Database → Neon (Serverless Postgres)*, free
   plan, region **Frankfurt (fra1)**, the region `vercel.json` runs the API in (change both
   together, or every query crosses an ocean). Set **Auth to False**: the app has its own
   accounts, and Neon Auth would only add unused tables and variables. Realtime stays False.
   On *Connect a Project*: Environments **Production** only; under *Create database branch for
   deployment* **untick both** Production and Preview (production must use the main branch,
   not a fresh copy per deployment); Custom Prefix **`DATABASE`**, so it adds `DATABASE_URL`;
   Sensitive **on**. Afterwards check *Settings → Environment Variables* lists `DATABASE_URL`
   for Production only. Tables are created on the first request; nothing to run by hand.
3. **Environment variables** (*Settings → Environment Variables*), all **Production only**,
   marked *Sensitive*:

   | Name | Value |
   | --- | --- |
   | `SESSION_SECRET` | output of `openssl rand -base64 48` |
   | `VITE_API_URL` | `/api` |
   | `ALLOWED_ORIGINS` | `tauri://localhost,http://tauri.localhost,https://tauri.localhost` (desktop app) |
   | `USER_QUOTA_MB` | optional, default `50` |
   | `BREVO_API_KEY`, `MAIL_FROM` | password reset emails, see [below](#password-reset-emails) |

   `VITE_API_URL` switches accounts on in the build. Preview builds do not get it, so they
   run accounts-off, and they never receive the database URL or the session secret.
4. **Domain** (optional): *Settings → Domains*.
5. **Fork protection**: *Settings → Git* → keep *Git Fork Protection* on (the default), so
   pull requests from forks only build after you approve them.
6. **Desktop app**: in GitHub, *Settings → Secrets and variables → Actions → Variables*, set
   `VITE_API_URL` to `https://<your domain>/api`. The release workflow builds the
   installers with it.
7. Redeploy once (*Deployments → … → Redeploy*) so the build picks up the variables.

## Password reset emails

*Forgot password?* emails an 8-digit code (15 minutes, 5 tries, works once) through
[Brevo](https://www.brevo.com): free, 300 emails a day, no credit card, and no domain of your
own needed. Until it is set up, asking for a code says that it is not. Setting a new password
signs every device out.

1. Create a Brevo account. Use a mailbox made for the app, not a personal one: people who
   get the email may see the address.
2. *Settings → Senders*: add that address as a sender and confirm it from the email Brevo sends.
3. *Settings → SMTP & API → API keys*: create a key.
4. *Settings → Security → Authorized IPs*: make sure blocking is **deactivated** for API keys.
   Vercel's addresses change all the time, and Brevo can start blocking new ones by itself after
   30 quiet days. If resets stop working, look here first.
5. In Vercel, *Settings → Environment Variables*, **Production only**, *Sensitive*:
   `BREVO_API_KEY` (the key) and `MAIL_FROM` (the sender address). Then redeploy.
6. Try it with your own account. Without a domain of your own, Brevo sends from one of its own
   addresses in place of a Gmail or Outlook one, and mail can land in spam. A domain that is
   verified in Brevo fixes both.

Failures are in the Vercel function logs as `reset email failed`, with Brevo's reason.
In local development (`FORMA_LOCAL_API`) nothing is sent: the code shows in the terminal.

## Visitor statistics

The web app counts visitors with **Vercel Web Analytics** (`src/analytics.ts`). To switch it
on, open the project on vercel.com, choose *Analytics → Enable*, then redeploy. The numbers
show on that same tab.

- **Visitors** are people, not page loads: reloading or moving between pages counts once.
  **Page views** is the separate total of pages opened.
- No cookies and no stored IP addresses. Vercel recognises a visitor by a hash that it
  discards after a day, so someone who comes back on another day is counted again.
- The desktop app and local development are not counted, and query strings are not sent.
- Ad blockers can block the script, so the real numbers are somewhat higher.

## Deploying

Merging a pull request into `main` deploys production automatically. `main` is protected
(pull request, review and CI), so only you decide what ships. Pull requests get preview
deployments (accounts off). To deploy by hand: `npx vercel --prod` from an up-to-date `main`.

## Who can reach what

- **Database and secrets**: only in the Vercel project's Production environment and the Neon
  console, both under your account. Contributors never see them, and nothing in the
  repository or in a pull request can read them: preview builds have no access, and fork
  builds wait for your approval.
- **Local copies** (`npm run dev`) sign in through the live API like any other client. They hold
  no secret and get no extra access: the same password check, rate limits and per-account
  scoping apply. The address they use is `LIVE_SITE` in `vite.accounts.ts`; change it there if
  the site moves to another domain.
- **Deployments**: only from `main` (protected) or your own Vercel CLI login.
- **Releases**: unchanged (tag ruleset and the owner check in `release.yml`).
- **API protections**: scrypt password hashes, HMAC-signed bearer tokens (no cookies, so no
  CSRF), per-IP and per-email rate limits on sign-in and password resets, sizes and quotas checked server-side,
  every query scoped to the signed-in account, and CORS only for the desktop app's origins.

## Moving off AWS

1. Export the old users (on your machine): `aws s3 sync s3://<users bucket>/users ./aws-users`
2. Import them, keeping their passwords:
   `DATABASE_URL='<Neon production URL>' node scripts/import-aws-users.mjs ./aws-users`,
   then delete `./aws-users`.
3. Point the domain at Vercel and check sign-in.
4. Delete the AWS stack: `aws cloudformation delete-stack --stack-name <stack>` (empty its
   S3 buckets first if the delete stops on them).

People who were signed in on the old site sign in once more; their designs were always
saved on their device, so nothing is lost.

## Limits worth knowing

- Neon's free plan has a storage cap (1 GB per project when this was written); the default
  quota of 50 MB per account and the size caps per kind of item (`KINDS` in `server/app.js`: 3 MB
  per design, 400 KB per packed model) keep usage well inside it for small
  numbers of users. Check the current limits on neon.tech.
- Vercel's free Hobby plan is for non-commercial use. A commercial site needs Pro.
- Safari may clear website storage after weeks without a visit. People who rely on Safari
  should sign in (designs then live in the account) or use Save to keep `.forma` files.
- Brevo's free plan sends 300 emails a day. Past that, password resets fail until the next day.
