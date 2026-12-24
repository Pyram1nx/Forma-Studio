// Customize's brand presets: the Systainers the tool brands actually ship, ready to pick, so a
// branded case doesn't have to be built up colour by colour. Each sets every part's colour and puts
// the brand's logo on the lid top (lidLogos.ts), recoloured the way the real case prints it.
//
// Where the looks come from:
//  - TANOS's system partner page (tanos.de/system-partner) shows a top view of each partner's
//    Systainer³, captioned with its body, catch and handle colours. The colours were sampled from
//    those renders and named after the TANOS standard colour they are (RAL 7016 anthracite, 9004
//    black, 1007 daffodil yellow, 2011 deep orange, 3002 carmine red, 5015 sky blue, 5003 sapphire
//    blue, 6001 emerald green, HKS 43 K signal blue; "white" cases are RAL 9016), as colorPresets.ts
//    lists them; a few partners have their own colour (Berner, bott, BTI, fischer, SPAX), kept as
//    sampled. A top view alone does not establish a base colour. Use the actual product variant
//    when known (notably the black Shaper Origin case under the white lid).
//  - The Classic-style licensees' own cases from their product photos: Makita MAKPAC, Metabo
//    MetaLoc, HiKOKI HIT-CASE, Würth ORSY system case, Starmix Starbox, Triton.
// The logo SVGs carry their own negative space, including letter counters. Colour overrides
// apply only to raised ink. Dark-on-dark originals use lighter ink for legibility at tile size.
import { cleanLook, LID_FIELDS, prepareSvg, type LidArtLayer, type LookPart, type SysLook } from './look'
import { LID_LOGOS, logoUrl } from './lidLogos'
import { svgArt } from './lidRelief'

/** TANOS's standard colours (colorPresets.ts), as the partner cases wear them. */
const GREY = '#cbd0cc' // RAL 7035, TANOS's own light grey
const WHITE = '#f4f4f4' // RAL 9016
const ANTH = '#293133' // RAL 7016
const BLACK = '#282828' // RAL 9004
const YELLOW = '#e2a300' // RAL 1007
const ORANGE = '#ec7c26' // RAL 2011
const RED = '#9b2423' // RAL 3002
const SKY = '#2271b3' // RAL 5015
const SAPPHIRE = '#1f3855' // RAL 5003
const EMERALD = '#287233' // RAL 6001
const SIGNAL = '#005b9f' // HKS 43 K, TANOS's catch blue
const FESTOOL = '#57a639' // Festool green, RAL 6018 (colorPresets.ts)
const WHITE_INK = '#ffffff'

/**
 * How a logo's colours change on the case, by the file's own colour (#rrggbb, lower case):
 * `map` first, then `all` for every other colour. 'lid' matches the plastic but still embosses.
 */
export interface LogoInk {
  all?: string
  map?: Record<string, string>
}

export interface BrandPreset {
  id: string
  brand: string
  /** More words a search finds it by (product lines, trade). */
  words?: string
  /** The case; the lid takes it too unless it has its own. */
  base: string
  lid?: string
  /** The carry handle and the T-Loc catch: the case's colour where they aren't their own. */
  handle?: string
  latch?: string
  /** The logo on the lid top (lidLogos.ts id); none where there is no logo file. */
  logo?: string
  ink?: LogoInk
  /** Where the look comes from, for its tooltip. */
  source: string
}

const TANOS = 'TANOS system partner page'
const white: LogoInk = { all: WHITE_INK }

