import { describe, expect, it } from 'vitest'
import { describeKinds, fitContour, simplifyGroups } from '../src/features/paper/shapeFit'
import { signedArea } from '../src/geometry/offset'
import type { Contour, Pt } from '../src/model/types'

// Deterministic "hand-drawn" wobble: smooth low-frequency drift plus a little pixel noise.
function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}
function wobble(pts: Pt[], amp: number, seed = 1): Pt[] {
  const r = rng(seed)
  const ph = [r() * 6.28, r() * 6.28, r() * 6.28]
  return pts.map((p, i) => {
    const t = i / pts.length
    const drift = amp * (0.6 * Math.sin(t * 6.28 * 3 + ph[0]) + 0.4 * Math.sin(t * 6.28 * 7 + ph[1]))
    const drift2 = amp * 0.6 * Math.sin(t * 6.28 * 5 + ph[2])
    return { x: p.x + drift + (r() - 0.5) * amp * 0.4, y: p.y + drift2 + (r() - 0.5) * amp * 0.4 }
  })
}
const loop = (f: (t: number) => Pt, n = 400): Pt[] => Array.from({ length: n }, (_, i) => f(i / n))
function polyline(corners: Pt[], closed: boolean, step = 0.3): Pt[] {
  const out: Pt[] = []
  const segs = closed ? corners.length : corners.length - 1
  for (let i = 0; i < segs; i++) {
    const a = corners[i]
    const b = corners[(i + 1) % corners.length]
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step))
    for (let k = 0; k < n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n })
  }
  if (!closed) out.push(corners[corners.length - 1])
  return out
}
const closedC = (pts: Pt[]): Contour => ({ pts, closed: true })
const openC = (pts: Pt[]): Contour => ({ pts, closed: false })

function maxDistToCircle(pts: Pt[], c: Pt, r: number) {
  return Math.max(...pts.map((p) => Math.abs(Math.hypot(p.x - c.x, p.y - c.y) - r)))
}

