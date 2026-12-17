// The lid art as relief. Every layer on a field — the FORMA lettering and uploaded SVGs alike —
// is embossed the same EMBOSS_MM proud of the lid. Only the top of the relief takes the art's
// colour (the lettering colour for FORMA, each SVG shape's own fill or stroke); its walls are
// moulded lid, so the viewer gives them the lid's material.
//
// An SVG becomes outlines here (svgArt, browser only: it needs layout for transforms and styles),
// then shapes in field mm per layer (svgItems). flattenRelief stacks a field's items in drawing
// order: each shows only where nothing later covers it, clipped to the field, and pieces of one
// colour merge into one region, so the relief is a single flat top cut into coloured patches.
import type { Contour, PenContour, Pt } from '../../model/types'
import { boolean, cleanContours, signedArea, strokeOutline, unionNonZero } from '../../geometry/offset'
import { flattenPen, mapPen, penGeometry } from '../../geometry/pen'
import { elementPen, UNIT_MM } from '../../io/svgSource'
import { layerBox, LID_FIELDS, type FormaGlyphs, type LidArtLayer, type LidPlace } from './look'

/** How far all lid art stands proud of the lid, mm. */
export const EMBOSS_MM = 0.8

/** A patch's paint: a hex colour, or the lettering colour (Customize's Lettering, FORMA). */
export const LETTERING_PAINT = 'lettering'

/** A painted region in field mm (y up): simple, non-overlapping contours, outers and holes. */
export interface ReliefItem {
  paint: string
  region: Contour[]
}

/** One painted shape of an SVG, in its viewBox units (y down). */
export interface SvgPath {
  /** The element's index among the file's SHAPES, in document order (LidArtLayer.colors' key). */
  idx: number
  pen: PenContour[]
  fill: string | null
  fillRule: 'evenodd' | 'nonzero'
  stroke: string | null
  /** In viewBox units. */
  strokeWidth: number
}

export interface SvgArt {
  vb: { x: number; y: number; w: number; h: number }
  paths: SvgPath[]
}

/** The painted elements, in the order their index (LidArtLayer.colors' key) counts them. */
const SHAPES = 'path, rect, circle, ellipse, line, polyline, polygon'
const IDX = 'data-lidx'
/** Past this many shapes an SVG is not worth embossing (it'd stall the viewer); printed flat instead. */
const MAX_SHAPES = 3000

const hex2 = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0')

/** A computed CSS colour as #rrggbb; null for none/transparent. */
export function cssHex(c: string): string | null {
  const m = /rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)/.exec(c)
  if (!m) return /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : null
  const a = m[4] == null ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4])
  if (a < 0.02) return null
  return '#' + hex2(+m[1]) + hex2(+m[2]) + hex2(+m[3])
}

const cache = new Map<string, SvgArt | null>()

/**
 * An uploaded SVG's painted shapes, from its sanitized markup (look.ts prepareSvg, which ensures a
 * viewBox). Null when it has nothing to emboss (only text or images, say): the viewer prints it
 * flat instead. Cached per markup.
 */
export function svgArt(markup: string): SvgArt | null {
  if (cache.has(markup)) return cache.get(markup)!
  let art: SvgArt | null = null
  try {
    art = readSvg(markup)
  } catch {
    art = null
  }
  cache.set(markup, art)
  return art
}

