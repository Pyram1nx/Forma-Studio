// Writes latest.json, the update manifest the desktop app reads from the newest GitHub
// Release (plugins.updater.endpoints in src-tauri/tauri.conf.json).
//
//   node scripts/updater-manifest.mjs <release files dir> <version> <notes file> <download base url> > latest.json
//
// The release workflow builds every platform, collects the files in one folder (each update
// package next to its .sig), then runs this before it publishes anything. It fails when a
// platform is missing, so a release never goes out with a manifest some installs can't use.
//
// The updater looks for "<os>-<arch>-<installer>" first and then "<os>-<arch>", so every
// installer type gets its own entry: an app installed from the .deb updates with the .deb,
// the AppImage with the AppImage, and so on.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

/**
 * Update packages by platform key. `match` picks the file in the release; the first key is
 * the plain "<os>-<arch>" fallback, the rest name the installer type.
 */
export const TARGETS = [
  { keys: ['darwin-aarch64', 'darwin-aarch64-app'], match: (n) => n.endsWith('.app.tar.gz') && /aarch64|arm64/.test(n) },
  { keys: ['darwin-x86_64', 'darwin-x86_64-app'], match: (n) => n.endsWith('.app.tar.gz') && /x64|x86_64|amd64/.test(n) },
  { keys: ['windows-x86_64', 'windows-x86_64-nsis'], match: (n) => /-setup\.exe$/i.test(n) },
  { keys: ['linux-x86_64', 'linux-x86_64-appimage'], match: (n) => n.endsWith('.AppImage') },
  { keys: ['linux-x86_64-deb'], match: (n) => n.endsWith('.deb') },
  { keys: ['linux-x86_64-rpm'], match: (n) => n.endsWith('.rpm') },
]

/**
 * The manifest for a release.
 * @param {{ version: string, notes: string, pubDate: string, baseUrl: string, files: { name: string, signature?: string }[] }} input
 *   files: the release's files; update packages carry the text of their .sig file.
 */
export function buildManifest({ version, notes, pubDate, baseUrl, files }) {
  const platforms = {}
  const missing = []
  for (const t of TARGETS) {
    const hits = files.filter((f) => t.match(f.name))
    if (hits.length !== 1) {
      missing.push(`${t.keys[0]} (${hits.length ? 'more than one: ' + hits.map((h) => h.name).join(', ') : 'no file'})`)
      continue
    }
    const [file] = hits
    if (!file.signature) {
      missing.push(`${t.keys[0]} (${file.name} has no .sig)`)
      continue
    }
    const url = `${baseUrl.replace(/\/+$/, '')}/${encodeURIComponent(file.name)}`
    for (const key of t.keys) platforms[key] = { signature: file.signature.trim(), url }
  }
  if (missing.length) throw new Error('Release is missing update packages: ' + missing.join('; '))
  return { version: version.replace(/^v/, ''), notes, pub_date: pubDate, platforms }
}

/** Release files in a folder, each with the text of its .sig next to it. */
export function readReleaseDir(dir) {
  const names = readdirSync(dir)
  const set = new Set(names)
  return names
    .filter((n) => !n.endsWith('.sig'))
    .map((name) => ({ name, signature: set.has(name + '.sig') ? readFileSync(join(dir, name + '.sig'), 'utf8') : undefined }))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [dir, version, notesFile, baseUrl] = process.argv.slice(2)
  if (!dir || !version || !notesFile || !baseUrl) {
    console.error('Usage: node scripts/updater-manifest.mjs <dir> <version> <notes file> <download base url>')
    process.exit(2)
  }
  const manifest = buildManifest({
    version,
    notes: readFileSync(notesFile, 'utf8').trim(),
    pubDate: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    baseUrl,
    files: readReleaseDir(dir),
  })
  console.log(JSON.stringify(manifest, null, 2))
}
