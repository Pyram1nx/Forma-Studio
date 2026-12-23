// Cut files: the carve as a job packet the Origin can run file by file.
//
// One SVG per moment of every setup (board → side → moment), plus the cut-out, numbered in the
// order they are cut and named after the side, the moment and the bit, so it is never a question
// what to cut when and with what. A cut sheet (plain text) goes with them: the setups, the flips,
// and per file the bit, the depths and what is in it.
//
// Every file of one setup shares the same frame: identical width, height and viewBox, with the
// block outline as a guide. Placed the same way on the block, all of a side's files line up with
// each other — no shifting cut paths around to re-centre them on the workpiece between bits.
import type { Contour, Shape, Units } from '../../model/types'
import { fmtLen } from '../../model/factory'
import { contoursToD } from '../../geometry/svgPath'
import { boolean } from '../../geometry/offset'
import { bboxOfContours, bboxValid, emptyBBox, worldContours } from '../../geometry/transform'
import { SHAPER_NS } from '../../io/svgExport'
import { releaseCuts, type CarvePlan } from './carvePlan'
import type { LayeredPlan } from './layers'
import { STAGE_LABEL, type SideResult } from './multiSide'
import type { PlacedModel } from './loadModel'
import { sideFrame, type SideId } from './sideAnalysis'

export interface CutFile {
  /** File name, numbered in cut order. */
  name: string
  text: string
}

