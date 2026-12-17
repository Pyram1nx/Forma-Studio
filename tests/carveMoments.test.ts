// Moments (bits fat → fine), rest machining, terraced pockets, flat-face layers, cut files,
// canvas spacing and the hardened model loader.
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { strToU8, zipSync } from 'three/examples/jsm/libs/fflate.module.js'
import { autoMoments, buildMultiSidePlan, buildStages, cutoutBit, type Moment, type MultiSideSettings } from '../src/features/carve3d/multiSide'
import { bridgeSplit, buildCarvePlan, flatDepths, layerDepthsWithFlats } from '../src/features/carve3d/carvePlan'
import { buildFinishedPart, type PartMesh } from '../src/features/carve3d/finishedPart'
import { offsetContours } from '../src/geometry/offset'
import { buildLayeredPlan } from '../src/features/carve3d/layers'
import { buildCutFiles } from '../src/features/carve3d/cutFiles'
import { collectTriangles, detectFormat, geometryOnlyGltf, guessUnit, placeModel, readModelFiles, rewriteGlb } from '../src/features/carve3d/loadModel'
import { BITS, type Bit } from '../src/features/carve3d/bits'
import { carvedSurface } from '../src/features/carve3d/finishedSurface'
import { heightMap } from '../src/features/carve3d/sideAnalysis'
import type { MultiSidePlan } from '../src/features/carve3d/multiSide'
import { signedArea, boolean } from '../src/geometry/offset'
import type { Contour } from '../src/model/types'

