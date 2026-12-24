// The Systainer's look: the colours of its parts and the art on the two label fields of its lid
// (the recessed field across the top and the panel left of the T-Loc on the front). Kept on the
// layout (Layout.look), so each design remembers its own, and undo covers it.
//
// The fields are measured on the shipped lid mesh (public/models/systainer/assembly.bin):
//  - top: the recess floor at z = 110 (the rest of the lid top is at 112), x ±117.5, from the
//    straight front edge at y = −114 back to a shallow arc (R ≈ 855) that peaks at y = 8 on the
//    centreline, every corner filleted r 6;
//  - front: the panel face at y = −144.2 left of the latch's round pocket, x −179..−95.5,
//    z 80.5..110.5, a plain rectangle.
// Field coordinates are mm in the lid's frame, read the way the user sees the field: top is
// (x, y) with y toward the back (up in the editor), front is (x, z) with z up.
import type { Pt } from '../../model/types'

export type LookPart = 'base' | 'lid' | 'handle' | 'latch' | 'pins' | 'lettering'
export type LidPlace = 'top' | 'front'

/** One thing on a label field: the FORMA lettering (raised, in the lettering colour) or an uploaded SVG (printed). */
export interface LidArtLayer {
  id: string
  kind: 'forma' | 'svg'
  /** Centre in field coordinates, mm. */
  x: number
  y: number
  /** Height, mm; the width follows the art's own aspect. */
  h: number
  /** svg: the file's markup, and its width / height. */
  svg?: string
  aspect?: number
  /** svg: the file name, for the layer list. */
  name?: string
  /**
   * svg: colours picked for its shapes, #rrggbb by the shape's index among the file's painted
   * elements (lidRelief.ts SHAPES, in document order). One colour repaints the shape's fill and its
   * stroke; a shape with none keeps the file's own colours.
   */
  colors?: Record<string, string>
}

export interface SysLook {
  /** Part colours as #rrggbb; absent = the default, which follows the light/dark appearance. */
  colors?: Partial<Record<LookPart, string>>
  /** The art on each field; absent = the default FORMA lettering. */
  art?: Partial<Record<LidPlace, LidArtLayer[]>>
}

export const LOOK_PARTS: { id: LookPart; label: string; title: string }[] = [
  { id: 'base', label: 'Base', title: 'The box the insert sits in' },
  { id: 'lid', label: 'Lid', title: 'The lid shell' },
  { id: 'handle', label: 'Handle', title: 'The carry handle on the lid' },
  { id: 'latch', label: 'Lock', title: 'The T-Loc catch on the front' },
  { id: 'pins', label: 'Hinge pins', title: 'The pins the lid turns on' },
  { id: 'lettering', label: 'Lettering', title: 'The raised FORMA lettering' },
]

/** Each part's colour before the user picks one: [light appearance, dark], as the viewer has always drawn it. */
export const LOOK_DEFAULTS: Record<LookPart, [light: number, dark: number]> = {
  base: [0xc9ccd2, 0x4b4f57],
  lid: [0xc9ccd2, 0x4b4f57],
  handle: [0xa9adb6, 0x2b2d32],
  latch: [0xa9adb6, 0x2b2d32],
  pins: [0xc9ccd2, 0x4b4f57],
  lettering: [0x63676f, 0xa9aeb8],
}

/** A part's colour as #rrggbb: the user's pick, else its default in this appearance. */
export function partColor(look: SysLook | undefined, part: LookPart, dark: boolean): string {
  const c = look?.colors?.[part] ?? (part === 'pins' ? look?.colors?.base : undefined)
  return c ?? '#' + LOOK_DEFAULTS[part][dark ? 1 : 0].toString(16).padStart(6, '0')
}

export interface LidField {
  place: LidPlace
  label: string
  /** Bounds in field coordinates. */
  x0: number
  x1: number
  y0: number
  y1: number
  /** The field's outline, counter-clockwise, field coordinates. */
  outline: Pt[]
  /** Where it sits on the lid, for the 3D decal: the plane's offset along its normal. */
  surface: number
  /** Texture resolution, px per mm. */
  ppm: number
}

