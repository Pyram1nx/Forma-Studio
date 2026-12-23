// three.js view of the Systainer and its insert. The foam is built from the evaluated pockets
// (stacked slabs, each with the pockets that reach through it cut out), the items sit in them, and
// the user moves items by dragging them and turns them with the ring round the selected one.
// "2D" is the same scene from straight above with an orthographic camera.
import { useEffect, useImperativeHandle, useRef, type Ref } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import type { Contour } from '../../model/types'
import { boolean, splitRegions, unionNonZero } from '../../geometry/offset'
import { COLORS, hexNum, paintBackdrop } from '../../ui/colors'
import { useDarkFade } from '../../state/theme'
import { NAV_SPEED, usePrefs } from '../../state/prefs'
import { getItem, itemParams, resizeAxes, spinRolls, uidSeed, type ResizeAxes } from './catalog'
import { objectId, posed, type Evaluation, type Layout } from './layout'
import { lidFoamMaterial, lidFoamMesh } from './lidFoam'
import { capFace, extrudeSlab, foamBands } from './foamSlab'
import { KNOB_AXIS, KNOB_TURN_DEG, LID_HINGE, LID_OPEN_DEG, loadSystainerParts, rimZ, SYS_OUTER, sysSpec, systainerGeometry, type SysSize } from './systainerModel'
import { selectionOutline } from './selectionOutline'
import { artFor, formaGlyphs, LID_FIELDS, LOOK_DEFAULTS, paintField, type LidArtLayer, type LidPlace, type SysLook } from './look'
import { EMBOSS_MM, flattenRelief, formaItem, LETTERING_PAINT, svgArt, svgItems, type ReliefItem } from './lidRelief'
import { isMouseWheelDelta, isNotchedWheel } from '../../editor/canvas/canvasMath'

export type ViewMode = '3d' | '2d'
/** The 3D view's camera shortcuts: 'reset' frames it as it opens; the rest look from that side. */
export type ViewAngle = 'reset' | 'front' | 'side' | 'top'

export interface ViewerHandle {
  /** Foam-surface point under a client position, or null off the view. */
  pick: (clientX: number, clientY: number) => { x: number; y: number } | null
  /** Show (or clear) the item being dragged in from the catalogue. */
  ghost: (g: { item: string; x: number; y: number } | null) => void
  /** Glide the 3D camera to a framing (the 2D view just recentres on 'reset'). */
  look: (angle: ViewAngle) => void
}

export interface SystainerViewerProps {
  layout: Layout
  ev: Evaluation
  /** The selected items, the latest picked last. Only these can be dragged. */
  selected: readonly string[]
  view: ViewMode
  /** Lid open (the default) or shut over the insert. */
  lidOpen: boolean
  /** X-ray: ghost the shell and foam walls so the pockets read from the side. */
  xray: boolean
  /** The placed gear shown; hide it to see only the foam and its cutouts. */
  showItems: boolean
  /** The selection ring shows only while the toolbar's Rotate button is toggled on. */
  ringOn: boolean
  /** Plan and Review: items can be picked (to read or set their depth) but not moved. */
  locked?: boolean
  /** A new selection: a click picks one item (or none), Shift-click adds or takes one away. */
  onSelect: (uids: string[]) => void
  /** `uid` (a selected item; the rest of the selection follows it) dragged to x, y. done = the drag ended (one undo step per drag). */
  onMove: (uid: string, x: number, y: number, done: boolean) => void
  onRotate: (uid: string, rot: number, done: boolean) => void
  /** A resize handle resized the item: its new params and centre, which moves so the opposite
   * corner or side stays put (done = the drag ended). */
  onResize: (uid: string, params: Record<string, number>, done: boolean, x: number, y: number) => void
  /** Part colours and lid art (Customize); absent = the default case. */
  look?: SysLook
  ref?: Ref<ViewerHandle>
}

/** Foam faces (top and pocket floors) and pocket walls, darker so the cutouts read. */
const FOAM = 0x6b717c
const FOAM_WALL = 0x2c2f35
/** The case's dark-appearance colours, for the first frame; LOOK_DEFAULTS (look.ts) has both
 * appearances': in light a pale-grey shell, latches and lettering a step darker so they still
 * read. The foam keeps its colours in both appearances. */
const SYS_PLASTIC = 0x4b4f57
const LATCH = 0x2b2d32
const LETTERING = 0xa9aeb8

interface ItemNode {
  key: string
  obj: THREE.Object3D
  /** Depth layer (see `setDepthLayer`); 0 is the item's own materials. */
  layer?: number
}

/**
 * Overlapping items often share a flat face (two flush items' tops at the foam top, the floors they
 * sit on), and coplanar faces z-fight. Each overlapping item gets its own depth layer: its materials
 * swapped for copies pulled `layer` steps towards the camera with polygon offset, so one face always
 * wins. Copies are shared per (material, layer); a material's own offset (decals) is kept on top.
 */
const layered = new WeakMap<THREE.Material, THREE.Material[]>()
function layerMaterial(m: THREE.Material, layer: number): THREE.Material {
  if (layer === 0) return m
  let list = layered.get(m)
  if (!list) layered.set(m, (list = []))
  let c = list[layer]
  if (!c) {
    c = m.clone()
    c.polygonOffset = true
    c.polygonOffsetFactor = (m.polygonOffset ? m.polygonOffsetFactor : 0) - layer
    c.polygonOffsetUnits = (m.polygonOffset ? m.polygonOffsetUnits : 0) - 2 * layer
    list[layer] = c
  }
  return c
}

function setDepthLayer(node: ItemNode, layer: number) {
  if ((node.layer ?? 0) === layer) return
  node.layer = layer
  node.obj.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh) return
    const base = (m.userData.baseMaterial ??= m.material) as THREE.Material | THREE.Material[]
    m.material = Array.isArray(base) ? base.map((b) => layerMaterial(b, layer)) : layerMaterial(base, layer)
  })
}

interface Scene3 {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  /** Kept so the backdrop can follow the light/dark appearance (paintBackdrop). */
  background: THREE.Color
  grid: THREE.GridHelper
  persp: THREE.PerspectiveCamera
  ortho: THREE.OrthographicCamera
  orbit: OrbitControls
  pan: OrbitControls
  sys: THREE.Group
  /** Hinged at the back: the pivot sits on the hinge axis, the lid's parts hang off it. */
  lidPivot: THREE.Group
  lid: THREE.Group
  /** The T-Loc turn: the whole lock block (`latchTurn`, one merged mesh from systainerGeometry)
   * spins in this group, pivoted on the turn axis inside the lid. */
  turn: THREE.Group
  /** The lid art's relief (lidRelief.ts): one mesh per field and paint. */
  letters: THREE.Group
  /** Flat decals for uploaded SVGs with nothing to emboss (only text or images), one per field. */
  decals: THREE.Group
  /** The relief tops' materials, one per SVG colour (FORMA's top is `mats.letters`). */
  reliefMats: Map<string, THREE.MeshStandardMaterial>
  lidAngle: { now: number; target: number }
  knobAngle: { now: number; target: number }
  /** Whether the lid should be open; the animation sequences spin-then-swing towards it. */
  lidOpen: boolean
  foam: THREE.Group
  items: THREE.Group
  lines: THREE.Group
  ring: THREE.Group
  /** Resize chevrons at the selection's footprint corners (in the ring group, so in its turned frame). */
  handles: THREE.Group
  ghost: THREE.Group
  mats: { foam: THREE.MeshStandardMaterial; foamWall: THREE.MeshStandardMaterial; sys: THREE.MeshStandardMaterial; lidSys: THREE.MeshStandardMaterial; latch: THREE.MeshStandardMaterial; handle: THREE.MeshStandardMaterial; pins: THREE.MeshStandardMaterial; letters: THREE.MeshStandardMaterial; lidFoam: THREE.MeshStandardMaterial }
  /** X-ray stand-ins: base shell, lid assembly, foam, and the foam's edge lines. */
  ghosts: { shell: Ghost; lid: Ghost; foam: Ghost; edges: THREE.LineBasicMaterial }
  /** The foam slabs in the scene, by key (buildFoam); their geometry is owned here. */
  slabs: Map<string, Slab>
  /** The foam's X-ray edge lines; stale once the slabs change, rebuilt when X-ray shows. */
  foamLines: { line: THREE.LineSegments; stale: boolean }
  /** The foam's X-ray ghost (foamGhostGeometry); stale once the slabs change, rebuilt when X-ray shows. */
  foamGhost: FoamGhost
  nodes: Map<string, ItemNode>
}

/**
 * Aim the 3D camera at the base box (not base + open lid): its centre in plan (the outer shell is
 * centred on the origin), at the foam top, but no higher than 40 mm over the base's mid-height so
 * tall sizes don't sink off the bottom. From the front-left, 48° above the horizon, backed off
 * until the base's front-bottom edge (y −150, z 0) and the open lid's top edge with its latch
 * (≈ y 210, z rim + 265) fit the height, and the base's width fits a narrow (phone) view.
 */
function frameCamera(persp: THREE.PerspectiveCamera, orbit: OrbitControls, size: SysSize, foamTop: number) {
  const f = framePose(persp, size, foamTop)
  orbit.target.copy(f.target)
  persp.position.copy(f.position)
  persp.updateProjectionMatrix()
  orbit.update()
}

/** Camera elevation and azimuth (degrees; azimuth 0 is straight in from the front) per angle. */
const VIEW_ANGLES: Record<ViewAngle, [number, number]> = { reset: [48, -7], front: [10, 0], side: [10, 90], top: [89.5, 0] }

/**
 * Where frameCamera puts the camera, or (elevation, azimuth given) the same fit from another side:
 * the target and the camera position, without moving either.
 */
function framePose(persp: THREE.PerspectiveCamera, size: SysSize, foamTop: number, elDeg = 48, azDeg = -7) {
  const rim = rimZ(size)
  const tz = Math.min(foamTop, rim / 2 + 40)
  const target = new THREE.Vector3(0, 0, tz)
  const el = (elDeg * Math.PI) / 180
  const az = (azDeg * Math.PI) / 180
  const below = 150 * Math.sin(el) + tz * Math.cos(el)
  const above = 210 * Math.sin(el) + (rim + 265 - tz) * Math.cos(el)
  const tanV = Math.tan((persp.fov * Math.PI) / 360)
  const byHeight = Math.max(below, above) / tanV
  const byWidth = (SYS_OUTER.w / 2 + 12) / (tanV * Math.max(0.1, persp.aspect))
  // From (nearly) straight above, the rim stands that much nearer the camera than the target,
  // so perspective spreads it wider: back off by its height for it to fit too.
  const rimPad = elDeg > 60 ? Math.max(0, rim - tz) : 0
  // A portrait view is width-bound, and the base's front edge stands nearer the camera than the
  // target, so it spreads wider: back off by that too.
  const nearPad = persp.aspect < 1 ? 150 * Math.cos(el) : 0
  const dist = (Math.max(byHeight, byWidth + nearPad) + rimPad) * 1.05
  const position = new THREE.Vector3(dist * Math.cos(el) * Math.sin(az), -dist * Math.cos(el) * Math.cos(az), tz + dist * Math.sin(el))
  return { target, position }
}