/** Axis-aligned box as 12 outward triangles. */
function box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): number[] {
  const p = [
    [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
    [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1],
  ]
  const quads = [
    [0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7],
  ]
  const out: number[] = []
  for (const [a, b, c, d] of quads) for (const tri of [[a, b, c], [a, c, d]]) for (const i of tri) out.push(...p[i])
  return out
}

/** Hemisphere of radius R on z=0 (closed with a base disc). */
function dome(R = 20, nu = 48, nv = 16): Float32Array {
  const t: number[] = []
  const P = (u: number, v: number) => {
    const th = (u / nu) * 2 * Math.PI
    const ph = (v / nv) * (Math.PI / 2)
    return [R * Math.cos(ph) * Math.cos(th), R * Math.cos(ph) * Math.sin(th), R * Math.sin(ph)]
  }
  for (let u = 0; u < nu; u++)
    for (let v = 0; v < nv; v++) {
      const a = P(u, v), b = P(u + 1, v), c = P(u + 1, v + 1), d = P(u, v + 1)
      t.push(...a, ...b, ...c, ...a, ...c, ...d)
    }
  for (let u = 0; u < nu; u++) t.push(0, 0, 0, ...P(u + 1, 0), ...P(u, 0))
  return new Float32Array(t)
}

const placed = (raw: Float32Array | number[]) => placeModel(raw instanceof Float32Array ? raw : new Float32Array(raw), 'mm', 'z', null)
const bit = (sku: string) => BITS.find((b) => b.sku === sku)!
const area = (cs: Contour[]) => Math.abs(cs.reduce((a, c) => a + (c.closed ? signedArea(c.pts) : 0), 0))

// Shaper bits: a 16 mm clearing flat, a 6 mm flat, a 4 mm flat and a 60° V (8 mm shank).
const QUARTER = bit('SF1-8-16D') // 16 mm clearing bit (the name is historical: the big one)
const EIGHTH = bit('SF1-8-6F3') // 6 mm flat (the mid one)
const FOUR = BITS.find((b) => b.carvable && b.type === 'flat' && Math.abs(b.diameter - 4) < 1e-6)!
const V60 = bit('SF1-8-V60E')

describe('moments: an ordered list of bits, fat to fine', () => {
  const opts = { finishAllowance: 1, engraveDepth: 1.5, stepDown: 2 }

  it('three straight bits and a V: rough leaves the most, refine half, the last finishes, V engraves', () => {
    const fine: Bit = { ...EIGHTH, id: 'fine-test', name: 'Fine test', diameter: 1.5, shankDiameter: 3.175 }
    const ms: Moment[] = [{ bit: QUARTER }, { bit: EIGHTH }, { bit: fine }, { bit: V60 }]
    const st = buildStages(10, ms, opts)
    expect(st.map((s) => s.role)).toEqual(['rough', 'refine', 'detail', 'engrave'])
    expect(st.map((s) => s.moment)).toEqual([1, 2, 3, 4])
    expect(st.map((s) => s.leave)).toEqual([1, 0.5, 0, 0])
    // Every straight moment goes the whole depth: the allowance is on the walls, floors are exact.
    for (const x of st.slice(0, 3)) expect(x.depthTo).toBeCloseTo(10)
    // The clearing moment steps down coarser than the finer ones.
    expect(st[0].stepDown).toBeGreaterThan(st[1].stepDown)
  })

  it('a per-moment step-down wins over the automatic one (within the flutes)', () => {
    const st = buildStages(10, [{ bit: QUARTER, stepDown: 4 }, { bit: EIGHTH, stepDown: 0.5 }], opts)
    expect(st[0].stepDown).toBeCloseTo(Math.min(4, QUARTER.fluteLength))
    expect(st[1].stepDown).toBeCloseTo(0.5)
  })

  it('V-bits engrave after the straight moments, whatever order they are listed in', () => {
    const st = buildStages(10, [{ bit: V60 }, { bit: QUARTER }, { bit: EIGHTH }], opts)
    expect(st.map((s) => s.role)).toEqual(['rough', 'detail', 'engrave'])
    expect(st[2].moment).toBe(1)
  })

  it("bits from the user's own gallery plan like catalogue bits", async () => {
    const mine: Bit = { ...QUARTER, id: 'custom-10mm', name: 'My 10 mm flat', sku: null, diameter: 10, shankDiameter: 10 }
    expect(BITS.some((b) => b.id === mine.id)).toBe(false)
    const plan = await buildMultiSidePlan(placed(dome()), settings({ bits: [{ bit: mine }, { bit: EIGHTH }] }))
    const top = plan.sides[0]
    expect(top.stages[0].bit.id).toBe('custom-10mm')
    expect(top.plans[0].layers.length).toBeGreaterThan(0)
  })

  it('defaults: the biggest flat clears, a clearly finer flat finishes, a V engraves', () => {
    const ms = autoMoments()
    const straight = ms.filter((m) => m.bit.type !== 'vbit')
    expect(straight.length).toBe(2)
    expect(straight[1].bit.diameter).toBeLessThanOrEqual(straight[0].bit.diameter * 0.55)
    expect(ms[ms.length - 1].bit.type).toBe('vbit')
  })

  it('the cut-out takes a flat that reaches through, finest first', () => {
    const { bit: b, reaches } = cutoutBit([{ bit: QUARTER }, { bit: EIGHTH }, { bit: V60 }], 10)
    expect(reaches).toBe(true)
    expect(b?.id).toBe(EIGHTH.id)
  })
})

function settings(over: Partial<MultiSideSettings> = {}): MultiSideSettings {
  return {
    sides: ['top', 'bottom', 'left', 'right', 'front', 'back'],
    bits: [{ bit: QUARTER }, { bit: EIGHTH }],
    finishAllowance: 1,
    engraveDepth: 1.5,
    stepDown: 3,
    margin: 12,
    stockThickness: 20,
    bridges: { count: 2, width: 5, height: 1 },
    outputs: { contour: false, toolpath: true, pocket: true },
    units: 'mm',
    key: 'test',
    ...over,
  }
}

describe('terraced pockets (each area cut once, to its own floor)', () => {
  it('a dome: the terraces tile the first layer pocket without overlapping', async () => {
    const plan = await buildCarvePlan(placed(dome()).positions, 20, {
      bit: EIGHTH,
      stepDown: 4,
      stockThickness: 20,
      margin: 10,
      throughCut: false,
      outputs: { contour: false, toolpath: true, pocket: true },
      units: 'mm',
    })
    const pockets = plan.shapes.filter((s) => s.meta?.role === 'pocket')
    expect(pockets.length).toBeGreaterThan(2)
    const regions = pockets.map((s) => s.contours.map((c) => ({ closed: c.closed, pts: c.pts.map((p) => ({ x: p.x + s.x, y: p.y + s.y })) })))
    // No two terraces share area: nothing is cut twice.
    for (let i = 0; i < regions.length; i++)
      for (let j = i + 1; j < regions.length; j++) expect(area(boolean('intersection', regions[i], regions[j]))).toBeLessThan(1)
    // Deeper terraces sit nearer the dome (the waste ring shrinks towards the bottom).
    const depths = pockets.map((s) => s.cut.depth!)
    expect([...depths].sort((a, b) => a - b)).toEqual(depths)
    // Pockets come first (they clear the waste), toolpaths after.
    const firstTool = plan.shapes.findIndex((s) => s.meta?.role === 'toolpath')
    expect(plan.shapes.slice(0, pockets.length).every((s) => s.meta?.role === 'pocket')).toBe(true)
    expect(firstTool).toBe(pockets.length)
  })
})

describe('rest machining: finer moments only pocket what the coarser ones left', () => {
  it('a narrow slot the fat bit cannot enter is pocketed by the fine bit, the open area is not re-pocketed', async () => {
    // A 40×40×10 block with a 4 mm wide, 6 mm deep slot from the top and a wide 20 mm bay.
    const raw = [
      ...box(0, 0, 0, 40, 40, 4), // floor
      ...box(0, 0, 4, 18, 40, 10), // left of the slot
      ...box(22, 0, 4, 40, 15, 10), // right, in front of the bay
    ]
    const plan = await buildMultiSidePlan(placed(raw), settings({ sides: ['top'], stockThickness: 10, bits: [{ bit: QUARTER }, { bit: bit('SF1-8-6F3') }] }))
    const top = plan.sides.find((s) => s.side === 'top')!
    const [rough, detail] = top.plans
    const pk = (p: typeof rough) => p.shapes.filter((s) => s.meta?.role === 'pocket').reduce((a, s) => a + area(s.contours), 0)
    const fullDetail = await buildCarvePlan(top.placed.positions, top.placed.size.z + top.faceOffset, {
      bit: detail.bit,
      stepDown: top.stages[1].stepDown,
      stockThickness: top.stages[1].depthTo,
      margin: 12,
      throughCut: false,
      outputs: { contour: false, toolpath: true, pocket: true },
      units: 'mm',
      multiSide: true,
    })
    expect(pk(rough)).toBeGreaterThan(0)
    // The rest pass pockets far less than a full pass would…
    expect(pk(detail)).toBeLessThan(pk(fullDetail) * 0.6)
    // …but still something: the slot and the allowance the rough bit left.
    expect(pk(detail)).toBeGreaterThan(0)
    // Toolpaths stay complete: the walls still need the finer bit's pass.
    expect(detail.shapes.some((s) => s.meta?.role === 'toolpath')).toBe(true)
  })
})

describe('flat faces get a layer of their own', () => {
  it('finds the ledge of a stepped block and puts a layer exactly there', () => {
    // 30×30×10 base with a 10×10 tower to z = 16.5: flat faces at z 10 (ledge, 6.5 deep) and the top.
    const p = placed([...box(0, 0, 0, 30, 30, 10), ...box(10, 10, 10, 20, 20, 16.5)])
    const flats = flatDepths(p.positions, 16.5)
    expect(flats.some((d) => Math.abs(d - 6.5) < 0.05)).toBe(true)
    // Step 3: 3, 6, 9, 12, 15, 16.5 — the 6 sits within a quarter step of the ledge and makes way.
    const depths = layerDepthsWithFlats(16.5, 3, 0, flats)
    expect(depths.some((d) => Math.abs(d - 6.5) < 0.05)).toBe(true)
    expect(depths.some((d) => Math.abs(d - 6) < 1e-6)).toBe(false)
    expect(depths[depths.length - 1]).toBeCloseTo(16.5)
    // The carve plan cuts the ledge exactly.
    return buildCarvePlan(p.positions, 16.5, {
      bit: EIGHTH,
      stepDown: 3,
      stockThickness: 16.5,
      margin: 10,
      throughCut: false,
      outputs: { contour: false, toolpath: true, pocket: true },
      units: 'mm',
    }).then((plan) => expect(plan.layers.some((l) => Math.abs(l.depth - 6.5) < 0.05)).toBe(true))
  })
})

describe('cut files: one per moment, in cut order, aligned per side', () => {
  it('numbers the files, names side, moment and bit, and gives every file of a side the same frame', async () => {
    // A plate with a boss: the 16 mm bit has waste to clear above the plate, inside the outline
    // (outside it, the faces only clear the cut-out channel and keep the block's frame).
    const model = placed([...box(-30, -30, 0, 30, 30, 6), ...box(-5, -5, 6, 5, 5, 16)])
    const plan = await buildLayeredPlan(model, { ...settings({ bits: [{ bit: QUARTER }, { bit: EIGHTH }, { bit: V60 }] }), layers: 1 })
    const files = buildCutFiles(plan, { baseName: 'dome', margin: 12, units: 'mm', model })
    expect(files[0].name).toMatch(/^00 Cut sheet/)
    const svgs = files.slice(1)
    expect(svgs.map((f) => f.name.slice(0, 2))).toEqual(svgs.map((_, i) => String(i + 1).padStart(2, '0')))
    expect(svgs[0].name).toContain('Top · Moment 1 Rough')
    expect(svgs[0].name).toContain(QUARTER.name.replace(/"/g, 'in').replace(/[\\/:*?<>|]+/g, '-'))
    // The cut-out, then the bridges come off last in a file of their own.
    expect(svgs[svgs.length - 2].name).toContain('Cut out')
    expect(svgs[svgs.length - 1].name).toContain('Bridge release')
    expect(svgs[svgs.length - 1].text).toContain('shaper:pathType="closed"')
    expect(files[0].text).toContain('Auto Pass')
    // Same viewBox for every file of the side: they line up on the block.
    const vb = svgs.map((f) => /viewBox="([^"]+)"/.exec(f.text)![1])
    expect(new Set(vb).size).toBe(1)
    for (const f of svgs) {
      expect(f.text).toContain('shaper:cutType="guide"')
      expect(f.text).toContain('shaper:cutDepth=')
      expect(f.text).toContain('shaper:toolDia=')
      expect(f.name).not.toMatch(/[\\/:*?"<>|]/)
    }
    // The cut sheet tells what to cut when, with which bit.
    expect(files[0].text).toContain(QUARTER.name)
    expect(files[0].text).toContain('Moment 2')
  })
})

describe('canvas sheets never overlap', () => {
  it('a 500 mm model: side sheets are spaced by their real width', async () => {
    // A 500 mm bench: a boss on top (top work) and two legs (bottom work between them).
    const raw = [...box(0, 0, 20, 500, 60, 40), ...box(0, 0, 0, 40, 60, 20), ...box(460, 0, 0, 500, 60, 20), ...box(200, 10, 40, 300, 50, 50)]
    const plan = await buildMultiSidePlan(placed(raw), settings({ stockThickness: 50, sides: ['top', 'bottom'], bits: [{ bit: bit('SF1-8-6F3') }] }))
    expect(plan.sides.length).toBe(2)
    const byPrefix = (name: string) => plan.shapes.filter((s) => s.name.startsWith(name))
    const ext = (ss: typeof plan.shapes) => {
      let lo = Infinity
      let hi = -Infinity
      for (const s of ss) for (const c of s.contours) for (const p of c.pts) {
        lo = Math.min(lo, p.x + s.x)
        hi = Math.max(hi, p.x + s.x)
      }
      return [lo, hi]
    }
    const a = ext(byPrefix(plan.sides[0].label))
    const b = ext(byPrefix(plan.sides[1].label))
    expect(b[0]).toBeGreaterThan(a[1])
  })
})

describe('model loading', () => {
  const stlBinary = (raw: number[]) => {
    const n = raw.length / 9
    const buf = new ArrayBuffer(84 + 50 * n)
    const dv = new DataView(buf)
    dv.setUint32(80, n, true)
    for (let t = 0; t < n; t++) for (let k = 0; k < 9; k++) dv.setFloat32(84 + 50 * t + 12 + 4 * k, raw[9 * t + k], true)
    return new Uint8Array(buf)
  }
  /** A minimal glTF (JSON + separate .bin) holding `raw` as one mesh, with a texture it does not have. */
  const gltfPair = (raw: number[]) => {
    const bin = new Float32Array(raw)
    const min = [0, 1, 2].map((k) => Math.min(...raw.filter((_, i) => i % 3 === k)))
    const max = [0, 1, 2].map((k) => Math.max(...raw.filter((_, i) => i % 3 === k)))
    const json = {
      asset: { version: '2.0' },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0 }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
      materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }],
      textures: [{ source: 0 }],
      images: [{ uri: 'missing.png' }],
      buffers: [{ uri: 'part.bin', byteLength: bin.byteLength }],
      bufferViews: [{ buffer: 0, byteLength: bin.byteLength }],
      accessors: [{ bufferView: 0, componentType: 5126, count: raw.length / 3, type: 'VEC3', min, max }],
      extensionsUsed: ['KHR_materials_clearcoat'],
      extensionsRequired: ['KHR_materials_clearcoat'],
    }
    return { json, bin: new Uint8Array(bin.buffer) }
  }

  it('recognises formats by content when the extension is missing or wrong', () => {
    const stl = stlBinary(box(0, 0, 0, 1, 1, 1))
    expect(detectFormat('model', stl.subarray(0, 512), stl.byteLength)).toBe('stl')
    const enc = (s: string) => new TextEncoder().encode(s)
    expect(detectFormat('x.bin', enc('solid cube\n facet normal 0 0 1'), 100)).toBe('stl')
    expect(detectFormat('x', enc('ply\nformat ascii 1.0'), 100)).toBe('ply')
    expect(detectFormat('x', enc('# Blender\nv 0 0 0\n'), 100)).toBe('obj')
    expect(detectFormat('x.GLB', enc('glTF'), 100)).toBe('glb')
  })

  it('reads a binary STL from a file', async () => {
    const { positions, name } = await readModelFiles([new File([stlBinary(box(0, 0, 0, 10, 20, 5)) as BlobPart], 'cube.stl')])
    expect(name).toBe('cube.stl')
    expect(positions.length).toBe(12 * 9)
  })

  it('reads a .gltf with its .bin from a zip, ignoring textures it does not have', async () => {
    const { json, bin } = gltfPair(box(0, 0, 0, 0.1, 0.05, 0.02))
    const zip = zipSync({ 'model/scene.gltf': strToU8(JSON.stringify(json)), 'model/part.bin': bin, '__MACOSX/model/._scene.gltf': strToU8('junk') })
    const { positions, name } = await readModelFiles([new File([zip as BlobPart], 'download.zip')])
    expect(name).toBe('scene.gltf')
    expect(positions.length).toBe(12 * 9)
  })

  it('a .gltf without its .bin says which file is missing', async () => {
    const { json } = gltfPair(box(0, 0, 0, 1, 1, 1))
    await expect(readModelFiles([new File([JSON.stringify(json)], 'scene.gltf')])).rejects.toThrow(/part\.bin/)
  })

  it('strips materials and texture extensions from glTF, keeps geometry extensions, and round-trips a GLB', () => {
    const j = geometryOnlyGltf({
      materials: [{}],
      images: [{}],
      meshes: [{ primitives: [{ attributes: {}, material: 0 }] }],
      extensionsUsed: ['KHR_draco_mesh_compression', 'KHR_texture_basisu'],
      extensionsRequired: ['KHR_texture_basisu'],
    })
    expect(j.materials).toBeUndefined()
    expect(j.images).toBeUndefined()
    expect(j.extensionsUsed).toEqual(['KHR_draco_mesh_compression'])
    expect(j.extensionsRequired).toEqual([])
    // GLB: header, JSON chunk, BIN chunk.
    const enc = new TextEncoder().encode(JSON.stringify({ asset: { version: '2.0' }, materials: [{}] }) + '  ')
    const bin = new Uint8Array([1, 2, 3, 4])
    const glb = new Uint8Array(12 + 8 + enc.length + 8 + 4)
    const dv = new DataView(glb.buffer)
    dv.setUint32(0, 0x46546c67, true)
    dv.setUint32(4, 2, true)
    dv.setUint32(8, glb.length, true)
    dv.setUint32(12, enc.length, true)
    dv.setUint32(16, 0x4e4f534a, true)
    glb.set(enc, 20)
    dv.setUint32(20 + enc.length, 4, true)
    dv.setUint32(24 + enc.length, 0x004e4942, true)
    glb.set(bin, 28 + enc.length)
    const out = new Uint8Array(rewriteGlb(glb, geometryOnlyGltf))
    const odv = new DataView(out.buffer)
    expect(odv.getUint32(8, true)).toBe(out.length)
    const len = odv.getUint32(12, true)
    expect(len % 4).toBe(0)
    expect(JSON.parse(new TextDecoder().decode(out.subarray(20, 20 + len))).materials).toBeUndefined()
    expect([...out.subarray(out.length - 4)]).toEqual([1, 2, 3, 4])
  })

  it('collects instanced meshes once per instance and drops broken triangles', () => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute([...box(0, 0, 0, 1, 1, 1), 0, 0, 0, 0, 0, 0, 1, 1, 1, NaN, 0, 0, 1, 0, 0, 0, 1, 0], 3))
    const inst = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial(), 3)
    for (let k = 0; k < 3; k++) inst.setMatrixAt(k, new THREE.Matrix4().makeTranslation(k * 5, 0, 0))
    const pos = collectTriangles(inst)
    // 12 good triangles × 3 instances; the zero-area and NaN ones are gone.
    expect(pos.length).toBe(12 * 9 * 3)
    let maxX = -Infinity
    for (let i = 0; i < pos.length; i += 3) maxX = Math.max(maxX, pos[i])
    expect(maxX).toBeCloseTo(11)
  })

  it('guesses a sensible unit for a model that would be microscopic or huge', () => {
    // 0.15 across: metres for a 150 mm part.
    expect(guessUnit(new Float32Array(box(0, 0, 0, 0.15, 0.1, 0.05)), 'mm')).toBe('m')
    expect(guessUnit(new Float32Array(box(0, 0, 0, 120, 80, 30)), 'mm')).toBe('mm')
    // 1500 "metres" across: a file written in millimetres.
    expect(guessUnit(new Float32Array(box(0, 0, 0, 1500, 1, 1)), 'm')).toBe('mm')
  })
})

