// SVG files as insert items: an SVG read with the studio's own importer (io/svgImport.ts) keeps
// the cut types and depths it carries — a shaper:cutType / shaper:cutDepth attribute, or the
// colours Shaper writes when there is none. Each cut shape in the file becomes its own item,
// pocketed as drawn: a pocket / outside / inside region comes in at its depth, a closed on-line
// line comes in as a pocket of the area it closes, and a single line (open, or closed round no
// area) comes in as an on-line cut: the centreline itself, cut by a bit the user picks (the
// file's own to start with). Design shows the kerf that bit leaves, round at the ends, at its
// depth; Plan cuts the line on line. Guides are not cut, and strokes too short to be slots
// (lettering, marks) are skipped, each counted in the note the dialog shows. Like a traced
// drawing it is a cutout: a see-through blue ghost of the hole, which other items may sit in
// without an overlap warning.
import type { Contour, CutType, Pt, ShapesImport } from '../../model/types'
import { boolean, signedArea, simplify, splitRegions, strokeOutline } from '../../geometry/offset'
import { registerItem, type ItemDef } from './catalog'
import { boundsOf, extrudeOutline, G, M } from './models'

export interface SvgShape {
  /** Item id, `svg:…`. */
  id: string
  name: string
  /** Footprint, mm, in the Systainer frame (y toward the back), centred on its bounds. */
  contours: Contour[]
  /** The cut type the file gave the shape (guides never get this far). */
  cutType: CutType
  /** Cut depth from the file, mm; null = the file didn't say. */
  depth: number | null
  /** The file's bit for its single lines, mm (the width `contours` gives them); absent when it has none. */
  slot?: number
  /**
   * The single lines themselves, open centrelines in the frame of `contours`: cut on line by the
   * bit the placed item names (params.bit). Absent in layouts saved before on-line cuts, whose
   * slots stay as `contours` drew them.
   */
  lines?: Contour[]
  /** With `lines`: the areas the shape closes besides them (pocketed), same frame. */
  regions?: Contour[]
}

export const SVG_PREFIX = 'svg:'
export const isSvg = (itemId: string) => itemId.startsWith(SVG_PREFIX)

/** How deep a shape cuts until the user says otherwise (or the file did), mm. */
const DEFAULT_DEPTH = 20
/** Outlines smaller than this (mm²) are specks, not things to pocket. */
const MIN_AREA_MM2 = 20
/** An open line whose ends are this close (mm) was meant to go all the way round. */
const CLOSE_GAP_MM = 4
/** Single lines shorter than this (mm, all of a shape's together) are lettering or marks, not slots. */
const MIN_SLOT_LEN_MM = 12
/** Slot width when the file names no bit, mm (⅛″, Shaper's usual). */
const DEFAULT_SLOT_MM = 3.175
/** A closed outline with less area than this × its length (mm) is a line drawn there and back. */
const THIN_RATIO = 0.25
/** The bits an on-line cut may take, mm across. */
export const LINE_BIT_MIN = 0.3
export const LINE_BIT_MAX = 25

const typeLabel: Record<CutType, string> = { online: 'on-line', outside: 'outside', inside: 'inside', pocket: 'pocket', guide: 'guide' }

/**
 * The kerf a bit `bit` mm across leaves along `lines`, round at the ends, joined to the areas
 * `regions` pockets with them: outlines positive, holes negative.
 */
export function kerfFootprint(regions: Contour[], lines: Contour[], bit: number): Contour[] {
  const slots = lines.length ? strokeOutline(lines, bit) : []
  if (!slots.length) return regions
  return normalizedWindings(regions.length ? boolean('union', regions, slots) : slots)
}

/** An on-line shape at one bit: its kerf footprint, lines and regions, centred on the footprint (as the posed model is). */
interface LineFit {
  contours: Contour[]
  lines: Contour[]
  regions: Contour[]
}

function lineFits(t: SvgShape): (bit: number) => LineFit {
  const lines = t.lines ?? []
  const regions = t.regions ?? []
  const cache = new Map<number, LineFit>()
  return (bit) => {
    const k = Math.round(bit * 1000) / 1000
    let f = cache.get(k)
    if (f) return f
    const fp = kerfFootprint(regions, lines, k)
    const b = boundsOf(fp.length ? fp : lines)
    const shift = (cs: Contour[]) => cs.map((c) => ({ closed: c.closed, pts: c.pts.map((p) => ({ x: p.x - b.cx, y: p.y - b.cy })) }))
    f = { contours: shift(fp), lines: shift(lines), regions: shift(regions) }
    cache.set(k, f)
    // A bit typed in by hand at every step must not grow this without end.
    if (cache.size > 24) cache.delete(cache.keys().next().value!)
    return f
  }
}

