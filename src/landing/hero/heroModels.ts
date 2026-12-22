// The floating models in the home page hero, one per feature. The Shaper products (caliper,
// Trace frame, bits) are the Systainer catalogue's own models (ShaperTape is a light copy); the case uses a reduced CAD mesh. Other models are drawn
// here. Every builder returns a y-up object roughly centred on the origin; HeroScene scales it
// to its slot, so units only matter within one model.
import * as THREE from 'three'
import { Line2 } from 'three/examples/jsm/lines/Line2.js'
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import { systainerCase } from './systainerCase'
import { INSERT_OUTLINE } from '../../features/systainer/hubProfiles'
import { getItem } from '../../features/systainer/catalog'
import { DOMINO_CORNER, DOMINO_H, DOMINO_W, dotCentres, DOT_D, pickCodes } from '../../features/tape/tapeGeometry'

export const SHAPER_BLUE = 0x2c65ff

export interface HeroModel {
  object: THREE.Object3D
  /** Per-frame motion of the model's own parts (t in seconds). */
  animate?: (t: number) => void
  /** How the model faces the camera at rest (radians). */
  pose: { x: number; y: number; z?: number }
}

/** Fat lines need the canvas size; the scene keeps them in step on resize. */
export const lineMaterials = new Set<LineMaterial>()

function fatLine(pts: THREE.Vector3[], color: number, width: number, dashed = false): Line2 {
  const geo = new LineGeometry()
  geo.setPositions(pts.flatMap((p) => [p.x, p.y, p.z]))
  const m = new LineMaterial({ color, linewidth: width, dashed, dashSize: 0.12, gapSize: 0.08, transparent: true, depthWrite: false })
  m.resolution.set(window.innerWidth, window.innerHeight)
  lineMaterials.add(m)
  const line = new Line2(geo, m)
  line.computeLineDistances()
  return line
}

// ---------- Shared materials ----------

function woodTexture(light: string, dark: string, seed: number): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = c.height = 512
  const g = c.getContext('2d')!
  g.fillStyle = light
  g.fillRect(0, 0, 512, 512)
  let s = seed
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647)
  // Growth rings: wavy horizontal streaks of the darker tone.
  for (let i = 0; i < 70; i++) {
    const y0 = rnd() * 512
    const amp = 4 + rnd() * 10
    const freq = 0.004 + rnd() * 0.01
    const ph = rnd() * 6.28
    g.strokeStyle = dark
    g.globalAlpha = 0.08 + rnd() * 0.22
    g.lineWidth = 0.6 + rnd() * 2.4
    g.beginPath()
    for (let x = 0; x <= 512; x += 8) {
      const y = y0 + Math.sin(x * freq + ph) * amp
      if (x === 0) g.moveTo(x, y)
      else g.lineTo(x, y)
    }
    g.stroke()
  }
  g.globalAlpha = 1
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.anisotropy = 4
  return t
}

let maple: THREE.MeshStandardMaterial | null = null
let walnut: THREE.MeshStandardMaterial | null = null
export function mapleMat() {
  maple ??= new THREE.MeshStandardMaterial({ map: woodTexture('#e7c48c', '#b07c3c', 11), roughness: 0.62, metalness: 0 })
  return maple
}
function walnutMat() {
  walnut ??= new THREE.MeshStandardMaterial({ map: woodTexture('#7a5234', '#3a2414', 29), roughness: 0.58, metalness: 0 })
  return walnut
}

/** Scale an extruded shape's UVs (shape units) so the grain texture repeats about once per `size` units. */
function grainUV(g: THREE.BufferGeometry, size: number): THREE.BufferGeometry {
  const uv = g.getAttribute('uv')
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / size, uv.getY(i) / size)
  return g
}

export function roundRect(w: number, h: number, r: number, cx = 0, cy = 0): THREE.Shape {
  const s = new THREE.Shape()
  const x = cx - w / 2
  const y = cy - h / 2
  s.moveTo(x + r, y)
  s.lineTo(x + w - r, y)
  s.quadraticCurveTo(x + w, y, x + w, y + r)
  s.lineTo(x + w, y + h - r)
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  s.lineTo(x + r, y + h)
  s.quadraticCurveTo(x, y + h, x, y + h - r)
  s.lineTo(x, y + r)
  s.quadraticCurveTo(x, y, x + r, y)
  return s
}

