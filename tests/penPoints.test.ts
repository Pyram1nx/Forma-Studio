import { beforeEach, describe, expect, it } from 'vitest'
import { newDoc, useStore } from '../src/state/store'
import { penShapeFrom, pickedType, setPickedPointType } from '../src/editor/canvas/usePen'
import { moveHandle, parsePen, pointType, setPointType, splitSegment, stationaryPaths } from '../src/geometry/pen'
import { penTarget, snapKindsOn, snapPoint } from '../src/editor/snapTargets'
import type { PenContour, PenNode } from '../src/model/types'

const len = (n: PenNode, side: 'in' | 'out') => Math.hypot(n[side]!.x - n.x, n[side]!.y - n.y)
/** Cross product of the two arms: zero when they are parallel. */
const bend = (n: PenNode) => (n.in!.x - n.x) * (n.out!.y - n.y) - (n.in!.y - n.y) * (n.out!.x - n.x)
const path = (mid: Partial<PenNode> = {}): PenContour => ({ closed: false, nodes: [{ x: 0, y: 0 }, { x: 40, y: 0, ...mid }, { x: 40, y: 40 }] })
const skew = { in: { x: 30, y: -5 }, out: { x: 60, y: 0 } }

describe('point types', () => {
  it('gives a corner parallel arms, and takes them away again', () => {
    const smooth = setPointType(path(), 1, 'mirrored')
    const n = smooth.nodes[1]
    expect(pointType(n)).toBe('mirrored')
    expect(bend(n)).toBeCloseTo(0)
    expect(len(n, 'in')).toBeCloseTo(len(n, 'out'))
    expect(setPointType(smooth, 1, 'corner').nodes[1]).toEqual({ x: 40, y: 0 })
  })

  it('keeps each arm length when aligned, evens them out when mirrored, and leaves them when free', () => {
    const before = path(skew).nodes[1]
    const aligned = setPointType(path(skew), 1, 'aligned').nodes[1]
    expect(pointType(aligned)).toBe('aligned')
    expect(bend(aligned)).toBeCloseTo(0)
    expect(len(aligned, 'in')).toBeCloseTo(len(before, 'in'))
    expect(len(aligned, 'out')).toBeCloseTo(20)
    const mirrored = setPointType(path(skew), 1, 'mirrored').nodes[1]
    expect(len(mirrored, 'in')).toBeCloseTo(len(mirrored, 'out'))
    const free = setPointType(path(skew), 1, 'free').nodes[1]
    expect(free).toEqual(before)
    expect(pointType(free)).toBe('free')
  })

  it('makes only the arm with a segment at the end of an open path', () => {
    const n = setPointType(path(), 0, 'mirrored').nodes[0]
    expect(n.out).toBeTruthy()
    expect(n.in).toBeUndefined()
  })

  it('drags, splits and reads files by type', () => {
    const pc = setPointType(path(), 1, 'mirrored')
    const n = moveHandle(pc.nodes[1], 'out', { x: 70, y: 0 }, false)
    expect(n.in).toEqual({ x: 10, y: 0 })
    expect(moveHandle(n, 'out', { x: 50, y: 5 }, true).mirrored).toBeUndefined()
    expect(splitSegment(pc, 0, 0.5).nodes[2].mirrored).toBeUndefined()
    expect(parsePen([pc])![0].nodes[1].mirrored).toBe(true)
  })
})

describe('setPickedPointType', () => {
  beforeEach(() => useStore.getState().setDoc(newDoc('t')))

  it('changes the picked points in one undo step', () => {
    const st = () => useStore.getState()
    const s = penShapeFrom([{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 40 }], false)!
    st().addShapes([s])
    st().select([s.id])
    st().setPenEdit(s.id)
    useStore.setState({ penPicked: [{ c: 0, i: 1 }] })
    expect(pickedType(st())).toBe('corner')
    const past = st().past.length
    setPickedPointType('aligned')
    expect(pickedType(st())).toBe('aligned')
    expect(st().past.length).toBe(past + 1)
    setPickedPointType('aligned')
    expect(st().past.length).toBe(past + 1)
  })
})

describe('snapping to the path being edited', () => {
  const on = snapKindsOn({})
  const square: PenContour = { closed: true, nodes: [{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 40 }, { x: 0, y: 40 }] }

  it('leaves out the moving point and its segments', () => {
    expect(stationaryPaths([square], [{ c: 0, i: 1 }])).toEqual([{ closed: false, nodes: [square.nodes[2], square.nodes[3], square.nodes[0]] }])
  })

  it('snaps to the resting points, and not to them with that setting off', () => {
    const target = penTarget(stationaryPaths([square], [{ c: 0, i: 1 }]))
    expect(snapPoint({ x: 39, y: 38 }, [target], on, 3).pt).toEqual({ x: 40, y: 40 })
    const off = snapKindsOn({ snap: { points: false, midpoints: false, edges: false, bounds: false, centers: false, origin: false } })
    expect(snapPoint({ x: 39, y: 38 }, [target], off, 3).pt).toEqual({ x: 39, y: 38 })
  })

  it('snaps to a smooth point of a curve', () => {
    const curve = setPointType(path(), 1, 'mirrored')
    expect(snapPoint({ x: 41, y: 1 }, [penTarget([curve])], on, 3).pt).toEqual({ x: 40, y: 0 })
  })
})