describe('lessons from the 350 mm spatula', () => {
  it('a file in metres (0.35 across) is read as metres, not inches', () => {
    expect(guessUnit(new Float32Array(box(0, 0, 0, 0.083, 0.35, 0.02)), 'mm')).toBe('m')
  })

  it('near-flat facets right under the top and pairs of close flats do not make layers', () => {
    // Flats 0.02 and 0.12 below the start, and a pair 0.02 apart at 8.60 / 8.62.
    const d = layerDepthsWithFlats(12.86, 8, 0, [0.02, 0.12, 8.6, 8.62])
    expect(d.every((x) => x > 0.3)).toBe(true)
    expect(d.filter((x) => x > 8.5 && x < 8.7)).toEqual([8.6])
    for (let i = 1; i < d.length; i++) expect(d[i] - d[i - 1]).toBeGreaterThanOrEqual(0.3 - 1e-9)
  })

  it('the cut-out is an inside cut: its bit centre runs one radius outside the part and inside every opening', async () => {
    // A 60×30×10 plate with a 12 mm wide window through it.
    const raw = [...box(0, 0, 0, 60, 10, 10), ...box(0, 20, 0, 60, 30, 10), ...box(0, 10, 0, 24, 20, 10), ...box(36, 10, 0, 60, 20, 10)]
    const plan = await buildMultiSidePlan(placed(raw), settings({ sides: ['top'], stockThickness: 10, bits: [{ bit: EIGHTH }] }))
    const cut = plan.sides[0].plans[plan.sides[0].plans.length - 1]
    const lines = cut.shapes.filter((s) => s.meta?.role === 'outline')
    expect(lines.length).toBeGreaterThan(0)
    for (const s of lines) expect(s.cut.type).toBe('inside')
    const R = EIGHTH.diameter / 2
    // The Origin runs an inside cut with the bit centre one radius in from the shape's edge.
    const centre = lines.flatMap((s) => offsetContours(s.contours, -R).flatMap((c) => c.pts.map((p) => ({ x: p.x + s.x, y: p.y + s.y }))))
    expect(centre.length).toBeGreaterThan(0)
    // The slot's inner edge hugs the 60 mm plate (bit centre R outside it); the window's path
    // runs R inside the 12 mm window.
    expect(centre.some((p) => Math.abs(p.x - (30 + R)) < 0.05)).toBe(true)
    expect(centre.some((p) => Math.abs(Math.abs(p.x) - (6 - R)) < 0.05 && Math.abs(p.y) < 3)).toBe(true)
    // No bit-centre point lies on or inside the part.
    const part = offsetContours(cut.outline, R - 0.05)
    const inside = (p: { x: number; y: number }) => {
      let n = false
      for (const c of part)
        for (let i = 0, j = c.pts.length - 1; i < c.pts.length; j = i++) {
          const a = c.pts[i], b = c.pts[j]
          if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) n = !n
        }
      return n
    }
    expect(centre.filter(inside)).toEqual([])
  })

  it('slots narrower than the finest bit are reported with their width; a bit that fits clears them', async () => {
    // 80×40×12 plate with three blind 5 mm slots, 8 mm deep (like the spatula's blade slots seen
    // from one face). Slots right through a flat plate are the cut-out's job instead.
    const raw: number[] = [...box(0, 0, 0, 80, 40, 4), ...box(0, 0, 4, 80, 10, 12), ...box(0, 30, 4, 80, 40, 12)]
    const xs = [0, 15, 20, 35, 40, 55, 60, 80]
    for (let i = 0; i < xs.length; i += 2) raw.push(...box(xs[i], 10, 4, xs[i + 1], 30, 12))
    const coarse = await buildMultiSidePlan(placed(raw), settings({ sides: ['top'], stockThickness: 12, bits: [{ bit: QUARTER }, { bit: EIGHTH }] }))
    expect(coarse.narrowest).not.toBeNull()
    expect(coarse.narrowest!).toBeGreaterThan(4.5)
    expect(coarse.narrowest!).toBeLessThan(5.5)
    expect(coarse.warnings.some((w) => w.includes('narrower than'))).toBe(true)
    const fine = await buildMultiSidePlan(placed(raw), settings({ sides: ['top'], stockThickness: 12, bits: [{ bit: QUARTER }, { bit: EIGHTH }, { bit: FOUR }] }))
    expect(fine.narrowest).toBeNull()
    // Bridges are kept material, not uncut waste.
    expect(fine.warnings.some((w) => w.includes('stay uncut') || w.includes('stays uncut'))).toBe(false)
  })
})