function roundRectPath(w: number, h: number, r: number, cx = 0, cy = 0): THREE.Path {
  const p = new THREE.Path()
  p.setFromPoints(roundRect(w, h, r, cx, cy).getPoints(6).reverse())
  return p
}

/** Extruded upward: the shape in x/z (shape y → -z), from y = 0 to y = depth. */
export function slab(shape: THREE.Shape, depth: number, bevel = 0.02): THREE.ExtrudeGeometry {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 18 })
  g.rotateX(-Math.PI / 2)
  return g
}

/** A catalogue item (mm, z up) turned y-up. */
export function catalogueItem(id: string): THREE.Object3D {
  const def = getItem(id)
  return def ? yUp(def.build({})) : new THREE.Group()
}

/** A z-up object turned y-up and centred on its bounding box. */
function yUp(inner: THREE.Object3D): THREE.Object3D {
  inner.rotation.x = -Math.PI / 2
  const outer = new THREE.Group()
  outer.add(inner)
  // Centre it on its bounding box.
  const box = new THREE.Box3().setFromObject(outer)
  inner.position.sub(box.getCenter(new THREE.Vector3()))
  return outer
}

// ---------- Studio: a board with the Forma mark pocketed in, its toolpath hovering above ----------

function hexPoints(r: number): THREE.Vector2[] {
  return [0, 1, 2, 3, 4, 5].map((i) => {
    const a = Math.PI / 2 + (i * Math.PI) / 3
    return new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r)
  })
}

function studio(): HeroModel {
  const R = 0.9
  const H = 0.26
  const board = roundRect(3.2, 2.4, 0.14)
  board.holes.push(new THREE.Path(hexPoints(R).reverse()))
  const top = new THREE.Mesh(grainUV(slab(board, H * 0.55, 0.025), 2.6), mapleMat())
  top.position.y = H * 0.45
  const under = new THREE.Mesh(grainUV(slab(roundRect(3.2, 2.4, 0.14), H * 0.45, 0.025), 2.6), mapleMat())
  // The pocket floor reads darker: the cut face of the board.
  const floor = new THREE.Mesh(slab(new THREE.Shape(hexPoints(R)), 0.01, 0), new THREE.MeshStandardMaterial({ color: 0xb88a4e, roughness: 0.85 }))
  floor.position.y = H * 0.45 + 0.012
  // The mark's triangle stays standing as an island, full height.
  const tri = [new THREE.Vector2(0, 0.38), new THREE.Vector2(-0.36, -0.25), new THREE.Vector2(0.36, -0.25)]
  const island = new THREE.Mesh(grainUV(slab(new THREE.Shape(tri), H * 0.55, 0.015), 2.6), mapleMat())
  island.position.y = H * 0.45
  const g = new THREE.Group()
  g.add(under, top, floor, island)

  // The toolpath, dashed and marching, floating over the cut.
  const lift = new THREE.Group()
  const ring = hexPoints(R - 0.07).map((p) => new THREE.Vector3(p.x, 0, -p.y))
  ring.push(ring[0].clone())
  const triPath = tri.map((p) => new THREE.Vector3(p.x * 1.22, 0, -p.y * 1.22 + 0.01))
  triPath.push(triPath[0].clone())
  const outer = roundRect(3.38, 2.58, 0.22).getPoints(8).map((p) => new THREE.Vector3(p.x, 0, -p.y))
  const lines = [fatLine(ring, SHAPER_BLUE, 3, true), fatLine(triPath, SHAPER_BLUE, 3, true), fatLine(outer, 0x9db8ff, 1.6, true)]
  lift.add(...lines)
  g.add(lift)
  g.position.y = -0.3
  return {
    object: g,
    pose: { x: 0.75, y: -0.35 },
    animate: (t) => {
      lift.position.y = H + 0.35 + Math.sin(t * 1.4) * 0.12
      for (const l of lines) (l.material as LineMaterial).dashOffset = -t * 0.5
    },
  }
}

// ---------- Trace: the frame on a sketch, the traced vector lifting off it ----------