/** Points along an arc about (cx, cy), from a0 to a1 (radians), `n` steps, end included. */
function arc(cx: number, cy: number, r: number, a0: number, a1: number, n: number): Pt[] {
  const out: Pt[] = []
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n
    out.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) })
  }
  return out
}

function topOutline(): Pt[] {
  const W = 117.5
  const Y0 = -114
  const R = 855
  const r = 6
  const acy = 8 - R
  // The back corners: a fillet r 6 tangent to the side (x = ±W) and inside the big arc.
  const fx = W - r
  const fy = acy + Math.sqrt((R - r) ** 2 - fx * fx)
  // Where the fillet meets the arc: on the line from the arc's centre through the fillet's.
  const ta = Math.atan2(fy - acy, fx)
  const pts: Pt[] = []
  // Front edge, left to right, with its corner fillets.
  pts.push(...arc(-W + r, Y0 + r, r, Math.PI, 1.5 * Math.PI, 6))
  pts.push(...arc(W - r, Y0 + r, r, 1.5 * Math.PI, 2 * Math.PI, 6))
  // Right side up into the back-right fillet, then the big arc to the left, then the left fillet.
  pts.push(...arc(fx, fy, r, 0, ta, 6))
  pts.push(...arc(0, acy, R, ta, Math.PI - ta, 40).slice(1, -1))
  pts.push(...arc(-fx, fy, r, Math.PI - ta, Math.PI, 6))
  return pts
}

export const LID_FIELDS: Record<LidPlace, LidField> = {
  top: { place: 'top', label: 'Lid top', x0: -117.5, x1: 117.5, y0: -114, y1: 8, outline: topOutline(), surface: 110, ppm: 8 },
  front: {
    place: 'front',
    label: 'Front left',
    x0: -179,
    x1: -95.5,
    y0: 80.5,
    y1: 110.5,
    outline: [
      { x: -179, y: 80.5 },
      { x: -95.5, y: 80.5 },
      { x: -95.5, y: 110.5 },
      { x: -179, y: 110.5 },
    ],
    surface: -144.2,
    ppm: 16,
  },
}

/** The FORMA lettering's place on each field before the user moves it (as it always sat on the lid). */
export const FORMA_DEFAULT: Record<LidPlace, { x: number; y: number; h: number }> = {
  top: { x: 0, y: -62, h: 22 },
  front: { x: -138, y: 96, h: 7 },
}

/** The cap height the FORMA contours are built at; layers scale from it. */
export const FORMA_CAP: Record<LidPlace, number> = { top: 22, front: 7 }

export const defaultArt = (place: LidPlace): LidArtLayer[] => [{ id: `forma-${place}`, kind: 'forma', ...FORMA_DEFAULT[place] }]

/** A field's layers, the default lettering where the user has set none. */
export const artFor = (look: SysLook | undefined, place: LidPlace): LidArtLayer[] => look?.art?.[place] ?? defaultArt(place)

/** The largest SVG kept on a layout (it is saved with the design). */
/**
 * Lid art is stored in the design (browser storage, the .forma file, and the account's synced copy
 * of the open design), so it's kept small: an uploaded SVG at most MAX_SVG_BYTES once tidied
 * (tidySvg), and all of a design's lid art together at most MAX_ART_BYTES. A logo is a few kB.
 */
export const MAX_SVG_BYTES = 50_000
export const MAX_ART_BYTES = 150_000

/** The bytes of uploaded art a look holds (both fields), or of some layers. */
export function artBytes(src: SysLook | LidArtLayer[] | undefined): number {
  const layers = Array.isArray(src) ? src : [...(src?.art?.top ?? []), ...(src?.art?.front ?? [])]
  return layers.reduce((n, l) => n + (l.kind === 'svg' && l.svg ? l.svg.length : 0), 0)
}

export const kB = (bytes: number) => `${Math.max(1, Math.round(bytes / 1000))} kB`

