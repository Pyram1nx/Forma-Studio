# Forma Studio

A lightweight, fully client-side design studio for the Shaper Origin, inspired by
Shaper Tools' Studio (Design / Plan / Review modes), with two extras:

- **3D Carve:** drop in an STL / OBJ / GLB model, pick a bit from the gallery, and
  it slices the model into layers. For each layer it calculates the cut depth and the
  bit-compensated offset, so V-bits, ball noses and bull noses leave the model's
  surface instead of gouging it.
- **Paper Scan:** photograph a sketch on paper, pick the paper size, and the
  page is flattened and the pen lines are vectorised into **real-size** paths.

Everything runs on your computer. Designs, presets and your bit kit are saved in the
browser (they survive closing it), and as `.forma` files whenever you choose. The editor
works fully without an account; an optional account (email and password) syncs designs and
settings across devices.

## Features

| Area | What you get |
| --- | --- |
| Design | Pen tool, Make Shape (circle, ellipse, rectangle, rounded rect, polygon, triangle + 14 templates), text to outlines (IBM Plex Sans or your own font), SVG import (hidden layers skipped, local `<use>` resolved, unsupported content reported), move / scale / rotate / anchor, smart-alignment snapping, Offset (open paths are stroked), ShapeShifter (union, subtract, intersect, exclude), mirror, duplicate (copies get their own groups), z-order, lock / unlock all. Units (in or mm) are set per design in the settings menu, and new designs start in the last unit you chose. |
| Plan | Cut type (on line, guide, inside, pocket, outside), depth, offset, bit diameter (⅛ ¼ ½ presets + bit library: owned bits first, with a suggestion for the current cut and a link into the bit gallery), live tool-width preview. The cut path can be shown for every shape (Cut path display setting), drawn as marching cut paths. Units are also switchable here. |
| Review | Depth-shaded material preview |
| Files | Autosave + Open Recent (browser storage), **Save / Open `.forma` files on your computer** (writes back to the same file in Chrome / Edge), Export SVG for Origin. New, Open, Import and Open Recent ask before discarding unsaved changes. |
| 3D Carve | Route `/3d-carve`. Full-screen 3D view with a left toolbar (Size, Sides, Bits, Bridges, Cut Order, Fine Tuning), one small card per tool, and a bottom bar to create, step through and play the cuts. STL/OBJ/GLB/GLTF, units + up-axis + fit-to-size, Shaper's real catalogue of 20 bits (`docs/research/shaper-bits.json`, including the 3 that come in the box), step-down / layers / stock / margin, per-layer contour (guide) + compensated toolpath (on line) + pocket region (pocket), optional through-cut. Stage bits default to what you own in the **bit gallery** |
| Bits | **Bit gallery** (route `/bits`, the home window, the studio menu): every Shaper bit with photo, specs and product link, plus your own additions. Mark what you own (quantity, notes) and Plan and 3D Carve suggest the best bit for each cut from the ones you have. Kept in this browser; product photos stay on Shaper's CDN (`scripts/fetch-bit-images.mjs` fetches local, git-ignored copies) |
| Paper Scan | Camera or photo upload, automatic paper corner detection with draggable corners, A3/A4/A5/Letter/Legal/Tabloid/custom, lighting correction, adaptive ink threshold, centerline or outline tracing, stroke-width estimate |

### How cuts are encoded in the SVG

Exported SVGs are real size (`width`/`height` in mm) and use Shaper's conventions.
Cut type is encoded both as fill/stroke colour and as `shaper:cutType`, and depth is
written as `shaper:cutDepth`. Guides are blue strokes.

Cut offsets are **baked into the exported geometry**: outside grows the shape by the
offset, inside and pocket shrink it, and on-line moves closed paths outward. The
exported path is the path the bit edge follows, so no offset attribute is needed. The
3D Carve toolpaths follow the same rule, since they are the exact path the bit centre
must take for the chosen bit.

### 3D Carve maths (short version)

The model is sliced at sampled depths. For a layer with tip depth `dᵢ`, `S(d)` is the
slice of the model that must remain at depth `d`, and `reach(h)` is the bit's cutting
radius at height `h` above its tip. The bit centre must stay outside everything that
is still standing above it. Taking every sampled depth `δ ≤ dᵢ`:

```
Forbiddenᵢ = ⋃ over sampled δ ≤ dᵢ of  offset(S(δ), reach(dᵢ − δ))
```

For a flat end mill this reduces to "offset by the radius". For a V-bit or ball nose
the flank is accounted for at every sampled height in the layer. The boundary of
`Forbiddenᵢ` is exported as an *on-line* toolpath. The pocket region is

```
pocketᵢ = stock − offset(Forbiddenᵢ, −r_top) − S(dᵢ)
```

where `r_top` is the bit's reach at the top of the layer, so the pocket never removes
material that has to stay. Layers are cut shallow first.

## Develop

Requires Node 22 (see `.nvmrc`).

```bash
npm install
npm run dev
```

```bash
npm run build      # type-check + production build into dist/
npm run preview    # serve the production build locally (build:local instead of build adds sign-in)
npm test           # unit tests (vitest): geometry, editor state, SVG and project file I/O
```

## Desktop app (macOS, Windows, Linux)