function leafPaths(scale: number, jitter = 0, seed = 3): [number, number][][] {
  let s = seed
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647 - 0.5) * jitter
  const outline: [number, number][] = []
  for (let i = 0; i <= 80; i++) {
    const t = (i / 80) * Math.PI * 2
    const sn = Math.sin(t)
    const x = Math.cos(t) * 1.0
    const y = Math.sign(sn) * Math.pow(Math.abs(sn), 1.25) * 0.46 * (1 - 0.25 * Math.cos(t))
    outline.push([x * scale + rnd(), y * scale + rnd()])
  }
  const rib: [number, number][] = [
    [-1.25 * scale, -0.12 * scale],
    [-1.0 * scale, 0],
    [0.92 * scale, 0],
  ]
  const veins: [number, number][][] = [-0.5, -0.05, 0.4].flatMap((x) => [
    [
      [x * scale, 0],
      [(x + 0.3) * scale, 0.3 * scale],
    ],
    [
      [x * scale, 0],
      [(x + 0.3) * scale, -0.3 * scale],
    ],
  ]) as [number, number][][]
  return [outline, rib, ...veins]
}

function sketchTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 1024
  c.height = 750
  const g = c.getContext('2d')!
  g.fillStyle = '#f7f6f1'
  g.fillRect(0, 0, c.width, c.height)
  g.strokeStyle = '#3b3d42'
  g.lineCap = 'round'
  g.lineJoin = 'round'
  // Two loose pencil passes, so it looks hand drawn.
  for (const [pass, seed] of [
    [0, 5],
    [1, 17],
  ]) {
    g.lineWidth = pass ? 3 : 5
    g.globalAlpha = pass ? 0.45 : 0.8
    for (const path of leafPaths(300, 10, seed)) {
      g.beginPath()
      path.forEach(([x, y], i) => (i ? g.lineTo(512 + x, 375 - y) : g.moveTo(512 + x, 375 - y)))
      g.stroke()
    }
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

function trace(): HeroModel {
  const frame = catalogueItem('trace-frame')
  const box = new THREE.Box3().setFromObject(frame)
  const size = box.getSize(new THREE.Vector3())
  const g = new THREE.Group()
  g.add(frame)
  // The sketch under the frame's window.
  const paper = new THREE.Mesh(new THREE.PlaneGeometry(size.x * 0.86, size.z * 0.82), new THREE.MeshStandardMaterial({ map: sketchTexture(), roughness: 0.9 }))
  paper.rotation.x = -Math.PI / 2
  paper.position.y = box.min.y + 0.4
  g.add(paper)
  // The trace: the same leaf as clean blue vectors, rising out of the paper.
  const k = (size.x * 0.86) / 1024
  const lift = new THREE.Group()
  const lines = leafPaths(300).map((p) =>
    fatLine(
      p.map(([x, y]) => new THREE.Vector3(x * k, 0, -y * k)),
      SHAPER_BLUE,
      2.2,
    ),
  )
  lift.add(...lines)
  g.add(lift)
  return {
    object: g,
    pose: { x: 0.8, y: 0.25 },
    animate: (t) => {
      const u = 0.5 + 0.5 * Math.sin(t * 1.1)
      lift.position.y = box.max.y + 6 + u * size.x * 0.16
      for (const l of lines) (l.material as LineMaterial).opacity = 0.55 + 0.45 * u
    },
  }
}

// ---------- Joinery: a through dovetail that slides together and apart ----------

function joinery(): HeroModel {
  const W = 2.4
  const T = 0.34
  const Hb = 1.7
  const tails = [-0.78, 0, 0.78]
  const nb = 0.2
  const nt = 0.31
  // Tail board, standing in x/y, T thick in z.
  const tb = new THREE.Shape()
  tb.moveTo(-W / 2, 0)
  tb.lineTo(W / 2, 0)
  tb.lineTo(W / 2, Hb)
  for (const c of [...tails].reverse()) {
    tb.lineTo(c + nb, Hb)
    tb.lineTo(c + nt, Hb + T)
    tb.lineTo(c - nt, Hb + T)
    tb.lineTo(c - nb, Hb)
  }
  tb.lineTo(-W / 2, Hb)
  tb.closePath()
  const tailGeo = grainUV(new THREE.ExtrudeGeometry(tb, { depth: T, bevelEnabled: false }), 2.2)
  const tail = new THREE.Mesh(tailGeo, walnutMat())

  // Pin board: the pins (the gaps between the tails) plus its body running back in z.
  const pins = new THREE.Group()
  const xs = [-W / 2, ...tails.flatMap((c) => [c - nb, c + nb]), W / 2]
  const xt = [-W / 2, ...tails.flatMap((c) => [c - nt, c + nt]), W / 2]
  for (let i = 0; i < xs.length; i += 2) {
    const s = new THREE.Shape()
    s.moveTo(xs[i], Hb)
    s.lineTo(xs[i + 1], Hb)
    s.lineTo(xt[i + 1], Hb + T)
    s.lineTo(xt[i], Hb + T)
    s.closePath()
    pins.add(new THREE.Mesh(grainUV(new THREE.ExtrudeGeometry(s, { depth: T, bevelEnabled: false }), 2.2), mapleMat()))
  }
  const bodyLen = 1.8
  // The body's shape spans y ∈ [-bodyLen, 0], extruded T in z. Turned -90° about x that is
  // y ∈ [0, T], z ∈ [0, bodyLen]: placed at (0, Hb, T) it runs back from the joint.
  const rect = new THREE.Shape([new THREE.Vector2(-W / 2, -bodyLen), new THREE.Vector2(W / 2, -bodyLen), new THREE.Vector2(W / 2, 0), new THREE.Vector2(-W / 2, 0)])
  const body = new THREE.Mesh(grainUV(new THREE.ExtrudeGeometry(rect, { depth: T, bevelEnabled: false }), 2.2), mapleMat())
  body.rotation.x = -Math.PI / 2
  body.position.set(0, Hb, T)
  pins.add(body)

  const g = new THREE.Group()
  g.add(tail, pins)
  g.position.set(0, -(Hb + T) / 2, -0.6)
  const wrap = new THREE.Group()
  wrap.add(g)
  return {
    object: wrap,
    pose: { x: 0.38, y: Math.PI + 0.55 },
    animate: (t) => {
      // Rest assembled, slide out, pause, slide home.
      const p = (t * 0.32) % 1
      const e = p < 0.35 ? 0 : p < 0.55 ? (p - 0.35) / 0.2 : p < 0.8 ? 1 : 1 - (p - 0.8) / 0.2
      const s = e * e * (3 - 2 * e)
      pins.position.z = s * 1.0
    },
  }
}

// ---------- 3D carve: a relief block cut in stepped layers, the active layer sweeping through ----------

function carve(): HeroModel {
  const S = 3
  const N = 110
  const D = 0.62
  const LAYERS = 7
  const geo = new THREE.PlaneGeometry(S, S, N, N)
  geo.rotateX(-Math.PI / 2)
  const pos = geo.getAttribute('position')
  const colors: number[] = []
  const deep = new THREE.Color(0x8a5a2e)
  const top = new THREE.Color(0xe7c48c)
  const c = new THREE.Color()
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const z = pos.getZ(i)
    const r = Math.hypot(x, z)
    const a = Math.atan2(z, x)
    let h = 0
    if (Math.max(Math.abs(x), Math.abs(z)) < S / 2 - 0.16) {
      // A flower of ripples, fading out towards the rim of the block.
      const w = 0.5 + 0.5 * Math.cos(r * 6.5 - 1.4 * Math.cos(5 * a))
      const fall = Math.min(1, Math.max(0, (1.35 - r) / 0.35))
      h = (1 - w * 0.85) * fall + (r < 0.28 ? 0.6 * (1 - r / 0.28) : 0)
      h = Math.min(1, h)
    }
    const step = Math.round(h * LAYERS) / LAYERS
    const y = -step * D
    pos.setY(i, y)
    c.copy(top).lerp(deep, step * 0.85)
    colors.push(c.r, c.g, c.b)
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geo.computeVertexNormals()
  const surface = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, flatShading: true }))
  const sideM = mapleMat()
  const none = new THREE.MeshBasicMaterial({ visible: false })
  const block = new THREE.Mesh(new THREE.BoxGeometry(S, 1, S), [sideM, sideM, none, sideM, sideM, sideM])
  block.position.y = -0.5
  // The slice: the layer being planned, a blue plane rising and falling through the block.
  const slice = new THREE.Mesh(
    new THREE.PlaneGeometry(S + 0.5, S + 0.5),
    new THREE.MeshBasicMaterial({ color: SHAPER_BLUE, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false }),
  )
  slice.rotation.x = -Math.PI / 2
  const edge = fatLine(
    roundRect(S + 0.5, S + 0.5, 0.06)
      .getPoints(4)
      .map((p) => new THREE.Vector3(p.x, 0, p.y)),
    SHAPER_BLUE,
    2,
  )
  const sliceG = new THREE.Group()
  sliceG.add(slice, edge)
  const g = new THREE.Group()
  g.add(surface, block, sliceG)
  g.position.y = 0.4
  return {
    object: g,
    pose: { x: 0.62, y: 0.6 },
    animate: (t) => {
      const u = 0.5 - 0.5 * Math.cos(t * 0.8)
      sliceG.position.y = 0.06 - u * (D + 0.06)
    },
  }
}

