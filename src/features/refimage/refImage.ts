// Reference images: a photo, scan, screenshot or SVG placed on the Design canvas at real size, to trace
// over or line work up against. It is never cut and never exported.
//
// A reference image is an ordinary shape of kind 'image' whose one contour is the picture's four corners
// in image order (top-left, top-right, bottom-right, bottom-left). The canvas draws the picture through the
// affine map those corners define, so every edit that moves contour points (move, scale, rotate, mirror,
// a rotated resize that bakes the transform) carries the picture along with no special cases.
//
// params:
//   src      the flattened picture (data URL) that is drawn
//   orig     the photo before cropping (data URL), kept so the crop can be edited again; absent when src
//            is the whole uncropped picture
//   quad     JSON [x,y]*4 of the crop corners as fractions of orig (or src) width/height
//   sizeMode 'free' | a paper preset id | 'custom'
//   landscape  orientation of a paper preset
//   opacity  0..1
import type { Contour, Pt, Shape } from '../../model/types'
import { shapeFromWorld } from '../../model/factory'
import { computeHomography, warpPerspective } from '../paper/homography'
import { lenMM } from '../../io/svgSource'
import { mmPerUserUnit, pxMMFor, sanitizeSvgTree } from '../../io/svgImport'

export const IMAGE_KIND = 'image' as const

export const isRefImage = (s: Pick<Shape, 'kind'> | undefined | null): boolean => s?.kind === IMAGE_KIND

/** Longest side (px) of a flattened reference image. Plenty to trace over at full screen. */
export const MAX_OUT_SIDE = 2800
/** Longest side (px) the photo is worked on at. */
export const MAX_PHOTO_SIDE = 3200
/** Long side of an image that has no real size of its own (a photo or screenshot without a sheet). */
export const DEFAULT_LONG_MM = 200
export const DEFAULT_OPACITY = 0.6

/** SVG `matrix()` that maps the unit square (image space 0..1) onto a reference image's world corners. */
export function imageMatrix(world: Contour[]): string | null {
  const q = world[0]?.pts
  if (!q || q.length < 4) return null
  const [tl, tr, , bl] = q
  const r = (v: number) => +v.toFixed(5)
  return `matrix(${r(tr.x - tl.x)} ${r(tr.y - tl.y)} ${r(bl.x - tl.x)} ${r(bl.y - tl.y)} ${r(tl.x)} ${r(tl.y)})`
}

/** World centre, rotation (degrees, TL->TR) and side lengths (mm) of a reference image. */
export function imageFrame(world: Contour[]): { center: Pt; rotation: number; w: number; h: number } | null {
  const q = world[0]?.pts
  if (!q || q.length < 4) return null
  const [tl, tr, br, bl] = q
  return {
    center: { x: (tl.x + tr.x + br.x + bl.x) / 4, y: (tl.y + tr.y + br.y + bl.y) / 4 },
    rotation: (Math.atan2(tr.y - tl.y, tr.x - tl.x) * 180) / Math.PI,
    w: Math.hypot(tr.x - tl.x, tr.y - tl.y),
    h: Math.hypot(bl.x - tl.x, bl.y - tl.y),
  }
}

export interface RefImageData {
  name: string
  src: string
  orig?: string
  /** Crop corners as fractions of the photo (TL TR BR BL). */
  quad?: Pt[]
  sizeMode: string
  landscape: boolean
  opacity: number
  wMm: number
  hMm: number
}

/** A reference image shape, centred on `center`, turned by `rotation` degrees. */
export function makeRefImageShape(d: RefImageData, center: Pt, rotation = 0): Shape {
  const w = d.wMm / 2
  const h = d.hMm / 2
  const corners: Pt[] = [
    { x: -w, y: -h },
    { x: w, y: -h },
    { x: w, y: h },
    { x: -w, y: h },
  ]
  const params: Record<string, string | number | boolean> = {
    src: d.src,
    sizeMode: d.sizeMode,
    landscape: d.landscape,
    opacity: d.opacity,
  }
  if (d.orig) params.orig = d.orig
  if (d.quad) params.quad = JSON.stringify(d.quad.map((p) => [+p.x.toFixed(5), +p.y.toFixed(5)]))
  const s = shapeFromWorld(IMAGE_KIND, d.name, [{ pts: corners, closed: true }], {
    // A guide never cuts; the image is also left out of plans, reviews and exports.
    cut: { type: 'guide', depth: null, offset: 0, bitDia: 3.175 },
    params,
  })
  return { ...s, x: center.x, y: center.y, rotation }
}