/** A camera glide (ViewerHandle.look): target and orbit (in the controls' Y-up frame) from → to. */
interface CamTween {
  fromTarget: THREE.Vector3
  toTarget: THREE.Vector3
  from: THREE.Spherical
  to: THREE.Spherical
  /** 0 → 1 over the glide. */
  k: number
  /** A reset hands the framing back to resizes once it lands. */
  reset: boolean
}

function disposeChildren(g: THREE.Object3D, geometries = true) {
  for (const c of [...g.children]) {
    if (geometries) c.traverse((o) => (o as THREE.Mesh).geometry?.dispose())
    g.remove(c)
  }
}

/** Contours (outer + holes) as a THREE.Shape. */
function toShape(region: Contour[]): THREE.Shape {
  const s = new THREE.Shape(region[0].pts.map((p) => new THREE.Vector2(p.x, p.y)))
  for (const h of region.slice(1)) s.holes.push(new THREE.Path(h.pts.map((p) => new THREE.Vector2(p.x, p.y))))
  return s
}

/**
 * A field's printed art: the painted canvas on a plane shaped like the field, lifted 0.05 mm off
 * it (and pulled forward in depth) so it never fights the moulding. Decoration only: not pickable.
 */
function decalMesh(place: LidPlace, canvas: HTMLCanvasElement): THREE.Mesh {
  const f = LID_FIELDS[place]
  const geo = new THREE.ShapeGeometry(new THREE.Shape(f.outline.map((p) => new THREE.Vector2(p.x, p.y))))
  // UVs over the field's bounds, where the canvas was painted.
  const pos = geo.getAttribute('position')
  const uv = geo.getAttribute('uv')
  for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) - f.x0) / (f.x1 - f.x0), (pos.getY(i) - f.y0) / (f.y1 - f.y0))
  if (place === 'top') geo.translate(0, 0, f.surface + 0.05)
  else geo.rotateX(Math.PI / 2).translate(0, f.surface - 0.05, 0)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 8
  const mat = new THREE.MeshStandardMaterial({ map, transparent: true, roughness: 0.55, metalness: 0.02, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
  const m = new THREE.Mesh(geo, mat)
  m.raycast = () => {}
  m.receiveShadow = true
  return m
}

function disposeDecals(g: THREE.Group) {
  for (const c of [...g.children]) {
    const m = c as THREE.Mesh
    const mat = m.material as THREE.MeshStandardMaterial
    mat.map?.dispose()
    mat.dispose()
    m.geometry.dispose()
    g.remove(m)
  }
}

/** A decal fades out with the lid in X-ray (it has no ghost); it is transparent throughout. */
function decalFade(m: THREE.MeshStandardMaterial, t: number) {
  m.opacity = 1 - t
  m.visible = t < 1
}

/**
 * One paint of a field's relief (lidRelief.ts): its region extruded EMBOSS_MM off the field.
 * ExtrudeGeometry puts the caps in group 0 and the walls in group 1, so a mesh with materials
 * [art, lid] colours only the top (the bottom cap is buried in the lid). Top: flat on the recess
 * floor, reading from the front; front: stood up and pushed out toward −y.
 */
function reliefGeometry(place: LidPlace, region: Contour[]): THREE.ExtrudeGeometry {
  const geo = new THREE.ExtrudeGeometry(
    splitRegions(region).map((r) => toShape(r)),
    { depth: EMBOSS_MM, bevelEnabled: false, curveSegments: 1 },
  )
  const f = LID_FIELDS[place]
  if (place === 'top') geo.translate(0, 0, f.surface)
  else geo.rotateX(Math.PI / 2).translate(0, f.surface, 0)
  return geo
}

/** The material for a relief top of an SVG colour, one per colour (kept with the relief). */
function reliefMaterial(v: Scene3, color: string): THREE.MeshStandardMaterial {
  let m = v.reliefMats.get(color)
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.05 })
    v.reliefMats.set(color, m)
  }
  return m
}

/** Drop the lid art: relief meshes, their colour materials, and any flat decals. */
function clearRelief(v: Scene3) {
  disposeChildren(v.letters)
  for (const m of v.reliefMats.values()) m.dispose()
  v.reliefMats.clear()
  disposeDecals(v.decals)
}

/** One depth band of the foam (buildFoam). */
interface Slab {
  /** A mesh's geometry per separate piece of the band (extrudeSlab). */
  geos: THREE.BufferGeometry[]
  /** The band in plan: the outline less the pockets that reach through it. */
  region: Contour[]
  /** Heights of the band's top and bottom faces. */
  top: number
  bottom: number
}

/**
 * The foam as stacked slabs: each slab has the pockets that reach through it removed. Slabs are
 * keyed on their depth band and the pockets that reach through them (the evaluation hands back the
 * same contour arrays for an unchanged item), so a slab whose pockets didn't change is taken from
 * `prev` as it was rather than cut and triangulated again — dragging one item re-cuts only the
 * slabs its pocket reaches. Returns the slabs in use; the caller disposes what `prev` had beyond them.
 */
function buildFoam(ev: Evaluation, prev: Map<string, Slab>): Map<string, Slab> {
  const next = new Map<string, Slab>()
  for (const { top: a, bottom: b, through } of foamBands(ev.pockets, ev.thickness)) {
    const key = `${a}|${b}|${ev.foamTop}|${through
      .map((p) => objectId(p.contours))
      .sort((x, y) => x - y)
      .join(',')}`
    const kept = prev.get(key)
    if (kept) {
      next.set(key, kept)
      continue
    }
    // Union first (non-zero): an item's nested steps and touching pockets overlap.
    const holes = unionNonZero(through.flatMap((p) => p.contours))
    const region = holes.length ? boolean('difference', [ev.outline], holes) : [ev.outline]
    const geos: THREE.BufferGeometry[] = []
    for (const r of splitRegions(region)) geos.push(extrudeSlab(r, ev.foamTop - b, ev.foamTop - a))
    next.set(key, { geos, region, top: ev.foamTop - a, bottom: ev.foamTop - b })
  }
  return next
}

/** A slab's crease segments (6 floats each): extrudeSlab works them out from its contours. */
function creases(g: THREE.BufferGeometry): ArrayLike<number> {
  return g.userData.creases as Float32Array
}

/**
 * X-ray edge lines for the foam: the creases of all its slabs, less the seams between them. A
 * wall that runs on through a slab boundary (the outline, a deep pocket's sides) gives the same
 * segment twice — the bottom rim of the slab above and the top rim of the one below — while a
 * true crease (a pocket's floor, a step) shows in one slab only. So segments met twice go.
 * Only built while X-ray shows (see the animation loop): nothing else draws them.
 */