/** Deepest cut below the model's own surface, over every moment of every side, mm. */
async function worstGouge(plan: MultiSidePlan): Promise<number> {
  let worst = 0
  for (const side of plan.sides) {
    const top = heightMap(side.placed, 0.5, 'max')
    // The model's lowest top within ±1 mm (no false alarms on its steep walls).
    const modelTop = (x: number, y: number) => {
      const i = Math.round((x - top.x0) / top.dx)
      const j = Math.round((y - top.y0) / top.dy)
      let m = Infinity
      for (let dj = -2; dj <= 2; dj++)
        for (let di = -2; di <= 2; di++) {
          const ii = i + di
          const jj = j + dj
          if (ii < 0 || jj < 0 || ii >= top.nx || jj >= top.ny) return NaN
          const v = top.h[jj * top.nx + ii]
          if (!Number.isFinite(v)) return NaN
          m = Math.min(m, v)
        }
      return m
    }
    for (const p of side.plans) {
      const { hf } = await carvedSurface(p, p.bit, undefined, 200_000)
      for (let j = 0; j < hf.ny; j++)
        for (let i = 0; i < hf.nx; i++) {
          const m = modelTop(hf.x0 + i * hf.dx, hf.y0 + j * hf.dy)
          if (!Number.isNaN(m)) worst = Math.max(worst, m - hf.h[j * hf.nx + i])
        }
    }
  }
  return worst
}