export const BRAND_PRESETS: BrandPreset[] = [
  { id: 'tanos', brand: 'TANOS', words: 'systainer standard', base: GREY, latch: SIGNAL, logo: 'tanos', source: 'tanos.de: the standard Systainer³, light grey with a blue catch' },
  { id: 'festool', brand: 'Festool', words: 'tts', base: GREY, handle: FESTOOL, latch: FESTOOL, logo: 'festool', ink: { all: FESTOOL }, source: 'Festool T-Loc, green handle and lock variant' },
  // The Classic-style licensees' own cases
  { id: 'makita', brand: 'Makita', words: 'makpac', base: '#008c95', handle: BLACK, latch: BLACK, logo: 'makita', ink: white, source: 'Makita MAKPAC product photos' },
  { id: 'metabo', brand: 'Metabo', words: 'metaloc metabox', base: '#24493d', handle: BLACK, latch: '#d2232a', logo: 'metabo', ink: white, source: 'Metabo MetaLoc product photos' },
  { id: 'hikoki', brand: 'HiKOKI', words: 'hitachi hit-case', base: BLACK, lid: '#16845a', handle: '#a7abae', latch: '#a7abae', logo: 'hikoki', ink: white, source: 'HiKOKI HIT-CASE product photos' },
  { id: 'wuerth', brand: 'Würth', words: 'wuerth wurth orsy', base: BLACK, handle: '#cc0000', latch: '#cc0000', logo: 'wuerth', ink: { map: { '#000000': WHITE_INK } }, source: 'Würth ORSY system case product photos' },
  { id: 'starmix', brand: 'Starmix', words: 'starbox', base: ANTH, handle: '#e2000f', latch: '#e2000f', logo: 'starmix', ink: white, source: 'Starmix Starbox product photos' },
  { id: 'triton', brand: 'Triton', base: '#f18a00', handle: BLACK, latch: BLACK, logo: 'triton', ink: { all: '#1d1d1b' }, source: 'Triton product photos' },
  { id: 'berner', brand: 'Berner', words: 'bera clic', base: '#cd3e0d', handle: '#85d3e2', latch: '#85d3e2', logo: 'berner', ink: white, source: TANOS },
  // TANOS's partners
  { id: '3m', brand: '3M', base: ANTH, logo: '3m', source: TANOS },
  { id: 'artus', brand: 'ARTUS', base: WHITE, handle: RED, latch: RED, logo: 'artus', source: TANOS },
  { id: 'benchdogs', brand: 'Benchdog Tools', words: 'benchdogs workbench', base: ANTH, logo: 'benchdogs', ink: { map: { '#505050': WHITE_INK } }, source: TANOS },
  { id: 'bessey', brand: 'Bessey', words: 'clamps', base: ANTH, logo: 'bessey', ink: white, source: TANOS },
  { id: 'blizz-z', brand: 'blizz-z', base: ANTH, handle: ORANGE, latch: ORANGE, logo: 'blizz-z', ink: { map: { '#1d1d1b': WHITE_INK } }, source: TANOS },
  { id: 'bott', brand: 'bott', words: 'van racking vario', base: ANTH, handle: '#4bac0c', latch: '#4bac0c', logo: 'bott', ink: white, source: TANOS },
  { id: 'braun', brand: 'BRAUN', words: 'braun maschinen brushes', base: ANTH, handle: ORANGE, latch: ORANGE, logo: 'braun', ink: white, source: TANOS },
  { id: 'bti', brand: 'BTI', base: '#f34b0c', logo: 'bti', source: TANOS },
  { id: 'cleho', brand: 'CleHo', base: ANTH, logo: 'cleho', source: TANOS },
  { id: 'cronitex', brand: 'Cronitex', base: ANTH, handle: ORANGE, latch: ORANGE, logo: 'cronitex', ink: white, source: TANOS },
  { id: 'dictum', brand: 'Dictum', base: WHITE, handle: RED, latch: RED, logo: 'dictum', source: TANOS },
  { id: 'famag', brand: 'FAMAG', words: 'drill bits forstner bohrer', base: BLACK, logo: 'famag', ink: { all: '#ffed00' }, source: TANOS },
  { id: 'felo', brand: 'Felo', words: 'screwdrivers', base: ANTH, logo: 'felo', ink: white, source: TANOS },
  { id: 'fieldpiece', brand: 'Fieldpiece', words: 'hvac', base: BLACK, latch: YELLOW, logo: 'fieldpiece', ink: { all: '#fabc34' }, source: TANOS },
  { id: 'fischer', brand: 'fischer', words: 'anchors', base: '#e5362d', handle: BLACK, latch: BLACK, logo: 'fischer', ink: { map: { '#e2001a': WHITE_INK } }, source: TANOS },
  { id: 'gok', brand: 'GOK', base: ANTH, logo: 'gok', ink: { all: '#008cd1' }, source: TANOS },
  { id: 'gotools', brand: 'Gotools', base: SAPPHIRE, handle: RED, latch: RED, logo: 'gotools', ink: white, source: TANOS },
  { id: 'harting', brand: 'HARTING', base: BLACK, latch: YELLOW, logo: 'harting', source: TANOS },
  { id: 'heco', brand: 'HECO', words: 'screws schrauben', base: ORANGE, handle: BLACK, latch: BLACK, logo: 'heco', source: TANOS },
  { id: 'janitza', brand: 'Janitza', base: ANTH, handle: SAPPHIRE, latch: SAPPHIRE, logo: 'janitza', ink: white, source: TANOS },
  { id: 'janser', brand: 'Janser', base: WHITE, latch: SIGNAL, logo: 'janser', source: TANOS },
  { id: 'knipex', brand: 'Knipex', words: 'pliers', base: WHITE, latch: BLACK, logo: 'knipex', source: TANOS },
  { id: 'kraenzle', brand: 'Kränzle', words: 'kraenzle kranzle', base: WHITE, latch: BLACK, logo: 'kraenzle', source: TANOS },
  { id: 'kreg', brand: 'Kreg', base: WHITE, latch: BLACK, logo: 'kreg', source: TANOS },
  { id: 'laegler', brand: 'Lägler', words: 'laegler lagler', base: EMERALD, handle: ORANGE, latch: ORANGE, logo: 'laegler', ink: { map: { '#009040': '#64db7b' } }, source: TANOS },
  { id: 'lamello', brand: 'Lamello', base: WHITE, handle: RED, latch: BLACK, logo: 'lamello', source: TANOS },
  { id: 'lignatool', brand: 'LignaTool', base: WHITE, handle: BLACK, latch: BLACK, logo: 'lignatool', source: TANOS },
  { id: 'mafell', brand: 'Mafell', base: WHITE, latch: BLACK, logo: 'mafell', source: TANOS },
  { id: 'menzer', brand: 'Menzer', base: WHITE, latch: BLACK, logo: 'menzer', source: TANOS },
  { id: 'mkt', brand: 'MKT', words: 'anchors', base: WHITE, latch: SIGNAL, logo: 'mkt', source: TANOS },
  { id: 'mungo', brand: 'Mungo', words: 'anchors', base: ANTH, latch: ORANGE, logo: 'mungo', ink: white, source: TANOS },
  { id: 'novopress', brand: 'Novopress', base: BLACK, latch: RED, logo: 'novopress', ink: white, source: TANOS },
  { id: 'novoryt', brand: 'Novoryt', base: RED, logo: 'novoryt', ink: white, source: TANOS },
  { id: 'ostermann', brand: 'Ostermann', base: ANTH, logo: 'ostermann', ink: { map: { '#1d1d1b': WHITE_INK, '#e60000': '#ff2035' } }, source: TANOS },
  { id: 'otto-chemie', brand: 'OTTO-CHEMIE', words: 'otto', base: ANTH, handle: SAPPHIRE, latch: SAPPHIRE, logo: 'otto-chemie', ink: white, source: TANOS },
  { id: 'panasonic', brand: 'Panasonic', base: ANTH, handle: WHITE, latch: WHITE, logo: 'panasonic', ink: white, source: TANOS },
  { id: 'pps', brand: 'PPS', words: 'pps vertrieb', base: BLACK, logo: 'pps', source: TANOS },
  { id: 'remmers', brand: 'Remmers', base: RED, logo: 'remmers', ink: white, source: TANOS },
  { id: 'repaircare', brand: 'Repair Care', base: EMERALD, handle: WHITE, logo: 'repaircare', ink: { map: { '#007f3e': WHITE_INK, '#00a651': '#71c977' } }, source: TANOS },
  { id: 'richard-schulze', brand: 'Richard Schulze', base: BLACK, logo: 'richard-schulze', ink: { map: { '#000000': WHITE_INK } }, source: TANOS },
  { id: 'ruwi', brand: 'RUWI', base: WHITE, handle: RED, latch: RED, logo: 'ruwi', source: TANOS },
  { id: 'sanosil', brand: 'Sanosil', base: SKY, logo: 'sanosil', ink: white, source: TANOS },
  { id: 'schellenberg', brand: 'Schellenberg', base: ANTH, latch: YELLOW, logo: 'schellenberg', ink: { map: { '#000000': WHITE_INK } }, source: TANOS },
  { id: 'senco', brand: 'SENCO', base: RED, handle: BLACK, logo: 'senco', ink: { map: { '#1d1d1b': WHITE_INK } }, source: TANOS },
  { id: 'shaper', brand: 'Shaper Tools', words: 'origin', base: BLACK, lid: WHITE, logo: 'shaper', source: 'Shaper Tools Origin carrying case' },
  { id: 'siemens', brand: 'Siemens', base: ANTH, logo: 'siemens', source: TANOS },
  { id: 'simonswerk', brand: 'Simonswerk', base: ANTH, logo: 'simonswerk', ink: white, source: TANOS },
  { id: 'soleon', brand: 'Soleon', base: BLACK, handle: ORANGE, latch: ORANGE, logo: 'soleon', source: TANOS },
  { id: 'spax', brand: 'SPAX', words: 'screws', base: '#0d8656', logo: 'spax', ink: white, source: TANOS },
  { id: 'stier', brand: 'STIER', base: BLACK, handle: RED, logo: 'stier', ink: white, source: TANOS },
  { id: 'stihl', brand: 'Stihl', base: ORANGE, handle: BLACK, logo: 'stihl', ink: white, source: TANOS },
  { id: 'storch', brand: 'Storch', base: WHITE, latch: SIGNAL, logo: 'storch', ink: { all: '#0075bc' }, source: TANOS },
  { id: 'stulz', brand: 'STULZ', base: ANTH, logo: 'stulz', ink: white, source: TANOS },
  { id: 'edstrom', brand: 'System Edström', words: 'edstrom van racking', base: ANTH, logo: 'edstrom', ink: { map: { '#1d1d1b': WHITE_INK } }, source: TANOS },
  { id: 'tapofix', brand: 'Tapofix', base: RED, logo: 'tapofix', ink: { map: { '#1d1d1b': WHITE_INK, '#dd0b2f': '#ff6178' } }, source: TANOS },
  { id: 'tebo', brand: 'TEBO', words: 'tebotools', base: BLACK, latch: ORANGE, logo: 'tebo', source: TANOS },
  { id: 'tesa', brand: 'tesa', base: SAPPHIRE, handle: RED, latch: RED, logo: 'tesa', ink: { map: { '#1d1d1b': WHITE_INK } }, source: TANOS },
  { id: 'topspin', brand: 'Topspin', words: 'powertools', base: BLACK, handle: RED, latch: RED, logo: 'topspin', ink: { map: { '#565350': '#a5a4a4' } }, source: TANOS },
  { id: 'u-scribe', brand: 'U-Scribe Jig', base: ANTH, logo: 'u-scribe', ink: { map: { '#00596f': WHITE_INK } }, source: TANOS },
  { id: 'vollmer', brand: 'Vollmer', base: SKY, logo: 'vollmer', ink: white, source: TANOS },
  { id: 'wolff', brand: 'Wolff', base: ANTH, logo: 'wolff', ink: { map: { '#1d1d1b': WHITE_INK } }, source: TANOS },
  { id: 'woodpeckers', brand: 'Woodpeckers', base: ANTH, handle: RED, latch: RED, logo: 'woodpeckers', ink: { all: '#ef3a35' }, source: TANOS },
]