/** The crop corners stored on a reference image, as fractions of its photo. */
export function storedQuad(s: Shape): Pt[] | null {
  const raw = s.params?.quad
  if (typeof raw !== 'string') return null
  try {
    const a = JSON.parse(raw) as unknown
    if (!Array.isArray(a) || a.length !== 4) return null
    const pts = a.map((p) => (Array.isArray(p) ? { x: Number(p[0]), y: Number(p[1]) } : null))
    return pts.every((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y)) ? (pts as Pt[]) : null
  } catch {
    return null
  }
}

/* ------------------------------------------------------------------ */
/* Loading                                                              */
/* ------------------------------------------------------------------ */

export interface LoadedPicture {
  /** The picture at working resolution. */
  canvas: HTMLCanvasElement
  name: string
  /** The picture may have transparency (PNG, WebP, GIF, SVG), so it is kept as a lossless-ish format. */
  alpha: boolean
  /** An SVG file: its sanitised markup (drawn as vectors while uncropped) and real size when it has one. */
  svg?: { dataUrl: string; wMm: number | null; hMm: number | null }
}

export const isImageFile = (f: File) => /^image\//i.test(f.type) || /\.(png|jpe?g|gif|webp|bmp|avif|heic|heif|svg)$/i.test(f.name)
export const isSvgFile = (f: File) => /svg/i.test(f.type) || /\.svg$/i.test(f.name)

function decode(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.decoding = 'async'
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Could not read that file as an image'))
    img.src = url
  })
}

function canvasOf(src: CanvasImageSource, sw: number, sh: number, maxSide = MAX_PHOTO_SIDE): HTMLCanvasElement {
  const k = Math.min(1, maxSide / Math.max(sw, sh))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(sw * k))
  c.height = Math.max(1, Math.round(sh * k))
  const ctx = c.getContext('2d')
  if (ctx) {
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(src, 0, 0, c.width, c.height)
  }
  return c
}

/** Sanitised SVG markup with an explicit pixel size, and its real size in mm when the file states one. */
function prepareSvg(text: string): { markup: string; pxW: number; pxH: number; wMm: number | null; hMm: number | null } {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml')
  if (doc.getElementsByTagName('parsererror').length) throw new Error('Could not read this SVG file')
  const root = doc.documentElement
  if (root.nodeName.toLowerCase().replace(/^.*:/, '') !== 'svg') throw new Error('Not an SVG file')
  sanitizeSvgTree(root)
  const vbRaw = (root.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number)
  const vb = vbRaw.length === 4 && vbRaw.every(Number.isFinite) && vbRaw[2] > 0 && vbRaw[3] > 0 ? { width: vbRaw[2], height: vbRaw[3] } : null
  const wAttr = root.getAttribute('width')
  const hAttr = root.getAttribute('height')
  const pxMM = pxMMFor(text)
  let wMm: number | null = null
  let hMm: number | null = null
  if (vb) {
    const k = mmPerUserUnit(wAttr, hAttr, vb, pxMM)
    wMm = vb.width * k
    hMm = vb.height * k
  } else {
    wMm = lenMM(wAttr)
    hMm = lenMM(hAttr)
  }
  const aspect = vb ? vb.width / vb.height : wMm && hMm ? wMm / hMm : 1
  // Rasterised big enough to crop and trace from; the vectors themselves are kept while uncropped.
  const pxW = aspect >= 1 ? 2400 : Math.round(2400 * aspect)
  const pxH = aspect >= 1 ? Math.round(2400 / aspect) : 2400
  if (!vb && wMm && hMm) root.setAttribute('viewBox', `0 0 ${wAttr ? parseFloat(wAttr) : wMm} ${hAttr ? parseFloat(hAttr) : hMm}`)
  root.setAttribute('width', String(pxW))
  root.setAttribute('height', String(pxH))
  if (!root.getAttribute('preserveAspectRatio')) root.setAttribute('preserveAspectRatio', 'xMidYMid meet')
  const markup = new XMLSerializer().serializeToString(root)
  const has = (v: number | null) => v != null && Number.isFinite(v) && v > 0
  return { markup, pxW, pxH, wMm: has(wMm) ? wMm : null, hMm: has(hMm) ? hMm : null }
}