describe('no moment cuts into the part', () => {
  it('a thin blade between two rough layers is still avoided (the spatula blade)', async () => {
    // A 60×60 blade, 3 mm thick, on a narrow stem, the whole thing tilted so no face is flat
    // (like the spatula's curved blade: no flat-face layer happens to sample it). The 16 mm
    // rough bit steps 8 mm, and the blade lies between its layer faces.
    const flat = [...box(-30, -30, 10, 30, 30, 13), ...box(-5, -5, 0, 5, 5, 10)]
    const raw = flat.map((v, i) => (i % 3 === 2 ? v + 0.06 * flat[i - 1] : v))
    const model = placed(raw)
    const plan = await buildMultiSidePlan(model, settings({ sides: ['top', 'bottom'], stockThickness: model.size.z, bits: [{ bit: QUARTER }, { bit: EIGHTH }] }))
    expect(plan.sides[0].stages[0].stepDown).toBeGreaterThanOrEqual(6)
    expect(await worstGouge(plan)).toBeLessThan(0.1)
  })
})

/** Connected pieces of a mesh (by shared vertices), largest first. */
function pieces(m: PartMesh): number[] {
  const n = m.positions.length / 3
  const par = Int32Array.from({ length: n }, (_, i) => i)
  const find = (x: number): number => {
    while (par[x] !== x) x = par[x] = par[par[x]]
    return x
  }
  for (let i = 0; i < m.indices.length; i += 3) {
    const a = find(m.indices[i])
    par[find(m.indices[i + 1])] = a
    par[find(m.indices[i + 2])] = a
  }
  const size = new Map<number, number>()
  for (let i = 0; i < n; i++) size.set(find(i), (size.get(find(i)) ?? 0) + 1)
  return [...size.values()].sort((a, b) => b - a)
}

