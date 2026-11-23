import { describe, expect, it } from 'vitest'
import { getItem, ITEMS, itemParams } from '../src/features/systainer/catalog'
import { cutKey, defaultLayout, evaluate, FIT_CLEARANCE, insertCuts, insertShapes, liveCuts, OUTLINE_CUT, insertThickness, posed, SHAPER_FOAM, silhouette, type Layout, type Placed } from '../src/features/systainer/layout'
import { baseDepth, insertOutline, lidZ, SYS_FLOOR } from '../src/features/systainer/systainerModel'
import { boolean, signedArea, unionNonZero } from '../src/geometry/offset'

const place = (item: string, x: number, y: number, extra: Partial<Placed> = {}): Placed => ({ uid: `${item}@${x},${y}`, item, x, y, rot: 0, pose: 0, depth: null, ...extra })
const layout = (items: Placed[], patch: Partial<Layout> = {}): Layout => ({ ...defaultLayout(), ...patch, items })
const area = (cs: { pts: { x: number; y: number }[] }[]) => Math.abs(cs.reduce((a, c) => a + signedArea(c.pts), 0))
const bbox = (cs: { pts: { x: number; y: number }[] }[]) => {
  const pts = cs.flatMap((c) => c.pts)
  return { w: Math.max(...pts.map((p) => p.x)) - Math.min(...pts.map((p) => p.x)), h: Math.max(...pts.map((p) => p.y)) - Math.min(...pts.map((p) => p.y)) }
}