function readSvg(markup: string): SvgArt | null {
  const doc = new DOMParser().parseFromString(markup, 'image/svg+xml')
  const src = doc.documentElement
  if (src.localName !== 'svg' || doc.getElementsByTagName('parsererror').length) return null
  const v = (src.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number)
  if (v.length !== 4 || !v.every(Number.isFinite) || v[2] <= 0 || v[3] <= 0) return null
  const vb = { x: v[0], y: v[1], w: v[2], h: v[3] }

  // Laid out off-screen at 1:1 user units, so getCTM is just the nested transforms.
  const host = document.createElement('div')
  host.style.cssText = 'position:absolute;left:-99999px;top:0;width:10px;height:10px;overflow:hidden;pointer-events:none'
  const svg = document.importNode(src, true) as unknown as SVGSVGElement
  svg.removeAttribute('preserveAspectRatio')
  svg.setAttribute('width', '100000')
  svg.setAttribute('height', '100000')
  svg.setAttribute('viewBox', '0 0 100000 100000')
  host.appendChild(svg)
  document.body.appendChild(host)
  try {
    const rootInv = svg.getCTM()?.inverse()
    // Number the shapes before <use> copies any: a copy shares its source's index, so a colour
    // picked for a symbol's shape repaints every use of it (as the browser draws it, too).
    const all = svg.querySelectorAll(SHAPES)
    if (all.length > MAX_SHAPES) return null
    all.forEach((e, i) => e.setAttribute(IDX, String(i)))
    // Local <use href="#id">: a copy of the target under the <use>, placed by its x/y.
    const byId = new Map<string, Element>()
    svg.querySelectorAll('[id]').forEach((e) => byId.set(e.id, e))
    svg.querySelectorAll('use').forEach((u) => {
      const href = (u.getAttribute('href') ?? u.getAttribute('xlink:href') ?? '').trim()
      const target = href.startsWith('#') ? byId.get(href.slice(1)) : undefined
      if (!target || u.contains(target) || target.contains(u)) return
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g')
      g.setAttribute('transform', `translate(${parseFloat(u.getAttribute('x') ?? '0') || 0} ${parseFloat(u.getAttribute('y') ?? '0') || 0})`)
      // A <symbol>'s children, not the symbol itself (it never renders).
      if (target.localName === 'symbol') for (const c of [...target.childNodes]) g.appendChild(c.cloneNode(true))
      else g.appendChild(target.cloneNode(true))
      u.appendChild(g)
    })
    // Gradients and patterns paint with their first stop's colour.
    const urlPaint = (p: string): string | null => {
      const id = /url\(\s*["']?#([^"')]+)/.exec(p)?.[1]
      const stop = id ? byId.get(id)?.querySelector('stop') : null
      return stop ? cssHex(getComputedStyle(stop).stopColor) : null
    }
    const paint = (p: string, opacity: number) => (opacity < 0.02 || p === 'none' ? null : p.startsWith('url(') ? urlPaint(p) : cssHex(p))

    const els = [...svg.querySelectorAll(SHAPES)]
    const paths: SvgPath[] = []
    for (const el of els) {
      if (el.closest('defs, clipPath, mask, marker, pattern, symbol')) continue
      const cs = getComputedStyle(el)
      if (cs.visibility === 'hidden') continue
      let opacity = 1
      let hidden = false
      for (let n: Element | null = el; n && n !== svg; n = n.parentElement) {
        const ns = getComputedStyle(n)
        if (ns.display === 'none') hidden = true
        opacity *= parseFloat(ns.opacity) || 0
      }
      if (hidden) continue
      const local = elementPen(el.localName, (k) => el.getAttribute(k), UNIT_MM.px)
      if (!local.length) continue
      let m = (el as SVGGraphicsElement).getCTM()
      if (m && rootInv) m = rootInv.multiply(m)
      const a = m ? [m.a, m.b, m.c, m.d, m.e, m.f] : [1, 0, 0, 1, 0, 0]
      const pen = mapPen(local, (p: Pt) => ({ x: a[0] * p.x + a[2] * p.y + a[4], y: a[1] * p.x + a[3] * p.y + a[5] }))
      const fill = el.localName === 'line' ? null : paint(cs.fill, opacity * parseFloat(cs.fillOpacity))
      const stroke = paint(cs.stroke, opacity * parseFloat(cs.strokeOpacity))
      const strokeWidth = (parseFloat(cs.strokeWidth) || 0) * Math.sqrt(Math.abs(a[0] * a[3] - a[1] * a[2]))
      if (!fill && !(stroke && strokeWidth > 0)) continue
      paths.push({ idx: Number(el.getAttribute(IDX) ?? -1), pen, fill, fillRule: cs.fillRule === 'evenodd' ? 'evenodd' : 'nonzero', stroke: strokeWidth > 0 ? stroke : null, strokeWidth })
    }
    return paths.length ? { vb, paths } : null
  } finally {
    host.remove()
  }
}

/** A closed region from fill contours (SVG closes open subpaths to fill them). */
function fillRegion(cs: Contour[], rule: 'evenodd' | 'nonzero'): Contour[] {
  const closed = cs.filter((c) => c.pts.length >= 3).map((c) => ({ pts: c.pts, closed: true }))
  if (!closed.length) return []
  return rule === 'evenodd' ? boolean('union', closed, []) : unionNonZero(closed)
}

/** An SVG layer's painted regions in field mm, in drawing order (each shape's fill, then its stroke). */
export function svgItems(art: SvgArt, l: LidArtLayer): ReliefItem[] {
  const b = layerBox(l, 1)
  const sx = b.w / art.vb.w
  const sy = l.h / art.vb.h
  const tx = (p: Pt): Pt => ({ x: b.x0 + (p.x - art.vb.x) * sx, y: b.y1 - (p.y - art.vb.y) * sy })
  const scale = Math.sqrt(sx * sy)
  const out: ReliefItem[] = []
  for (const p of art.paths) {
    const cs = penGeometry(mapPen(p.pen, tx)).contours
    const picked = l.colors?.[p.idx]
    if (p.fill) {
      const region = fillRegion(cs, p.fillRule)
      if (region.length) out.push({ paint: picked ?? p.fill, region })
    }
    const w = p.strokeWidth * scale
    if (p.stroke && w > 0.02) {
      const region = unionNonZero(strokeOutline(cs, w))
      if (region.length) out.push({ paint: picked ?? p.stroke, region })
    }
  }
  return out
}

/** The FORMA lettering of a layer, in field mm. */
export function formaItem(glyphs: FormaGlyphs, l: LidArtLayer): ReliefItem {
  const cs = glyphs.contours.map((c) => ({ closed: true, pts: c.pts.map((p) => ({ x: l.x + p.x * l.h, y: l.y + p.y * l.h })) }))
  return { paint: LETTERING_PAINT, region: unionNonZero(cs) }
}

const netArea = (cs: Contour[]) => Math.abs(cs.reduce((s, c) => s + signedArea(c.pts), 0))

/**
 * A field's relief top, cut into one region per paint: the items stacked in drawing order (later
 * on top), each showing only where no later item covers it, all clipped to the field. Paints in
 * the order they first show from the top. Slivers under `minArea` mm² are dropped.
 */
export function flattenRelief(place: LidPlace, items: ReliefItem[], minArea = 0.02): ReliefItem[] {
  const field: Contour[] = [{ pts: LID_FIELDS[place].outline, closed: true }]
  let covered: Contour[] = []
  const byPaint = new Map<string, Contour[]>()
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i]
    if (!it.region.length) continue
    let shown = boolean('intersection', it.region, field)
    if (shown.length && covered.length) shown = boolean('difference', shown, covered)
    covered = covered.length ? boolean('union', covered, it.region) : it.region
    if (!shown.length) continue
    const had = byPaint.get(it.paint)
    byPaint.set(it.paint, had ? boolean('union', had, shown) : shown)
  }
  const out: ReliefItem[] = []
  for (const [paint, region] of byPaint) {
    const clean = cleanContours(region)
    if (netArea(clean) >= minArea) out.push({ paint, region: clean })
  }
  return out
}

