import { beforeEach, describe, expect, it } from 'vitest'
import { newDoc, useStore } from '../src/state/store'
import { createBasic } from '../src/editor/shapeFactory'
import { alignOffsets, alignSelection, alignUnits, selectionBBox, type AlignTo } from '../src/editor/ops'
import { alignPickedPoints, pickedPoints, penShapeFrom } from '../src/editor/canvas/usePen'
import type { Shape } from '../src/model/types'

beforeEach(() => useStore.getState().setDoc(newDoc('t')))

const st = () => useStore.getState()
const box = (...ids: string[]) => selectionBBox(st().doc.shapes.filter((s) => ids.includes(s.id)))!

function addRects(): Shape[] {
  const rs = [createBasic('rect', 0, 0), createBasic('rect', 70, 30), createBasic('rect', 160, 90)]
  rs[1] = { ...rs[1], sx: 2, rotation: 30 }
  st().addShapes(rs)
  st().select(rs.map((s) => s.id))
  return rs
}

describe('alignOffsets', () => {
  const boxes = [
    { minX: 0, minY: 0, maxX: 10, maxY: 10 },
    { minX: 20, minY: 30, maxX: 50, maxY: 40 },
  ]
  it.each<[AlignTo, [number, number][]]>([
    ['left', [[0, 0], [-20, 0]]],
    ['center', [[20, 0], [-10, 0]]],
    ['right', [[40, 0], [0, 0]]],
    ['top', [[0, 0], [0, -30]]],
    ['middle', [[0, 15], [0, -15]]],
    ['bottom', [[0, 30], [0, 0]]],
  ])('%s', (to, want) => {
    expect(alignOffsets(boxes, to).map((d) => [d.x, d.y])).toEqual(want)
  })
})

describe('alignSelection', () => {
  const edges = { left: 'minX', right: 'maxX', top: 'minY', bottom: 'maxY' } as const

  it.each(['left', 'right', 'top', 'bottom'] as const)('lines rotated and scaled shapes up on the %s of the selection, in one undo step', (to) => {
    const rs = addRects()
    const ids = rs.map((s) => s.id)
    const want = box(...ids)[edges[to]]
    const before = st().doc.shapes
    const past = st().past.length
    alignSelection(to)
    for (const id of ids) expect(box(id)[edges[to]]).toBeCloseTo(want)
    expect(st().past.length).toBe(past + 1)
    expect(st().selection).toEqual(ids)
    st().undo()
    expect(st().doc.shapes).toEqual(before)
  })

  it('adds no undo step when already aligned', () => {
    addRects()
    alignSelection('left')
    const past = st().past.length
    alignSelection('left')
    expect(st().past.length).toBe(past)
  })

  it('moves a group as one object', () => {
    const [a, b, c] = addRects()
    st().select([b.id, c.id])
    st().groupSelected()
    st().select([a.id, b.id, c.id])
    const gap = box(c.id).minX - box(b.id).minX
    alignSelection('left')
    expect(box(b.id, c.id).minX).toBeCloseTo(box(a.id).minX)
    expect(box(c.id).minX - box(b.id).minX).toBeCloseTo(gap)
  })

  it('does nothing to a lone group', () => {
    addRects()
    st().groupSelected()
    const past = st().past.length
    alignSelection('top')
    expect(st().past.length).toBe(past)
    expect(alignUnits(st().doc.shapes)).toHaveLength(1)
  })

  it('leaves locked shapes where they are and ignores them in the bounds', () => {
    const [a, b, c] = addRects()
    st().updateShapes([a.id], (s) => ({ ...s, locked: true }))
    const locked = box(a.id)
    const want = box(b.id, c.id).minX
    alignSelection('left')
    expect(box(a.id)).toEqual(locked)
    expect(box(c.id).minX).toBeCloseTo(want)
  })
})

describe('alignPickedPoints', () => {
  const nodes = () => st().doc.shapes[0].pen![0].nodes
  const world = (i: number) => ({ x: st().doc.shapes[0].x + nodes()[i].x, y: st().doc.shapes[0].y + nodes()[i].y })

  function editPath() {
    const s = penShapeFrom([{ x: 0, y: 0 }, { x: 40, y: 10, in: { x: 30, y: 10 }, out: { x: 50, y: 10 }, smooth: true }, { x: 20, y: 30 }], false)!
    st().addShapes([s])
    st().select([s.id])
    st().setPenEdit(s.id)
  }

  it('lines up only the picked points, carrying their handles, in one undo step', () => {
    editPath()
    useStore.setState({ penPicked: [{ c: 0, i: 0 }, { c: 0, i: 1 }] })
    const third = world(2)
    const before = st().doc.shapes
    const past = st().past.length
    alignPickedPoints('top')
    expect(world(1).y).toBeCloseTo(world(0).y)
    expect(world(1).x - world(0).x).toBeCloseTo(40)
    expect(nodes()[1].in!.y).toBeCloseTo(nodes()[1].y)
    expect(nodes()[1].out!.x - nodes()[1].x).toBeCloseTo(10)
    expect(world(2)).toEqual(third)
    expect(st().past.length).toBe(past + 1)
    st().undo()
    expect(st().doc.shapes).toEqual(before)
  })

  it('needs two points that still exist', () => {
    editPath()
    useStore.setState({ penPicked: [{ c: 0, i: 0 }, { c: 0, i: 9 }] })
    expect(pickedPoints(st())).toHaveLength(1)
    const past = st().past.length
    alignPickedPoints('left')
    expect(st().past.length).toBe(past)
  })
})