/** Every part's colour on the case. */
export function presetColors(p: BrandPreset): Record<LookPart, string> {
  const lid = p.lid ?? p.base
  // The raised FORMA lettering isn't on a brand's case; should the user put it back it reads in
  // the catch's colour, against the lid.
  return { base: p.base, lid, handle: p.handle ?? lid, latch: p.latch ?? lid, pins: p.base, lettering: p.latch ?? p.handle ?? BLACK }
}

/** A logo colour on this case: `ink`'s map, then its `all`, else the file's own. */
export function inkFor(p: BrandPreset, color: string): string {
  const c = color.toLowerCase()
  const to = p.ink?.map?.[c] ?? p.ink?.all ?? c
  return to === 'lid' ? (p.lid ?? p.base) : to
}

/** The logo's size and place on the lid top: centred, as large as the field takes it. */
export function logoBox(aspect: number): { x: number; y: number; h: number } {
  const f = LID_FIELDS.top
  // The field's usable depth stops short of its arched back edge, as an added logo's does.
  const fh = -6 - f.y0
  const h = Math.min(fh * 0.58, ((f.x1 - f.x0) * 0.8) / aspect)
  return { x: 0, y: Math.round((f.y0 + fh / 2) * 10) / 10, h: Math.round(h * 10) / 10 }
}