describe('Trace simplify: shape recogniser', () => {
  it('turns a wobbly circle into a true circle', () => {
    const c = { x: 40, y: 30 }
    const pts = wobble(loop((t) => ({ x: c.x + 20 * Math.cos(t * 6.283), y: c.y + 20 * Math.sin(t * 6.283) })), 0.25)
    const r = fitContour(closedC(pts))!
    expect(r.kind).toBe('circle')
    expect(r.pen.nodes.length).toBeLessThanOrEqual(8)
    expect(maxDistToCircle(r.contour.pts, c, 20)).toBeLessThan(0.2)
  })

  it('recognises a rotated ellipse', () => {
    const th = 0.5
    const pts = wobble(
      loop((t) => {
        const x = 30 * Math.cos(t * 6.283)
        const y = 14 * Math.sin(t * 6.283)
        return { x: 50 + x * Math.cos(th) - y * Math.sin(th), y: 50 + x * Math.sin(th) + y * Math.cos(th) }
      }),
      0.2,
      3,
    )
    expect(fitContour(closedC(pts))!.kind).toBe('ellipse')
  })

  it('squares up a hand-drawn box, nearly aligned with the paper, into a rectangle', () => {
    const th = 1.2 * (Math.PI / 180)
    const rot = (p: Pt): Pt => ({ x: p.x * Math.cos(th) - p.y * Math.sin(th), y: p.x * Math.sin(th) + p.y * Math.cos(th) })
    const pts = wobble(polyline([{ x: 0, y: 0 }, { x: 60, y: 0 }, { x: 60, y: 30 }, { x: 0, y: 30 }].map(rot), true), 0.25, 5)
    const r = fitContour(closedC(pts))!
    expect(r.kind).toBe('rectangle')
    expect(r.contour.pts).toHaveLength(4)
    // Snapped to the axes: every edge exactly horizontal or vertical.
    const q = r.contour.pts
    for (let i = 0; i < 4; i++) {
      const a = q[i], b = q[(i + 1) % 4]
      expect(Math.min(Math.abs(a.x - b.x), Math.abs(a.y - b.y))).toBeLessThan(1e-9)
    }
  })

  it('keeps a clearly rotated square rotated', () => {
    const th = 0.4
    const rot = (p: Pt): Pt => ({ x: 20 + p.x * Math.cos(th) - p.y * Math.sin(th), y: 20 + p.x * Math.sin(th) + p.y * Math.cos(th) })
    const pts = wobble(polyline([{ x: 0, y: 0 }, { x: 25, y: 0 }, { x: 25, y: 25 }, { x: 0, y: 25 }].map(rot), true), 0.15, 9)
    const r = fitContour(closedC(pts))!
    expect(r.kind).toBe('square')
    const e = { x: r.contour.pts[1].x - r.contour.pts[0].x, y: r.contour.pts[1].y - r.contour.pts[0].y }
    const ang = Math.atan2(e.y, e.x)
    expect(Math.abs(Math.sin(2 * (ang - th)))).toBeLessThan(0.05)
  })

  it('finds a triangle with sharp corners', () => {
    const pts = wobble(polyline([{ x: 0, y: 40 }, { x: 25, y: 0 }, { x: 50, y: 40 }], true), 0.2, 11)
    const r = fitContour(closedC(pts))!
    expect(r.kind).toBe('triangle')
    expect(r.contour.pts).toHaveLength(3)
    const near = (p: Pt) => r.contour.pts.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 0.8)
    expect(near({ x: 25, y: 0 })).toBe(true)
    expect(near({ x: 0, y: 40 })).toBe(true)
  })

  it('turns a slot into two lines and two arcs', () => {
    const pts: Pt[] = []
    const R = 8
    for (let i = 0; i <= 60; i++) pts.push({ x: 10 + i * (30 / 60), y: 10 - R })
    for (let i = 1; i < 60; i++) {
      const a = -Math.PI / 2 + (Math.PI * i) / 60
      pts.push({ x: 40 + R * Math.cos(a), y: 10 + R * Math.sin(a) })
    }
    for (let i = 0; i <= 60; i++) pts.push({ x: 40 - i * (30 / 60), y: 10 + R })
    for (let i = 1; i < 60; i++) {
      const a = Math.PI / 2 + (Math.PI * i) / 60
      pts.push({ x: 10 + R * Math.cos(a), y: 10 + R * Math.sin(a) })
    }
    const r = fitContour(closedC(wobble(pts, 0.12, 4)))!
    expect(r.kind).toBe('path')
    const straight = r.pen.nodes.filter((n, i) => {
      const next = r.pen.nodes[(i + 1) % r.pen.nodes.length]
      return !n.out && !next.in
    })
    expect(straight).toHaveLength(2)
  })

  it('straightens an open stroke into one line, axis-snapped', () => {
    const pts = wobble(polyline([{ x: 5, y: 10 }, { x: 80, y: 10.8 }], false), 0.2, 2)
    const r = fitContour(openC(pts))!
    expect(r.kind).toBe('line')
    expect(r.contour.pts).toHaveLength(2)
    expect(r.contour.pts[0].y).toBeCloseTo(r.contour.pts[1].y, 9)
  })

  it('recognises an open arc', () => {
    const pts = wobble(
      Array.from({ length: 200 }, (_, i) => {
        const a = (i / 199) * 2
        return { x: 30 * Math.cos(a), y: 30 * Math.sin(a) }
      }),
      0.2,
      8,
    )
    const r = fitContour(openC(pts))!
    expect(r.kind).toBe('arc')
    expect(maxDistToCircle(r.contour.pts, { x: 0, y: 0 }, 30)).toBeLessThan(0.4)
  })

  it('splits an L-shaped stroke into two lines with a sharp corner', () => {
    const pts = wobble(polyline([{ x: 0, y: 0 }, { x: 0, y: 40 }, { x: 30, y: 40 }], false), 0.2, 6)
    const r = fitContour(openC(pts))!
    expect(r.contour.pts).toHaveLength(3)
    expect(Math.hypot(r.contour.pts[1].x, r.contour.pts[1].y - 40)).toBeLessThan(0.6)
  })

  it('keeps holes winding the way they were traced', () => {
    const ccw = loop((t) => ({ x: 10 * Math.cos(t * 6.283), y: 10 * Math.sin(t * 6.283) }))
    const cw = ccw.slice().reverse()
    expect(Math.sign(signedArea(fitContour(closedC(cw))!.contour.pts))).toBe(Math.sign(signedArea(cw)))
    expect(Math.sign(signedArea(fitContour(closedC(ccw))!.contour.pts))).toBe(Math.sign(signedArea(ccw)))
  })

  it('stays close to a free-form outline', () => {
    const pts = loop((t) => {
      const a = t * 6.283
      const r = 25 + 6 * Math.sin(3 * a) + 3 * Math.cos(5 * a)
      return { x: r * Math.cos(a), y: r * Math.sin(a) }
    }, 600)
    const r = fitContour(closedC(pts))
    if (r) {
      expect(['path', 'polygon']).toContain(r.kind)
      expect(r.pen.nodes.length).toBeLessThan(60)
    }
  })

  it('simplifies groups with holes and reports what it found', () => {
    const outer = polyline([{ x: 0, y: 0 }, { x: 80, y: 0 }, { x: 80, y: 50 }, { x: 0, y: 50 }], true)
    const hole = loop((t) => ({ x: 40 + 8 * Math.cos(-t * 6.283), y: 25 + 8 * Math.sin(-t * 6.283) }))
    const s = simplifyGroups([[closedC(wobble(outer, 0.2)), closedC(wobble(hole, 0.1, 7))]])
    expect(s.kinds).toEqual(['rectangle'])
    expect(s.pens[0]).toHaveLength(2)
    expect(s.groups[0][1].pts.length).toBeGreaterThan(16)
    expect(describeKinds(['circle', 'circle', 'rectangle', null])).toBe('2 circles · 1 rectangle')
  })
})