describe('the part in its block (frame and bridges)', () => {
  it('the bridge gap on the centre path is the bridge width plus the bit diameter', () => {
    const sq: Contour = { closed: true, pts: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 40 }, { x: 0, y: 40 }] }
    const { tabs } = bridgeSplit([sq], 4, { count: 2, width: 5, height: 3 })
    expect(tabs.length).toBe(2)
    for (const t of tabs) {
      let len = 0
      for (let i = 1; i < t.pts.length; i++) len += Math.hypot(t.pts[i].x - t.pts[i - 1].x, t.pts[i].y - t.pts[i - 1].y)
      expect(len).toBeCloseTo(5 + 8, 1)
    }
  })

  it('top and bottom keep the frame, and the bridges join the part to it', async () => {
    // A thin blade on a stem, carved from both faces: their pockets together run deeper than the
    // block, so without a kept frame the part would come loose before the cut-out — or the
    // bridges would hold on to nothing.
    const raw = [...box(-25, -40, 0, 25, 10, 6), ...box(-6, 10, 0, 6, 60, 12)]
    const model = placed(raw)
    const plan = await buildMultiSidePlan(model, settings({ sides: ['top', 'bottom'], stockThickness: model.size.z, margin: 16, bits: [{ bit: EIGHTH }], bridges: { count: 2, width: 6, height: 3 } }))
    const part = (await buildFinishedPart(model, plan))!
    expect(part.inBlock).toBeTruthy()
    const inBlock = part.inBlock!
    // One piece: block frame, bridges and part.
    expect(pieces(inBlock).length).toBe(1)
    // The frame stands at full height at the block edge.
    const b = plan.block!
    let zLo = Infinity
    let zHi = -Infinity
    for (let i = 0; i < inBlock.positions.length; i += 3)
      if (inBlock.positions[i] < b.min[0] + 1) {
        zLo = Math.min(zLo, inBlock.positions[i + 2])
        zHi = Math.max(zHi, inBlock.positions[i + 2])
      }
    expect(zHi - zLo).toBeGreaterThan(b.max[2] - b.min[2] - 0.5)
    // Freed, the part stands alone and is no bigger than the model plus its bridge stubs.
    expect(pieces(part)[0]).toBeGreaterThan(0)
    expect(Math.max(...Array.from(part.positions.filter((_, i) => i % 3 === 0)))).toBeLessThan(b.max[0] - 1)
  }, 120_000)

  it('the kept frame adds no path loops off the block', async () => {
    // The frame is kept out to well past the block; its far edge is part of the bit centre's
    // forbidden region, but no bit ever runs there, so the paths (preview, animation) leave it out.
    const raw = [...box(-25, -40, 0, 25, 10, 6), ...box(-6, 10, 0, 6, 60, 12)]
    const model = placed(raw)
    const margin = 16
    const plan = await buildMultiSidePlan(model, settings({ sides: ['top', 'bottom'], stockThickness: model.size.z, margin, bits: [{ bit: EIGHTH }], bridges: { count: 2, width: 6, height: 3 } }))
    let farLoops = 0
    for (const side of plan.sides)
      for (const p of side.plans)
        for (const layer of p.layers) {
          farLoops += layer.toolpath.length - layer.path.length
          for (const c of layer.path) {
            const xs = c.pts.map((q) => q.x)
            // Within the block plus a bit radius either side, never the frame's far edge (100 mm out).
            expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(model.size.x + 2 * margin + EIGHTH.diameter + 1)
          }
        }
    // The far loops are really there in the region — the filter is what keeps them off the paths.
    expect(farLoops).toBeGreaterThan(0)
  }, 120_000)
})