// ---------- Systainer insert: an open case, its two-layer foam cut round the tools ----------

export function systainer(unpack = false): HeroModel {
  const g = new THREE.Group()
  const { body, hinge } = systainerCase()
  g.add(body)
  const insert = new THREE.Group()
  insert.position.y = 0.2
  g.add(insert)

  // Match the cavity's stepped corners and the recess behind the front latch.
  const foam = new THREE.Shape(INSERT_OUTLINE.map(({ x, y }) => new THREE.Vector2(x / 110, y / 110)))
  const pockets: THREE.Path[] = []
  // Caliper, tape and three shallow bit slots.
  pockets.push(roundRectPath(2.45, 0.42, 0.18, -0.28, 0.72))
  const tapeHole = new THREE.Path()
  tapeHole.absarc(-0.9, -0.35, 0.42, 0, Math.PI * 2, true)
  pockets.push(tapeHole)
  for (const x of [0.25, 0.65, 1.05]) pockets.push(roundRectPath(0.2, 1.0, 0.1, x, -0.35))
  foam.holes.push(...pockets)
  const topFoam = new THREE.Mesh(slab(foam, 0.35, 0), new THREE.MeshStandardMaterial({ color: 0x41444b, roughness: 1 }))
  topFoam.position.y = 0.6
  // Only the pocket floors show blue. A full-width slab can pierce the recessed wall.
  const floors = new THREE.ShapeGeometry(pockets.map(p => new THREE.Shape(p.getPoints(18))))
  // Match the pocket depths to the tools so the bits sit near the foam surface.
  const floorPositions = floors.getAttribute('position')
  for (const group of floors.groups) {
    const depth = [0.19, 0.21, 0.07, 0.07, 0.07][group.materialIndex!]
    for (let i = group.start; i < group.start + group.count; i++) {
      floorPositions.setZ(floors.index!.getX(i), 0.35 - depth)
    }
  }
  floors.rotateX(-Math.PI / 2)
  const blue = new THREE.Mesh(floors, new THREE.MeshStandardMaterial({ color: SHAPER_BLUE, roughness: 0.95 }))
  blue.position.y = topFoam.position.y
  insert.add(blue, topFoam)

  // The tools in their pockets.
  const tape = yUp(tapeRoll())
  const mm = 0.84 / 79
  tape.scale.setScalar(mm)
  tape.position.set(-0.9, 0.84, 0.35)
  const tools = [tape]
  insert.add(tape)
  for (const [i, id] of ['bit-SE1-2500-1000C', 'bit-SE1-2500-V90E', 'bit-SE1-2500-BNUS'].entries()) {
    const bit = catalogueItem(id)
    bit.scale.setScalar(mm * 1.1)
    bit.rotation.x = Math.PI / 2
    bit.position.set(0.25 + i * 0.4, 0.92, 0.35)
    tools.push(bit)
    insert.add(bit)
  }
  const cal = catalogueItem('connected-caliper')
  cal.scale.setScalar(2.2 / 286)
  cal.rotation.set(0, 0, 0)
  cal.position.set(-0.28, 0.86, -0.72)
  insert.add(cal)
  tools.push(cal)
  const seated = tools.map(tool => tool.position.y)

  return {
    object: g,
    pose: { x: 0.62, y: -0.45 },
    animate: (t) => {
      // Stagger the tools as they lift clear of the foam and settle back in.
      if (unpack) tools.forEach((tool, i) => {
        const lift = THREE.MathUtils.smoothstep(Math.sin(t * 1.35 - i * 0.38), -0.5, 0.85)
        tool.position.y = seated[i] + lift * 0.85
      })
      hinge.rotation.x = -(Math.PI / 2 + Math.sin(t * 0.7) * 0.085)
    },
  }
}