describe('systainer insert', () => {
  it('uses the ShaperHub T-Loc foam outline', () => {
    const b = bbox([insertOutline()])
    expect(b.w).toBeCloseTo(387.5, 0)
    expect(b.h).toBeCloseTo(284, 0)
    // SYS 1 base: floor to rim.
    expect(baseDepth(1)).toBeCloseTo(66.7, 6)
    expect(insertThickness({ size: 2, thickness: null })).toBe(SHAPER_FOAM)
    expect(insertThickness({ size: 1, thickness: 500 })).toBeCloseTo(lidZ(1) - SYS_FLOOR, 6)
  })

  it('every catalogue item builds, poses and casts a footprint', () => {
    for (const def of ITEMS)
      for (let i = 0; i < def.poses.length; i++) {
        const p = posed(def, i, itemParams(def))
        expect(p.height, `${def.id} pose ${i}`).toBeGreaterThan(0)
        expect(p.w * p.d, `${def.id} pose ${i}`).toBeGreaterThan(1)
      }
  })

  it('a custom box pockets to its size plus the fit clearance, flush with the foam', () => {
    const ev = evaluate(layout([place('custom-box', 0, 0, { params: { w: 100, d: 60, h: 30 } })], { fit: 'standard' }))
    const e = ev.items[0]
    expect(e.sink).toBeCloseTo(30, 3)
    expect(e.above).toBeCloseTo(0, 3)
    expect(e.pockets).toHaveLength(1)
    const c = FIT_CLEARANCE.standard
    const b = bbox(e.pockets[0].contours)
    expect(b.w).toBeCloseTo(100 + 2 * c, 1)
    expect(b.h).toBeCloseTo(60 + 2 * c, 1)
    expect(e.problems).toEqual([])
  })

  it('turning an item turns its pocket', () => {
    const ev = evaluate(layout([place('custom-box', 0, 0, { rot: 90, params: { w: 100, d: 60, h: 30 } })], { fit: 'standard' }))
    const b = bbox(ev.items[0].pockets[0].contours)
    expect(b.w).toBeCloseTo(60, 1)
    expect(b.h).toBeCloseTo(100, 1)
  })

  it('flipping the support arm mirrors its footprint', () => {
    const a = evaluate(layout([place('ws-support-arm', 0, 0, { pose: 0 })], { fit: 'standard' })).items[0].pockets.at(-1)!.contours
    const b = evaluate(layout([place('ws-support-arm', 0, 0, { pose: 1 })], { fit: 'standard' })).items[0].pockets.at(-1)!.contours
    const mirrored = b.map((c) => ({ closed: true, pts: c.pts.map((p) => ({ x: p.x, y: -p.y })) }))
    expect(area(boolean('xor', a, mirrored))).toBeLessThan(area(a) * 0.02)
    // Not the same shape unflipped: the L points the other way.
    expect(area(boolean('xor', a, b))).toBeGreaterThan(area(a) * 0.2)
  })

  it('cuts the support arm pockets to fit its model, lying and standing', () => {
    const def = getItem('ws-support-arm')!
    def.poses.forEach((pose, i) => {
      const ev = evaluate(layout([place('ws-support-arm', 0, 0, { pose: i })], { fit: 'standard' }))
      const e = ev.items[0]
      const cut = unionNonZero(e.pockets.flatMap((pk) => pk.contours))
      // Everything of the model below the foam surface is inside a pocket ...
      const model = silhouette(e.posed.tris, e.sink)
      expect(area(boolean('difference', model, cut)), pose.id).toBeLessThan(0.5)
      // ... with only the fit room (0.2 mm a side) and the closed notches to spare. Holes in the
      // model seen from above (standing, the T-slot channel under the bar) are cut solid.
      const outer = e.pockets.at(-1)!.contours
      const below = silhouette(e.posed.tris, i === 2 ? e.sink : Infinity).filter((c) => signedArea(c.pts) > 0)
      expect(area(boolean('difference', outer, below)) / area(below), pose.id).toBeLessThan(0.05)
    })
    // Standing, the post pocket is as wide as the post's 24.2 mm base plus the room.
    const st = evaluate(layout([place('ws-support-arm', 0, 0, { pose: 2 })], { fit: 'standard' })).items[0]
    expect(bbox(st.pockets[0].contours).h).toBeCloseTo(24.64, 1)
  })

  it('steps the pocket where an item rests on two levels, at the hub inserts’ depths', () => {
    // Collet, nose down: Ø12 hole 19 mm deep inside a Ø21 ring 8 mm deep.
    const c = evaluate(layout([place('collet', 0, 0)], { fit: 'standard' })).items[0]
    expect(c.pockets.map((p) => +p.depth.toFixed(1))).toEqual([19, 8])
    expect(bbox(c.pockets[0].contours).w).toBeCloseTo(11, 0)
    expect(bbox(c.pockets[1].contours).w).toBeCloseTo(20, 0)
    // Angle Fence knob, screw down: Ø8 hole 28 deep in a Ø19 ring 13 deep.
    const k = evaluate(layout([place('ws-lock-screw', 0, 0)], { fit: 'standard' })).items[0]
    expect(k.pockets.map((p) => +p.depth.toFixed(1))).toEqual([28, 13])
    expect(area(k.pockets[0].contours)).toBeLessThan(area(k.pockets[1].contours) * 0.25)
  })

  it('cuts block poses as square pockets that cover the model, one floor per part', () => {
    for (const def of ITEMS) {
      if (!def.blocks) continue
      def.poses.forEach((pose, i) => {
        if (pose.pockets || pose.outline) return
        for (const depth of [null, 10, 1000]) {
          const ev = evaluate(layout([place(def.id, 0, 0, { pose: i, depth })], { fit: 'standard' }))
          const e = ev.items[0]
          const tag = `${def.id} ${pose.id} ${depth}`
          expect(e.pockets.length, tag).toBeGreaterThan(0)
          // Everything of the model more than the grazing half-millimetre below the foam surface is inside its pockets.
          const cut = unionNonZero(e.pockets.flatMap((pk) => pk.contours))
          const model = silhouette(e.posed.tris, e.sink - 0.5)
          expect(area(boolean('difference', model, cut)), tag).toBeLessThan(0.5)
          // Each step is a block floor: the deepest reaches the item's lowest point.
          expect(e.pockets[0].depth, tag).toBeCloseTo(e.sink, 4)
          for (let k = 1; k < e.pockets.length; k++) expect(e.pockets[k].depth, tag).toBeLessThan(e.pockets[k - 1].depth)
        }
      })
    }
  })

  it('stands the collet wrench on the handle’s straight side, the head in its own deeper block', () => {
    const def = getItem('collet-wrench')!
    const edge = def.poses.findIndex((p) => p.id === 'edge')
    const e = evaluate(layout([place('collet-wrench', 0, 0, { pose: edge })], { fit: 'standard' })).items[0]
    // The Hub's 20 mm: the head's block all the way, the handle's block the 10 mm it reaches below the head's floor.
    expect(e.pockets.map((p) => +p.depth.toFixed(1))).toEqual([20, 10.1])
    expect(e.pockets[0].contours).toHaveLength(1)
    expect(e.pockets[1].contours).toHaveLength(1)
    const head = bbox(e.pockets[0].contours)
    const whole = bbox(e.pockets[1].contours)
    expect(head.w).toBeCloseTo(45.5, 1)
    expect(head.h).toBeCloseTo(7.5, 1)
    expect(whole.w).toBeCloseTo(170, 1)
    expect(whole.h).toBeCloseTo(7.5, 1)
    // The head's pocket reaches the upper jaw's tip, 85 mm from the wrench's centre.
    expect(Math.min(...e.pockets[0].contours.flatMap((c) => c.pts.map((p) => p.x)))).toBeCloseTo(-85, 0)
    // Sunk only 8 mm, the handle's side is still above the foam: just the head's block is cut.
    const shallow = evaluate(layout([place('collet-wrench', 0, 0, { pose: edge, depth: 8 })], { fit: 'standard' })).items[0]
    expect(shallow.pockets.map((p) => +p.depth.toFixed(1))).toEqual([8])
    expect(bbox(shallow.pockets[0].contours).w).toBeCloseTo(45.5, 1)
    // Grazing the surface (0.3 mm in) the handle still cuts nothing; 0.7 mm in it gets its own shallow step.
    const graze = evaluate(layout([place('collet-wrench', 0, 0, { pose: edge, depth: 10.2 })], { fit: 'standard' })).items[0]
    expect(graze.pockets.map((p) => +p.depth.toFixed(1))).toEqual([10.2])
    expect(bbox(graze.pockets[0].contours).w).toBeCloseTo(45.5, 1)
    const dip = evaluate(layout([place('collet-wrench', 0, 0, { pose: edge, depth: 10.6 })], { fit: 'standard' })).items[0]
    expect(dip.pockets.map((p) => +p.depth.toFixed(1))).toEqual([10.6, 0.7])
  })

  it('lies the collet wrench level on its tapering edge, the lower jaw in a block of its own length', () => {
    const def = getItem('collet-wrench')!
    const other = def.poses.findIndex((p) => p.id === 'edge-b')
    const e = evaluate(layout([place('collet-wrench', 0, 0, { pose: other })], { fit: 'standard' })).items[0]
    // The handle's underside lies level: its lowest point is the same height all along the handle.
    const t = e.posed.tris
    const low = new Map<number, number>()
    for (let i = 0; i < t.length; i += 3) {
      const x = Math.round(t[i] / 10) * 10
      low.set(x, Math.min(low.get(x) ?? Infinity, t[i + 2]))
    }
    const handle = [...low].filter(([x]) => x >= -20 && x <= 70).map(([, z]) => z)
    expect(Math.max(...handle) - Math.min(...handle)).toBeLessThan(0.2)
    // The Hub's 20 mm: the lower jaw's block all the way, the handle's the 8 mm it reaches below the jaw's
    // floor. The upper jaw's tip is still 6 mm above the foam, so it cuts nothing.
    expect(e.pockets.map((p) => +p.depth.toFixed(1))).toEqual([20, 8.3])
    const left = (pk: { contours: { pts: { x: number }[] }[] }) => Math.min(...pk.contours.flatMap((c) => c.pts.map((p) => p.x)))
    // Only the lower jaw is down at the full depth: its pocket stops at its tip, 6 mm short of the upper jaw's.
    expect(left(e.pockets[0])).toBeGreaterThan(-80.5)
    expect(left(e.pockets[0])).toBeLessThan(-78)
    // The handle's step runs from the lower jaw's tip to the handle's end.
    expect(bbox(e.pockets[1].contours).w).toBeCloseTo(165.5, 0)
    // Sunk 30 mm the tip dips 4 mm: its step floors at the tip's own underside, not deeper.
    let tip = Infinity
    for (let k = 0; k < t.length; k += 3) if (t[k] < -80) tip = Math.min(tip, t[k + 2])
    const deep = evaluate(layout([place('collet-wrench', 0, 0, { pose: other, depth: 30 })], { fit: 'standard' })).items[0]
    expect(deep.pockets).toHaveLength(3)
    expect(deep.pockets[2].depth).toBeGreaterThan(30 - tip)
    expect(deep.pockets[2].depth).toBeLessThan(30 - tip + 0.1)
    expect(left(deep.pockets[2])).toBeLessThan(-84)
    // Sunk 15 mm the upper jaw is still clear of the foam: just the lower jaw and the handle.
    const mid = evaluate(layout([place('collet-wrench', 0, 0, { pose: other, depth: 15 })], { fit: 'standard' })).items[0]
    expect(mid.pockets.map((p) => +p.depth.toFixed(1))).toEqual([15, 3.3])
    expect(left(mid.pockets[0])).toBeGreaterThan(-80.5)
  })

  it('cuts the hex keys’ shafts snug, and their bars as blocks', () => {
    for (const id of ['ws-t-wrench', 'ws-t-wrench-short']) {
      const def = getItem(id)!
      const standing = def.poses.findIndex((p) => p.id === 'standing')
      const st = evaluate(layout([place(id, 0, 0, { pose: standing })], { fit: 'standard' })).items[0]
      expect(st.pockets, id).toHaveLength(1)
      // A 4 mm hex (4 across flats, 4.6 across corners) in a hole a quarter millimetre bigger a side.
      const hole = bbox(st.pockets[0].contours)
      expect(hole.w, id).toBeGreaterThan(4.4)
      expect(hole.h, id).toBeGreaterThan(4.4)
      expect(hole.w, id).toBeLessThan(5.5)
      expect(hole.h, id).toBeLessThan(5.5)
      // On its edge, sunk past the middle: the lower arm's slot, then (the sleeve's block, then) the shaft's
      // roomy slot at the bar's middle, the length of the key.
      const edge = def.poses.findIndex((p) => p.id === 'edge')
      const e = evaluate(layout([place(id, 0, 0, { pose: edge, depth: 45 })], { fit: 'standard' })).items[0]
      expect(e.pockets.length, id).toBeGreaterThanOrEqual(2)
      const arm = bbox(e.pockets[0].contours)
      const shaft = bbox(e.pockets.at(-1)!.contours)
      expect(shaft.h, id).toBeGreaterThan(arm.h + 50)
      expect(arm.w, id).toBeGreaterThan(8)
      // Along the shaft (clear of the bar's end), the slot is the shaft's own width: snug, not the bar's.
      const barPts = e.pockets[0].contours.flatMap((c) => c.pts)
      const barY = barPts.reduce((a, p) => a + p.y, 0) / barPts.length
      const xs = e.pockets.at(-1)!.contours.flatMap((c) => c.pts).filter((p) => Math.abs(p.y - barY) > 40).map((p) => p.x)
      expect(Math.max(...xs) - Math.min(...xs), id).toBeLessThan(5.5)
      expect(e.pockets.at(-1)!.depth, id).toBeLessThan(16)
    }
  })

  it('models the hub tools at their traced sizes', () => {
    const size = (id: string, pose = 0) => {
      const def = getItem(id)!
      const p = posed(def, pose, itemParams(def))
      return [+p.w.toFixed(0), +p.d.toFixed(0), +p.height.toFixed(1)]
    }
    // The owner's Blender model: tapered, 24.2 mm thick at the post end.
    expect(size('ws-support-arm')).toEqual([185, 76, 24.2])
    expect(size('ws-angle-fence')).toEqual([160, 49, 9.5])
    expect(size('collet-wrench')).toEqual([169, 43, 6.5])
    expect(size('shapertape')).toEqual([79, 79, 19])
    expect(size('usb-gen1')).toEqual([43, 12, 4.5])
    // Standing, the support arm's post pocket requests 50 mm; the depth slider may take it all the way
    // down, so the deepest pocket (the post's) cuts right through to the Systainer floor.
    const ev = evaluate(layout([place('ws-support-arm', 0, 0, { pose: 2, depth: 1000 })]))
    expect(Math.max(...ev.items[0].pockets.map((p) => p.depth))).toBeCloseTo(ev.thickness, 6)
  })

  it('uses the requested stepped default depths from the foam surface', () => {
    const ev = evaluate(layout([place('ws-t-wrench', 0, 0), place('ws-clamp', 0, 0)]))
    const key = ev.items[0]
    const clamp = ev.items[1]
    // The shaft's slot floor sits KEY_FIT under the owner's model's shaft (3.64 mm up): 8 − 3.44.
    expect(key.pockets.map((p) => +p.depth.toFixed(1))).toEqual([8, 4.6])
    // The knob is 28 mm down; both the bolt channel and clamp arm are 20 mm down.
    expect(clamp.pockets.map((p) => +p.depth.toFixed(1))).toEqual([28, 20])
  })

  it('keeps default and manually set depths relative to the foam surface', () => {
    const items = [place('ws-support-arm', 0, 0), place('custom-box', 50, 0, { params: { w: 20, d: 20, h: 10 }, depth: 6 })]
    const thin = evaluate(layout(items, { thickness: 40 }))
    const thick = evaluate(layout(items, { thickness: 60 }))
    // The arm lies flush: its pocket is its full 24.2 mm thickness.
    expect(thin.items.map((e) => +e.sink.toFixed(1))).toEqual([24.2, 6])
    expect(thick.items.map((e) => +e.sink.toFixed(1))).toEqual([24.2, 6])
    expect(thick.foamTop - thin.foamTop).toBeCloseTo(20, 6)
  })

  it('pockets a flat tape roll as a plain round cut, no foam post in the core', () => {
    // The catalogue's note: "a plain round pocket (no foam post in the core)". The tape and its core
    // are separate meshes a few µm apart; that hairline must not leave a core-sized island behind.
    const e = evaluate(layout([place('shapertape', 0, 0)])).items[0]
    expect(e.pockets[0].contours.length).toBe(1)
  })

  it('stands a tape roll on edge on the Systainer floor, in one straight slot', () => {
    for (const item of ['shapertape', 'shapertape-pair']) {
      const pose = getItem(item)!.poses.findIndex((p) => p.id === 'edge')
      for (const thickness of [40, 50.8, 80]) {
        const ev = evaluate(layout([place(item, 0, 0, { pose })], { thickness }))
        const e = ev.items[0]
        // Never below the bottom of the insert, even where the default sink is deeper.
        expect(e.sink).toBeLessThanOrEqual(ev.thickness + 1e-6)
        expect(e.sinkRange.max).toBeLessThanOrEqual(ev.thickness + 1e-6)
        expect(e.pockets.length).toBe(1)
        expect(e.pockets[0].contours.length).toBe(1)
        // A rectangle: four corners (clearance offsets may round them, but no steps).
        const xs = e.pockets[0].contours[0].pts.map((p) => p.x)
        const ys = e.pockets[0].contours[0].pts.map((p) => p.y)
        const w = Math.max(...xs) - Math.min(...xs)
        const d = Math.max(...ys) - Math.min(...ys)
        expect(Math.abs(e.pockets[0].contours[0].pts.reduce((a, p, i, ps) => a + p.x * ps[(i + 1) % ps.length].y - ps[(i + 1) % ps.length].x * p.y, 0) / 2)).toBeGreaterThan(w * d * 0.97)
      }
      // Asking for more than the insert allows stops on the floor too.
      const deep = evaluate(layout([place(item, 0, 0, { pose, depth: 200 })], { thickness: 50.8 })).items[0]
      expect(deep.sink).toBeCloseTo(50.8, 6)
    }
  })

  it('upright bits sink deep enough for the lid to close', () => {
    // The default Type 105: the 1 in upcut stands 0.3 mm too tall for its lid, so use the 1/2 in one.
    const ev = evaluate(layout([place('bit-SE1-2500-1250U', 0, 0)]))
    const e = ev.items[0]
    expect(e.above).toBeLessThanOrEqual(ev.lidRoom)
    expect(e.problems).toEqual([])
  })

  it('flags overlaps, the wall and the lid', () => {
    const ev = evaluate(
      layout([
        place('custom-box', 0, 0, { params: { w: 80, d: 80, h: 20 } }),
        place('custom-box', 40, 0, { params: { w: 80, d: 80, h: 20 } }),
        place('custom-box', 185, 0, { params: { w: 40, d: 40, h: 20 } }),
        place('custom-box', 0, 100, { params: { w: 40, d: 40, h: 200 }, depth: 10 }),
      ]),
    )
    expect(ev.items[0].problems).toContain('Overlaps box.')
    expect(ev.items[2].problems).toContain('Runs into the Systainer wall.')
    expect(ev.items[3].problems.some((p) => p.includes('lid won’t close'))).toBe(true)
  })

  it('a thumb notch cuts as deep as the pocket it overlaps', () => {
    const ev = evaluate(layout([place('custom-box', 0, 0, { params: { w: 80, d: 40, h: 25 } }), place('thumb-notch', 40, 0)]))
    expect(ev.items[1].sink).toBeCloseTo(25, 3)
    expect(ev.items[1].problems).toEqual([])
  })

  it('applies Plan cut overrides to the cut file only, and drops ones that match the layout', () => {
    const box = place('custom-box', 0, 0, { params: { w: 100, d: 60, h: 30 } })
    const base = layout([box])
    const ev = evaluate(base)
    const plain = insertCuts(ev, base, 'mm')
    const key = cutKey(box.uid, 0)
    const pocketDepth = plain.find((c) => c.key === key)!.shape.cut.depth!
    const l = layout([box], { cuts: { [key]: { type: 'inside', depth: 12 }, [OUTLINE_CUT]: { depth: ev.thickness } } })
    // The layout's evaluation (what Design shows) is untouched.
    expect(evaluate(l).pockets.map((p) => p.depth)).toEqual(ev.pockets.map((p) => p.depth))
    const cuts = insertCuts(evaluate(l), l, 'mm')
    const pocket = cuts.find((c) => c.key === key)!
    expect(pocket.shape.cut).toMatchObject({ type: 'inside', depth: 12 })
    expect(pocket.base).toMatchObject({ type: 'pocket', depth: pocketDepth })
    expect(pocket.override).toEqual({ type: 'inside', depth: 12 })
    // An override equal to the layout's own cut isn't a change.
    expect(cuts[0].override).toBeUndefined()
    expect(insertShapes(evaluate(l), l, 'mm')[1].cut).toMatchObject({ type: 'inside', depth: 12 })
    // Overrides go with their item.
    expect(liveCuts({ ...l, items: [] })).toEqual({ [OUTLINE_CUT]: { depth: ev.thickness } })
  })

  it('exports the outline as an outside cut and every pocket at its depth', () => {
    const l = layout([place('custom-box', 0, 0, { params: { w: 100, d: 60, h: 30 } }), place('ws-angle-fence', 120, 0)])
    const ev = evaluate(l)
    const shapes = insertShapes(ev, l, 'mm')
    expect(shapes[0].cut).toMatchObject({ type: 'outside', depth: ev.thickness })
    const pockets = shapes.slice(1)
    expect(pockets).toHaveLength(ev.pockets.length)
    for (const s of pockets) expect(s.cut.type).toBe('pocket')
    expect(pockets.map((s) => s.cut.depth)).toEqual(ev.pockets.map((p) => +p.depth.toFixed(2)))
    // Canvas y runs down: the back of the Systainer (y > 0) ends up at the top.
    const outlineYs = shapes[0].contours[0].pts.map((p) => p.y + shapes[0].y)
    expect(Math.min(...outlineYs)).toBeCloseTo(-143.9, 1)
  })

  it('pockets of one item union cleanly for the foam (nested steps never cancel)', () => {
    const ev = evaluate(layout([place('ws-lock-screw', 0, 0)]))
    expect(ev.items[0].pockets.length).toBeGreaterThan(1)
    const holes = unionNonZero(ev.pockets.flatMap((p) => p.contours))
    expect(area(holes)).toBeCloseTo(area(ev.items[0].pockets.at(-1)!.contours), -1)
  })

  it('knows every item id it lists', () => {
    for (const def of ITEMS) expect(getItem(def.id)).toBe(def)
  })
})
