// Customize's brand presets (brandPresets.ts): the left panel of the Customize view. A search
// across the brands (accents ignored) over tiles that each draw the brand's case from above, the
// way TANOS pictures its partners' Systainers: the case, its handle and catch in their colours and
// the logo on the lid, recoloured as the case prints it. The first tile is Forma's own look.
import { useEffect, useRef, useState } from 'react'
import { focusSearch } from '../../ui/focusSearch'
import { BRAND_PRESETS, loadLogo, logoBox, logoColors, presetColors, searchPresets, type BrandPreset } from './brandPresets'
import { useDarkFade } from '../../state/theme'
import { FORMA_DEFAULT, LID_FIELDS, outlinePath, partColor, svgUrl, type LookPart } from './look'
import { useForma } from './useForma'
import { recolorSvg } from './lidRelief'

/** #rrggbb mixed toward black (k < 0) or white (k > 0). */
function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16)
  const to = k < 0 ? 0 : 255
  const ch = (v: number) => Math.round(v + (to - v) * Math.abs(k))
  return '#' + [n >> 16, (n >> 8) & 255, n & 255].map((v) => ch(v).toString(16).padStart(2, '0')).join('')
}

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

const field = outlinePath(LID_FIELDS.top.outline)
const shell = 'M-182 -147H182L197 -132V134L184 147H92L69 135H-69L-92 147H-184L-197 134V-132Z'
const grip = 'M-177 6V-74Q0 -111 177 -74V6Q177 10 173 10H145Q141 10 141 6V-45Q0 -69 -141 -45V6Q-141 10 -145 10H-173Q-177 10 -177 6Z'

/** Orthographic projection of the case in lid mm. The catch faces down, the handle folds back. */
function CaseThumb({ c, children }: { c: Record<LookPart, string>; children: React.ReactNode }) {
  const rim = shade(c.lid, -0.24)
  const recess = shade(c.lid, -0.16)
  const edge = shade(c.handle, -0.33)
  return (
    <svg className="sys-preset__thumb" viewBox="-200 -150 400 300" aria-hidden="true">
      <path d={shell} fill={c.base} stroke={shade(c.base, -0.3)} strokeWidth="3" />
      <path d={shell} fill={c.lid} stroke={rim} strokeWidth="1.5" transform="scale(.985 .98)" />
      <path d="M-82 -145H82M-178 145H-96M96 145H178" stroke={shade(c.base, -0.28)} strokeWidth="4" />
      {/* The handle well and the shallow arch above the print field. */}
      <path d="M-188 -74V-111Q-188 -115 -184 -115H184Q188 -115 188 -111V-74L178 -65V11H141V-14Q141 -27 133 -28Q0 -48 -133 -28Q-141 -27 -141 -14V11H-178V-65Z" fill={recess} stroke={rim} strokeWidth="2" />
      <path d="M-177 -115H177V-71Q0 -106 -177 -71Z" fill={rim} />
      <path d="M-136 -21Q0 -41 136 -21" fill="none" stroke={shade(c.lid, 0.26)} strokeWidth="6" />
      <path d={field} fill={shade(c.lid, -0.025)} stroke={rim} strokeWidth="2" />
      <path d={grip} fill={edge} stroke={edge} strokeWidth="3" transform="translate(0 2)" />
      <path d={grip} fill={c.handle} stroke={shade(c.handle, 0.16)} strokeWidth="1.5" />
      {[-1, 1].map((sign) => (
        <g key={sign} transform={`scale(${sign} 1)`}>
          <path d="M144 -66L168 -62" stroke={edge} strokeWidth="7" strokeLinecap="round" />
          <path d="M144 -65L168 -61" stroke={rim} strokeWidth="5" strokeLinecap="round" />
          <path d="M195 -72V14" stroke={shade(c.pins, -0.32)} strokeWidth="4" />
          <path d="M194 69L147 75Q139 76 139 85V113Q139 122 148 122H194Z" fill={recess} />
          <path d="M194 69L147 75Q139 76 139 85V95Q139 89 147 89L194 83Z" fill={rim} />
          <path d="M139 92V113Q139 123 148 123H194" fill="none" stroke={shade(c.lid, 0.37)} strokeWidth="3" />
        </g>
      ))}
      <path d="M-46 135H46V144L42 148H-42L-46 144Z" fill={c.latch} stroke={shade(c.latch, -0.3)} strokeWidth="2" />
      <path d="M-32 136V142H-20L-12 136H12L20 142H32V136" fill="none" stroke={shade(c.latch, -0.35)} strokeWidth="4" />
      {children}
    </svg>
  )
}

function FormaThumb() {
  const dark = useDarkFade() > 0.5
  const color = (part: LookPart) => partColor(undefined, part, dark)
  const forma = useForma()
  const { x, y, h } = FORMA_DEFAULT.top
  return (
    <CaseThumb c={{ base: color('base'), lid: color('lid'), handle: color('handle'), latch: color('latch'), pins: color('pins'), lettering: color('lettering') }}>
      {forma && <path d={forma.d} fill={color('lettering')} fillRule="evenodd" transform={`translate(${x} ${-y}) scale(${h} ${-h})`} />}
    </CaseThumb>
  )
}

export function PresetThumb({ preset }: { preset: BrandPreset | null }) {
  const logo = usePresetLogo(preset)
  if (!preset) return <FormaThumb />
  const box = logo && logoBox(logo.aspect)
  return (
    <CaseThumb c={presetColors(preset)}>
      {logo && box && <image href={logo.url} x={box.x - box.h * logo.aspect / 2} y={-box.y - box.h / 2} width={box.h * logo.aspect} height={box.h} />}
    </CaseThumb>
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