function svgDef(t: SvgShape): ItemDef {
  const lined = !!t.lines?.length
  const fileBit = t.slot ?? DEFAULT_SLOT_MM
  const fit = lined ? lineFits(t) : null
  const lineCount = t.lines?.length ?? 0
  return {
    id: t.id,
    name: t.name,
    short: t.name,
    cats: [],
    note: lined
      ? `From your SVG: ${lineCount === 1 ? 'a line' : `${lineCount} lines`} cut on line${t.regions?.length ? ` with the ${typeLabel[t.cutType]} area round ${lineCount === 1 ? 'it' : 'them'}` : ''}${t.depth != null ? `, ${t.depth} mm deep` : ''}. The kerf shown is the bit's: change the bit to see how it cuts.`
      : `From your SVG, cut as drawn: ${typeLabel[t.cutType]}${typeof t.slot === 'number' ? `, a ${+t.slot.toFixed(1)} mm slot along each line` : ''}${t.depth != null ? `, ${t.depth} mm deep` : ''}. Set how deep it cuts.`,
    cutout: true,
    // It is the cut: its top on the foam's face, as deep as the cut goes (the depth stretches it, never moves it).
    fillsCut: true,
    // Its automatic depth is the one the file gave it, so the way back says so.
    ...(t.depth != null && {
      autoDepth: {
        label: 'File',
        on: `The depth from your SVG file (${+t.depth.toFixed(2)} mm). Type a depth to set your own.`,
        back: `Back to the depth from your SVG file (${+t.depth.toFixed(2)} mm)`,
      },
    }),
    // Holes in a shape leave their foam standing (as long as the cutter fits round them).
    islands: true,
    params: [
      { key: 'h', label: 'Depth', def: t.depth ?? DEFAULT_DEPTH, min: 1, max: 200 },
      ...(lined ? [{ key: 'bit', label: 'Bit', def: Math.min(LINE_BIT_MAX, Math.max(LINE_BIT_MIN, fileBit)), min: LINE_BIT_MIN, max: LINE_BIT_MAX }] : []),
    ],
    poses: [{ id: 'flat', label: 'Flat', rot: [0, 0, 0] }],
    ...(fit && {
      onLine: (p: Record<string, number>) => {
        const f = fit(p.bit)
        return { lines: f.lines, regions: f.regions }
      },
    }),
    // A see-through ghost like the other cutouts; it is also the footprint the pocket is traced from.
    build: (p) => G(M(extrudeOutline(fit ? fit(p.bit).contours : t.contours, p.h, Math.min(0.4, p.h / 6)), 'ghost')),
  }
}

/** Make imported shapes known to the catalogue (on load, and as they are imported). */
export function registerSvg(shapes: readonly SvgShape[]): void {
  for (const t of shapes) registerItem(svgDef(t))
}

/** The catalogue's "Import SVG" tile: it opens a file picker rather than placing a model (shown as the shapes icon). */
export const SVG_TILE: ItemDef = {
  id: 'import-svg',
  name: 'Import SVG',
  short: 'Import SVG',
  cats: [],
  poses: [{ id: 'flat', label: 'Flat', rot: [0, 0, 0] }],
  build: () => G(),
}

/** Even-odd ray cast: is p inside this one contour? */
function inContour(p: Pt, c: Contour): boolean {
  let inside = false
  const pts = c.pts
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i]
    const b = pts[j]
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

/**
 * One winding per depth: outlines positive, the holes inside them negative, whatever the file
 * used (fill-rule evenodd lets a hole wind the same way as its outline). Nesting comes from
 * containment counts, so it needs no windings to be right in the first place.
 */
function normalizedWindings(cs: Contour[]): Contour[] {
  return cs.map((c, i) => {
    let depth = 0
    for (let j = 0; j < cs.length; j++) if (j !== i && inContour(c.pts[0], cs[j])) depth++
    // Even depth is an outline (y toward the back: counter-clockwise, positive area), odd a hole.
    const a = signedArea(c.pts)
    return (a > 0) === (depth % 2 === 0) ? c : { closed: c.closed, pts: c.pts.slice().reverse() }
  })
}

/** A shape's title or id from the file, kept short enough for the list and the drag chip. */
const nameOf = (name: string): string => {
  const t = name.trim() || 'SVG shape'
  return t.length > 28 ? t.slice(0, 27) + '…' : t
}

const pathLength = (pts: Pt[]) => pts.reduce((s, p, i) => (i ? s + Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y) : s), 0)

/**
 * An SVG import as insert items: one per cut shape, laid out as drawn and centred on the file's
 * bounds (the caller places that centre where the file was dropped). Each shape keeps its own
 * cut type and depth; the note says what could not come in as pockets. Empty when nothing in the
 * file makes a closed outline.
 */