// ---------- Bit gallery: five Shaper bits standing in a walnut block, each slowly turning ----------

function bitGallery(): HeroModel {
  const ids = ['SF1-8-16D', 'SF1-8-DC15', 'SF1-8-8DP', 'SF1-8-V60E', 'SE1-2500-BNUS']
  const pitch = 22
  const sink = 14
  const blockW = pitch * ids.length + 6
  const block = new THREE.Mesh(grainUV(slab(roundRect(blockW, 26, 3), 18, 1), 60), walnutMat())
  block.position.y = -18
  const g = new THREE.Group()
  g.add(block)
  const spinners: THREE.Object3D[] = []
  ids.forEach((id, i) => {
    const def = getItem(`bit-${id}`)
    if (!def) return
    const bit = def.build({})
    // Cutter up, shank into the block.
    bit.rotation.x = -Math.PI / 2
    const spin = new THREE.Group()
    spin.add(bit)
    spin.position.set((i - (ids.length - 1) / 2) * pitch, -sink, 0)
    g.add(spin)
    spinners.push(spin)
  })
  return {
    object: g,
    pose: { x: 0.32, y: -0.45 },
    animate: (t) => spinners.forEach((s, i) => (s.rotation.y = t * (0.9 + i * 0.15))),
  }
}

// ---------- Connected caliper: the reading pulsing out to the studio ----------