function foamEdges(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const key = (a: number, b: number, c: number) => `${Math.round(a * 50)},${Math.round(b * 50)},${Math.round(c * 50)}`
  const segs = new Map<string, { at: ArrayLike<number>; i: number; n: number }>()
  for (const g of geos) {
    const p = creases(g)
    for (let i = 0; i + 5 < p.length; i += 6) {
      const ka = key(p[i], p[i + 1], p[i + 2])
      const kb = key(p[i + 3], p[i + 4], p[i + 5])
      const k = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`
      const s = segs.get(k)
      if (s) s.n++
      else segs.set(k, { at: p, i, n: 1 })
    }
  }
  const out: number[] = []
  for (const s of segs.values()) if (s.n === 1) for (let j = 0; j < 6; j++) out.push(s.at[s.i + j])
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(out, 3))
}

/** The foam's X-ray ghost mesh, and its pocket floors cached by the pair of slabs they lie between. */
interface FoamGhost {
  mesh: THREE.Mesh
  floors: Map<string, Float32Array>
  stale: boolean
}

/**
 * The surface the X-ray ghost draws for the foam. Not the slabs' own faces: wherever one slab sits
 * on the next (every pocket depth) their caps meet inside the foam, and ghosted they show as a
 * faint sheet across the whole insert at that depth. So the ghost takes every slab's walls, the
 * foam's top and bottom, and at each slab boundary only the floor actually open to the air — the
 * slab below less the slab above. Floors are cut once per pair of slabs (`floors`, pruned here),
 * so a drag re-cuts only the ones it changed.
 */
function foamGhostGeometry(slabs: Map<string, Slab>, floors: Map<string, Float32Array>): THREE.BufferGeometry {
  const bands = [...slabs].sort(([, p], [, q]) => q.top - p.top)
  const pos: ArrayLike<number>[] = []
  const nrm: ArrayLike<number>[] = []
  const used = new Set<string>()
  bands.forEach(([key, s], i) => {
    for (const g of s.geos) {
      const gp = g.getAttribute('position').array
      const gn = g.getAttribute('normal').array
      // extrudeSlab's groups: caps (bottom then top, as many triangles each), then walls.
      const caps = g.groups[0].count * 3
      const ranges: [number, number][] = [[caps, gp.length]]
      if (i === bands.length - 1) ranges.push([0, caps / 2])
      if (i === 0) ranges.push([caps / 2, caps])
      for (const [from, to] of ranges) {
        pos.push(gp.subarray(from, to))
        nrm.push(gn.subarray(from, to))
      }
    }
    if (i === 0) return
    const [above, a] = bands[i - 1]
    const fk = `${above}>${key}`
    used.add(fk)
    let f = floors.get(fk)
    if (!f) {
      const parts = splitRegions(boolean('difference', s.region, a.region)).map((r) => capFace(r, s.top))
      f = new Float32Array(parts.reduce((n, p) => n + p.length, 0))
      let o = 0
      for (const p of parts) {
        f.set(p, o)
        o += p.length
      }
      floors.set(fk, f)
    }
    pos.push(f)
    const up = new Float32Array(f.length)
    for (let k = 2; k < up.length; k += 3) up[k] = 1
    nrm.push(up)
  })
  for (const k of [...floors.keys()]) if (!used.has(k)) floors.delete(k)
  const join = (parts: ArrayLike<number>[]) => {
    const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0))
    let o = 0
    for (const p of parts) {
      out.set(p, o)
      o += p.length
    }
    return out
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(join(pos), 3))
  g.setAttribute('normal', new THREE.BufferAttribute(join(nrm), 3))
  return g
}

function lineLoop(c: Contour, z: number, mat: THREE.LineBasicMaterial): THREE.LineLoop {
  const g = new THREE.BufferGeometry().setFromPoints(c.pts.map((p) => new THREE.Vector3(p.x, p.y, z)))
  return new THREE.LineLoop(g, mat)
}

const LINE = {
  normal: new THREE.LineBasicMaterial({ color: 0xb7c3e6, transparent: true, opacity: 0.55 }),
  selected: new THREE.LineBasicMaterial({ color: hexNum(COLORS.blue050) }),
  problem: new THREE.LineBasicMaterial({ color: 0xff274e }),
  outline: new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35 }),
}

/**
 * X-ray. Fading the solid materials to part opacity doesn't work here: the shell is several
 * plastic skins deep (outer wall, inner wall, ribs) and the lid adds the egg-crate pad, so a
 * few 30 % layers stack back up to near opaque, and the foam just goes milky with its pockets
 * lost. Instead the solids fade right out and a ghost takes over: each surface drawn as a faint
 * tint that brightens towards its silhouette (a fresnel rim), not writing depth, so the many skins
 * stay see-through and the gear inside reads solid. The foam adds crisp edge lines, which is what
 * shows the pockets.
 */
type Ghost = THREE.ShaderMaterial & { uniforms: { uColor: { value: THREE.Color }; uFill: { value: number }; uRim: { value: number }; uStrength: { value: number } } }

function ghostMaterial(fill: number, rim: number): Ghost {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color() }, uFill: { value: fill }, uRim: { value: rim }, uStrength: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uFill;
      uniform float uRim;
      uniform float uStrength;
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        float f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
        gl_FragColor = vec4(uColor, (uFill + uRim * f * f * f) * uStrength);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    visible: false,
  }) as Ghost
}

/** A ghost twin of a mesh, sharing its geometry: shown in place of it while X-ray is on. */
function addGhost(mesh: THREE.Mesh, mat: THREE.Material) {
  const g = new THREE.Mesh(mesh.geometry, mat)
  g.raycast = () => {}
  mesh.add(g)
}

/** Slide a solid material out (t 0→1) as its ghost comes in; back to plain solid at t 0. */
function xrayFade(m: THREE.MeshStandardMaterial, t: number) {
  m.opacity = 1 - t
  m.transparent = t > 0
  m.depthWrite = t === 0
  m.visible = t < 1
}

/** Ghost strength for a fade (t 0→1). */
function ghostFade(m: Ghost, t: number) {
  m.uniforms.uStrength.value = t
  m.visible = t > 0
}

/** Exp-eased step towards a target that snaps to it at the ends: a finished fade leaves the
 * material exactly solid again, not stuck at opacity 0.999 in the transparent pass. */
function fade(now: number, target: number, dt: number): number {
  const next = now + (target - now) * (1 - Math.exp(-dt * 8))
  return Math.abs(next - target) < 0.01 ? target : next
}

/** Blend two 0xRRGGBB colours at fade position t (0 = the light colour a, 1 = the dark b). */
const mixHex = (a: number, b: number, t: number): number => {
  const ch = (sh: number) => Math.round(((a >> sh) & 255) + (((b >> sh) & 255) - ((a >> sh) & 255)) * t)
  return (ch(16) << 16) | (ch(8) << 8) | ch(0)
}

export default function SystainerViewer({ layout, ev, selected, view, lidOpen, xray, showItems, ringOn, locked = false, onSelect, onMove, onRotate, onResize, look, ref }: SystainerViewerProps) {
  const hostRef = useRef<HTMLDivElement>(null)
  const s3 = useRef<Scene3 | null>(null)
  /** Size the camera was last framed for; a new scene (remount) frames again. */
  const framedSize = useRef<SysSize | null>(null)
  /** The user has orbited or zoomed since the last framing: resizes then keep their view. */
  const userOrbited = useRef(false)
  const darkT = useDarkFade()
  /** The Design settings' Navigation section (account-wide prefs). */
  const nav = usePrefs((s) => s.sysNav)
  /** The camera glide under way, if any; any move of the user's own cancels it. */
  const tween = useRef<CamTween | null>(null)
  // Latest props for the event handlers, which are bound once.
  const live = useRef({ layout, ev, selected, view, lidOpen, xray, showItems, locked, nav, onSelect, onMove, onRotate, onResize })
  live.current = { layout, ev, selected, view, lidOpen, xray, showItems, locked, nav, onSelect, onMove, onRotate, onResize }

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const renderer = new THREE.WebGLRenderer({ antialias: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    host.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    const background = new THREE.Color(COLORS.gray50)
    scene.background = background
    const pmrem = new THREE.PMREMGenerator(renderer)
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    scene.environmentIntensity = 0.55
    pmrem.dispose()

    const persp = new THREE.PerspectiveCamera(30, 1, 5, 20000)
    persp.up.set(0, 0, 1)
    const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 5000)
    ortho.up.set(0, 1, 0)

    scene.add(new THREE.HemisphereLight(0xffffff, hexNum(COLORS.ground), 0.7))
    const sun = new THREE.DirectionalLight(0xffffff, 1.5)
    sun.position.set(-160, -260, 700)
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    Object.assign(sun.shadow.camera, { left: -260, right: 260, top: 220, bottom: -220, near: 100, far: 1400 })
    sun.shadow.bias = -0.0004
    sun.shadow.normalBias = 0.6
    scene.add(sun)
    const rim = new THREE.DirectionalLight(0xffffff, 0.35)
    rim.position.set(300, 250, 200)
    scene.add(rim)

    const grid = new THREE.GridHelper(2400, 96, hexNum(COLORS.gray200), hexNum(COLORS.gridMinor))
    grid.rotation.x = Math.PI / 2
    grid.position.z = -0.5
    scene.add(grid)

    // The shell plastic, twice: base and lid ghost separately in X-ray (the lid only when shut),
    // so they can't share one material. The case colours follow the light/dark appearance (the
    // `darkT` effect repaints them before the first frame); the foam's don't.
    const plastic = { color: SYS_PLASTIC, roughness: 0.62, metalness: 0.05 }
    const mats = {
      foam: new THREE.MeshStandardMaterial({ color: FOAM, roughness: 0.97, metalness: 0 }),
      foamWall: new THREE.MeshStandardMaterial({ color: FOAM_WALL, roughness: 1, metalness: 0 }),
      sys: new THREE.MeshStandardMaterial(plastic),
      lidSys: new THREE.MeshStandardMaterial(plastic),
      latch: new THREE.MeshStandardMaterial({ color: LATCH, roughness: 0.5, metalness: 0.05 }),
      // The handle and the hinge pins get their own, so Customize can colour each part.
      handle: new THREE.MeshStandardMaterial({ color: LATCH, roughness: 0.5, metalness: 0.05 }),
      pins: new THREE.MeshStandardMaterial(plastic),
      letters: new THREE.MeshStandardMaterial({ color: LETTERING, roughness: 0.55, metalness: 0.05 }),
      // The egg-crate pad inside the lid (lidFoam.ts), speckled foam.
      lidFoam: lidFoamMaterial(FOAM),
    }
    const ghosts = {
      shell: ghostMaterial(0.012, 0.2),
      lid: ghostMaterial(0.012, 0.2),
      foam: ghostMaterial(0.05, 0.12),
      edges: new THREE.LineBasicMaterial({ transparent: true, depthWrite: false, opacity: 0, visible: false }),
    }
    const groups = { sys: new THREE.Group(), foam: new THREE.Group(), items: new THREE.Group(), lines: new THREE.Group(), ring: new THREE.Group(), ghost: new THREE.Group() }
    for (const g of Object.values(groups)) scene.add(g)
    // The foam's slabs by key (see buildFoam), and its X-ray edge lines: rebuilt from the slabs
    // only while X-ray shows, so a drag with X-ray off never pays for them. Not pickable: the item
    // raycast tests the foam group's children.
    const slabs = new Map<string, Slab>()
    // The placed items' posed clones, by uid (filled by the items effect below).
    const nodes = new Map<string, ItemNode>()
    const foamLines = { line: new THREE.LineSegments(new THREE.BufferGeometry(), ghosts.edges), stale: true }
    foamLines.line.raycast = () => {}
    groups.foam.add(foamLines.line)
    // The foam's ghost, likewise rebuilt only while X-ray shows (foamGhostGeometry).
    const foamGhost: FoamGhost = { mesh: new THREE.Mesh(new THREE.BufferGeometry(), ghosts.foam), floors: new Map(), stale: true }
    foamGhost.mesh.raycast = () => {}
    groups.foam.add(foamGhost.mesh)
    const lidPivot = new THREE.Group()
    const lid = new THREE.Group()
    const letters = new THREE.Group()
    const decals = new THREE.Group()
    const reliefMats = new Map<string, THREE.MeshStandardMaterial>()
    const turn = new THREE.Group()
    lid.add(letters, decals, turn)
    lidPivot.add(lid)
    scene.add(lidPivot)
    const lidAngle = { now: -LID_OPEN_DEG, target: -LID_OPEN_DEG }
    const knobAngle = { now: KNOB_TURN_DEG, target: KNOB_TURN_DEG }
    // X-ray fades, solid 0 → ghost 1: shell and foam walls whenever X-ray is on, the lid assembly
    // only while the lid is shut over the insert.
    let xrayShell = 0
    let xrayLid = 0

    // Rotation ring: a flat band with a grip, laid on the foam round the selected item.
    const ringMat = new THREE.MeshBasicMaterial({ color: hexNum(COLORS.blue050), transparent: true, opacity: 0.85, depthTest: false })
    const band = new THREE.Mesh(new THREE.RingGeometry(1, 1.035, 96), ringMat)
    band.renderOrder = 10
    const grip = new THREE.Mesh(new THREE.CircleGeometry(1, 32), ringMat)
    grip.renderOrder = 11
    const gripDot = new THREE.Mesh(new THREE.CircleGeometry(1, 24), new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false }))
    gripDot.renderOrder = 12
    groups.ring.add(band, grip, gripDot)
    groups.ring.visible = false

    // Resize handles in the ring's (the item's) turned frame, shown apart from the ring itself so
    // they don't wait on the Rotate toggle: a chevron per footprint corner and a bar per side.
    // Drawn in screen pixels (the loop scales them). A chevron is an L whose apex points out of
    // the corner at +x +y; a bar lies along x, its outer edge at y = 0. `corner` is the handle's
    // place, ±1 or 0 per axis (0: a side's middle, which leaves that axis alone).
    const handleMat = new THREE.MeshBasicMaterial({ color: hexNum(COLORS.blue050), transparent: true, opacity: 0.95, depthTest: false })
    const chevron = new THREE.ShapeGeometry(
      new THREE.Shape([[0, 0], [-10, 0], [-10, -3.2], [-3.2, -3.2], [-3.2, -10], [0, -10]].map(([x, y]) => new THREE.Vector2(x, y))),
    )
    const bar = new THREE.ShapeGeometry(new THREE.Shape([[-7, 0], [-7, -3.2], [7, -3.2], [7, 0]].map(([x, y]) => new THREE.Vector2(x, y))))
    const handles = new THREE.Group()
    for (const [sx, sy] of [[1, 1], [-1, 1], [-1, -1], [1, -1], [1, 0], [0, 1], [-1, 0], [0, -1]]) {
      const edge = sx === 0 || sy === 0
      const m = new THREE.Mesh(edge ? bar : chevron, handleMat)
      m.renderOrder = 13
      m.userData.corner = [sx, sy]
      // Where a press aims: the body of the shape, a little in from its outer edge.
      m.userData.aim = edge ? [0, -1.6] : [-3, -3]
      m.rotation.z = Math.atan2(sy, sx) - (edge ? Math.PI / 2 : Math.PI / 4)
      handles.add(m)
    }
    handles.visible = false
    groups.ring.add(handles)

    // The selected item's outline: its silhouette from the camera, outer edge only (selectionOutline.ts).
    const outline = selectionOutline(renderer, hexNum(COLORS.blue050))

    // The studio's marquee net: an svg over the canvas taking the canvas's own .cv-marquee look
    // (canvas.css). Built here so a dragging net never re-renders React.
    const marqueeSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    marqueeSvg.setAttribute('style', 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none')
    const marqueeRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
    marqueeRect.setAttribute('class', 'cv-marquee')
    marqueeRect.style.display = 'none'
    marqueeSvg.appendChild(marqueeRect)
    host.appendChild(marqueeSvg)

    // Pointer handlers are added before the controls so a press on an item can switch them off first.
    const ray = new THREE.Raycaster()
    const ndc = new THREE.Vector2()
    const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0)
    const hitPt = new THREE.Vector3()
    const camera = () => (live.current.view === '2d' ? ortho : persp)
    const setRay = (cx: number, cy: number) => {
      const r = renderer.domElement.getBoundingClientRect()
      ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1)
      ray.setFromCamera(ndc, camera())
      return r
    }
    const onFoam = (cx: number, cy: number): THREE.Vector3 | null => {
      setRay(cx, cy)
      plane.constant = -live.current.ev.foamTop
      return ray.ray.intersectPlane(plane, hitPt) ? hitPt.clone() : null
    }
    const uidOf = (o: THREE.Object3D | null): string | null => {
      for (let p = o; p; p = p.parent) if (p.userData.uid) return p.userData.uid as string
      return null
    }
    /** The placed item under the ray (set by setRay), if the ray meets it before the foam: from a
     * low angle a press on the foam top would otherwise grab gear sunk in a pocket behind it.
     * X-ray ghosts the foam, so there the gear seen through it stays grabbable. */
    const itemUnderRay = (): string | null => {
      // The raycaster hits invisible meshes too, so hidden gear is kept ungrabbable.
      if (!live.current.showItems) return null
      const hit = ray.intersectObjects(groups.items.children, true)[0]
      if (!hit) return null
      if (!(live.current.xray && live.current.view === '3d')) {
        const foam = ray.intersectObjects(groups.foam.children, false)[0]
        // A little slack: gear sits flush on pocket floors and walls.
        if (foam && foam.distance < hit.distance - 0.5) return null
      }
      return uidOf(hit.object)
    }

    // The resize handle under a client point, picked in screen space (a finger gets a wider
    // reach than a mouse), with the cursor that matches its outward direction on screen.
    const hv = new THREE.Vector3()
    const hc = new THREE.Vector3()
    const resizeCursor = (dx: number, dy: number) => {
      const a = (((Math.atan2(dy, dx) * 180) / Math.PI) % 180 + 180) % 180
      return a < 22.5 || a >= 157.5 ? 'ew-resize' : a < 67.5 ? 'nwse-resize' : a < 112.5 ? 'ns-resize' : 'nesw-resize'
    }
    const handleAt = (cx: number, cy: number, touch: boolean): { corner: [number, number]; cursor: string } | null => {
      if (!groups.ring.visible || !handles.visible) return null
      const r = renderer.domElement.getBoundingClientRect()
      const cam = camera()
      const scr = (v: THREE.Vector3) => {
        v.project(cam)
        return [r.left + (v.x * 0.5 + 0.5) * r.width, r.top + (-v.y * 0.5 + 0.5) * r.height]
      }
      const [ox, oy] = scr(hc.copy(groups.ring.position))
      let best: { corner: [number, number]; cursor: string } | null = null
      let bestD = touch ? 24 : 13
      for (const m of handles.children) {
        const [ax, ay] = m.userData.aim as [number, number]
        const [x, y] = scr(hv.set(ax, ay, 0).applyMatrix4(m.matrixWorld))
        const dd = Math.hypot(cx - x, cy - y)
        if (dd < bestD) {
          bestD = dd
          best = { corner: m.userData.corner as [number, number], cursor: resizeCursor(x - ox, y - oy) }
        }
      }
      return best
    }
    /** A foam point in the selected item's turned frame. */
    const toLocal = (f: THREE.Vector3, d: { cx: number; cy: number; c: number; s: number }) => {
      const dx = f.x - d.cx
      const dy = f.y - d.cy
      return [dx * d.c + dy * d.s, -dx * d.s + dy * d.c]
    }

    type Drag =
      | { kind: 'move'; uid: string; dx: number; dy: number; moved: boolean; sx: number; sy: number; shift: boolean }
      /** A press on unselected gear: a click selects it; a drag from it orbits or pans the view. */
      | { kind: 'pick'; uid: string; sx: number; sy: number; shift: boolean }
      /** The studio's marquee net (mouse left drag on gear or bare foam): the click it grew from
       * still picks (uid) or clears; a real net takes the gear it fully covers. */
      | { kind: 'net'; uid: string | null; sx: number; sy: number; cx: number; cy: number; add: boolean }
      | { kind: 'rotate'; uid: string; cx: number; cy: number; a0: number; r0: number }
      | {
          kind: 'resize'
          uid: string
          cx: number
          cy: number
          /** cos / sin of the item's turn. */
          c: number
          s: number
          /** The handle dragged, ±1 per axis (0: a side's handle leaves that axis be). */
          sx: number
          sy: number
          /** Where the press landed, in the item's frame. */
          lx0: number
          ly0: number
          /** The footprint at the press, posed frame. */
          w0: number
          d0: number
          pose: number
          axes: ResizeAxes
          params0: Record<string, number>
          limits: Record<string, [number, number]>
          last: string
          moved: boolean
        }
      | { kind: 'empty'; sx: number; sy: number; shift: boolean }
    let drag: Drag | null = null

    const onDown = (e: PointerEvent) => {
      if (e.button === 1) {
        // Middle press: the controls read their button map as the press lands, and their own
        // modifier rule does the ⇧ half — a ROTATE press with ⇧ pans, the very pan the right
        // button takes. (Mapping PAN under ⇧ would invert to a dolly.) In the 2D view the pan
        // control has no rotate of its own, so ⇧+middle borrows its rotate slot for that branch.
        // preventDefault kills autoscroll.
        e.preventDefault()
        orbit.mouseButtons.MIDDLE = THREE.MOUSE.ROTATE
        pan.mouseButtons.MIDDLE = e.shiftKey ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN
        return
      }
      if (e.button !== 0) return
      setRay(e.clientX, e.clientY)
      const { layout: L, selected: picked } = live.current
      // Turning and resizing are for one item alone.
      const sel = picked.length === 1 ? picked[0] : null
      // Resize handles first: they sit inside the ring and over the item.
      const h = sel ? handleAt(e.clientX, e.clientY, e.pointerType !== 'mouse') : null
      if (h && sel) {
        const p = L.items.find((i) => i.uid === sel)
        const def = p && getItem(p.item)
        const axes = p && def ? resizeAxes(def, p.pose) : null
        const f = onFoam(e.clientX, e.clientY)
        if (p && def && axes && f) {
          const a = (p.rot * Math.PI) / 180
          const frame = { cx: p.x, cy: p.y, c: Math.cos(a), s: Math.sin(a) }
          const [lx0, ly0] = toLocal(f, frame)
          const params0 = itemParams(def, p.params)
          const limits = Object.fromEntries((def.params ?? []).map((pd) => [pd.key, [pd.min, pd.max] as [number, number]]))
          const fp = posed(def, p.pose, params0)
          drag = { kind: 'resize', uid: sel, ...frame, sx: h.corner[0], sy: h.corner[1], lx0, ly0, w0: fp.w, d0: fp.d, pose: p.pose, axes, params0, limits, last: JSON.stringify(params0), moved: false }
          orbit.enabled = pan.enabled = false
          renderer.domElement.setPointerCapture(e.pointerId)
          renderer.domElement.style.cursor = h.cursor
          return
        }
      }
      if (groups.ring.visible && band.visible && sel) {
        const hit = ray.intersectObjects([band, grip], false)[0]
        const p = L.items.find((i) => i.uid === sel)
        const f = onFoam(e.clientX, e.clientY)
        if (hit && p && f) {
          drag = { kind: 'rotate', uid: sel, cx: p.x, cy: p.y, a0: Math.atan2(f.y - p.y, f.x - p.x), r0: p.rot }
          orbit.enabled = pan.enabled = false
          renderer.domElement.setPointerCapture(e.pointerId)
          return
        }
      }
      const uid = itemUnderRay()
      // Only selected gear moves. A press on gear that isn't selected (or on any while locked) picks
      // it on release — and a mouse drag from there draws the studio's marquee net instead of
      // orbiting. Touch keeps its one-finger orbit, so its net stays a view move.
      const mouse = e.pointerType !== 'touch'
      if (uid && (live.current.locked || !picked.includes(uid))) {
        if (mouse) {
          drag = { kind: 'net', uid, sx: e.clientX, sy: e.clientY, cx: e.clientX, cy: e.clientY, add: e.shiftKey }
          orbit.enabled = pan.enabled = false
          renderer.domElement.setPointerCapture(e.pointerId)
          return
        }
        drag = { kind: 'pick', uid, sx: e.clientX, sy: e.clientY, shift: e.shiftKey }
        return
      }
      if (uid) {
        const p = L.items.find((i) => i.uid === uid)
        const f = onFoam(e.clientX, e.clientY)
        if (p && f) {
          drag = { kind: 'move', uid, dx: p.x - f.x, dy: p.y - f.y, moved: false, sx: e.clientX, sy: e.clientY, shift: e.shiftKey }
          orbit.enabled = pan.enabled = false
          renderer.domElement.setPointerCapture(e.pointerId)
          return
        }
      }
      if (mouse) {
        drag = { kind: 'net', uid: null, sx: e.clientX, sy: e.clientY, cx: e.clientX, cy: e.clientY, add: e.shiftKey }
        orbit.enabled = pan.enabled = false
        renderer.domElement.setPointerCapture(e.pointerId)
        return
      }
      drag = { kind: 'empty', sx: e.clientX, sy: e.clientY, shift: e.shiftKey }
    }
    const snap = (v: number, step: number) => Math.round(v / step) * step
    const onMovePtr = (e: PointerEvent) => {
      if (!drag) {
        // Touch has no hover; a finger resting on the canvas doesn't need a cursor.
        if (e.pointerType === 'touch') return
        const h = handleAt(e.clientX, e.clientY, false)
        if (h) {
          renderer.domElement.style.cursor = h.cursor
          return
        }
        setRay(e.clientX, e.clientY)
        const overRing = groups.ring.visible && band.visible && ray.intersectObjects([band, grip], false).length > 0
        const over = overRing ? null : itemUnderRay()
        const movable = over != null && !live.current.locked && live.current.selected.includes(over)
        renderer.domElement.style.cursor = overRing ? 'ew-resize' : movable ? 'grab' : over != null ? 'pointer' : ''
        return
      }
      if (drag.kind === 'net') {
        // The net grows with the pointer; release does the selecting.
        drag.cx = e.clientX
        drag.cy = e.clientY
        const r = renderer.domElement.getBoundingClientRect()
        marqueeRect.setAttribute('x', String(Math.min(drag.sx, drag.cx) - r.left))
        marqueeRect.setAttribute('y', String(Math.min(drag.sy, drag.cy) - r.top))
        marqueeRect.setAttribute('width', String(Math.abs(drag.cx - drag.sx)))
        marqueeRect.setAttribute('height', String(Math.abs(drag.cy - drag.sy)))
        marqueeRect.style.display = ''
        return
      }
      if (drag.kind === 'empty' || drag.kind === 'pick') return
      const f = onFoam(e.clientX, e.clientY)
      if (!f) return
      if (drag.kind === 'resize') {
        const d = drag
        const [lx, ly] = toLocal(f, d)
        const step = e.shiftKey ? 0.1 : 0.5
        const fit = (key: string, v: number) => {
          const [lo, hi] = d.limits[key] ?? [0.1, Infinity]
          return Math.min(hi, Math.max(lo, Math.round(snap(v, step) * 100) / 100))
        }
        const next = { ...d.params0 }
        // The opposite corner (or side) stays put: the handle's side moves with the pointer and
        // the item's centre follows half way. The handle's reach from that anchor, posed frame.
        const vx = d.sx * d.w0
        const vy = d.sy * d.d0
        const ddx = lx - d.lx0
        const ddy = ly - d.ly0
        // Uniform scale by the drag along the anchor-to-handle line.
        const k = 1 + (ddx * vx + ddy * vy) / Math.max(1e-6, vx * vx + vy * vy)
        if ('round' in d.axes) next[d.axes.round] = fit(d.axes.round, d.params0[d.axes.round] * k)
        else if (e.altKey) {
          // Alt keeps the proportions.
          next[d.axes.x] = fit(d.axes.x, d.params0[d.axes.x] * k)
          next[d.axes.y] = fit(d.axes.y, d.params0[d.axes.y] * k)
        } else {
          // Each axis the handle holds grows by as far as the pointer went out along it.
          if (d.sx) next[d.axes.x] = fit(d.axes.x, d.params0[d.axes.x] + d.sx * ddx)
          if (d.sy) next[d.axes.y] = fit(d.axes.y, d.params0[d.axes.y] + d.sy * ddy)
        }
        const key = JSON.stringify(next)
        if (key === d.last) return
        d.last = key
        d.moved = true
        // Shift the centre by half the footprint's actual change (after the limits), toward the
        // handle, so the anchor holds. An axis the handle doesn't hold grows about the centre.
        const def = getItem(live.current.layout.items.find((i) => i.uid === d.uid)?.item ?? '')
        const fp = def ? posed(def, d.pose, itemParams(def, next)) : null
        const mx = fp ? (d.sx * (fp.w - d.w0)) / 2 : 0
        const my = fp ? (d.sy * (fp.d - d.d0)) / 2 : 0
        const r = (v: number) => Math.round(v * 1e4) / 1e4
        live.current.onResize(d.uid, next, false, r(d.cx + mx * d.c - my * d.s), r(d.cy + mx * d.s + my * d.c))
      } else if (drag.kind === 'move') {
        if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 3) return
        drag.moved = true
        renderer.domElement.style.cursor = 'grabbing'
        live.current.onMove(drag.uid, snap(f.x + drag.dx, 0.5), snap(f.y + drag.dy, 0.5), false)
      } else {
        const a = Math.atan2(f.y - drag.cy, f.x - drag.cx)
        let rot = drag.r0 + ((a - drag.a0) * 180) / Math.PI
        rot = e.shiftKey ? Math.round(rot) : snap(rot, 15)
        live.current.onRotate(drag.uid, ((rot % 360) + 360) % 360, false)
      }
    }
    const onUp = (e: PointerEvent) => {
      const d = drag
      drag = null
      orbit.enabled = live.current.view === '3d'
      pan.enabled = live.current.view === '2d'
      if (!d) return
      if (renderer.domElement.hasPointerCapture(e.pointerId)) renderer.domElement.releasePointerCapture(e.pointerId)
      if (d.kind === 'net') {
        marqueeRect.style.display = 'none'
        if (e.type === 'pointercancel') return
        const picked = live.current.selected
        // The studio's rule: the net takes gear only when the whole of it, as drawn on screen, sits
        // inside it, and it has to be a real net (over 3px on screen) so a wiggle stays a click.
        if (Math.abs(d.cx - d.sx) > 3 || Math.abs(d.cy - d.sy) > 3) {
          const r = renderer.domElement.getBoundingClientRect()
          const nx0 = Math.min(d.sx, d.cx)
          const nx1 = Math.max(d.sx, d.cx)
          const ny0 = Math.min(d.sy, d.cy)
          const ny1 = Math.max(d.sy, d.cy)
          const inside: string[] = []
          if (live.current.showItems) {
            const cam = camera()
            cam.updateMatrixWorld()
            const viewProj = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)
            const p = new THREE.Vector3()
            const w = new THREE.Vector3()
            const box = new THREE.Box3()
            // Without X-ray the foam hides what sits below its top, so only what shows has to be in
            // the net: a buried point counts where the item comes through the foam (lifted to its
            // top, still inside the item's own footprint there). X-ray shows the whole of it.
            const floor = live.current.xray && live.current.view === '3d' ? -Infinity : live.current.ev.foamTop
            const e = viewProj.elements
            // A world point's place on screen; null behind the camera (never inside a net).
            const inNet = (x: number, y: number, z: number): boolean => {
              z = Math.max(z, floor)
              if (e[3] * x + e[7] * y + e[11] * z + e[15] <= 0) return false
              p.set(x, y, z).applyMatrix4(viewProj)
              const sx = r.left + (p.x * 0.5 + 0.5) * r.width
              const sy = r.top + (-p.y * 0.5 + 0.5) * r.height
              return sx >= nx0 && sx <= nx1 && sy >= ny0 && sy <= ny1
            }
            for (const pl of live.current.layout.items) {
              const node = nodes.get(pl.uid)
              if (!node) continue
              node.obj.updateMatrixWorld(true)
              // Quick yes: every corner of its 3D bounding box is in the net. Otherwise test what is
              // drawn, every vertex of its visible geometry: the box's corners overshoot the item's
              // own outline (an L's empty corner, the far corners of a turned or deep item), so a
              // net round all you can see would miss it.
              box.setFromObject(node.obj)
              let held = true
              for (let i = 0; i < 8 && held; i++) held = inNet(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z)
              if (!held) {
                held = true
                let any = false
                node.obj.traverseVisible((o) => {
                  if (!held) return
                  const pos = (o as THREE.Mesh).geometry?.getAttribute?.('position')
                  if (!pos || !((o as THREE.Mesh).isMesh || (o as THREE.Line).isLine || (o as THREE.Points).isPoints)) return
                  for (let i = 0; i < pos.count && held; i++) {
                    w.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld)
                    held = inNet(w.x, w.y, w.z)
                    any = true
                  }
                })
                held &&= any
              }
              if (held) inside.push(pl.uid)
            }
          }
          live.current.onSelect(d.add ? [...new Set([...picked, ...inside])] : inside)
          return
        }
        // A click, not a net: the press's own pick (or a clear on bare foam, ⇧ keeps).
        if (d.uid) live.current.onSelect(d.add ? (picked.includes(d.uid) ? picked.filter((u) => u !== d.uid) : [...picked, d.uid]) : [d.uid])
        else if (!d.add) live.current.onSelect([])
        return
      }
      const p = live.current.layout.items.find((i) => i.uid === (d.kind === 'empty' ? '' : d.uid))
      const click = (d.kind === 'pick' || d.kind === 'empty' || (d.kind === 'move' && !d.moved)) && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 4
      const picked = live.current.selected
      if (d.kind === 'pick') {
        // Shift-click adds the item to the selection (or, locked, takes a selected one away).
        if (click) live.current.onSelect(d.shift ? (picked.includes(d.uid) ? picked.filter((u) => u !== d.uid) : [...picked, d.uid]) : [d.uid])
        return
      }
      if (d.kind === 'resize') {
        const def = p && getItem(p.item)
        if (d.moved && p && def) live.current.onResize(d.uid, itemParams(def, p.params), true, p.x, p.y)
        renderer.domElement.style.cursor = ''
      } else if (d.kind === 'move' && d.moved && p) live.current.onMove(d.uid, p.x, p.y, true)
      else if (d.kind === 'move' && click) {
        // A click on selected gear: Shift takes it out of the selection; a plain click keeps only it.
        if (d.shift) live.current.onSelect(picked.filter((u) => u !== d.uid))
        else if (picked.length > 1) live.current.onSelect([d.uid])
      } else if (d.kind === 'rotate' && p) live.current.onRotate(d.uid, p.rot, true)
      // A click on bare foam clears the selection; Shift-click leaves it be.
      else if (d.kind === 'empty' && click && !d.shift) live.current.onSelect([])
    }
    renderer.domElement.addEventListener('pointerdown', onDown)
    renderer.domElement.addEventListener('pointermove', onMovePtr)
    renderer.domElement.addEventListener('pointerup', onUp)
    renderer.domElement.addEventListener('pointercancel', onUp)

    // Wheel navigation, registered before the controls so it can hold the smooth scrolls back
    // from their zoom: a trackpad's two fingers orbit the 3D view (pan the 2D one), ⇧ pans, and
    // only a mouse wheel's roll, a pinch or a ⌘/⌃ scroll zooms, which the controls keep handling
    // (Safari's pinch comes as gesture events instead, handled after the controls below). The
    // Navigation settings can hand a trackpad's scroll to pan or zoom, and a wheel's roll to pan.
    /** The user moved the view: resizes keep it, and a camera glide gives way. */
    const userMoved = () => {
      userOrbited.current = true
      if (tween.current) {
        tween.current = null
        orbit.enableDamping = live.current.nav.smooth
      }
    }
    const panBy = (dxPx: number, dyPx: number) => {
      const two = live.current.view === '2d'
      const cam = two ? ortho : persp
      const target = two ? pan.target : orbit.target
      const r = renderer.domElement.getBoundingClientRect()
      // World per pixel, the same measure the status readout uses for either camera.
      const wpp = two
        ? (ortho.right - ortho.left) / Math.max(1, ortho.zoom * r.width)
        : (2 * persp.position.distanceTo(orbit.target) * Math.tan((persp.fov * Math.PI) / 360)) / Math.max(1, r.height)
      // The sheet follows the fingers: scroll right, the view slides left.
      const slide = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0).multiplyScalar(dxPx * wpp)
      slide.addScaledVector(new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1), -dyPx * wpp)
      cam.position.add(slide)
      target.add(slide)
      userMoved()
    }
    const orbitBy = (dxPx: number, dyPx: number) => {
      // Two fingers turn the 3D view by the angle an old left-drag of the same distance took, in
      // the controls' own frame: their spherical math runs about the camera's up (Spherical is Y-up).
      // The view follows the fingers like a drag: macOS's natural scrolling sends a swipe right as
      // a negative deltaX, where a drag right is a positive move, so the deltas turn it the other way.
      const quat = new THREE.Quaternion().setFromUnitVectors(persp.up, new THREE.Vector3(0, 1, 0))
      const offset = persp.position.clone().sub(orbit.target).applyQuaternion(quat)
      const sph = new THREE.Spherical().setFromVector3(offset)
      const h = Math.max(1, renderer.domElement.clientHeight)
      // Speed and Invert orbit (Navigation settings), as the controls' rotateSpeed does for drags.
      const k = (NAV_SPEED[live.current.nav.speed] * (live.current.nav.invertOrbit ? -1 : 1) * 2 * Math.PI) / h
      sph.theta += k * dxPx
      sph.phi += k * dyPx
      sph.phi = Math.min(Math.max(sph.phi, orbit.minPolarAngle), orbit.maxPolarAngle)
      sph.makeSafe()
      offset.setFromSpherical(sph).applyQuaternion(quat.clone().invert())
      persp.position.copy(orbit.target).add(offset)
      persp.lookAt(orbit.target)
      userMoved()
    }
    // The last wheel event's verdict, so an event that can't tell which device sent it takes the
    // verdict of the stream it belongs to (events closer than a notch-to-notch pause).
    let lastWheel = { t: -Infinity, roll: false }
    const onWheel = (e: WheelEvent) => {
      // ⌘ or ⌃ held (or a pinch, which arrives as ctrl+wheel): any scroll zooms, so a Magic Mouse
      // or trackpad can zoom too. The controls handle it — they zoom on ⌘/⌃+wheel like a plain one.
      if (e.ctrlKey || e.metaKey) return
      if (e.shiftKey) {
        e.preventDefault()
        e.stopImmediatePropagation()
        panBy(e.deltaX, e.deltaY)
        return
      }
      // A mouse wheel's roll zooms, left to the controls — however slowly it turns: a notch read
      // from wheelDelta (isNotchedWheel), so a slow notch's few accelerated pixels still zoom. A
      // trackpad's or Magic Mouse's two-finger scroll orbits (⇧ pans). Where the event can't tell,
      // it follows the stream it is part of, and a fresh stream falls back to the notch deltas
      // Studio's own canvas recognises plus any big lone vertical delta.
      const notched = isNotchedWheel(e as WheelEvent & { wheelDeltaX?: number; wheelDeltaY?: number })
      const roll =
        notched ??
        (e.timeStamp - lastWheel.t < 200 ? lastWheel.roll : isMouseWheelDelta(e) || (!e.deltaX && Math.abs(e.deltaY) >= 40))
      lastWheel = { t: e.timeStamp, roll }
      // What each does is the Navigation settings' call: a roll zooms or pans, a smooth scroll
      // orbits (the 2D view pans), pans or zooms. Zooms are left to the controls.
      const nav = live.current.nav
      const act = roll ? nav.wheel : nav.scroll === 'orbit' && live.current.view === '2d' ? 'pan' : nav.scroll
      if (act === 'zoom') return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (act === 'pan') panBy(e.deltaX, e.deltaY)
      else orbitBy(e.deltaX, e.deltaY)
    }
    renderer.domElement.addEventListener('wheel', onWheel, { passive: false })

    const orbit = new OrbitControls(persp, renderer.domElement)
    orbit.enableDamping = true
    orbit.maxPolarAngle = Math.PI * 0.49
    orbit.minDistance = 120
    orbit.maxDistance = 3000
    // Mouse: the middle button orbits — the controls' own modifier rule pans it under ⇧ (onDown
    // keeps this slot ROTATE) — and the right pans. The left never reaches here: a press that
    // isn't gear-dragging draws the marquee net instead.
    orbit.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.ROTATE, RIGHT: THREE.MOUSE.PAN }
    orbit.addEventListener('start', userMoved)
    const pan = new OrbitControls(ortho, renderer.domElement)
    pan.enableRotate = false
    pan.screenSpacePanning = true
    // Middle pans; onDown flips the slot to ROTATE under ⇧ so the controls' modifier rule pans
    // there too (PAN under a modifier would zoom instead).
    pan.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN }
    pan.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN }
    pan.minZoom = 0.5
    pan.maxZoom = 12
    pan.enabled = false

    // A trackpad pinch zooms. Chromium and Firefox send it as ctrl+wheel, which the controls zoom;
    // Safari sends its own gesture events instead (scale since the pinch began), never a wheel.
    let pinchScale = 1
    const onGestureStart = (e: Event) => {
      e.preventDefault()
      pinchScale = 1
    }
    const onGestureChange = (e: Event) => {
      e.preventDefault()
      const scale = (e as Event & { scale?: number }).scale
      if (!scale || scale <= 0) return
      const f = scale / pinchScale
      pinchScale = scale
      // Zoom to pointer (Navigation settings): the point under the fingers stays put.
      const ge = e as Event & { clientX?: number; clientY?: number }
      const r = renderer.domElement.getBoundingClientRect()
      const toPointer = live.current.nav.zoomToPointer && ge.clientX != null && ge.clientY != null
      const ndc = toPointer ? new THREE.Vector2(((ge.clientX! - r.left) / r.width) * 2 - 1, -((ge.clientY! - r.top) / r.height) * 2 + 1) : null
      if (live.current.view === '2d') {
        const before = ndc && new THREE.Vector3(ndc.x, ndc.y, 0).unproject(ortho)
        ortho.zoom = Math.min(pan.maxZoom, Math.max(pan.minZoom, ortho.zoom * f))
        ortho.updateProjectionMatrix()
        if (before && ndc) {
          const shift = before.sub(new THREE.Vector3(ndc.x, ndc.y, 0).unproject(ortho)).setZ(0)
          ortho.position.add(shift)
          pan.target.add(shift)
        }
      } else {
        // Spread the fingers, come closer: the camera slides along its line to the target — or,
        // zooming to the pointer, camera and target both close on the point under the fingers
        // (on the plane through the target, facing the camera).
        const offset = persp.position.clone().sub(orbit.target)
        const dist = Math.min(orbit.maxDistance, Math.max(orbit.minDistance, offset.length() / f))
        if (ndc) {
          const ray = new THREE.Raycaster()
          ray.setFromCamera(ndc, persp)
          const p = ray.ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(offset.clone().normalize(), orbit.target), new THREE.Vector3())
          if (p) orbit.target.lerp(p, 1 - dist / offset.length())
        }
        offset.setLength(dist)
        persp.position.copy(orbit.target).add(offset)
      }
      userMoved()
    }
    renderer.domElement.addEventListener('gesturestart', onGestureStart, { passive: false })
    renderer.domElement.addEventListener('gesturechange', onGestureChange, { passive: false })

    const ro = new ResizeObserver(() => {
      const w = Math.max(1, host.clientWidth)
      const h = Math.max(1, host.clientHeight)
      renderer.setSize(w, h)
      persp.aspect = w / h
      persp.updateProjectionMatrix()
      // Until the user moves the camera, keep the base framed for the view's new shape.
      if (framedSize.current != null && !userOrbited.current) frameCamera(persp, orbit, live.current.layout.size, live.current.ev.foamTop)
      // Fit the whole Systainer with a margin.
      const sw = SYS_OUTER.w + 90
      const sh = SYS_OUTER.d + 120
      const k = Math.max(sw / w, sh / h)
      Object.assign(ortho, { left: (-w * k) / 2, right: (w * k) / 2, top: (h * k) / 2, bottom: (-h * k) / 2 })
      ortho.updateProjectionMatrix()
    })
    ro.observe(host)

    const timer = new THREE.Timer()
    renderer.setAnimationLoop(() => {
      const v = live.current
      const cam = v.view === '2d' ? ortho : persp
      timer.update()
      const dt = Math.min(0.05, timer.getDelta())
      // The T-Loc sequences: the block turns its full 135° first, and only then does the lid
      // swing open; on the way back the lid shuts completely before the block turns to lock.
      if (v.lidOpen) {
        knobAngle.target = KNOB_TURN_DEG
        if (Math.abs(knobAngle.now - knobAngle.target) < 0.5) lidAngle.target = -LID_OPEN_DEG
      } else {
        lidAngle.target = 0
        if (Math.abs(lidAngle.now) < 0.5) knobAngle.target = 0
      }
      lidAngle.now += (lidAngle.target - lidAngle.now) * (1 - Math.exp(-dt * 7))
      lidPivot.rotation.x = (lidAngle.now * Math.PI) / 180
      knobAngle.now += (knobAngle.target - knobAngle.now) * (1 - Math.exp(-dt * 9))
      turn.rotation.y = (knobAngle.now * Math.PI) / 180
      // The X-ray fades trail the flags like the lid swing does. The whole foam and base shell
      // swap to their ghosts. In 2D (straight above) X-ray stands down. The lid assembly —
      // shell and T-Loc latch — joins only once the lid is shut over the insert; its egg-crate
      // pad and the FORMA lettering have no ghost and simply fade out, being only clutter over
      // the gear.
      const x3d = v.xray && v.view === '3d'
      xrayShell = fade(xrayShell, x3d ? 1 : 0, dt)
      xrayLid = fade(xrayLid, x3d && !v.lidOpen ? 1 : 0, dt)
      xrayFade(mats.sys, xrayShell)
      xrayFade(mats.foam, xrayShell)
      xrayFade(mats.foamWall, xrayShell)
      xrayFade(mats.lidSys, xrayLid)
      xrayFade(mats.latch, xrayLid)
      xrayFade(mats.handle, xrayLid)
      xrayFade(mats.pins, xrayShell)
      for (const d of decals.children) decalFade((d as THREE.Mesh).material as THREE.MeshStandardMaterial, xrayLid)
      for (const m of reliefMats.values()) xrayFade(m, xrayLid)
      xrayFade(mats.lidFoam, xrayLid)
      xrayFade(mats.letters, xrayLid)
      ghostFade(ghosts.shell, xrayShell)
      ghostFade(ghosts.foam, xrayShell)
      ghostFade(ghosts.lid, xrayLid)
      ghosts.edges.opacity = 0.9 * xrayShell
      ghosts.edges.visible = xrayShell > 0
      if (ghosts.edges.visible && foamLines.stale) {
        foamLines.line.geometry.dispose()
        foamLines.line.geometry = foamEdges([...slabs.values()].flatMap((s) => s.geos))
        foamLines.stale = false
      }
      if (ghosts.foam.visible && foamGhost.stale) {
        foamGhost.mesh.geometry.dispose()
        foamGhost.mesh.geometry = foamGhostGeometry(slabs, foamGhost.floors)
        foamGhost.stale = false
      }
      // Gear hidden, the cutouts stand alone in the foam. From straight above the lid is only in
      // the way.
      groups.items.visible = v.showItems
      lidPivot.visible = v.view === '3d'
      // A camera glide (look): ease the target and the orbit round it from → to.
      const tw = tween.current
      if (tw) {
        tw.k = Math.min(1, tw.k + dt / 0.5)
        const e = tw.k < 0.5 ? 4 * tw.k ** 3 : 1 - (-2 * tw.k + 2) ** 3 / 2
        const sph = new THREE.Spherical(
          THREE.MathUtils.lerp(tw.from.radius, tw.to.radius, e),
          THREE.MathUtils.lerp(tw.from.phi, tw.to.phi, e),
          THREE.MathUtils.lerp(tw.from.theta, tw.to.theta, e),
        )
        orbit.target.lerpVectors(tw.fromTarget, tw.toTarget, e)
        const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), persp.up)
        persp.position.copy(orbit.target).add(new THREE.Vector3().setFromSpherical(sph).applyQuaternion(quat))
        if (tw.k >= 1) {
          tween.current = null
          orbit.enableDamping = v.nav.smooth
          if (tw.reset) userOrbited.current = false
        }
      }
      ;(v.view === '2d' ? pan : orbit).update()
      // Keep the ring a constant thickness on screen.
      if (groups.ring.visible) {
        const px = cam === ortho ? (ortho.right - ortho.left) / ortho.zoom / Math.max(1, host.clientWidth) : (persp.position.distanceTo(groups.ring.position) * 2 * Math.tan((persp.fov * Math.PI) / 360)) / Math.max(1, host.clientHeight)
        const r = groups.ring.userData.radius as number
        const t = px * 3
        const [lr, lt] = (band.userData.dims as [number, number] | undefined) ?? [0, 0]
        if (Math.abs(lr - r) > 0.01 || Math.abs(lt - t) > lt * 0.03) {
          band.geometry.dispose()
          band.geometry = new THREE.RingGeometry(r, r + t, 96)
          band.userData.dims = [r, t]
        }
        const gr = px * 9
        grip.scale.setScalar(gr)
        gripDot.scale.setScalar(gr * 0.45)
        // Chevrons: constant size, just outside the footprint corners.
        if (handles.visible) {
          const { w, d } = handles.userData as { w: number; d: number }
          const off = px * 3
          for (const m of handles.children) {
            const [sx, sy] = m.userData.corner as [number, number]
            m.position.set(sx * (w / 2 + off), sy * (d / 2 + off), 0.02)
            m.scale.setScalar(px)
          }
        }
      }
      const nodes = v.selected.map((u) => s3.current?.nodes.get(u)?.obj).filter((o): o is THREE.Object3D => !!o)
      renderer.render(scene, cam)
      outline.draw(scene, cam, v.showItems ? nodes : [])
    })

    s3.current = { renderer, scene, background, grid, persp, ortho, orbit, pan, ...groups, handles, lidPivot, lid, turn, letters, decals, reliefMats, lidAngle, knobAngle, lidOpen: live.current.lidOpen, mats, ghosts, slabs, foamLines, foamGhost, nodes }

    return () => {
      s3.current = null
      framedSize.current = null
      ro.disconnect()
      renderer.setAnimationLoop(null)
      renderer.domElement.removeEventListener('pointerdown', onDown)
      renderer.domElement.removeEventListener('pointermove', onMovePtr)
      renderer.domElement.removeEventListener('pointerup', onUp)
      renderer.domElement.removeEventListener('pointercancel', onUp)
      renderer.domElement.removeEventListener('wheel', onWheel)
      renderer.domElement.removeEventListener('gesturestart', onGestureStart)
      renderer.domElement.removeEventListener('gesturechange', onGestureChange)
      marqueeSvg.remove()
      disposeChildren(groups.sys)
      disposeChildren(letters)
      for (const m of reliefMats.values()) m.dispose()
      disposeDecals(decals)
      disposeChildren(lid)
      disposeChildren(groups.foam)
      disposeChildren(groups.lines)
      // Item clones share the catalogue's cached geometry: leave it alone.
      disposeChildren(groups.items, false)
      disposeChildren(groups.ghost, false)
      band.geometry.dispose()
      grip.geometry.dispose()
      gripDot.geometry.dispose()
      ringMat.dispose()
      chevron.dispose()
      bar.dispose()
      handleMat.dispose()
      outline.dispose()
      mats.lidFoam.map?.dispose()
      for (const m of Object.values(mats)) m.dispose()
      for (const m of Object.values(ghosts)) m.dispose()
      scene.environment?.dispose()
      grid.geometry.dispose()
      ;(grid.material as THREE.Material).dispose()
      orbit.dispose()
      pan.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      renderer.domElement.remove()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Background, grid and the case colours follow the light/dark appearance, fading with it.
  useEffect(() => {
    const v = s3.current
    if (!v) return
    paintBackdrop(v.background, v.grid, darkT)
    // The case follows the appearance too: pale grey in light mode, the dark shell in dark. The
    // foam — the slab and the lid's egg-crate pad — keeps its colours in both.
    // A colour picked in Customize holds in both appearances.
    const c = look?.colors ?? {}
    const paint = (m: THREE.MeshStandardMaterial, picked: string | undefined, light: number, dark: number) => (picked ? m.color.set(picked) : m.color.setHex(mixHex(light, dark, darkT)))
    const D = LOOK_DEFAULTS
    paint(v.mats.sys, c.base, ...D.base)
    paint(v.mats.lidSys, c.lid, ...D.lid)
    paint(v.mats.latch, c.latch, ...D.latch)
    paint(v.mats.handle, c.handle, ...D.handle)
    // The pins are pressed into the base and default to its colour.
    paint(v.mats.pins, c.pins ?? c.base, ...D.pins)
    paint(v.mats.letters, c.lettering, ...D.lettering)
    // Ghosts: the case pale grey over the dark backdrop, slate over the light one; the foam and
    // its pocket edges in the accent blue, so the cutouts stand apart from the case.
    const shell = mixHex(0x2a3140, 0xc3cad6, darkT)
    v.ghosts.shell.uniforms.uColor.value.setHex(shell)
    v.ghosts.lid.uniforms.uColor.value.setHex(shell)
    v.ghosts.foam.uniforms.uColor.value.setHex(mixHex(0x2c65ff, 0x6f95ff, darkT))
    v.ghosts.edges.color.setHex(mixHex(0x1f4fd6, 0x8fb0ff, darkT))
  }, [darkT, look?.colors])

  // The Systainer itself, per size.
  const size: SysSize = layout.size
  useEffect(() => {
    let cancelled = false
    loadSystainerParts(size)
      .then((parts) => {
        const v = s3.current
        if (cancelled || !v) return
        disposeChildren(v.sys)
        for (const c of [...v.lid.children]) {
          if (c === v.letters || c === v.decals || c === v.turn) continue
          ;(c as THREE.Mesh).geometry?.dispose()
          v.lid.remove(c)
        }
        disposeChildren(v.turn)
        const dz = sysSpec(size).stretch
        for (const { name, geometry } of systainerGeometry(parts, size)) {
          // The base (with its hinge pin) is static; the lid and everything mounted on it swings
          // on the hinge pivot — except `latchTurn`, the whole T-Loc lock block, which turns on
          // the latch's own axis.
          const sysPart = name.startsWith('base') || name === 'hingePin'
          const m = new THREE.Mesh(geometry, name === 'lid' ? v.mats.lidSys : name === 'hingePin' ? v.mats.pins : sysPart ? v.mats.sys : name === 'handle' ? v.mats.handle : v.mats.latch)
          m.castShadow = sysPart || name === 'lid'
          m.receiveShadow = true
          if (name === 'latchTurn') v.turn.add(m)
          else if (sysPart) v.sys.add(m)
          else v.lid.add(m)
          addGhost(m, sysPart ? v.ghosts.shell : v.ghosts.lid)
          // The egg-crate foam pad glued under the lid's ceiling swings with it.
          if (name === 'lid') v.lid.add(lidFoamMesh(geometry, v.mats.lidFoam))
        }
        // The lid turns about its hinge. The pivot sits on the hinge axis raised by the size's
        // stretch; the lid's parts offset back by the modelled hinge only, so the lid hangs
        // raised and its own hinge lands on the pivot axis — it revolves in place at every size.
        // The lettering and the T-Loc block are children of the lid: they ride the raise with it.
        v.lidPivot.position.set(0, LID_HINGE.y, LID_HINGE.z + dz)
        v.lid.position.set(0, -LID_HINGE.y, -LID_HINGE.z)
        v.letters.position.z = 0
        v.turn.position.set(KNOB_AXIS.x, 0, KNOB_AXIS.z)
      })
      .catch(() => {
        // Without the model the insert still works; the walls just aren't drawn.
      })
    return () => {
      cancelled = true
    }
  }, [size])

  useEffect(() => {
    const v = s3.current
    if (!v) return
    v.lidOpen = lidOpen
  }, [lidOpen])

  // The lid art, embossed: FORMA in the Forma Studio face where the Festool lettering was
  // (pressed flat in the model) by default, big across the top and on the left front panel, and
  // whatever SVGs Customize put there. Each layer is in its field's frame (look.ts); the top field
  // is the recess at z = 110, the front panel face is at y = −144.2. All art stands the same
  // EMBOSS_MM proud; only its top takes the art's colours, its walls are lid (lidRelief.ts). An SVG
  // with nothing to emboss (only text or images) is printed flat instead. Placed for SYS 1; the
  // group rides up with the lid for taller sizes.
  const topArt = artFor(look, 'top')
  const frontArt = artFor(look, 'front')
  const artKey = JSON.stringify([topArt, frontArt])
  useEffect(() => {
    let cancelled = false
    const places: LidPlace[] = ['top', 'front']
    const fields = JSON.parse(artKey) as LidArtLayer[][]
    const wantForma = fields.some((ls) => ls.some((l) => l.kind === 'forma'))
    ;(wantForma ? formaGlyphs().catch(() => null) : Promise.resolve(null))
      .then((glyphs) => {
        const v = s3.current
        if (cancelled || !v) return
        clearRelief(v)
        const flat: LidArtLayer[][] = [[], []]
        places.forEach((place, i) => {
          const items: ReliefItem[] = []
          for (const l of fields[i]) {
            if (l.kind === 'forma') {
              // No font, no lettering: the lid is still plain.
              if (glyphs) items.push(formaItem(glyphs, l))
              continue
            }
            const art = l.svg ? svgArt(l.svg) : null
            if (art) items.push(...svgItems(art, l))
            else flat[i].push(l)
          }
          for (const patch of flattenRelief(place, items)) {
            const cap = patch.paint === LETTERING_PAINT ? v.mats.letters : reliefMaterial(v, patch.paint)
            const m = new THREE.Mesh(reliefGeometry(place, patch.region), [cap, v.mats.lidSys])
            m.castShadow = true
            m.receiveShadow = true
            v.letters.add(m)
          }
        })
        return Promise.all(places.map((p, i) => (flat[i].length ? paintField(p, flat[i]).catch(() => null) : null))).then((canvases) => {
          if (cancelled || s3.current !== v) return
          canvases.forEach((canvas, i) => {
            if (canvas) v.decals.add(decalMesh(places[i], canvas))
          })
        })
      })
      .catch(() => {
        // Art that can't be built leaves the lid plain.
      })
    return () => {
      cancelled = true
    }
  }, [artKey])

  // Frame the 3D camera when the size changes (the user's view is kept otherwise).
  useEffect(() => {
    const v = s3.current
    if (!v || framedSize.current === size) return
    framedSize.current = size
    userOrbited.current = false
    frameCamera(v.persp, v.orbit, size, ev.foamTop)
    // 2D: centred on the base, the latch at the front (y ≈ −160) to the hinge ears (y ≈ 150).
    v.pan.target.set(0, -5, 0)
    v.ortho.position.set(0, -5, 2000)
    v.ortho.lookAt(0, -5, 0)
  }, [size, ev.foamTop])

  // Navigation settings the controls carry themselves: drag orbit speed and direction, wheel zoom
  // speed, zoom to the pointer and the glide after an orbit.
  useEffect(() => {
    const v = s3.current
    if (!v) return
    const speed = NAV_SPEED[nav.speed]
    v.orbit.rotateSpeed = speed * (nav.invertOrbit ? -1 : 1)
    v.orbit.zoomSpeed = v.pan.zoomSpeed = speed
    v.orbit.zoomToCursor = v.pan.zoomToCursor = nav.zoomToPointer
    // A glide holds damping off until it lands (it would carry the old orbit's spin on).
    if (!tween.current) v.orbit.enableDamping = nav.smooth
  }, [nav])

  // Switching views: the inactive controls stop listening.
  useEffect(() => {
    const v = s3.current
    if (!v) return
    v.orbit.enabled = view === '3d'
    v.pan.enabled = view === '2d'
  }, [view])

  // Foam: only the slabs whose pockets changed are cut again (buildFoam).
  useEffect(() => {
    const v = s3.current
    if (!v) return
    const next = buildFoam(ev, v.slabs)
    const same = next.size === v.slabs.size && [...next].every(([k, s]) => v.slabs.get(k) === s)
    if (same) return
    const inUse = new Set([...next.values()].flatMap((s) => s.geos))
    for (const s of v.slabs.values()) for (const g of s.geos) if (!inUse.has(g)) g.dispose()
    v.slabs.clear()
    for (const [k, g] of next) v.slabs.set(k, g)
    // The slabs' geometry is the cache's to dispose (above), not the meshes'.
    for (const c of [...v.foam.children]) if (c !== v.foamLines.line && c !== v.foamGhost.mesh) v.foam.remove(c)
    for (const g of inUse) {
      // Group 0 is the caps (top, pocket floors), group 1 the walls (extrudeSlab).
      const m = new THREE.Mesh(g, [v.mats.foam, v.mats.foamWall])
      m.receiveShadow = true
      m.castShadow = true
      v.foam.add(m)
    }
    // X-ray: the foam's ghost, and its creases tracing the outline and every pocket's rim, steps
    // and floor; the animation loop rebuilds both from the new slabs when X-ray shows.
    v.foamLines.stale = true
    v.foamGhost.stale = true
  }, [ev])

  // Pocket outlines.
  useEffect(() => {
    const v = s3.current
    if (!v) return
    disposeChildren(v.lines)
    const z = ev.foamTop + 0.25
    v.lines.add(lineLoop(ev.outline, z, LINE.outline))
    const bad = new Set(ev.items.filter((e) => e.problems.length).map((e) => e.uid))
    for (const pk of ev.pockets) {
      // The selected item is outlined round its silhouette on screen (selectionOutline.ts); its
      // pocket's lines stand in for that only while the gear is hidden.
      const mat = selected.includes(pk.uid) && !showItems ? LINE.selected : bad.has(pk.uid) ? LINE.problem : LINE.normal
      // In 3D only the selection and problems are outlined; the cut foam shows the rest.
      if (view === '3d' && mat === LINE.normal) continue
      for (const c of pk.contours) v.lines.add(lineLoop(c, z, mat))
    }
  }, [ev, selected, view, showItems])

  // Items: one clone of the posed model per placed item, kept while its pose and size are unchanged.
  useEffect(() => {
    const v = s3.current
    if (!v) return
    const seen = new Set<string>()
    for (const pl of layout.items) {
      const def = getItem(pl.item)
      const e = ev.items.find((x) => x.uid === pl.uid)
      if (!def || !e) continue
      seen.add(pl.uid)
      const params = itemParams(def, pl.params)
      const spin = def.randomSpin ? (pl.spinSeed ?? uidSeed(pl.uid)) : null
      const key = `${def.id}|${pl.pose}|${Object.values(params).join(',')}|${spin}`
      let node = v.nodes.get(pl.uid)
      if (!node || node.key !== key) {
        if (node) v.items.remove(node.obj)
        const obj = posed(def, pl.pose, params).object.clone()
        // Display-only spin of each roll, on the clone (its own child transforms), not the cache.
        if (spin !== null) spinRolls(obj, spin)
        obj.userData.uid = pl.uid
        obj.traverse((o) => {
          const m = o as THREE.Mesh
          if (m.isMesh && !def.notch) m.castShadow = m.receiveShadow = true
        })
        node = { key, obj }
        v.nodes.set(pl.uid, node)
        v.items.add(obj)
      }
      node.obj.position.set(pl.x, pl.y, ev.foamTop - e.sink)
      node.obj.rotation.set(0, 0, (pl.rot * Math.PI) / 180)
      // Notches show as a faint column down to their depth; a shape that is the cut (an SVG) is
      // stretched to its depth, its top held on the foam's face.
      if (def.notch) node.obj.scale.set(1, 1, Math.max(0.1, e.sink / 10))
      else if (def.fillsCut) node.obj.scale.set(1, 1, e.sink / Math.max(1e-6, e.posed.height))
    }
    // Depth layers for overlapping solid items, greedily: the lowest layer no earlier overlapping
    // item has. Notches and slots are ghosts (pushed back in their own material) and stay out of it.
    const boxes: { box: THREE.Box3; layer: number }[] = []
    for (const pl of layout.items) {
      const node = v.nodes.get(pl.uid)
      const def = getItem(pl.item)
      if (!node || !def) continue
      if (def.notch || def.cutout) {
        setDepthLayer(node, 0)
        continue
      }
      node.obj.updateMatrixWorld(true)
      const box = new THREE.Box3().setFromObject(node.obj).expandByScalar(0.01)
      const used = new Set(boxes.filter((b) => b.box.intersectsBox(box)).map((b) => b.layer))
      let layer = 0
      while (used.has(layer)) layer++
      boxes.push({ box, layer })
      setDepthLayer(node, layer)
    }
    for (const [uid, node] of v.nodes)
      if (!seen.has(uid)) {
        v.items.remove(node.obj)
        v.nodes.delete(uid)
      }

    // Ring round the selection. Several items share no ring (they turn and resize one at a time).
    const group = selected.flatMap((u) => {
      const pl = layout.items.find((i) => i.uid === u)
      return pl && ev.items.some((x) => x.uid === u) ? [pl] : []
    })
    const sel = group.length === 1 ? group[0] : undefined
    const se = sel && ev.items.find((x) => x.uid === sel.uid)
    if (sel && se) {
      const r = Math.hypot(se.posed.w, se.posed.d) / 2 + 10
      v.ring.userData.radius = r
      v.ring.position.set(sel.x, sel.y, ev.foamTop + 0.6)
      v.ring.rotation.set(0, 0, (sel.rot * Math.PI) / 180)
      const [band, grip, dot] = [v.ring.children[0], v.ring.children[1], v.ring.children[2]]
      grip.position.set(r + 1, 0, 0)
      dot.position.set(r + 1, 0, 0.01)
      // The turning band shows with the Rotate toggle (never for round items, which look the same
      // at any turn). Resizable items' handles show whenever the item is selected and editable,
      // Rotate or not.
      const axes = resizeAxes(se.def, sel.pose)
      const round = !!axes && 'round' in axes
      band.visible = grip.visible = dot.visible = ringOn && !round
      v.handles.visible = !!axes && !locked
      v.handles.userData = { w: se.posed.w, d: se.posed.d }
      v.ring.visible = showItems && (band.visible || v.handles.visible)
    } else v.ring.visible = false
  }, [layout, ev, selected, ringOn, showItems, locked])

  useImperativeHandle(
    ref,
    () => ({
      pick(cx, cy) {
        const v = s3.current
        if (!v) return null
        const r = v.renderer.domElement.getBoundingClientRect()
        if (cx < r.left || cx > r.right || cy < r.top || cy > r.bottom) return null
        const ray = new THREE.Raycaster()
        ray.setFromCamera(new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1), live.current.view === '2d' ? v.ortho : v.persp)
        const p = new THREE.Vector3()
        return ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), -live.current.ev.foamTop), p) ? { x: Math.round(p.x * 2) / 2, y: Math.round(p.y * 2) / 2 } : null
      },
      ghost(g) {
        const v = s3.current
        if (!v) return
        const cur = v.ghost.children[0]
        if (!g) {
          if (cur) v.ghost.remove(cur)
          return
        }
        const def = getItem(g.item)
        if (!def) return
        if (!cur || cur.userData.item !== g.item) {
          if (cur) v.ghost.remove(cur)
          const obj = posed(def, 0, itemParams(def)).object.clone()
          obj.userData.item = g.item
          v.ghost.add(obj)
        }
        const p = posed(def, 0, itemParams(def))
        const sink = def.notch ? 10 : Math.min(live.current.ev.thickness, Math.max(1, def.poses[0].sink ? def.poses[0].sink(p.height) : p.height))
        v.ghost.children[0].position.set(g.x, g.y, live.current.ev.foamTop - sink + 0.5)
        if (def.fillsCut) v.ghost.children[0].scale.set(1, 1, sink / Math.max(1e-6, p.height))
      },
      look(angle) {
        const v = s3.current
        if (!v) return
        if (live.current.view === '2d' && angle === 'reset') {
          // Straight above, centred on the base as it first opens, at the fit-the-Systainer zoom.
          v.pan.target.set(0, -5, 0)
          v.ortho.position.set(0, -5, 2000)
          v.ortho.zoom = 1
          v.ortho.updateProjectionMatrix()
          v.pan.update()
          return
        }
        const [el, az] = VIEW_ANGLES[angle]
        const to = framePose(v.persp, live.current.layout.size, live.current.ev.foamTop, el, az)
        // Orbit about the camera's up (Z), in the controls' Y-up frame, as orbitBy does.
        const quat = new THREE.Quaternion().setFromUnitVectors(v.persp.up, new THREE.Vector3(0, 1, 0))
        const from = new THREE.Spherical().setFromVector3(v.persp.position.clone().sub(v.orbit.target).applyQuaternion(quat))
        const dest = new THREE.Spherical().setFromVector3(to.position.clone().sub(to.target).applyQuaternion(quat))
        // The short way round.
        dest.theta = from.theta + THREE.MathUtils.euclideanModulo(dest.theta - from.theta + Math.PI, 2 * Math.PI) - Math.PI
        v.orbit.enableDamping = false
        tween.current = { fromTarget: v.orbit.target.clone(), toTarget: to.target, from, to: dest, k: 0, reset: angle === 'reset' }
        userOrbited.current = true
      },
    }),
    [],
  )

  return <div ref={hostRef} className="c3d-viewer sys-viewer" />
}