const SVG_NS = 'http://www.w3.org/2000/svg'
const XLINK_NS = 'http://www.w3.org/1999/xlink'
/** Attributes whose numbers are coordinates or lengths (rounded by tidySvg). */
const NUMERIC_ATTRS = new Set(['d', 'points', 'transform', 'x', 'y', 'width', 'height', 'cx', 'cy', 'r', 'rx', 'ry', 'x1', 'y1', 'x2', 'y2', 'stroke-width', 'fx', 'fy', 'offset'])
const NUMBER = /-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi

/** Compact SVG paths can separate coordinates with only a sign or decimal point.
 * Rounding "-.001" to "0" must not append a digit to the preceding number. */
export function roundSvgNumbers(input: string, decimals: number) {
  return input.replace(NUMBER, (n, offset) => {
    const value = String(+(+n).toFixed(decimals))
    return offset && /[.\d]/.test(input[offset - 1]) && !value.startsWith('-') ? ' ' + value : value
  })
}

/**
 * An SVG with what doesn't draw taken out, to keep stored art small: comments, metadata, titles,
 * editor data (Inkscape, Illustrator, Sketch… elements and attributes outside SVG's own namespace,
 * data-*), ids nothing refers to, and the whitespace between tags. Coordinates are rounded to
 * 1/20 000 of the drawing's size (a 200 mm logo to 0.01 mm). Works on the element in place.
 */