function caliper(): HeroModel {
  const cal = catalogueItem('connected-caliper')
  const box = new THREE.Box3().setFromObject(cal)
  const size = box.getSize(new THREE.Vector3())
  const g = new THREE.Group()
  g.add(cal)
  const rings: THREE.Mesh[] = []
  for (let i = 0; i < 3; i++) {
    const m = new THREE.Mesh(
      new THREE.RingGeometry(0.92, 1, 64),
      new THREE.MeshBasicMaterial({ color: SHAPER_BLUE, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }),
    )
    m.rotation.x = -Math.PI / 2
    m.position.set(size.x * 0.08, box.max.y + 2, 0)
    rings.push(m)
    g.add(m)
  }
  return {
    object: g,
    pose: { x: 1.05, y: 0.2, z: -0.25 },
    animate: (t) => {
      rings.forEach((m, i) => {
        const p = (t * 0.5 + i / 3) % 1
        m.scale.setScalar(10 + p * size.x * 0.32)
        ;(m.material as THREE.MeshBasicMaterial).opacity = 0.7 * (1 - p) * (1 - p)
      })
    },
  }
}

// ---------- Tape generator: a roll, and a printed strip of dominoes peeling off it ----------

export const TAPE_W = 19.05
export const TAPE_R = 39.3

/** `n` printed dominoes spread evenly along `len` mm of tape (19 mm wide), as a texture. */
export function dominoTexture(n: number, len: number, first = 0): THREE.CanvasTexture {
  const pxmm = 12
  const pitch = len / n
  const w = Math.round(len * pxmm)
  const h = Math.round(19 * pxmm)
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const g = c.getContext('2d')!
  g.fillStyle = '#fbfbf8'
  g.fillRect(0, 0, w, h)
  const { codes } = pickCodes('forma', first, n)
  codes.forEach((code, i) => {
    const x0 = (i * pitch + (pitch - DOMINO_W) / 2) * pxmm
    const y0 = ((19 - DOMINO_H) / 2) * pxmm
    g.fillStyle = '#121214'
    g.beginPath()
    g.roundRect(x0, y0, DOMINO_W * pxmm, DOMINO_H * pxmm, DOMINO_CORNER * pxmm)
    g.fill()
    g.fillStyle = '#fbfbf8'
    for (const d of dotCentres(code)) {
      g.beginPath()
      g.arc(x0 + d.x * pxmm, y0 + d.y * pxmm, (DOT_D / 2) * pxmm, 0, Math.PI * 2)
      g.fill()
    }
  })
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}

let rollMats: { rim: THREE.MeshStandardMaterial; paper: THREE.MeshStandardMaterial; core: THREE.MeshStandardMaterial } | null = null