describe('Trace simplify: rounded corners', () => {
  it('turns a rounded rectangle into four lines and four corner arcs', () => {
    const pts: Pt[] = []
    const W = 60, H = 40, R = 6
    const arc = (cx: number, cy: number, a0: number) => {
      for (let i = 0; i <= 20; i++) {
        const a = a0 + ((Math.PI / 2) * i) / 20
        pts.push({ x: cx + R * Math.cos(a), y: cy + R * Math.sin(a) })
      }
    }
    arc(W - R, R, -Math.PI / 2)
    arc(W - R, H - R, 0)
    arc(R, H - R, Math.PI / 2)
    arc(R, R, Math.PI)
    const r = fitContour({ pts: wobble(resampleDense(pts), 0.1, 12), closed: true })!
    expect(r.kind).toBe('path')
    const nodes = r.pen.nodes
    const straight = nodes.filter((n, i) => !n.out && !nodes[(i + 1) % nodes.length].in)
    expect(straight).toHaveLength(4)
    // Each straight edge lies on its side of the box (arcs may be drawn as more than one cubic).
    nodes.forEach((n, i) => {
      const next = nodes[(i + 1) % nodes.length]
      if (n.out || next.in) return
      for (const q of [n, next]) expect(Math.min(Math.abs(q.x), Math.abs(q.x - W), Math.abs(q.y), Math.abs(q.y - H))).toBeLessThan(0.3)
    })
  })
})

function resampleDense(pts: Pt[]): Pt[] {
  return polyline(pts, true, 0.3)
}

describe('Trace simplify: real traces', () => {
  it('turns a centerline-traced slot (from the app) into lines and arcs that stay on the trace', async () => {
    const raw = (await import('./fixtures/traceSlotCenterline.json')).default as number[][]
    const pts = raw.map(([x, y]) => ({ x, y }))
    const r = fitContour({ pts, closed: true })!
    expect(r.kind).toBe('path')
    const nodes = r.pen.nodes
    const straight = nodes.filter((n, i) => !n.out && !nodes[(i + 1) % nodes.length].in)
    expect(straight).toHaveLength(2)
    // The level edges come out exactly level.
    nodes.forEach((n, i) => {
      const next = nodes[(i + 1) % nodes.length]
      if (!n.out && !next.in) expect(n.y).toBeCloseTo(next.y, 9)
    })
    const xs = r.contour.pts.map((p) => p.x)
    expect(Math.min(...xs)).toBeGreaterThan(Math.min(...pts.map((p) => p.x)) - 0.8)
  })
})

describe('Trace simplify: import', () => {
  it('imports recognised pieces as true curves, named by what they are', async () => {
    const { traceToPayload } = await import('../src/features/paper/traceImport')
    const { penOf } = await import('../src/geometry/pen')
    const circle = loop((t) => ({ x: 30 + 10 * Math.cos(t * 6.283), y: 30 + 10 * Math.sin(t * 6.283) }))
    const box = polyline([{ x: 60, y: 10 }, { x: 100, y: 10 }, { x: 100, y: 40 }, { x: 60, y: 40 }], true)
    const s = simplifyGroups([[closedC(wobble(circle, 0.15))], [closedC(wobble(box, 0.15, 3))]])
    const payload = traceToPayload({ groups: s.groups, mode: 'outline', wMm: 120, hMm: 60, pens: s.pens, kinds: s.kinds })
    if (!('shapes' in payload)) throw new Error('expected shapes')
    expect(payload.shapes.map((x) => x.name)).toEqual(['Circle 1', 'Rectangle 1'])
    for (const sh of payload.shapes) expect(penOf(sh)).not.toBeNull()
    expect(payload.shapes[0].pen![0].nodes.length).toBeLessThanOrEqual(8)
  })
})