const logoCache = new Map<string, Promise<{ svg: string; aspect: number } | null>>()

/** A library logo's tidied markup, fetched once. */
export function loadLogo(id: string): Promise<{ svg: string; aspect: number } | null> {
  let hit = logoCache.get(id)
  if (!hit) {
    const logo = LID_LOGOS.find((l) => l.id === id)
    hit = !logo
      ? Promise.resolve(null)
      : fetch(logoUrl(logo))
          .then((r) => (r.ok ? r.text() : Promise.reject(new Error(r.statusText))))
          .then((t) => prepareSvg(t))
          .catch(() => null)
    logoCache.set(id, hit)
    void hit.then((v) => v || logoCache.delete(id))
  }
  return hit
}

/** The colours the preset gives the logo's shapes (LidArtLayer.colors), only where they change. */
export function logoColors(p: BrandPreset, svg: string): Record<string, string> | undefined {
  const art = svgArt(svg)
  if (!art || !p.ink) return undefined
  const out: Record<string, string> = {}
  for (const path of art.paths) {
    const own = path.fill ?? path.stroke
    if (!own) continue
    const to = inkFor(p, own)
    if (to !== own.toLowerCase()) out[path.idx] = to
  }
  return Object.keys(out).length ? out : undefined
}

/** The look the preset gives the case: its colours, its logo on the lid top, the front left bare. */
export async function presetLook(p: BrandPreset): Promise<SysLook> {
  const top: LidArtLayer[] = []
  const logo = p.logo ? await loadLogo(p.logo) : null
  if (logo && p.logo) {
    const brand = LID_LOGOS.find((l) => l.id === p.logo)?.brand ?? p.brand
    const colors = logoColors(p, logo.svg)
    top.push({ id: `preset-${p.id}`, kind: 'svg', svg: logo.svg, aspect: logo.aspect, name: brand, ...logoBox(logo.aspect), ...(colors ? { colors } : {}) })
  }
  return cleanLook({ colors: presetColors(p), art: { top, front: [] } }) ?? {}
}

/** Lower case without accents, so "wurth" finds Würth. */
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** The presets a search finds (all of them for none). */
export function searchPresets(query: string): BrandPreset[] {
  const q = fold(query.trim())
  if (!q) return BRAND_PRESETS
  return BRAND_PRESETS.filter((p) => fold(`${p.brand} ${p.words ?? ''} ${p.logo ?? ''}`).includes(q))
}

/** The preset a look was made from, if it still is exactly that (colours and top logo). */
export function presetOf(look: SysLook | undefined): BrandPreset | undefined {
  const id = look?.art?.top?.[0]?.id
  const p = id?.startsWith('preset-') ? BRAND_PRESETS.find((b) => `preset-${b.id}` === id) : undefined
  const bare = !look?.art?.top?.length && look?.art?.front && !look.art.front.length
  const cands = p ? [p] : bare ? BRAND_PRESETS.filter((b) => !b.logo) : []
  return cands.find((c) => {
    const want = presetColors(c)
    return (Object.keys(want) as LookPart[]).every((k) => look?.colors?.[k] === want[k]) && (look?.art?.top?.length ?? 0) <= 1 && !look?.art?.front?.length
  })
}
