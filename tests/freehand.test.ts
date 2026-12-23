import { describe, expect, it } from 'vitest'
import type { Pt } from '../src/model/types'
import { endsAtStart, smoothStroke } from '../src/geometry/freehand'
import { flattenPen } from '../src/geometry/pen'
import { shapesBBox } from '../src/geometry/transform'

/** A wobbly sine stroke: 400 samples with deterministic jitter. */
const wobbly = (): Pt[] =>
  Array.from({ length: 400 }, (_, i) => {
    const x = i * 0.5
    return { x, y: 20 * Math.sin(x / 15) + Math.sin(i * 1.7) * 0.6 }
  })

const circle = (n = 300, r = 30): Pt[] => Array.from({ length: n }, (_, i) => ({ x: r * Math.cos((2 * Math.PI * i) / n) + Math.sin(i) * 0.3, y: r * Math.sin((2 * Math.PI * i) / n) }))

describe('smoothStroke', () => {
  it('turns dense samples into far fewer nodes, fewer still when smoother', () => {
    const pts = wobbly()
    const lo = smoothStroke(pts, 0)!
    const hi = smoothStroke(pts, 100)!
    expect(lo.nodes.length).toBeLessThan(pts.length / 2)
    expect(hi.nodes.length).toBeLessThan(lo.nodes.length)
    expect(hi.nodes.length).toBeGreaterThanOrEqual(2)
  })

  it('keeps an open stroke’s ends where they were drawn', () => {
    const pts = wobbly()
    for (const s of [0, 50, 100]) {
      const c = smoothStroke(pts, s)!
      expect(c.closed).toBe(false)
      expect(c.nodes[0]).toMatchObject(pts[0])
      expect(c.nodes[c.nodes.length - 1]).toMatchObject(pts[pts.length - 1])
    }
  })

  it('stays close to the stroke it smooths', () => {
    const pts = wobbly()
    const flat = flattenPen(smoothStroke(pts, 50)!).pts
    // Every sample is within a few mm of the curve (the wobble is ±0.6, the wave ±20).
    for (const p of pts.filter((_, i) => i % 10 === 0)) {
      const d = Math.min(...flat.map((q) => Math.hypot(q.x - p.x, q.y - p.y)))
      expect(d).toBeLessThan(3)
    }
  })

  it('closes a loop with smooth nodes all round', () => {
    const c = smoothStroke(circle(), 60, true)!
    expect(c.closed).toBe(true)
    expect(c.nodes.length).toBeGreaterThanOrEqual(3)
    expect(c.nodes.every((n) => n.in && n.out)).toBe(true)
  })

  it('keeps sharp turns as corners at low smoothness and rounds them at full', () => {
    const vee: Pt[] = [...Array.from({ length: 50 }, (_, i) => ({ x: i, y: i })), ...Array.from({ length: 50 }, (_, i) => ({ x: 50 + i, y: 49 - i }))]
    expect(smoothStroke(vee, 0)!.nodes.some((n) => n.smooth === false && n.in && n.out)).toBe(true)
    expect(smoothStroke(vee, 100)!.nodes.every((n, i, a) => i === 0 || i === a.length - 1 || n.smooth)).toBe(true)
  })

  it('returns null for a dot', () => {
    expect(smoothStroke([{ x: 1, y: 1 }], 50)).toBeNull()
    expect(smoothStroke([{ x: 1, y: 1 }, { x: 1, y: 1 }], 50)).toBeNull()
  })
})

describe('endsAtStart', () => {
  it('spots a loop but not a short back-and-forth', () => {
    expect(endsAtStart(circle(), 2)).toBe(true)
    expect(endsAtStart(wobbly(), 2)).toBe(false)
    expect(endsAtStart([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0.5, y: 0 }, { x: 0, y: 0 }], 2)).toBe(false)
  })
})

describe('scribbleShapes', () => {
  it('makes a shape per pad stroke, scaled to mm, keeping their layout and centred where asked', async () => {
    const { scribbleShapes, PAD_PX_PER_MM } = await import('../src/editor/scribble')
    const zig: Pt[] = Array.from({ length: 200 }, (_, i) => ({ x: i * 2, y: 100 + 40 * Math.sin(i / 8) }))
    const loop = circle(200, 50).map((p) => ({ x: p.x + 200, y: p.y + 100 }))
    const shapes = scribbleShapes([zig, loop], 50, { x: 10, y: 20 })
    expect(shapes.map((s) => s.pen!.length)).toEqual([1, 1])
    expect(shapes.map((s) => s.pen![0].closed)).toEqual([false, true])
    expect(shapes[0].cut.type).toBe('online')
    expect(shapes[1].cut.type).not.toBe('online')
    const b = shapesBBox(shapes)
    expect((b.minX + b.maxX) / 2).toBeCloseTo(10)
    expect((b.minY + b.maxY) / 2).toBeCloseTo(20)
    expect(b.maxX - b.minX).toBeCloseTo(398 / PAD_PX_PER_MM, 0)
    // The loop was drawn 200 px along a zigzag centred on 199 px.
    expect((shapes[1].x - shapes[0].x) * PAD_PX_PER_MM).toBeCloseTo(1, -1)
    expect(scribbleShapes([], 50, { x: 0, y: 0 })).toEqual([])
  })

  it('places several strokes as one selected group, a single stroke on its own', async () => {
    const { placeScribble, scribbleShapes } = await import('../src/editor/scribble')
    const { newDoc, useStore } = await import('../src/state/store')
    const st = () => useStore.getState()
    const line = (y: number): Pt[] => Array.from({ length: 50 }, (_, i) => ({ x: i * 4, y }))
    st().setDoc(newDoc('t'))
    placeScribble(scribbleShapes([line(0), line(50)], 50, { x: 0, y: 0 }))
    expect(st().doc.groups).toMatchObject([{ name: 'Scribble', source: 'user' }])
    expect(st().doc.shapes.map((s) => s.groupId)).toEqual([st().doc.groups[0].id, st().doc.groups[0].id])
    expect(st().selection).toHaveLength(2)
    st().undo()
    expect(st().doc.shapes).toHaveLength(0)
    placeScribble(scribbleShapes([line(0)], 50, { x: 0, y: 0 }))
    expect(st().doc.groups).toHaveLength(0)
    expect(st().doc.shapes[0].groupId).toBeUndefined()
  })
})
