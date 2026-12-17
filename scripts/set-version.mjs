// Sets the app version everywhere a release checks it:
//   node scripts/set-version.mjs 0.2.0
// package.json, package-lock.json, src-tauri/tauri.conf.json (the version installed apps
// compare against), src-tauri/Cargo.toml and src-tauri/Cargo.lock.
import { readFileSync, writeFileSync } from 'node:fs'

const version = (process.argv[2] ?? '').replace(/^v/, '')
if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) {
  console.error('Usage: node scripts/set-version.mjs X.Y.Z')
  process.exit(2)
}

const root = new URL('..', import.meta.url)
const edit = (path, fn, check = () => true) => {
  const url = new URL(path, root)
  const before = readFileSync(url, 'utf8')
  if (!check(before)) throw new Error(`${path}: no version to set`)
  const after = fn(before)
  if (after !== before) writeFileSync(url, after)
  console.log(`${path}: ${version}`)
}
const json = (path, fn) =>
  edit(path, (s) => {
    const o = JSON.parse(s)
    fn(o)
    return JSON.stringify(o, null, 2) + '\n'
  })

json('package.json', (o) => (o.version = version))
json('package-lock.json', (o) => {
  o.version = version
  if (o.packages?.['']) o.packages[''].version = version
})
json('src-tauri/tauri.conf.json', (o) => (o.version = version))
const TOML = /^version = "[^"]*"/m
const LOCK = /(\[\[package\]\]\nname = "forma-studio"\nversion = )"[^"]*"/
edit('src-tauri/Cargo.toml', (s) => s.replace(TOML, `version = "${version}"`), (s) => TOML.test(s))
edit('src-tauri/Cargo.lock', (s) => s.replace(LOCK, `$1"${version}"`), (s) => LOCK.test(s))
