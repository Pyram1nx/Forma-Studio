import { beforeEach, describe, expect, it } from 'vitest'
import { newDoc, useStore } from '../src/state/store'
import { createBasic } from '../src/editor/shapeFactory'
import { addModifier, pickCurve, updateModifier } from '../src/editor/modifierOps'
import { applyModifiers, createModifier, parseModifiers } from '../src/geometry/modifiers'
import { bake, bboxOfContours, shapeBBox } from '../src/geometry/transform'
import { readingOrder } from '../src/geometry/alongCurve'
import { parseDoc, serialize } from '../src/io/projectFile'
import type { Contour, CurveRef, Modifier, Shape } from '../src/model/types'

const sq = (x: number, y = -10, size = 10): Contour => ({ closed: true, pts: [{ x, y }, { x: x + size, y }, { x: x + size, y: y + size }, { x, y: y + size }] })
// Three "letters" on a baseline at y = 0.
const word = [sq(0), sq(15), sq(30)]
const line: CurveRef = { id: 'c', closed: false, pts: [{ x: 0, y: 100 }, { x: 200, y: 100 }] }
const circle: CurveRef = {
  id: 'c',
  closed: true,
  pts: readingOrder(Array.from({ length: 360 }, (_, i) => ({ x: 100 * Math.cos((i * Math.PI) / 180), y: 100 * Math.sin((i * Math.PI) / 180) })), true),
}
const make = <T extends Modifier['type']>(type: T, patch: object = {}) => ({ ...createModifier(type, 10, 10), ...patch }) as Modifier
const run = (patch: object) => applyModifiers(word, [make('curve', { curve: line, ...patch })])
const box = (cs: Contour[]) => bboxOfContours(cs)

describe('curve modifier', () => {
  it('does nothing until a curve is picked', () => {
    expect(applyModifiers(word, [make('curve')])).toEqual(word)
  })

  it('centres the word on the curve, sitting on it', () => {
    const b = box(run({}))
    expect([b.minX, b.maxX, b.minY, b.maxY].map(Math.round)).toEqual([80, 120, 90, 100])
  })

  it('orders curves so text reads upright: left to right, and clockwise from the top', () => {
    expect(readingOrder([...line.pts].reverse(), false)).toEqual(line.pts)
    for (const pts of [circle.pts, [...circle.pts].reverse()]) {
      const out = readingOrder(pts, true)
      expect(out[0].y).toBeCloseTo(-100, 0)
      expect(out[1].x).toBeGreaterThan(out[0].x)
    }
  })

  it('aligns, seats, raises, slides and spaces the letters', () => {
    expect(box(run({ align: 'start' })).minX).toBeCloseTo(0)
    expect(box(run({ align: 'end' })).maxX).toBeCloseTo(200)
    expect(box(run({ seat: 'middle' })).maxY).toBeCloseTo(105)
    expect(box(run({ seat: 'below' })).minY).toBeCloseTo(100)
    expect(box(run({ rise: 3 })).maxY).toBeCloseTo(97)
    expect(box(run({ shift: 7 })).minX).toBeCloseTo(87)
    const spaced = box(run({ spacing: 5 }))
    expect(spaced.maxX - spaced.minX).toBeCloseTo(50)
  })

  it('runs over the top of a circle, or inside the bottom when flipped, upright both times', () => {
    const top = run({ curve: circle })
    expect(top).toHaveLength(3)
    // The middle letter stands upright on the top of the circle.
    expect(box([top[1]]).maxY).toBeCloseTo(-100, 0)
    expect((box(top).minX + box(top).maxX) / 2).toBeCloseTo(0, 0)
    expect(box([top[0]]).minX).toBeLessThan(box([top[2]]).minX)
    const bottom = run({ curve: circle, flip: true })
    expect(box([bottom[1]]).maxY).toBeCloseTo(100, 0)
    expect(box([bottom[1]]).minY).toBeCloseTo(90, 0)
    expect(box([bottom[0]]).minX).toBeLessThan(box([bottom[2]]).minX)
  })

  it('keeps a letter with its hole, and bends outlines when asked', () => {
    const o = [sq(0), sq(3, -7, 4)]
    const out = applyModifiers(o, [make('curve', { curve: circle })])
    const [a, b] = [box([out[0]]), box([out[1]])]
    expect((a.minX + a.maxX) / 2).toBeCloseTo((b.minX + b.maxX) / 2, 0)
    expect(run({ curve: circle, bend: true })[0].pts.length).toBeGreaterThan(word[0].pts.length)
  })

  it('spreads an array over the whole curve', () => {
    const open = applyModifiers([sq(0)], [make('array', { count: 5, along: 'curve', curve: line })])
    expect(open).toHaveLength(5)
    expect(box(open).minX).toBeCloseTo(-5)
    expect(box(open).maxX).toBeCloseTo(205)
    const round = box(applyModifiers([sq(0)], [make('array', { count: 4, along: 'curve', curve: circle })]))
    expect(round.minX).toBeCloseTo(-105, 0)
    expect(round.maxY).toBeCloseTo(105, 0)
  })

  it('reads saved curves and older arrays', () => {
    const [m] = parseModifiers([make('curve', { curve: line, seat: 'nonsense' })])!
    expect(m).toMatchObject({ seat: 'above', curve: line })
    expect(parseModifiers([{ type: 'array', count: 2, dx: 1, dy: 0, merge: true }])![0]).toMatchObject({ along: 'line' })
  })
})