export function tidySvg(root: Element) {
  const vb = (root.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number)
  const size = vb.length === 4 && vb[2] > 0 && vb[3] > 0 ? Math.max(vb[2], vb[3]) : 1000
  const decimals = Math.max(0, Math.min(6, Math.ceil(Math.log10(20000 / size))))
  // Every #id something refers to (href, url(#…) in attributes and style sheets).
  const text = new XMLSerializer().serializeToString(root)
  // A style sheet may select by id: then every id stays.
  const keepIds = !!root.querySelector('style')
  const used = new Set([...text.matchAll(/(?:url\(\s*['"]?#|href\s*=\s*["']#)([^"')\s]+)/g)].map((m) => m[1]))
  const walk = (el: Element) => {
    for (const n of [...el.childNodes]) {
      if (n.nodeType === 8 || n.nodeType === 7) n.remove()
      else if (n.nodeType === 3) {
        // Whitespace between tags; text inside <text>/<style> stays.
        if (!/\S/.test(n.textContent ?? '') && !['text', 'tspan', 'textPath'].includes(el.localName)) n.remove()
      } else if (n.nodeType === 1) {
        const c = n as Element
        if (c.namespaceURI !== SVG_NS || ['metadata', 'title', 'desc'].includes(c.localName)) c.remove()
        else walk(c)
      }
    }
    for (const a of [...el.attributes]) {
      const foreign = a.namespaceURI && a.namespaceURI !== XLINK_NS && a.namespaceURI !== 'http://www.w3.org/2000/xmlns/' && a.namespaceURI !== 'http://www.w3.org/XML/1998/namespace'
      if (foreign || a.name.startsWith('data-') || (a.name === 'id' && !keepIds && !used.has(a.value)) || a.name === 'xml:space' || a.name === 'enable-background' || a.name === 'version') el.removeAttribute(a.name)
      else if (a.name.startsWith('xmlns:') && a.name !== 'xmlns:xlink') el.removeAttribute(a.name)
      else if (NUMERIC_ATTRS.has(a.name)) {
        // Arc flags may be written run together ("0 01.5.5"), which a number pattern would misread:
        // a path with arcs keeps its numbers. Transforms keep more places (their scales multiply).
        if (a.name === 'd' && /[aA]/.test(a.value)) continue
        el.setAttribute(a.name, roundSvgNumbers(a.value, a.name === 'transform' ? Math.max(decimals, 4) : decimals).replace(/\s+/g, ' ').trim())
      }
    }
  }
  walk(root)
}

const HEX = /^#[0-9a-f]{6}$/i

/** A look read from storage, every field checked (null for nothing usable). */
export function cleanLook(raw: unknown): SysLook | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const r = raw as SysLook
  const colors: SysLook['colors'] = {}
  for (const p of LOOK_PARTS) {
    const c = r.colors?.[p.id]
    if (typeof c === 'string' && HEX.test(c)) colors[p.id] = c.toLowerCase()
  }
  const art: SysLook['art'] = {}
  for (const place of ['top', 'front'] as const) {
    const layers = r.art?.[place]
    if (!Array.isArray(layers)) continue
    art[place] = layers.filter(
      (l): l is LidArtLayer =>
        !!l &&
        typeof l.id === 'string' &&
        (l.kind === 'forma' || (l.kind === 'svg' && typeof l.svg === 'string' && typeof l.aspect === 'number' && l.aspect > 0)) &&
        [l.x, l.y, l.h].every((n) => typeof n === 'number' && Number.isFinite(n)) &&
        l.h > 0,
    ).map((l) => {
      if (l.colors === undefined) return l
      const colors: Record<string, string> = {}
      if (l.kind === 'svg' && l.colors && typeof l.colors === 'object')
        for (const [k, c] of Object.entries(l.colors)) if (/^\d+$/.test(k) && typeof c === 'string' && HEX.test(c)) colors[k] = c.toLowerCase()
      const { colors: _, ...rest } = l
      return Object.keys(colors).length ? { ...rest, colors } : rest
    })
  }
  const out: SysLook = {}
  if (Object.keys(colors).length) out.colors = colors
  if (Object.keys(art).length) out.art = art
  return Object.keys(out).length ? out : undefined
}

/** The look with one part's colour set (or reset, with null). */
export function withColor(look: SysLook | undefined, part: LookPart, color: string | null): SysLook | undefined {
  const colors = { ...look?.colors }
  if (color) colors[part] = color.toLowerCase()
  else delete colors[part]
  return cleanLook({ ...look, colors })
}

/** The look with one field's layers set (null: back to the default lettering). */
export function withArt(look: SysLook | undefined, place: LidPlace, layers: LidArtLayer[] | null): SysLook | undefined {
  const art = { ...look?.art }
  if (layers) art[place] = layers
  else delete art[place]
  return cleanLook({ ...look, art })
}

/** A layer with some of its shapes recoloured (null: back to the file's own colours). */
export function withShapeColors(l: LidArtLayer, idxs: number[], c: string | null): LidArtLayer {
  const colors = { ...l.colors }
  for (const i of idxs) {
    if (c) colors[i] = c.toLowerCase()
    else delete colors[i]
  }
  const rest: LidArtLayer = { ...l }
  delete rest.colors
  return Object.keys(colors).length ? { ...rest, colors } : rest
}

/** The width / height an SVG draws at: its viewBox, else its width and height, else null. */
export function svgAspect(svg: Element): number | null {
  const vb = (svg.getAttribute('viewBox') ?? '').split(/[\s,]+/).map(Number)
  if (vb.length === 4 && vb[2] > 0 && vb[3] > 0) return vb[2] / vb[3]
  const w = parseFloat(svg.getAttribute('width') ?? '')
  const h = parseFloat(svg.getAttribute('height') ?? '')
  return w > 0 && h > 0 ? w / h : null
}

/**
 * An uploaded SVG made ready to draw: scripts, event handlers and outside references stripped
 * (it is only ever drawn as an image, which runs none of them, but it is also saved with the
 * design), a viewBox given so it scales, and its aspect read.
 */
export function prepareSvg(text: string): { svg: string; aspect: number } {
  // Past this a file isn't worth reading in: no tidying brings it under the limit.
  if (text.length > 40 * MAX_SVG_BYTES) throw new Error(`That SVG is ${kB(text.length)}; lid art has to be under ${kB(MAX_SVG_BYTES)}. Simplify it and try again.`)
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml')
  const root = doc.documentElement
  if (root.nodeName.toLowerCase() !== 'svg' || doc.getElementsByTagName('parsererror').length) throw new Error('That file isn’t a readable SVG.')
  for (const el of [...root.querySelectorAll('script, foreignObject')]) el.remove()
  for (const el of [root, ...root.querySelectorAll('*')]) {
    for (const a of [...el.attributes]) {
      const v = a.value.trim().toLowerCase()
      if (a.name.toLowerCase().startsWith('on')) el.removeAttribute(a.name)
      else if ((a.localName === 'href' || a.name === 'src') && !v.startsWith('#') && !v.startsWith('data:image/')) el.removeAttribute(a.name)
    }
  }
  let aspect = svgAspect(root)
  if (!aspect) {
    // No size at all: measure what it draws.
    const host = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    host.setAttribute('style', 'position:absolute;left:-99999px;top:0;visibility:hidden')
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g')
    for (const c of [...root.childNodes]) g.appendChild(document.importNode(c, true))
    host.appendChild(g)
    document.body.appendChild(host)
    const b = g.getBBox()
    host.remove()
    if (!(b.width > 0 && b.height > 0)) throw new Error('That SVG draws nothing.')
    root.setAttribute('viewBox', `${b.x} ${b.y} ${b.width} ${b.height}`)
    aspect = b.width / b.height
  } else if (!root.getAttribute('viewBox')) {
    root.setAttribute('viewBox', `0 0 ${parseFloat(root.getAttribute('width')!)} ${parseFloat(root.getAttribute('height')!)}`)
  }
  tidySvg(root)
  // Drawn into a box of the layer's size, filling it.
  root.setAttribute('preserveAspectRatio', 'none')
  if (!root.getAttribute('xmlns')) root.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  const svg = new XMLSerializer().serializeToString(root)
  if (svg.length > MAX_SVG_BYTES) throw new Error(`That SVG is ${kB(svg.length)} even tidied; lid art has to be under ${kB(MAX_SVG_BYTES)}. Simplify it (fewer points, no embedded pictures) and try again.`)
  return { svg, aspect }
}

/** An SVG's markup as a data URL for an <img> or <image>. */
export const svgUrl = (svg: string) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)

/** A layer's box in field coordinates (FORMA's aspect from its contours). */
export function layerBox(l: LidArtLayer, formaAspect: number) {
  const w = l.h * (l.kind === 'forma' ? formaAspect : l.aspect ?? 1)
  return { x0: l.x - w / 2, x1: l.x + w / 2, y0: l.y - l.h / 2, y1: l.y + l.h / 2, w }
}

/** An outline as SVG path data, y flipped to the screen's (down). */
export const outlinePath = (pts: Pt[]) => 'M' + pts.map((p) => `${+p.x.toFixed(3)} ${+(-p.y).toFixed(3)}`).join('L') + 'Z'

const images = new Map<string, Promise<HTMLImageElement>>()
/** An SVG layer decoded at a pixel size (cached: the viewer repaints on every look change). */
function svgImage(svg: string, w: number, h: number): Promise<HTMLImageElement> {
  const key = `${w}x${h}:${svg}`
  let p = images.get(key)
  if (!p) {
    // Sized markup so the browser rasterises it crisply at the size drawn.
    const root = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement
    root.setAttribute('width', String(w))
    root.setAttribute('height', String(h))
    const sized = new XMLSerializer().serializeToString(root)
    p = new Promise((res, rej) => {
      const img = new Image()
      img.onload = () => res(img)
      img.onerror = () => rej(new Error('SVG failed to draw'))
      img.src = svgUrl(sized)
    })
    images.set(key, p)
    if (images.size > 64) images.delete(images.keys().next().value!)
  }
  return p
}

/**
 * Paint a field's SVG layers into a canvas covering its bounds (ppm px per mm), clipped to its
 * outline. Null when there are none (the field is plain, or only lettered).
 */
export async function paintField(place: LidPlace, layers: LidArtLayer[]): Promise<HTMLCanvasElement | null> {
  const svgs = layers.filter((l) => l.kind === 'svg' && l.svg)
  if (!svgs.length || typeof document === 'undefined') return null
  const f = LID_FIELDS[place]
  const k = f.ppm
  const W = Math.round((f.x1 - f.x0) * k)
  const H = Math.round((f.y1 - f.y0) * k)
  const imgs = await Promise.all(
    svgs.map((l) => {
      const b = layerBox(l, 1)
      return svgImage(l.svg!, Math.max(1, Math.round(b.w * k)), Math.max(1, Math.round(l.h * k))).catch(() => null)
    }),
  )
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const g = c.getContext('2d')!
  // Field coordinates to pixels, y flipped.
  const px = (x: number) => (x - f.x0) * k
  const py = (y: number) => (f.y1 - y) * k
  g.beginPath()
  f.outline.forEach((p, i) => (i ? g.lineTo(px(p.x), py(p.y)) : g.moveTo(px(p.x), py(p.y))))
  g.closePath()
  g.clip()
  svgs.forEach((l, i) => {
    const img = imgs[i]
    if (!img) return
    const b = layerBox(l, 1)
    g.drawImage(img, px(b.x0), py(b.y1), b.w * k, l.h * k)
  })
  return c
}

/** Snap targets (one axis): the field's edges and centre, and the other layers' edges and centres. */
export function snapLines(place: LidPlace, others: { x0: number; x1: number; y0: number; y1: number }[]) {
  const f = LID_FIELDS[place]
  const xs = [f.x0, (f.x0 + f.x1) / 2, f.x1]
  // The top field's back edge is an arc: its centre line snaps to the middle of the straight part.
  const ys = place === 'top' ? [f.y0, (f.y0 + -6) / 2, -6, f.y1] : [f.y0, (f.y0 + f.y1) / 2, f.y1]
  for (const o of others) {
    xs.push(o.x0, (o.x0 + o.x1) / 2, o.x1)
    ys.push(o.y0, (o.y0 + o.y1) / 2, o.y1)
  }
  return { xs, ys }
}

/**
 * Snap a box's edges or centre (whichever is nearest) to the closest line within `tol`: the shift
 * to apply, and the line it landed on (for the guide), per axis.
 */
export function snapBox(lo: number, hi: number, lines: number[], tol: number): { d: number; at: number | null } {
  let best = { d: 0, at: null as number | null }
  let bestDist = tol
  for (const v of [lo, (lo + hi) / 2, hi])
    for (const t of lines) {
      const dist = Math.abs(t - v)
      if (dist <= bestDist) {
        bestDist = dist
        best = { d: t - v, at: t }
      }
    }
  return best
}

export interface FormaGlyphs {
  /** FORMA's contours, centred on the origin, y up, 1 unit tall. */
  contours: { closed: boolean; pts: Pt[] }[]
  /** Width / height. */
  aspect: number
}

let forma: Promise<FormaGlyphs> | null = null
/** The FORMA lettering in the Forma Studio face, built once (the font loads on demand). */
export function formaGlyphs(): Promise<FormaGlyphs> {
  forma ??= import('../../io/text')
    .then(({ textToContours }) => textToContours('FORMA', 'Forma Studio', 22))
    .then((cs) => {
      const pts = cs.flatMap((c) => c.pts)
      const [x0, x1] = [Math.min(...pts.map((p) => p.x)), Math.max(...pts.map((p) => p.x))]
      const [y0, y1] = [Math.min(...pts.map((p) => p.y)), Math.max(...pts.map((p) => p.y))]
      const h = y1 - y0
      // Glyph contours run y down; flip them to read upright.
      const contours = cs.map((c) => ({ closed: true, pts: c.pts.map((p) => ({ x: (p.x - (x0 + x1) / 2) / h, y: -(p.y - (y0 + y1) / 2) / h })) }))
      return { contours, aspect: (x1 - x0) / h }
    })
  forma.catch(() => (forma = null))
  return forma
}

/** FORMA's aspect before the font has loaded (measured on the Forma Studio face). */
export const FORMA_ASPECT_GUESS = 4.2
