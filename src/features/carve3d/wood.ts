/** A carve stores the whole appearance, including edits to a species preset. Lengths in mm. */
export interface Wood {
  species: string
  base: string
  grain: string
  cut: 'plain' | 'quarter' | 'end'
  finish: 'raw' | 'satin' | 'gloss'
  angle: number
  spacing: number
  contrast: number
  figure: number
  pores: number
  rays: number
  knots: number
  seed: number
}

function species(name: string, base: string, grain: string, spacing: number, figure: number, pores: number, rays: number, knots = 0): Wood {
  return { species: name, base, grain, cut: 'plain', finish: 'satin', angle: 0, spacing, contrast: 75, figure, pores, rays, knots, seed: 1 }
}

/** Starting looks, all editable. Figure bends the fibres, pores follow the earlywood,
 * and radial rays show best on quarter-sawn faces. */
export const WOODS = [
  species('White oak', '#e3be8c', '#885629', 2.8, 42, 84, 80),
  species('Black walnut', '#986444', '#391f19', 3.1, 62, 54, 14),
  species('Hard maple', '#f3dbb3', '#c69965', 1.8, 30, 10, 22),
  species('Cherry', '#dc945e', '#873f24', 2.4, 58, 24, 16),
  species('Ash', '#ecd3a5', '#996330', 3.5, 37, 92, 12),
  species('Pine', '#ffdfa7', '#bd6b29', 4.6, 48, 4, 2, 60),
  species('Beech', '#ebb786', '#ab6d48', 2.1, 27, 24, 74),
  species('Birch', '#f2d6a8', '#c69562', 2.5, 58, 14, 21),
  species('Red oak', '#dda475', '#793d25', 3.2, 43, 95, 55),
  species('Mahogany', '#b86440', '#65271c', 2.2, 38, 58, 27),
  species('Teak', '#c48b4e', '#684024', 3.4, 49, 67, 18),
  species('Western red cedar', '#d28150', '#853d21', 3.8, 34, 5, 4, 28),
  species('Douglas fir', '#efbe83', '#aa4b20', 4.1, 30, 3, 5, 24),
  species('Spruce', '#f5daa6', '#c48645', 3.2, 25, 4, 3, 34),
  species('Poplar', '#e6d3a4', '#99926a', 3.5, 35, 18, 12),
  species('Elm', '#d49a60', '#81502d', 2.4, 78, 70, 24),
  species('Olive', '#efbf79', '#67321c', 2.8, 98, 26, 12, 14),
  species('Rosewood', '#934734', '#30181b', 2.2, 70, 54, 15),
  species('Zebrawood', '#e4ad62', '#3e2418', 2.1, 35, 64, 10),
  species('Wenge', '#583523', '#170f0e', 1.8, 30, 88, 8),
  species('Ebony', '#352925', '#110d0b', 1.5, 32, 30, 11),
  species('Purpleheart', '#914366', '#481d36', 2.7, 42, 53, 12),
  species('Padauk', '#e36833', '#78271b', 3.4, 49, 75, 12),
  species('Bubinga', '#bb6152', '#5a2522', 2.6, 86, 54, 22),
]
export const DEFAULT_WOOD = WOODS[0]

export const woodRanges = {
  angle: [0, 180], spacing: [0.5, 9], contrast: [0, 100], figure: [0, 100],
  pores: [0, 100], rays: [0, 100], knots: [0, 100], seed: [1, 9999],
} as const

/** A wood as it is saved: its species, and only what was changed from that species' preset. */
export type PackedWood = Partial<Wood> & Pick<Wood, 'species'>

/** The preset a species' saved changes are counted from (a wood of the user's own: the default). */
const presetOf = (name: unknown) => WOODS.find(w => w.species === name) ?? DEFAULT_WOOD

/** What to save for a wood; the untouched default needs nothing. readWood puts it back together. */
export function packWood(wood: Wood | undefined): PackedWood | undefined {
  if (!wood) return undefined
  const preset = presetOf(wood.species)
  const changed = Object.entries(wood).filter(([k, v]) => k !== 'species' && v !== preset[k as keyof Wood])
  if (!changed.length && wood.species === DEFAULT_WOOD.species) return undefined
  return { species: wood.species, ...Object.fromEntries(changed) }
}

/** Old projects need no migration. Only pass known, finite values to shader uniforms. */
export function readWood(value?: Partial<Wood> | null): Wood {
  if (!value || typeof value !== 'object') return DEFAULT_WOOD
  const wood = { ...presetOf(value.species) }
  if (typeof value.species === 'string' && value.species.trim()) wood.species = value.species.trim().slice(0, 40)
  for (const k of ['base', 'grain'] as const) {
    const color = value[k]
    if (typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color)) wood[k] = color
  }
  if (value.cut === 'quarter' || value.cut === 'end') wood.cut = value.cut
  if (value.finish === 'raw' || value.finish === 'gloss') wood.finish = value.finish
  for (const key of Object.keys(woodRanges) as (keyof typeof woodRanges)[]) {
    const v = value[key]
    const [min, max] = woodRanges[key]
    if (typeof v === 'number' && Number.isFinite(v)) wood[key] = Math.max(min, Math.min(max, v))
  }
  return wood
}