The editor also ships as a native app built with [Tauri](https://tauri.app). The Rust
shell lives in `src-tauri/`.

```bash
npm install
npm run tauri dev       # run the desktop app with hot reload
npm run tauri build     # build an installer for this machine
```

Building needs Rust 1.90 or newer (`rustup update stable`). On Linux, install the
WebKitGTK packages listed in the [Tauri prerequisites](https://tauri.app/start/prerequisites/).

### Home window

The desktop app opens to a home window. It lists the designs saved on this device
(newest first, with a thumbnail), starts new designs, and has the account page. Opening
a design, or using **Designs** in the studio's app menu, shows the studio in its own
window. A design that is already open in the studio is switched to in place. In a
browser the same screens are pages: `/` is the home page, `/account` the account and saved
designs, and `/studio` the editor.

### Installing

Download the installer for your system from the
[latest release](https://github.com/Pyram1nx/Forma-Studio/releases/latest):

| System | File |
| --- | --- |
| macOS, Apple Silicon (M1 and newer) | `Forma-Studio_<version>_aarch64.dmg` |
| macOS, Intel | `Forma-Studio_<version>_x64.dmg` |
| Windows 10 and 11 | `Forma-Studio_<version>_x64-setup.exe` |
| Linux, any distribution | `Forma-Studio_<version>_amd64.AppImage` (make it executable, then run it) |
| Debian, Ubuntu | `Forma-Studio_<version>_amd64.deb` |
| Fedora, openSUSE | `Forma-Studio-<version>-1.x86_64.rpm` |

Everything in the app, Trace included, works without an internet connection. Only account
sync and the update check go online.

Until the app is signed with an Apple Developer ID, macOS may say it can't check the app
for malware, or that it is damaged. Open it with right-click → **Open**, or run
`xattr -cr "/Applications/Forma Studio.app"` once. Windows may show SmartScreen: choose
**More info → Run anyway**.

### Updates

The app checks for a new version a few seconds after it opens and every six hours while
it stays open (Settings → Updates turns this off, and has **Check now**; the studio's app
menu has **Check for Updates**). When there is one, it asks once, and an **Update to
x.y.z** button stays in the home sidebar and the studio toolbar. One click downloads the
update, checks its signature, saves every open design, installs it over the running app and
opens the new version. No installer to download by hand.

- **macOS**: the app replaces itself and restarts.
- **Windows**: the installer runs without questions (per-user install, no administrator)
  and opens the new version.
- **Linux**: the AppImage replaces itself. The `.deb` and `.rpm` installs update with their
  own package, so the system asks for your password (`pkexec`).

### Releases (maintainer)

- `node scripts/set-version.mjs X.Y.Z` sets the version in `package.json`,
  `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml`. Add a `## X.Y.Z` section to
  `CHANGELOG.md`; it becomes the release notes shown in the update prompt.
- Pushing the tag `vX.Y.Z` runs `.github/workflows/release.yml`. It builds macOS (Apple
  Silicon and Intel), Windows and Linux, writes `latest.json` with an entry for every
  platform and installer type (`scripts/updater-manifest.mjs`), and publishes the GitHub
  Release only once every build has finished, so installed apps never see a half-made
  release.
- Running the workflow by hand from the Actions tab is a dry run: the same builds, kept as
  workflow artifacts for a week, with nothing published.
- Update packages are signed with a Tauri updater key. The private key is stored only as
  the `TAURI_SIGNING_PRIVATE_KEY` repository secret (and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`
  if it has one). The public key is in `src-tauri/tauri.conf.json`. Losing the private key
  means installed apps can no longer update.
- Optional macOS signing and notarisation: set the secrets `APPLE_CERTIFICATE` (base64
  `.p12`), `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY` and, for notarisation,
  `APPLE_API_ISSUER`, `APPLE_API_KEY` and `APPLE_API_KEY_P8` (the `.p8` file's text).
  Without them the Mac app is signed ad hoc.

### Saving and accounts

Designs are saved in the browser's IndexedDB as you work; presets, the bit kit and other
settings in localStorage. Each browser keeps a space for "no account" and one per account:
signing in shows the account's designs, signing out shows this device's own designs again,
and nothing mixes. Signed in, a background sync keeps devices in step and never drops a
version when a design changed on two devices. See `src/storage/` and
[docs/deployment.md](docs/deployment.md).

Accounts are optional. A build has them when `VITE_API_URL` is set (`/api` on Vercel, where
`api/` and `server/` run as Vercel Functions on Neon Postgres). Without it, accounts are off
and everything else works. A copy you run yourself with `npm run dev` signs in through the live
site, with your normal account; see [CONTRIBUTING.md](CONTRIBUTING.md).

## Project layout

```
src/
  model/        document types, factories
  geometry/     clipper offset/booleans, SVG path parser, primitives, templates
  state/        zustand store (document, selection, view, undo/redo)
  editor/       canvas, chrome, panels, popovers, text dialog, app menu
  io/           save/open/autosave, SVG export/import (sanitised), text outlines
  storage/      local storage spaces (IndexedDB designs, settings) and account sync
  features/
    carve3d/    3D model loading, slicer, bit gallery, carve planner
    paper/      paper detection, homography, ink mask, centerline/outline tracing
  home/         home window: saved designs and account page
  account/      sign in, account page, sync status
  styles/       design tokens + component styles
src-tauri/      Tauri desktop shell (Rust): window, native file dialogs, updater
api/            Vercel Functions (thin wrappers around server/app.js)
server/         accounts and sync API: routing, auth, Postgres (Neon) and in-memory stores
docs/research/  design notes
```

Forma Studio is an independent project and is not affiliated with, endorsed by, or sponsored by Shaper Tools. "Shaper" and "Shaper Origin" are trademarks of Shaper Tools.

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first. Fork the repository, make
your change on a branch, and open a pull request. Releases are made by the maintainer only.

## Licence

[AGPL-3.0](LICENSE). You are free to use, modify and share it, but anyone who distributes it or runs a modified version as a hosted service must publish their complete source under the same license. For a commercial license without those terms, contact the author.