/**
 * A ShaperTape roll as the catalogue draws it (mm, axis along z from 0 to the tape's width), but
 * light: the catalogue bends every printed domino onto the rim as finely cut geometry (some 84k
 * triangles); here the dominoes are a texture on the rim, which reads the same at hero size.
 */
export function tapeRoll(): THREE.Group {
  const rimR = TAPE_R + 0.12
  rollMats ??= {
    rim: new THREE.MeshStandardMaterial({ map: dominoTexture(5, 2 * Math.PI * rimR, 3), roughness: 0.5 }),
    paper: new THREE.MeshStandardMaterial({ color: 0xf5f4ef, roughness: 0.5 }),
    core: new THREE.MeshStandardMaterial({ color: 0xe3e2dc, roughness: 0.6, side: THREE.DoubleSide }),
  }
  const { rim, paper, core } = rollMats
  // The loose end (`tape`) carries this same print on round the wrap. The shift puts the gaps
  // between dominoes where it leaves the roll and where it is cut off.
  rim.map!.wrapS = THREE.RepeatWrapping
  rim.map!.offset.x = 0.1
  const tube = (r: number, seg: number) => {
    const g = new THREE.CylinderGeometry(r, r, TAPE_W, seg, 1, true)
    g.rotateX(Math.PI / 2)
    g.translate(0, 0, TAPE_W / 2)
    return g
  }
  const face = (r0: number, r1: number, z: number, seg: number) => {
    const g = new THREE.RingGeometry(r0, r1, seg, 1)
    if (z === 0) g.rotateY(Math.PI)
    g.translate(0, 0, z)
    return g
  }
  return new THREE.Group().add(
    new THREE.Mesh(tube(rimR, 128), rim),
    new THREE.Mesh(face(15.5, rimR, 0, 96), paper),
    new THREE.Mesh(face(15.5, rimR, TAPE_W, 96), paper),
    new THREE.Mesh(tube(12.7, 48), core),
    new THREE.Mesh(face(12.7, 15.5, 0, 48), core),
    new THREE.Mesh(face(12.7, 15.5, TAPE_W, 48), core),
  )
}

function tape(): HeroModel {
  const roll = tapeRoll()
  // Axis along z, centred across the width.
  roll.position.z = -TAPE_W / 2
  // Three of the rim's five dominoes' worth of tape, peeling off the top of the roll.
  const rimR = TAPE_R + 0.12
  const round = 2 * Math.PI * rimR
  const len = 0.6 * round
  const seg = 96
  // The side profile, walked at even steps so the print isn't stretched: it leaves along the
  // tangent, dips well down, then curls back up at the end. `a` is the slope angle (radians).
  const path = [new THREE.Vector2(0, rimR + 0.15)]
  for (let i = 0; i < seg; i++) {
    const u = (i + 0.5) / seg
    const a = -2.6 * u + 0.8 * u * u + 2.55 * u * u * u
    path.push(path[i].clone().add(new THREE.Vector2(Math.cos(a), Math.sin(a)).multiplyScalar(len / seg)))
  }
  const geo = new THREE.PlaneGeometry(len, TAPE_W, seg, 1)
  const p = geo.getAttribute('position')
  const uv = geo.getAttribute('uv')
  for (let i = 0; i < p.count; i++) {
    const col = i % (seg + 1)
    p.setXYZ(i, path[col].x, path[col].y, -p.getY(i))
    // The rim's texture coordinates, continued: the top of the roll is at u = 0.5.
    uv.setXY(i, 0.5 - (col / seg) * (len / round), 1 - uv.getY(i))
  }
  geo.computeVertexNormals()
  // The plane's front faces up: the dominoes go there; the underside is plain tape backing.
  const strip = new THREE.Group()
  strip.add(
    new THREE.Mesh(geo, rollMats!.rim),
    new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xe9e8e2, roughness: 0.7, side: THREE.BackSide })),
  )
  const g = new THREE.Group()
  g.add(roll, strip)
  return {
    object: g,
    pose: { x: 0.5, y: -0.75 },
  }
}

export type FeatureId = 'studio' | 'trace' | 'joinery' | 'carve' | 'systainer' | 'bits' | 'caliper' | 'tape'

export const BUILDERS: Record<FeatureId, () => HeroModel> = {
  studio,
  trace,
  joinery,
  carve,
  systainer,
  bits: bitGallery,
  caliper,
  tape,
}