export interface CutFilesOptions {
  /** The model's name, for the cut sheet. */
  baseName: string
  /** Block margin around the model, mm (the block outline is model footprint ± margin). */
  margin: number
  units: Units
  /** The whole placed model: the block is its footprint ± margin, whatever piece a board holds. */
  model: PlacedModel
  /** Manual depth passes the plan was made with, mm (0 / undefined: Auto Pass). */
  passStep?: number
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const n4 = (v: number) => +v.toFixed(4)
export const inches = (mm: number) => +(mm / 25.4).toFixed(5)
/** Safe in file names on every OS: 1/4" → 1-4in. */
export const safe = (s: string) =>
  s
    .replace(/"/g, 'in')
    .replace(/[\\/:*?<>|]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim()

const STYLE = {
  outside: { fill: '#000000', stroke: 'none' },
  inside: { fill: '#FFFFFF', stroke: '#000000' },
  online: { fill: 'none', stroke: '#7F7F7F' },
  pocket: { fill: '#7F7F7F', stroke: 'none' },
  guide: { fill: 'none', stroke: '#0068FF' },
} as const

/**
 * The block outline in a setup's design frame. The block is the whole model's footprint ± margin
 * over the board's height (a board of a layered job holds only a piece of the model, but the
 * board itself is full size), mapped into the side's frame and seen from that side.
 */
function blockRect(side: SideId, piece: PlacedModel, offsetZ: number, z0: number, z1: number, o: CutFilesOptions): Contour {
  const { toSide } = sideFrame(side, piece)
  const b = o.model.bbox
  let x0 = Infinity
  let x1 = -Infinity
  let y0 = Infinity
  let y1 = -Infinity
  for (const x of [b.min.x - o.margin, b.max.x + o.margin])
    for (const y of [b.min.y - o.margin, b.max.y + o.margin])
      for (const z of [z0 - offsetZ, z1 - offsetZ]) {
        const q = toSide(x, y, z)
        x0 = Math.min(x0, q[0])
        x1 = Math.max(x1, q[0])
        // Design space is y-down.
        y0 = Math.min(y0, -q[1])
        y1 = Math.max(y1, -q[1])
      }
  return {
    closed: true,
    pts: [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ],
  }
}

const rectW = (c: Contour) => Math.max(...c.pts.map((p) => p.x)) - Math.min(...c.pts.map((p) => p.x))
const rectH = (c: Contour) => Math.max(...c.pts.map((p) => p.y)) - Math.min(...c.pts.map((p) => p.y))

/** A plan's shapes, pockets clipped to the block (there is no wood to pocket outside it). */
function planShapes(plan: CarvePlan, block: Contour): { s: Omit<Shape, 'id'> & { id?: string }; cs: Contour[] }[] {
  return plan.shapes
    .map((s) => {
      let cs = worldContours(s as Shape)
      if (s.cut.type === 'pocket') cs = boolean('intersection', cs, [block])
      return { s, cs }
    })
    .filter((x) => x.cs.length)
}

/** One path of a cut file: its name, its cut settings and its contours (design space, y down). */
export interface CutFileItem {
  s: { name: string; cut: { type: Shape['cut']['type']; depth: number | null; offset: number; bitDia: number } }
  cs: Contour[]
}

/** A cut file: the block outline (blue guide) and the cuts, every one in the shared frame. */
export function svgFile(title: string, frame: { minX: number; minY: number; w: number; h: number }, block: Contour, items: CutFileItem[], anchor?: { x: number; y: number }): string {
  const toDoc = (cs: Contour[]) => cs.map((c) => ({ ...c, pts: c.pts.map((p) => ({ x: p.x - frame.minX, y: p.y - frame.minY })) }))
  const body: string[] = []
  body.push(
    `  <path id="block" d="${contoursToD(toDoc([block]))}" fill="none" stroke="${STYLE.guide.stroke}" stroke-width="0.1" vector-effect="non-scaling-stroke" shaper:cutType="guide" shaper:pathType="closed"><title>Block outline — line this up with the stock</title></path>`,
  )
  if (anchor) {
    // The anchor: a cross on the workpiece's bottom-left corner (design space is y-down).
    const r = Math.max(2, Math.min(6, Math.min(frame.w, frame.h) / 20))
    const cross: Contour[] = [
      { closed: false, pts: [{ x: anchor.x - r, y: anchor.y }, { x: anchor.x + r, y: anchor.y }] },
      { closed: false, pts: [{ x: anchor.x, y: anchor.y - r }, { x: anchor.x, y: anchor.y + r }] },
    ]
    body.push(
      `  <path id="anchor" d="${contoursToD(toDoc(cross))}" fill="none" stroke="${STYLE.guide.stroke}" stroke-width="0.1" vector-effect="non-scaling-stroke" shaper:cutType="guide" shaper:pathType="open"><title>Anchor — bottom-left corner of the workpiece</title></path>`,
    )
  }
  items.forEach(({ s, cs }, i) => {
    const allOpen = cs.every((c) => !c.closed)
    const type = allOpen && s.cut.type !== 'guide' ? 'online' : s.cut.type
    const st = STYLE[type]
    const attrs = [
      `id="cut${i + 1}"`,
      `d="${contoursToD(toDoc(cs))}"`,
      `fill="${st.fill}"`,
      `stroke="${st.stroke}"`,
      `stroke-width="0.1"`,
      `fill-rule="evenodd"`,
      `vector-effect="non-scaling-stroke"`,
      `shaper:cutType="${type}"`,
    ]
    if (type !== 'guide' && s.cut.depth != null) attrs.push(`shaper:cutDepth="${inches(s.cut.depth)} in"`)
    attrs.push(`shaper:cutOffset="${inches(s.cut.offset)}in"`)
    if (s.cut.bitDia) attrs.push(`shaper:toolDia="${inches(s.cut.bitDia)}in"`)
    attrs.push(`shaper:pathType="${allOpen ? 'open' : 'closed'}"`)
    body.push(`  <path ${attrs.join(' ')}><title>${esc(s.name)}</title></path>`)
  })
  return [
    `<?xml version="1.0" encoding="UTF-8" standalone="no"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:shaper="${SHAPER_NS}"`,
    `     width="${n4(frame.w)}mm" height="${n4(frame.h)}mm" viewBox="0 0 ${n4(frame.w)} ${n4(frame.h)}" version="1.1">`,
    `  <!-- Created with Forma Studio: ${esc(title)} -->`,
    ...body,
    `</svg>`,
  ].join('\n')
}

/** A manual pass's shape name ends "· pass 2/4 · 6 mm": the cut it belongs to is the name before that. */
const PASS = / · pass (\d+)\/(\d+) · [^·]+$/

/** What a moment's file holds, in a line: "6 pockets 2–12 mm, 6 contour paths". */
function contents(plan: CarvePlan, L: (mm: number) => string): string {
  // A stack of manual passes is one cut: count it once, at its last (deepest) pass.
  const by = (role: string) =>
    plan.shapes.filter((s) => {
      if (s.meta?.role !== role) return false
      const m = PASS.exec(s.name)
      return !m || m[1] === m[2]
    })
  const range = (ss: Omit<Shape, 'id'>[]) => {
    const ds = ss.map((s) => s.cut.depth ?? 0)
    const lo = Math.min(...ds)
    const hi = Math.max(...ds)
    return Math.abs(hi - lo) < 1e-6 ? L(hi) : `${L(lo)} → ${L(hi)}`
  }
  const parts: string[] = []
  const pk = by('pocket')
  const tp = by('toolpath')
  const ol = by('outline')
  if (pk.length) parts.push(`${pk.length} pocket${pk.length > 1 ? 's' : ''} (${range(pk)}) — cut each to its own depth`)
  if (tp.length) parts.push(`${tp.length} contour path${tp.length > 1 ? 's' : ''} on the line (${range(tp)})`)
  for (const s of ol)
    parts.push(
      `${s.name.replace(PASS, ` · ${L(s.cut.depth ?? 0)}`).split(' · ').slice(-2).join(' ')}, ${s.cut.type === 'inside' ? 'inside cut (the slot hugs the part, its ends round at the bridges)' : 'on the line (the line is the bit centre, outside the part)'}`,
    )
  return parts.join('; ') || 'nothing to cut'
}

/** The cut files and the cut sheet for a layered plan, in cut order. */
export function buildCutFiles(plan: LayeredPlan, o: CutFilesOptions): CutFile[] {
  const L = (mm: number) => fmtLen(mm, o.units)
  const files: CutFile[] = []
  const sheet: string[] = [
    `3D Carve — ${o.baseName}`,
    ``,
    `Cut the files in number order. Each file is one moment: one bit, start to finish.`,
    `Within a file: the grey pockets first (each to its own depth, shallow ones first —`,
    `every pocket is a terrace, cut once to its floor), then the grey contour lines (on the`,
    `line, at their own depths), then the cut-out's inside cuts (white with a black outline).`,
    `The blue rectangle in every file is the block: line it up with the stock. All files of one`,
    `side share the same frame, so they stay aligned when you change bits.`,
    ``,
    ...(o.passStep && o.passStep > 0
      ? [
          `Depth passes are stacked (for an Origin without Auto Pass): every cut is a stack of`,
          `identical shapes, each ${L(o.passStep)} deeper than the one before ("pass 1/4", "pass 2/4", …).`,
          `Hover the stack and press the select button to step through its shapes; stop at the`,
          `shallowest pass you haven't cut (its depth shows on screen), cut it, select the next.`,
          ``,
        ]
      : [
          `Every cut is one shape at its final depth: use Auto Pass (or Bench Pilot) to step down.`,
          `A path that is the same over many layers is cut once, to the deepest of them.`,
          ``,
        ]),
  ]
  const multiLayer = plan.layers.length > 1
  let no = 0
  const pad = (k: number) => String(k).padStart(2, '0')
  let total = 0
  for (const l of plan.layers)
    for (const s of l.plan.sides) total += s.plans.filter((p) => p.shapes.length).length + s.plans.filter((p) => p.tabs?.release.length).length
  const width = Math.max(2, String(total).length)
  for (const layer of plan.layers) {
    if (multiLayer) sheet.push(`=== Board ${layer.index + 1} of ${plan.layers.length}: ${L(layer.z1 - layer.z0)} thick ===`, ``)
    let first = true
    const releases: { side: SideResult; p: CarvePlan; block: Contour; frame: { minX: number; minY: number; w: number; h: number } }[] = []
    for (const side of layer.plan.sides) {
      const block = blockRect(side.side, layer.placed, layer.offsetZ, layer.z0, layer.z1, o)
      const per = side.plans.map((p) => ({ p, items: planShapes(p, block) }))
      // One frame for the whole setup: the block and everything any of its files reaches.
      const b = emptyBBox()
      bboxOfContours([block], b)
      for (const x of per) for (const it of x.items) bboxOfContours(it.cs, b)
      const frame = bboxValid(b) ? { minX: b.minX, minY: b.minY, w: b.maxX - b.minX, h: b.maxY - b.minY } : { minX: 0, minY: 0, w: 10, h: 10 }
      sheet.push(
        `${first ? 'Setup' : 'Flip the block'}: ${side.label} face up.` +
          (side.faceOffset > 0 ? ` Depths are measured from the stock face (${L(side.faceOffset)} above the model).` : '') +
          ` Block ${L(rectW(block))} × ${L(rectH(block))} as seen from this side.`,
      )
      first = false
      per.forEach(({ p, items }, k) => {
        if (!items.length) return
        const stage = side.stages[k]
        no++
        const role = STAGE_LABEL[stage.role]
        const what = stage.role === 'cutout' ? 'Cut out' : stage.role === 'channel' ? 'Channel' : `Moment ${stage.moment} ${role}`
        const name = `${pad(no).padStart(width, '0')} ${multiLayer ? `Board ${layer.index + 1} · ` : ''}${side.label} · ${what} · ${safe(p.bit.name)}.svg`
        files.push({ name, text: svgFile(`${o.baseName} — ${name}`, frame, block, items) })
        sheet.push(
          `  ${pad(no).padStart(width, '0')}  ${what} — ${p.bit.name} (Ø${L(p.bit.diameter)})`,
          `      ${contents(p, L)}`,
        )
        if (stage.role === 'cutout' && p.tabs?.bridges.length) sheet.push(`      cut the bridges only to their own (shallower) depth: they hold the part in the block for the next flip`)
        if (stage.role === 'channel')
          sheet.push(`      the cut-out's slots from this side: under the bridges only up to their underside, so the bridges stay`)
        if (stage.role === 'cutout' && p.tabs?.release.length) releases.push({ side, p, block, frame })
      })
      sheet.push(``)
    }
    // The bridges come off last, after every setup, in a file of their own: until then they hold
    // the part in the block. The block goes back on the cut-out's face for it.
    for (const { side, p, block, frame } of releases) {
      no++
      const release = p.tabs!.release
      const cuts = releaseCuts(p, side.label, o.units, o.passStep)
      const relName = `${pad(no).padStart(width, '0')} ${multiLayer ? `Board ${layer.index + 1} · ` : ''}${side.label} · Bridge release · ${safe(p.bit.name)}.svg`
      const items = cuts.map(({ name, depth }) => ({
        s: { ...p.shapes[0], name, cut: { type: 'online' as const, depth, offset: 0, bitDia: p.bit.diameter } },
        cs: release,
      }))
      files.push({ name: relName, text: svgFile(`${o.baseName} — ${relName}`, frame, block, items) })
      if (side !== layer.plan.sides[layer.plan.sides.length - 1]) sheet.push(`Flip the block back: ${side.label} face up.`)
      sheet.push(
        `  ${pad(no).padStart(width, '0')}  Bridge release — ${p.bit.name} (Ø${L(p.bit.diameter)}), last of all, ${side.label} face up`,
        `      ${release.length} closed there-and-back path${release.length > 1 ? 's' : ''} over the bridges, on the line, to ${L(p.tabs!.releaseDepth)}:`,
        cuts.length > 1
          ? `      cut the stacked passes in order (${cuts.map((c) => L(c.depth)).join(', ')}) until the bridge is gone`
          : `      use Auto Pass — it plunges a little deeper on every pass back and forth until the bridge is gone`,
        ``,
      )
    }
  }
  if (plan.warnings.length) sheet.push(`Notes:`, ...plan.warnings.map((w) => `  - ${w}`), ``)
  files.unshift({ name: `${pad(0).padStart(width, '0')} Cut sheet — ${safe(o.baseName)}.txt`, text: sheet.join('\n') })
  return files
}
