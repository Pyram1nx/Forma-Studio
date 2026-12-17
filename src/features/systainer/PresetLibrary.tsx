// Customize's brand presets (brandPresets.ts): the left panel of the Customize view. A search
// across the brands (accents ignored) over tiles that each draw the brand's case from above, the
// way TANOS pictures its partners' Systainers: the case, its handle and catch in their colours and
// the logo on the lid, recoloured as the case prints it. The first tile is Forma's own look.
import { useEffect, useRef, useState } from 'react'
import { focusSearch } from '../../ui/focusSearch'
import { BRAND_PRESETS, loadLogo, logoBox, logoColors, presetColors, searchPresets, type BrandPreset } from './brandPresets'
import { LID_FIELDS, svgUrl } from './look'
import { recolorSvg } from './lidRelief'

/** #rrggbb mixed toward black (k < 0) or white (k > 0). */
function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16)
  const to = k < 0 ? 0 : 255
  const ch = (v: number) => Math.round(v + (to - v) * Math.abs(k))
  return '#' + [n >> 16, (n >> 8) & 255, n & 255].map((v) => ch(v).toString(16).padStart(2, '0')).join('')
}

/** The lid top field in the picture: x −117.5..117.5 → 66..334; y (front −114 → back 8) runs up. */
const FX = (x: number) => 200 + x * (268 / 235)
const FY = (y: number) => 196 - (y - LID_FIELDS.top.y0) * (150 / 122)

/** The recoloured logo for a preset, as an image URL (null until loaded, or with none). */
function usePresetLogo(p: BrandPreset | null) {
  // Kept with the preset it was made for, so a tile never shows another preset's logo.
  const [art, setArt] = useState<{ p: BrandPreset; url: string; aspect: number } | null>(null)
  useEffect(() => {
    let live = true
    if (p?.logo)
      void loadLogo(p.logo).then((l) => {
        if (live && l) setArt({ p, url: svgUrl(recolorSvg(l.svg, logoColors(p, l.svg))), aspect: l.aspect })
      })
    return () => {
      live = false
    }
  }, [p])
  return art && art.p === p ? art : null
}

/** A Systainer³ seen from above, catch to the front (bottom), in a preset's colours. */
export function PresetThumb({ preset }: { preset: BrandPreset | null }) {
  const c = preset ? presetColors(preset) : { base: '#c9ccd2', lid: '#c9ccd2', handle: '#a9adb6', latch: '#a9adb6', pins: '#c9ccd2', lettering: '#63676f' }
  const logo = usePresetLogo(preset)
  const box = logo ? logoBox(logo.aspect) : null
  const lid = c.lid
  const edge = shade(lid, -0.28)
  return (
    <svg className="sys-preset__thumb" viewBox="0 0 400 300" aria-hidden="true">
      <rect x="2" y="2" width="396" height="296" rx="16" fill={c.base} stroke={edge} strokeWidth="3" />
      <rect x="10" y="10" width="380" height="280" rx="12" fill={lid} />
      {/* The stacking towers at the corners and the hinge rail along the back. */}
      <rect x="16" y="22" width="44" height="256" rx="8" fill={shade(lid, -0.1)} />
      <rect x="340" y="22" width="44" height="256" rx="8" fill={shade(lid, -0.1)} />
      <rect x="80" y="12" width="240" height="10" rx="3" fill={shade(lid, -0.18)} />
      {/* The label field. */}
      <rect x="64" y="44" width="272" height="154" rx="9" fill={shade(lid, 0.05)} stroke={shade(lid, -0.14)} strokeWidth="3" />
      {/* The handle, folded to the front: a bar and its two legs. */}
      <path d="M28 196 h344 v40 a6 6 0 0 1 -6 6 h-332 a6 6 0 0 1 -6 -6 Z" fill={c.handle} />
      <rect x="62" y="206" width="276" height="16" rx="4" fill={shade(c.handle, -0.32)} />
      <rect x="40" y="226" width="18" height="5" rx="2" fill={shade(c.handle, -0.45)} />
      <rect x="342" y="226" width="18" height="5" rx="2" fill={shade(c.handle, -0.45)} />
      {/* The T-Loc catch on the front edge. */}
      <rect x="168" y="270" width="64" height="22" rx="5" fill={c.latch} stroke={shade(c.latch, -0.3)} strokeWidth="2" />
      {preset === null && (
        <text x="200" y="134" textAnchor="middle" fontSize="46" fontWeight="700" letterSpacing="6" fill="#63676f">
          FORMA
        </text>
      )}
      {logo && box && (
        <image href={logo.url} x={FX(box.x) - ((box.h * logo.aspect) / 2) * (268 / 235)} y={FY(box.y) - (box.h / 2) * (150 / 122)} width={box.h * logo.aspect * (268 / 235)} height={box.h * (150 / 122)} preserveAspectRatio="xMidYMid meet" />
      )}
    </svg>
  )
}

export interface PresetLibraryProps {
  /** The preset the design wears now (null: Forma's own look; undefined: its own colours). */
  current: string | null | undefined
  onPick: (p: BrandPreset | null) => void
}

export default function PresetLibrary({ current, onPick }: PresetLibraryProps) {
  const [query, setQuery] = useState('')
  const searchRef = useRef<HTMLInputElement>(null)
  useEffect(() => focusSearch(searchRef.current), [])
  const presets = searchPresets(query)
  const q = query.trim()
  const showForma = !q || 'forma default'.includes(q.toLowerCase())
  return (
    <div className="sys-presets" role="region" aria-label="Brand presets">
      <div className="sys-presets__head">
        <span className="ss-panel__header">brand presets</span>
        <span className="ss-muted sys-presets__count">{BRAND_PRESETS.length}</span>
      </div>
      <input
        ref={searchRef}
        type="search"
        className="sys-library__search sys-presets__search"
        placeholder="Search brands"
        aria-label="Search brand presets"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="sys-presets__body">
        <div className="sys-presets__grid">
          {showForma && (
            <button type="button" className={'sys-preset' + (current === null ? ' is-on' : '')} aria-pressed={current === null} title="Forma's own look: the default colours and the FORMA lettering" onClick={() => onPick(null)}>
              <PresetThumb preset={null} />
              <span className="sys-preset__name">Forma</span>
            </button>
          )}
          {presets.map((p) => (
            <button key={p.id} type="button" className={'sys-preset' + (current === p.id ? ' is-on' : '')} aria-pressed={current === p.id} title={`${p.brand}'s Systainer · ${p.source}`} onClick={() => onPick(p)}>
              <PresetThumb preset={p} />
              <span className="sys-preset__name">{p.brand}</span>
            </button>
          ))}
        </div>
        {!presets.length && !showForma && <div className="ss-muted sys-library__none">No brands match “{q}”.</div>}
      </div>
      <span className="sys-library__hint ss-muted">Pick a brand to dress the case, then fine-tune it on the right. Logos are their owners’ trademarks.</span>
    </div>
  )
}
