// Text placed with an earlier release of the Forma Studio font is redrawn with the current file when a
// design opens, keeping whatever move/mirror/rotate/scale was baked into its curves.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { findFont, findStyle } from '../src/io/fontCatalog'
import { loadStyle, typesetFont } from '../src/io/text'
import { mapPen, penGeometry } from '../src/geometry/pen'
import { applyAffine, fitAffine, refreshedText, type Affine } from '../src/editor/fontRefresh'
import { newDoc, useStore } from '../src/state/store'
import type { PenContour, Shape } from '../src/model/types'

const FONT_DIR = join(__dirname, '../public/fonts/studio')
const style = findStyle(findFont('Forma Studio')!, 'Regular')
const TEXT = 'WORK\nPLATE studio'
const HEIGHT = 25

beforeAll(() => {
  vi.stubGlobal('fetch', async (url: string) => {
    const m = /\/fonts\/studio\/([^/?#]+)$/.exec(url)
    if (!m) return new Response('not found', { status: 404 })
    try {
      return new Response(await readFile(join(FONT_DIR, decodeURIComponent(m[1]))), { headers: { 'content-type': 'font/ttf' } })
    } catch {
      return new Response('not found', { status: 404 })
    }
  })
})
afterAll(() => vi.unstubAllGlobals())

const typeset = async (file: string) => typesetFont(await loadStyle({ ...style, file }), TEXT, HEIGHT)
const moved = (pen: PenContour[], m: Affine) => penGeometry(mapPen(pen, (p) => applyAffine(m, p)))

function textShape(id: string, geom: Pick<Shape, 'pen' | 'contours'>): Shape {
  return {
    id,
    name: 'WORK',
    kind: 'text',
    params: { text: TEXT, font: 'Forma Studio', fontStyle: 'Regular', height: HEIGHT },
    ...geom,
    x: 100,
    y: 50,
    rotation: 15,
    sx: 1,
    sy: 1,
    cut: { type: 'outside', depth: null, offset: 0, bitDia: 6.35 },
  }
}

function maxDiff(a: PenContour[], b: PenContour[]): number {
  expect(a.length).toBe(b.length)
  let d = 0
  a.forEach((c, i) => {
    expect(c.nodes.length).toBe(b[i].nodes.length)
    c.nodes.forEach((n, j) => (d = Math.max(d, Math.hypot(n.x - b[i].nodes[j].x, n.y - b[i].nodes[j].y))))
  })
  return d
}

// Mirrored, rotated 30°, scaled 1.3 × 0.8 and moved, as baking those edits into the curves would leave them.
const c = Math.cos(Math.PI / 6)
const s = Math.sin(Math.PI / 6)
const BAKED: Affine = [-1.3 * c, -0.8 * s, 12, -1.3 * s, 0.8 * c, -7]

describe('fitAffine', () => {
  it('recovers an exact map and rejects points it cannot map', () => {
    const src = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 5 }, { x: 7, y: 3 }]
    const m = fitAffine(src, src.map((p) => applyAffine(BAKED, p)))!
    m.forEach((v, i) => expect(v).toBeCloseTo(BAKED[i], 9))
    const bent = src.map((p) => applyAffine(BAKED, p))
    bent[3] = { x: bent[3].x + 0.1, y: bent[3].y }
    expect(fitAffine(src, bent)).toBeNull()
  })
})

describe('legacy Forma Studio text', () => {
  it('the legacy file is the original release and differs from the current one', async () => {
    const [oldG, newG] = [await typeset('FormaStudio-Regular.v1.ttf'), await typeset(style.file)]
    const same = oldG.pen.length === newG.pen.length && oldG.pen.every((p, i) => p.nodes.length === newG.pen[i].nodes.length)
    expect(same && maxDiff(oldG.pen, newG.pen) < 1e-6).toBe(false)
  })

  it('is redrawn with the current file, keeping baked transforms', async () => {
    const oldG = await typeset('FormaStudio-Regular.v1.ttf')
    const newG = await typeset(style.file)
    const plain = await refreshedText(textShape('a', oldG))
    expect(maxDiff(plain!.pen!, newG.pen)).toBeLessThan(1e-6)
    const baked = await refreshedText(textShape('b', moved(oldG.pen, BAKED)))
    expect(maxDiff(baked!.pen!, moved(newG.pen, BAKED).pen)).toBeLessThan(1e-6)
  })

  it('leaves current-font and hand-edited text alone', async () => {
    const newG = await typeset(style.file)
    expect(await refreshedText(textShape('c', newG))).toBeNull()
    const oldG = await typeset('FormaStudio-Regular.v1.ttf')
    const edited = structuredClone(oldG.pen)
    edited[0].nodes[0].x += 0.5
    expect(await refreshedText(textShape('d', penGeometry(edited)))).toBeNull()
  })

  it('runs when a design opens, without an undo step', async () => {
    const oldG = await typeset('FormaStudio-Regular.v1.ttf')
    const newG = await typeset(style.file)
    const doc = { ...newDoc('fonts'), shapes: [textShape('old', moved(oldG.pen, BAKED)), textShape('cur', newG)] }
    useStore.getState().setDoc(doc)
    const before = useStore.getState().doc.shapes.find((x) => x.id === 'cur')
    await vi.waitFor(() => expect(useStore.getState().doc.shapes.find((x) => x.id === 'old')!.pen).not.toBe(doc.shapes[0].pen), { timeout: 5000 })
    const st = useStore.getState()
    const old = st.doc.shapes.find((x) => x.id === 'old')!
    expect(maxDiff(old.pen!, moved(newG.pen, BAKED).pen)).toBeLessThan(1e-6)
    expect(old.x).toBe(100)
    expect(old.rotation).toBe(15)
    expect(st.doc.shapes.find((x) => x.id === 'cur')).toBe(before)
    expect(st.past.length).toBe(0)
  })
})