/** Read an image or SVG file into a working canvas. EXIF orientation is applied. */
export async function loadPicture(file: File): Promise<LoadedPicture> {
  const name = file.name.replace(/\.[^.]+$/, '') || 'Reference image'
  if (isSvgFile(file)) {
    const svg = prepareSvg(await file.text())
    const dataUrl = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg.markup)
    const img = await decode(dataUrl)
    const canvas = document.createElement('canvas')
    canvas.width = svg.pxW
    canvas.height = svg.pxH
    const ctx = canvas.getContext('2d')
    ctx?.drawImage(img, 0, 0, svg.pxW, svg.pxH)
    return { canvas, name, alpha: true, svg: { dataUrl, wMm: svg.wMm, hMm: svg.hMm } }
  }
  const alpha = !/jpe?g|heic|heif/i.test(file.type || file.name)
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
    const canvas = canvasOf(bmp, bmp.width, bmp.height)
    bmp.close()
    return { canvas, name, alpha }
  } catch {
    const url = URL.createObjectURL(file)
    try {
      const img = await decode(url)
      return { canvas: canvasOf(img, img.naturalWidth, img.naturalHeight), name, alpha }
    } finally {
      URL.revokeObjectURL(url)
    }
  }
}

/** Load a data URL (a stored reference image) back into a canvas. */
export async function canvasFromDataUrl(url: string): Promise<HTMLCanvasElement> {
  const img = await decode(url)
  return canvasOf(img, img.naturalWidth || 1024, img.naturalHeight || 1024)
}

/* ------------------------------------------------------------------ */
/* Cropping                                                             */
/* ------------------------------------------------------------------ */

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y)

/** The whole picture as a crop. */
export const fullQuad = (w: number, h: number): Pt[] => [
  { x: 0, y: 0 },
  { x: w, y: 0 },
  { x: w, y: h },
  { x: 0, y: h },
]

/** True when the crop is the whole picture (nothing to flatten). */
export function isFullQuad(q: Pt[], w: number, h: number): boolean {
  const tol = Math.max(w, h) * 0.002
  return fullQuad(w, h).every((p, i) => dist(p, q[i]) <= tol)
}

/** True when the crop is an upright rectangle (a plain crop, no perspective). */
export function isAxisRect(q: Pt[]): boolean {
  const tol = 0.5
  return Math.abs(q[0].y - q[1].y) < tol && Math.abs(q[3].y - q[2].y) < tol && Math.abs(q[0].x - q[3].x) < tol && Math.abs(q[1].x - q[2].x) < tol
}

/**
 * Flatten the cropped region of `src` into a rectangle with the given true aspect (w / h). The output is as
 * sharp as the photo allows: its long side follows the longest edge of the crop, capped at MAX_OUT_SIDE.
 */
export function flattenCrop(src: HTMLCanvasElement, quad: Pt[], aspect: number): HTMLCanvasElement {
  const srcLong = Math.max(dist(quad[0], quad[1]), dist(quad[3], quad[2]), dist(quad[0], quad[3]), dist(quad[1], quad[2]))
  const long = Math.max(16, Math.min(MAX_OUT_SIDE, Math.round(srcLong)))
  const outW = Math.max(1, Math.round(aspect >= 1 ? long : long * aspect))
  const outH = Math.max(1, Math.round(aspect >= 1 ? long / aspect : long))
  const out = document.createElement('canvas')
  out.width = outW
  out.height = outH
  const ctx = out.getContext('2d', { willReadFrequently: true })
  if (!ctx) return out
  ctx.imageSmoothingQuality = 'high'
  if (isAxisRect(quad)) {
    // A plain crop: no warp needed, the browser resamples.
    const x = Math.min(quad[0].x, quad[3].x)
    const y = Math.min(quad[0].y, quad[1].y)
    ctx.drawImage(src, x, y, Math.max(1, quad[1].x - x), Math.max(1, quad[3].y - y), 0, 0, outW, outH)
    return out
  }
  const sctx = src.getContext('2d', { willReadFrequently: true })
  if (!sctx) return out
  const data = sctx.getImageData(0, 0, src.width, src.height)
  // Maps each output pixel back to the photo, so the warp pulls colours without holes.
  const Hinv = computeHomography(fullQuad(outW, outH), quad)
  ctx.putImageData(warpPerspective(data, Hinv, outW, outH), 0, 0)
  return out
}

/** Encode a canvas for storing in the design: JPEG for photos, WebP (or PNG) where transparency matters. */
export function encodeCanvas(c: HTMLCanvasElement, alpha: boolean, quality = 0.86): string {
  if (!alpha) return c.toDataURL('image/jpeg', quality)
  const webp = c.toDataURL('image/webp', quality)
  return webp.startsWith('data:image/webp') ? webp : c.toDataURL('image/png')
}