export function svgItemsFromImport(payload: ShapesImport, newId: () => string): { made: { shape: SvgShape; at: Pt }[]; note?: string } {
  const notes = [...(payload.warnings ?? [])]
  const guides = payload.shapes.filter((s) => s.cut.type === 'guide').length
  let open = 0
  let online = 0
  let slotCount = 0
  let unsetDepth = 0
  // The shapes that make pockets, in file order, still in the file's place.
  const kept: { name: string; type: CutType; depth: number | null; cs: Contour[]; slot?: number; lines?: Contour[]; regions?: Contour[] }[] = []
  for (const s of payload.shapes) {
    const type = s.cut.type
    // Guides are not cut, so they bring no pocket (as in Studio; any depth on them is ignored).
    if (type === 'guide') continue
    // Sheet y runs down, the Systainer's toward the back: mirror into the insert's frame.
    const mirrored = s.contours.map((c) => ({ closed: c.closed, pts: c.pts.map((p) => ({ x: p.x + s.x, y: -(p.y + s.y) })) }))
    // Areas the shape closes, and single lines (open, or closed round no area: drawn there and back).
    const regions: Contour[] = []
    const lines: Contour[] = []
    for (const c of mirrored) {
      const len = pathLength(c.closed ? [...c.pts, c.pts[0]] : c.pts)
      if (c.closed) {
        if (Math.abs(signedArea(c.pts)) >= THIN_RATIO * len) regions.push(c)
        else lines.push({ closed: false, pts: [...c.pts, c.pts[0]] })
        continue
      }
      // An open line whose ends nearly meet was meant to go all the way round.
      const a = c.pts[0]
      const b = c.pts[c.pts.length - 1]
      if (Math.hypot(b.x - a.x, b.y - a.y) <= CLOSE_GAP_MM && len > 4 * CLOSE_GAP_MM) regions.push({ closed: true, pts: c.pts })
      else lines.push(c)
    }
    // A line is cut on line: the kerf is the bit's, round at the ends (the file's bit to start with).
    // Short strokes are lettering or marks, not slots to hold anything.
    const lineLen = lines.reduce((sum, c) => sum + pathLength(c.pts), 0)
    const slotted = lines.length > 0 && lineLen >= MIN_SLOT_LEN_MM
    if (lines.length && !slotted) open++
    const slotW = s.cut.bitDia > 0 ? s.cut.bitDia : DEFAULT_SLOT_MM
    const slots = slotted ? strokeOutline(lines, slotW) : []
    if (!regions.length && !slots.length) continue
    const areas = regions.length ? normalizedWindings(regions) : []
    const cs = slots.length ? kerfFootprint(areas, lines, slotW) : areas
    if (!cs.length) continue
    const area = splitRegions(cs).reduce((sum, r) => sum + Math.abs(signedArea(r[0].pts)), 0)
    if (area < MIN_AREA_MM2) continue
    if (slots.length) slotCount++
    else if (type === 'online') online++
    if (s.cut.depth == null) unsetDepth++
    kept.push({ name: nameOf(s.name), type, depth: s.cut.depth, cs, ...(slots.length ? { slot: slotW, lines, regions: areas } : {}) })
  }
  if (!kept.length) {
    if (guides) notes.push(`${guides} guide${guides === 1 ? '' : 's'} not cut (guides are not pockets).`)
    if (open) notes.push(`${open} short stroke${open === 1 ? '' : 's'} (under ${MIN_SLOT_LEN_MM} mm, like lettering) skipped.`)
    return { made: [], note: notes.join(' ') || 'No shapes to cut were found in this file.' }
  }
  // Centred where the file had them: each shape on its own bounds, placed relative to the file's.
  const all = boundsOf(kept.flatMap((k) => k.cs))
  const made = kept.map((k) => {
    const b = boundsOf(k.cs)
    const local = (c: Contour, closed: boolean) => ({ closed, pts: simplify(c.pts, 0.05, closed).map((p) => ({ x: p.x - b.cx, y: p.y - b.cy })) })
    return {
      shape: {
        id: SVG_PREFIX + newId(),
        name: k.name,
        cutType: k.type,
        depth: k.depth,
        ...(k.slot ? { slot: k.slot } : {}),
        ...(k.lines && { lines: k.lines.map((c) => local(c, false)), regions: (k.regions ?? []).map((c) => local(c, true)) }),
        contours: k.cs.map((c) => local(c, true)),
      },
      at: { x: b.cx - all.cx, y: b.cy - all.cy },
    }
  })
  if (guides) notes.push(`${guides} guide${guides === 1 ? '' : 's'} not cut (guides are not pockets).`)
  if (open) notes.push(`${open} short stroke${open === 1 ? '' : 's'} (under ${MIN_SLOT_LEN_MM} mm, like lettering) skipped.`)
  if (slotCount) notes.push(`${slotCount} single line${slotCount === 1 ? '' : 's'} brought in as on-line cut${slotCount === 1 ? '' : 's'}: pick the bit in ${slotCount === 1 ? 'its' : 'their'} settings to see the kerf.`)
  if (online) notes.push(`${online} on-line cut${online === 1 ? '' : 's'} brought in as the pocket${online === 1 ? '' : 's'} of the area${online === 1 ? '' : 's'} they close.`)
  if (unsetDepth) notes.push(`Shapes without a depth came in ${DEFAULT_DEPTH} mm deep.`)
  return { made, note: notes.length ? notes.join(' ') : undefined }
}
