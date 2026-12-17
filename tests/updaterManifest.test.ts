// latest.json must name an update for every desktop platform and installer type, or
// installs of the missing one can never update.
import { describe, expect, it } from 'vitest'
// @ts-expect-error plain ES module script without type declarations
import { buildManifest } from '../scripts/updater-manifest.mjs'

const files = [
  { name: 'Forma-Studio_0.2.0_aarch64.dmg' },
  { name: 'Forma-Studio_0.2.0_x64.dmg' },
  { name: 'Forma-Studio_0.2.0_aarch64.app.tar.gz', signature: 'sig-mac-arm\n' },
  { name: 'Forma-Studio_0.2.0_x64.app.tar.gz', signature: 'sig-mac-intel' },
  { name: 'Forma-Studio_0.2.0_x64-setup.exe', signature: 'sig-win' },
  { name: 'Forma-Studio_0.2.0_amd64.AppImage', signature: 'sig-appimage' },
  { name: 'Forma-Studio_0.2.0_amd64.deb', signature: 'sig-deb' },
  { name: 'Forma-Studio-0.2.0-1.x86_64.rpm', signature: 'sig-rpm' },
]
const base = 'https://github.com/owner/repo/releases/download/v0.2.0'

describe('updater manifest', () => {
  it('names every platform and installer type', () => {
    const m = buildManifest({ version: 'v0.2.0', notes: 'Notes', pubDate: '2026-11-28T00:00:00Z', baseUrl: base, files })
    expect(m.version).toBe('0.2.0')
    expect(Object.keys(m.platforms).sort()).toEqual(
      [
        'darwin-aarch64',
        'darwin-aarch64-app',
        'darwin-x86_64',
        'darwin-x86_64-app',
        'linux-x86_64',
        'linux-x86_64-appimage',
        'linux-x86_64-deb',
        'linux-x86_64-rpm',
        'windows-x86_64',
        'windows-x86_64-nsis',
      ].sort(),
    )
    expect(m.platforms['darwin-aarch64']).toEqual({ signature: 'sig-mac-arm', url: `${base}/Forma-Studio_0.2.0_aarch64.app.tar.gz` })
    expect(m.platforms['linux-x86_64-deb'].url).toBe(`${base}/Forma-Studio_0.2.0_amd64.deb`)
    expect(m.platforms['linux-x86_64'].signature).toBe('sig-appimage')
    expect(m.platforms['windows-x86_64-nsis'].signature).toBe('sig-win')
  })

  it('refuses a release with a platform missing or unsigned', () => {
    const noRpm = files.filter((f) => !f.name.endsWith('.rpm'))
    expect(() => buildManifest({ version: '0.2.0', notes: '', pubDate: '', baseUrl: base, files: noRpm })).toThrow(/linux-x86_64-rpm/)
    const unsigned = files.map((f) => (f.name.endsWith('-setup.exe') ? { name: f.name } : f))
    expect(() => buildManifest({ version: '0.2.0', notes: '', pubDate: '', baseUrl: base, files: unsigned })).toThrow(/has no \.sig/)
  })
})