/** A shape's colour on a layer: the one picked for it, else the file's fill, else its stroke. */
export const shapeColor = (p: SvgPath, l: LidArtLayer): string => l.colors?.[p.idx] ?? p.fill ?? p.stroke ?? '#000000'

const recolored = new Map<string, string>()

/**
 * The SVG's markup with the picked colours in (for the editor's picture of it): each recoloured
 * shape's fill and stroke, whichever it paints, set inline over whatever the file styled.
 */
export function recolorSvg(markup: string, colors: Record<string, string> | undefined): string {
  if (!colors || !Object.keys(colors).length) return markup
  const key = JSON.stringify(colors) + markup
  const hit = recolored.get(key)
  if (hit) return hit
  const art = svgArt(markup)
  const doc = new DOMParser().parseFromString(markup, 'image/svg+xml')
  const els = doc.documentElement.querySelectorAll(SHAPES)
  for (const [k, c] of Object.entries(colors)) {
    const el = els[Number(k)] as SVGElement | undefined
    const p = art?.paths.find((q) => q.idx === Number(k))
    if (!el || !p) continue
    if (p.fill) el.style.setProperty('fill', c, 'important')
    if (p.stroke) el.style.setProperty('stroke', c, 'important')
  }
  const out = new XMLSerializer().serializeToString(doc.documentElement)
  if (recolored.size > 200) recolored.clear()
  recolored.set(key, out)
  return out
}

/** A shape flattened for picking, in viewBox units (y down). */
interface PickShape {
  path: SvgPath
  contours: Contour[]
  /** Its bounds, the stroke included. */
  x0: number
  y0: number
  x1: number
  y1: number
}

