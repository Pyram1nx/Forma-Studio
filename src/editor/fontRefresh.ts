// When a library font file is redrawn, text already placed with the earlier file keeps its old outlines (a
// text shape stores its geometry). On opening a design, such text is re-typeset with the current file.
//
// A text shape's curves may have had moves, mirrors, rotations or scales baked into them, so the old file is
// used to typeset the same text again and the stored curves are matched against it node for node: an exact
// affine fit proves the shape is untouched old-font text and gives the transform to put on the new outlines.
// Anything that doesn't fit (text from the current file, hand-edited curves) is left alone.
import type { PenContour, Pt, Shape } from '../model/types'
import { findFont, findStyle } from '../io/fontCatalog'
import { loadStyle, typesetFont } from '../io/text'
import { mapPen, penGeometry } from '../geometry/pen'
import { useStore } from '../state/store'
import { textParams } from './textOps'

/** x' = a·x + b·y + c, y' = d·x + e·y + f */
export type Affine = [number, number, number, number, number, number]

/** Largest allowed miss (mm) between the stored curves and the re-typeset old outlines under the fitted map. */
const FIT_TOLERANCE = 0.005

export const applyAffine = (m: Affine, p: Pt): Pt => ({ x: m[0] * p.x + m[1] * p.y + m[2], y: m[3] * p.x + m[4] * p.y + m[5] })

/** Every anchor and handle, in order; null when the two pen sets aren't built alike. */
function pairPoints(a: PenContour[], b: PenContour[]): [Pt[], Pt[]] | null {
  if (a.length !== b.length) return null
  const pa: Pt[] = []
  const pb: Pt[] = []
  for (let i = 0; i < a.length; i++) {
    const na = a[i].nodes
    const nb = b[i].nodes
    if (na.length !== nb.length || a[i].closed !== b[i].closed) return null
    for (let j = 0; j < na.length; j++) {
      const x = na[j]
      const y = nb[j]
      if (!!x.in !== !!y.in || !!x.out !== !!y.out) return null
      pa.push(x)
      pb.push(y)
      if (x.in && y.in) (pa.push(x.in), pb.push(y.in))
      if (x.out && y.out) (pa.push(x.out), pb.push(y.out))
    }
  }
  return [pa, pb]
}

function solve3(m: number[][], v: number[]): number[] | null {
  const det = (q: number[][]) =>
    q[0][0] * (q[1][1] * q[2][2] - q[1][2] * q[2][1]) - q[0][1] * (q[1][0] * q[2][2] - q[1][2] * q[2][0]) + q[0][2] * (q[1][0] * q[2][1] - q[1][1] * q[2][0])
  const d = det(m)
  if (!Number.isFinite(d) || Math.abs(d) < 1e-12) return null
  return [0, 1, 2].map((k) => det(m.map((row, i) => row.map((x, j) => (j === k ? v[i] : x)))) / d)
}

/** Least-squares affine map taking `src` onto `dst`, if it lands every point within FIT_TOLERANCE. */
export function fitAffine(src: Pt[], dst: Pt[]): Affine | null {
  if (src.length < 3 || src.length !== dst.length) return null
  // Centre the points first so the normal equations stay well conditioned.
  const cx = src.reduce((s, p) => s + p.x, 0) / src.length
  const cy = src.reduce((s, p) => s + p.y, 0) / src.length
  const n = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ]
  const vx = [0, 0, 0]
  const vy = [0, 0, 0]
  for (let i = 0; i < src.length; i++) {
    const r = [src[i].x - cx, src[i].y - cy, 1]
    for (let j = 0; j < 3; j++) {
      for (let k = 0; k < 3; k++) n[j][k] += r[j] * r[k]
      vx[j] += r[j] * dst[i].x
      vy[j] += r[j] * dst[i].y
    }
  }
  const sx = solve3(n, vx)
  const sy = solve3(n, vy)
  if (!sx || !sy) return null
  const m: Affine = [sx[0], sx[1], sx[2] - sx[0] * cx - sx[1] * cy, sy[0], sy[1], sy[2] - sy[0] * cx - sy[1] * cy]
  if (Math.abs(m[0] * m[4] - m[1] * m[3]) < 1e-9) return null
  for (let i = 0; i < src.length; i++) {
    const q = applyAffine(m, src[i])
    if (Math.hypot(q.x - dst[i].x, q.y - dst[i].y) > FIT_TOLERANCE) return null
  }
  return m
}

/** The shape's outlines redone with the current font file, or null when it isn't untouched legacy-font text. */
export async function refreshedText(s: Shape): Promise<Pick<Shape, 'pen' | 'contours'> | null> {
  if (s.kind !== 'text' || !s.pen?.length) return null
  const p = textParams(s)
  const def = findFont(p.font)
  if (!def) return null
  const style = findStyle(def, p.fontStyle)
  if (!style.legacyFiles?.length || !p.text) return null
  for (const file of style.legacyFiles) {
    try {
      const old = typesetFont(await loadStyle({ ...style, file }), p.text, p.height, style.singleLine)
      const pairs = pairPoints(old.pen, s.pen)
      const m = pairs && fitAffine(pairs[0], pairs[1])
      if (!m) continue
      const cur = typesetFont(await loadStyle(style), p.text, p.height, style.singleLine)
      return penGeometry(mapPen(cur.pen, (q) => applyAffine(m, q)))
    } catch {
      // A legacy file that can't be loaded leaves the text as it is.
    }
  }
  return null
}

/** Re-typeset every text shape in the open design that was set with an earlier release of its font. */
export async function refreshLegacyText(): Promise<number> {
  const doc = useStore.getState().doc
  const candidates = doc.shapes.filter((s) => s.kind === 'text' && findFont(textParams(s).font) && findStyle(findFont(textParams(s).font)!, textParams(s).fontStyle).legacyFiles?.length)
  const updates = new Map<string, { from: Shape; geom: Pick<Shape, 'pen' | 'contours'> }>()
  for (const s of candidates) {
    const geom = await refreshedText(s)
    if (geom) updates.set(s.id, { from: s, geom })
  }
  const st = useStore.getState()
  // The user may have switched designs or edited a shape meanwhile: only shapes still as read are updated.
  if (!updates.size || st.doc.id !== doc.id) return 0
  const ids = st.doc.shapes.filter((s) => updates.get(s.id)?.from === s).map((s) => s.id)
  if (ids.length) st.patchShapes(ids, (s) => ({ ...s, ...updates.get(s.id)!.geom }))
  return ids.length
}