describe('the freed part keeps what the cut-out bit cannot reach', () => {
  // A 60 × 40 × 6 plate with a slot through its middle; the cut-out runs with the 6 mm flat.
  const plate = (slotW: number) => {
    const h = slotW / 2
    return placed([
      ...box(-30, -20, 0, -h, 20, 6),
      ...box(h, -20, 0, 30, 20, 6),
      ...box(-h, 10, 0, h, 20, 6),
      ...box(-h, -20, 0, h, -10, 6),
    ])
  }
  const heightAtCentre = async (slotW: number) => {
    const model = plate(slotW)
    const plan = await buildCarvePlan(model.positions, model.size.z, {
      bit: EIGHTH,
      stepDown: 3,
      stockThickness: model.size.z,
      margin: 12,
      throughCut: true,
      outputs: { contour: false, toolpath: true, pocket: false },
      units: 'mm',
    })
    const { hf } = await carvedSurface(plan, EIGHTH, undefined, 200_000, { cutout: 'free' })
    const b = model.bbox
    const i = Math.round(((b.min.x + b.max.x) / 2 - hf.x0) / hf.dx)
    const j = Math.round(((b.min.y + b.max.y) / 2 - hf.y0) / hf.dy)
    return { h: hf.h[j * hf.nx + i], top: hf.top, bottom: hf.bottom }
  }

  it('a slot narrower than the bit stays filled', async () => {
    const { h, top } = await heightAtCentre(3)
    expect(h).toBeCloseTo(top, 3)
  }, 60_000)

  it('a slot wider than the bit is cut through', async () => {
    const { h, bottom } = await heightAtCentre(14)
    expect(h).toBeCloseTo(bottom, 3)
  }, 60_000)
})

