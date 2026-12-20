// Joinery cut files: each board's cut layout as SVG files the Origin can run, like the 3D Carve's.
//
// One SVG per board and bit (a board that takes two bits gets two files), numbered in cut order,
// plus a plain-text cut sheet. Every cut path carries its cut type, depth, offset and bit diameter
// (the shaper: attributes the Origin reads), exactly as the carve's files do.
//
// Anchor: every file of a board has the same width, height and viewBox, and the board's outline is
// in it as a blue guide. The file's top-left corner is therefore a fixed point of the board, so
// placing the board at the machine origin (as the guide shows) lines every file up with the
// workpiece. No re-centring between bits.
import type { Contour, Units } from '../../model/types'
import { fmtLen } from '../../model/factory'
import { bboxOfContours, bboxValid, emptyBBox } from '../../geometry/transform'
import { safe, svgFile, type CutFile, type CutFileItem } from '../carve3d/cutFiles'
import type { JointModel, LayoutCut } from './joints'

export type { CutFile }

export interface JointCutFilesOptions {
  /** Joint name for the file names and the cut sheet, e.g. "Dovetail". */
  baseName: string
  units: Units
}

const rectCorner = (c: Contour) => ({
  x: Math.min(...c.pts.map((p) => p.x)),
  y: Math.min(...c.pts.map((p) => p.y)),
  w: Math.max(...c.pts.map((p) => p.x)) - Math.min(...c.pts.map((p) => p.x)),
  h: Math.max(...c.pts.map((p) => p.y)) - Math.min(...c.pts.map((p) => p.y)),
})

/** A layout's cuts grouped by bit, in the order the bits first appear. */
function byBit(cuts: LayoutCut[]): LayoutCut[][] {
  const groups = new Map<string, LayoutCut[]>()
  for (const k of cuts) {
    const key = `${k.bitId ?? 'custom'}|${k.bitDia}`
    groups.set(key, [...(groups.get(key) ?? []), k])
  }
  return [...groups.values()]
}

/** The cut files (cut sheet first) for a joint: tail board, then pin board. */
export function buildJointCutFiles(m: JointModel, o: JointCutFilesOptions): CutFile[] {
  const L = (mm: number) => fmtLen(mm, o.units)
  const files: CutFile[] = []
  const sheet: string[] = [
    `Joinery — ${o.baseName}`,
    ``,
    `Cut the files in number order. Each file is one board with one bit.`,
    `The blue rectangle in every file is the board: line it up with the stock. All files of`,
    `one board share the same frame, so they stay aligned when you change bits. The blue cross`,
    `is the anchor: the bottom-left corner of the board, the same point in every file.`,
    `Cuts are pockets (grey, each to its own depth) or lines (cut on the line).`,
    `Every cut is one shape at its final depth: use Auto Pass (or Bench Pilot) to step down.`,
    ``,
  ]
  const boards = (['tail', 'pin'] as const).map((which) => ({ which, lay: m.layouts[which] }))
  const total = boards.reduce((n, b) => n + byBit(b.lay.cuts).length, 0)
  const width = Math.max(2, String(total).length)
  const pad = (k: number) => String(k).padStart(width, '0')
  let no = 0
  for (const { which, lay } of boards) {
    // One frame per board: the board outline and everything any of its cuts reaches.
    const b = emptyBBox()
    bboxOfContours([lay.guide], b)
    for (const k of lay.cuts) bboxOfContours(k.contours, b)
    const frame = bboxValid(b) ? { minX: b.minX, minY: b.minY, w: b.maxX - b.minX, h: b.maxY - b.minY } : { minX: 0, minY: 0, w: 10, h: 10 }
    const g = rectCorner(lay.guide)
    sheet.push(
      `${lay.title} (${m.names[which]}): ${lay.sub}.`,
      `  Board ${L(g.w)} × ${L(g.h)} as drawn. Frame ${L(frame.w)} × ${L(frame.h)}; the anchor (blue cross, id "anchor") is the board's bottom-left corner, ${L(g.x - frame.minX)} right and ${L(frame.minY + frame.h - (g.y + g.h))} up from the file's bottom-left.`,
    )
    for (const cuts of byBit(lay.cuts)) {
      no++
      const bit = cuts[0]
      const bitName = bit.bitId ? `${bit.bitId} ` : ''
      const name = `${pad(no)} ${safe(lay.title)} · ${safe(`${bitName}Ø${L(bit.bitDia)}`)}.svg`
      const items: CutFileItem[] = cuts.map((k) => ({
        s: { name: k.name, cut: { type: k.type, depth: k.depth, offset: k.offset, bitDia: k.bitDia } },
        cs: k.contours,
      }))
      files.push({ name, text: svgFile(`${o.baseName} — ${name}`, frame, lay.guide, items, { x: g.x, y: g.y + g.h }) })
      const depths = [...new Set(cuts.map((k) => L(k.depth)))].join(', ')
      sheet.push(`  ${pad(no)}  ${lay.title} — Ø${L(bit.bitDia)} bit: ${cuts.length} cut${cuts.length > 1 ? 's' : ''}, depth ${depths}`)
      for (const note of new Set(cuts.map((k) => k.note))) sheet.push(`      ${note}`)
    }
    sheet.push(``)
  }
  if (m.warnings.length) sheet.push(`Notes:`, ...m.warnings.map((w) => `  - ${w}`), ``)
  files.unshift({ name: `${pad(0)} Cut sheet — ${safe(o.baseName)}.txt`, text: sheet.join('\n') })
  return files
}