const picks = new WeakMap<SvgArt, PickShape[]>()

function pickShapes(art: SvgArt): PickShape[] {
  let out = picks.get(art)
  if (out) return out
  const tol = Math.max(art.vb.w, art.vb.h) / 1500
  out = art.paths.map((path) => {
    const contours = path.pen.map((pc) => flattenPen(pc, tol))
    const pts = contours.flatMap((c) => c.pts)
    const r = path.stroke ? path.strokeWidth / 2 : 0
    return {
      path,
      contours,
      x0: Math.min(...pts.map((p) => p.x)) - r,
      y0: Math.min(...pts.map((p) => p.y)) - r,
      x1: Math.max(...pts.map((p) => p.x)) + r,
      y1: Math.max(...pts.map((p) => p.y)) + r,
    }
  })
  picks.set(art, out)
  return out
}

/** Field mm ↔ a layer's viewBox units. */
function layerFrame(art: SvgArt, l: LidArtLayer) {
  const b = layerBox(l, 1)
  const sx = art.vb.w / b.w
  const sy = art.vb.h / l.h
  return { b, sx, sy, toVb: (p: Pt): Pt => ({ x: art.vb.x + (p.x - b.x0) * sx, y: art.vb.y + (b.y1 - p.y) * sy }) }
}

function segDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const t = dx || dy ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy))) : 0
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy)
}

function inside(p: Pt, cs: Contour[], rule: 'evenodd' | 'nonzero'): boolean {
  let wind = 0
  let cross = 0
  for (const c of cs) {
    const n = c.pts.length
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const a = c.pts[j]
      const b = c.pts[i]
      if (a.y <= p.y !== b.y <= p.y) {
        const x = a.x + ((p.y - a.y) / (b.y - a.y)) * (b.x - a.x)
        if (x > p.x) {
          cross++
          wind += b.y > a.y ? 1 : -1
        }
      }
    }
  }
  return rule === 'evenodd' ? cross % 2 === 1 : wind !== 0
}

/** The topmost shape of a layer under a field point (`reach` mm of slack for thin strokes), or null. */
export function shapeAt(art: SvgArt, l: LidArtLayer, pt: Pt, reach = 0): SvgPath | null {
  const { toVb, sx, sy } = layerFrame(art, l)
  const p = toVb(pt)
  const slack = reach * Math.sqrt(sx * sy)
  const shapes = pickShapes(art)
  for (let i = shapes.length - 1; i >= 0; i--) {
    const s = shapes[i]
    if (p.x < s.x0 - slack || p.x > s.x1 + slack || p.y < s.y0 - slack || p.y > s.y1 + slack) continue
    if (s.path.fill && inside(p, s.contours, s.path.fillRule)) return s.path
    if (s.path.stroke) {
      const r = s.path.strokeWidth / 2 + slack
      for (const c of s.contours) {
        const n = c.pts.length
        for (let k = 1; k < n + (c.closed ? 1 : 0); k++) if (segDist(p, c.pts[k - 1], c.pts[k % n]) <= r) return s.path
      }
    }
  }
  return null
}

/** The shapes of a layer lying wholly inside a field box (as Studio's marquee takes them). */
export function shapesIn(art: SvgArt, l: LidArtLayer, box: { x0: number; y0: number; x1: number; y1: number }): SvgPath[] {
  const { toVb } = layerFrame(art, l)
  const a = toVb({ x: box.x0, y: box.y1 })
  const b = toVb({ x: box.x1, y: box.y0 })
  return pickShapes(art)
    .filter((s) => s.x0 >= a.x && s.x1 <= b.x && s.y0 >= a.y && s.y1 <= b.y)
    .map((s) => s.path)
}

/** A shape's outline as an SVG path in field coordinates drawn y-down (the editor's frame), for its selection mark. */
export function shapeOutline(art: SvgArt, l: LidArtLayer, idx: number): string {
  const { b, sx, sy } = layerFrame(art, l)
  return pickShapes(art)
    .filter((s) => s.path.idx === idx)
    .flatMap((s) => s.contours)
    .map((c) => 'M' + c.pts.map((p) => `${+(b.x0 + (p.x - art.vb.x) / sx).toFixed(3)} ${+(-b.y1 + (p.y - art.vb.y) / sy).toFixed(3)}`).join('L') + (c.closed ? 'Z' : ''))
    .join('')
}