describe('stage previews and the cut-out switch', () => {
  // A 60 × 40 × 4 plate with a 20 × 20 boss up to 10 mm: the top face carves 6 mm of a 10 mm block.
  const slotted = () => placed([...box(-30, -20, 0, 30, 20, 4), ...box(-10, -10, 4, 10, 10, 10)])
  const run = (model: ReturnType<typeof placed>, over: Partial<MultiSideSettings> = {}) =>
    buildMultiSidePlan(model, settings({ sides: ['top', 'bottom'], stockThickness: model.size.z, margin: 16, bits: [{ bit: EIGHTH }], ...over }))

  it('a stage preview draws the whole block, not just the depth the stage carves', async () => {
    const plan = await run(slotted())
    const top = plan.sides.find((s) => s.side === 'top')!
    const stage = top.plans[0]
    expect(stage.carveDepth).toBeLessThan(top.blockDepth - 1)
    const { hf } = await carvedSurface(stage, stage.bit, undefined, 100_000)
    // The block bottom, not the stage floor, so the stage's pockets have a floor under them.
    expect(hf.top - hf.bottom).toBeCloseTo(top.blockDepth, 3)
    expect(Math.min(...Array.from(hf.h))).toBeGreaterThan(hf.bottom + 0.5)
  }, 60_000)

  it('with the cut-out off there is no cut-out stage, and the faces still keep the bridges', async () => {
    const model = slotted()
    const on = await run(model)
    const off = await run(model, { cutout: false })
    const roles = (p: MultiSidePlan) => p.sides.flatMap((s) => s.stages.map((x) => x.role))
    expect(roles(on)).toContain('cutout')
    expect(roles(off)).not.toContain('cutout')
    expect(off.sides.some((s) => s.freeing)).toBe(false)
    expect(off.warnings.some((w) => w.startsWith('Cut-out left out'))).toBe(true)
    // The bridges and frame are still reserved without the cut-out, but nothing cuts the channel
    // through the block then: the faces clear it themselves (with the cut-out on, it does).
    const paths = (p: MultiSidePlan) =>
      p.sides.flatMap((s) => s.plans.filter((_, k) => s.stages[k].role !== 'cutout').map((x) => area(x.layers.flatMap((l) => l.path))))
    const a = paths(on)
    const b = paths(off)
    expect(b.length).toBe(a.length)
    b.forEach((v, i) => expect(v).toBeGreaterThanOrEqual(a[i] - 1e-6))
  }, 60_000)
})

describe('height-map mesh', () => {
  it('the bottom face lifts above its clip only under samples cut through', async () => {
    const { createHeightfield, createHeightfieldGeometry, bottomClip } = await import('../src/features/carve3d/heightfield')
    const hf = createHeightfield({ minX: 0, minY: 0, maxX: 10, maxY: 10 }, 10, 0, 121, 1)
    hf.h[hf.nx * 5 + 5] = hf.bottom // through
    hf.h[hf.nx * 5 + 6] = 3 // a pocket
    const geo = createHeightfieldGeometry(hf)
    const pos = geo.getAttribute('position').array as Float32Array
    const N = hf.nx * hf.ny
    const clip = bottomClip(hf)
    const kept = (k: number) => clip.distanceToPoint(new THREE.Vector3(pos[(N + k) * 3], pos[(N + k) * 3 + 1], pos[(N + k) * 3 + 2])) >= 0
    expect(kept(hf.nx * 5 + 5)).toBe(false)
    expect(kept(hf.nx * 5 + 6)).toBe(true)
    expect(kept(0)).toBe(true)
  })
})

describe('bridges sit at the part and come off with a there-and-back path', () => {
  it('a release path runs over its bridge and back, a little past each end, and is closed', async () => {
    const { releasePaths, RELEASE_RUN_ON } = await import('../src/features/carve3d/carvePlan')
    const sq: Contour = { closed: true, pts: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 40 }, { x: 0, y: 40 }] }
    const R = 4
    const rel = releasePaths([sq], R, { count: 2, width: 5, height: 3 })
    expect(rel.length).toBe(2)
    for (const c of rel) {
      expect(c.closed).toBe(true)
      // Forward and back over the same curve: the loop is twice the run, with no area.
      let len = 0
      for (let i = 0; i < c.pts.length; i++) {
        const a = c.pts[i]
        const b = c.pts[(i + 1) % c.pts.length]
        len += Math.hypot(b.x - a.x, b.y - a.y)
      }
      expect(len).toBeCloseTo(2 * (5 + 2 * R + 2 * RELEASE_RUN_ON), 1)
      expect(Math.abs(signedArea(c.pts))).toBeLessThan(1e-6)
    }
  })

  it('a bridge sits at the part, so no waste column is left on its edge (the spatula chips)', async () => {
    // A plate (z 4..10) on a foot, with a boss on top, in a 20 mm block. The top face carves
    // around the boss, the bottom face under the plate, and the cut-out runs from the bottom: its
    // far side is the block top, 10 mm above the plate. A bridge there would hold a column of
    // waste on the plate's edge, which the top face cannot carve without cutting the bridge.
    const model = placed([...box(-30, -20, 4, 30, 20, 10), ...box(-5, -5, 0, 5, 5, 4), ...box(-5, -5, 10, 5, 5, 20)])
    const plan = await buildMultiSidePlan(model, settings({ sides: ['top', 'bottom'], stockThickness: 20, margin: 16, bits: [{ bit: EIGHTH }], bridges: { count: 2, width: 5, height: 2 } }))
    const bottom = plan.sides.find((s) => s.side === 'bottom')!
    expect(bottom.freeing).toBe(true)
    const cut = bottom.plans[bottom.plans.length - 1]
    // The plate's edge is 4..10 mm up: from the bottom face the bridges stop by its top (10 mm).
    expect(cut.tabs!.bridgeDepths.length).toBe(2)
    for (const d of cut.tabs!.bridgeDepths) expect(d).toBeCloseTo(8, 0)

    // Freed, nothing stands on the plate's edge above the plate.
    const part = (await buildFinishedPart(model, plan))!
    let zTop = -Infinity
    for (let i = 0; i < part.positions.length; i += 3) if (Math.abs(part.positions[i]) > 26) zTop = Math.max(zTop, part.positions[i + 2])
    expect(zTop).toBeLessThan(10.6)
  }, 120_000)
})