describe('following a shape', () => {
  const st = () => useStore.getState()
  const shape = (i: number) => st().doc.shapes[i]
  const curveModifier = () => shape(0).modifiers![0] as Extract<Modifier, { type: 'curve' }>
  let text: Shape
  let guide: Shape

  beforeEach(() => {
    useStore.setState({ doc: newDoc(), past: [], future: [], selection: [], curvePick: null })
    text = createBasic('rect', 0, 0)
    guide = createBasic('circle', 300, 200)
    st().addShapes([text, guide], false)
    st().select([text.id])
    addModifier('curve')
    st().setCurvePick(curveModifier().id)
    pickCurve(guide.id)
  })

  const centreX = (i: number) => (shapeBBox(shape(i)).minX + shapeBBox(shape(i)).maxX) / 2

  it('moves with the curve, and keeps its outline when the curve is deleted', () => {
    expect(st().curvePick).toBeNull()
    expect(centreX(0)).toBeCloseTo(300, 0)
    st().updateShapes([guide.id], (s) => ({ ...s, x: s.x + 50 }))
    expect(centreX(0)).toBeCloseTo(350, 0)
    st().undo()
    expect(centreX(0)).toBeCloseTo(300, 0)
    st().select([guide.id])
    st().deleteSelected()
    expect(centreX(0)).toBeCloseTo(300, 0)
  })

  it('stays on the curve when it is moved or turned itself', () => {
    const before = shapeBBox(shape(0))
    st().updateShapes([text.id], (s) => ({ ...s, x: s.x + 40, rotation: 30 }))
    expect(shapeBBox(shape(0)).minY).toBeCloseTo(before.minY, 0)
    expect(centreX(0)).toBeCloseTo(300, 0)
    st().updateShapes([text.id], bake)
    expect(shape(0).rotation).toBe(0)
    expect(shapeBBox(shape(0)).minY).toBeCloseTo(before.minY, 0)
  })

  it('survives saving, and refuses a curve that follows it back', () => {
    const doc = parseDoc(serialize(st().doc))
    expect(doc.shapes[0].modifiers![0]).toMatchObject({ curve: { id: doc.shapes[1].id } })
    st().select([guide.id])
    addModifier('curve')
    st().setCurvePick(shape(1).modifiers![0].id)
    pickCurve(text.id)
    expect((shape(1).modifiers![0] as { curve?: CurveRef }).curve).toBeUndefined()
  })

  it('lets a lone duplicate go, and links a duplicated pair to each other', () => {
    st().select([text.id])
    st().duplicateSelected()
    expect(shape(2).modifiers![0]).toMatchObject({ curve: { id: '' } })
    st().select([text.id, guide.id])
    st().duplicateSelected()
    const [t, g] = st().doc.shapes.slice(-2)
    expect(t.modifiers![0]).toMatchObject({ curve: { id: g.id } })
  })

  it('can spread an array over a picked shape', () => {
    updateModifier(curveModifier().id, { off: true })
    addModifier('array')
    const id = shape(0).modifiers![1].id
    updateModifier(id, { along: 'curve', count: 6 })
    st().setCurvePick(id)
    pickCurve(guide.id)
    expect(centreX(0)).toBeCloseTo(300, 0)
  })
})
