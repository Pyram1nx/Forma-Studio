// The home page hero's 3D scene: one floating model per feature, laid out beside the hero text
// (wide screens) or under it (narrow ones). Models drift, shy away from the cursor, grow when
// pointed at, spin when dragged and open their feature when clicked. Each model's label is an
// HTML link the scene moves along with it every frame.
import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { HeroSpin } from './HeroSpin'
import { BUILDERS, lineMaterials, SHAPER_BLUE, type FeatureId, type HeroModel } from './heroModels'

export type { FeatureId }

interface Item {
  id: FeatureId
  model: HeroModel
  holder: THREE.Group
  tilt: THREE.Group
  halo: THREE.Sprite
  label: HTMLElement
  /** Rest position and size, from the layout. */
  base: THREE.Vector3
  radius: number
  phase: number
  delay: number
  hover: number
  push: THREE.Vector2
  spin: HeroSpin
}

export interface HeroSceneOptions {
  /** The hero element: sized, observed, and its text measured so the models keep clear of it. */
  host: HTMLElement
  /** The hero text block. */
  text: HTMLElement
  canvas: HTMLCanvasElement
  labels: Record<FeatureId, HTMLElement>
  order: FeatureId[]
  reducedMotion: boolean
  onOpen: (id: FeatureId) => void
}

const FOV = 30
const CAM_Z = 16

function haloTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')!
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  grad.addColorStop(0, 'rgba(70,120,255,0.9)')
  grad.addColorStop(0.4, 'rgba(44,101,255,0.35)')
  grad.addColorStop(1, 'rgba(44,101,255,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, 128, 128)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

const easeOutBack = (x: number) => {
  const c1 = 1.5
  const c3 = c1 + 1
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2)
}
const clamp01 = (x: number) => Math.min(1, Math.max(0, x))

export class HeroScene {
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  /**
   * The glows behind the models, drawn first as a backdrop with no depth test, so a model spun
   * through its glow's plane never gets the glow painted over it.
   */
  private haloScene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 100)
  private items: Item[] = []
  private opts: HeroSceneOptions
  private w = 1
  private h = 1
  private t = 0
  private last = 0
  private running = false
  /** All models built and their shaders compiled. */
  private ready = false
  private disposed = false
  private visible = true
  private mouse = new THREE.Vector2(-9999, -9999)
  private mouseN = new THREE.Vector2()
  private hovered: Item | null = null
  private drag: { item: Item; x: number; y: number; moved: number; time: number; id: number } | null = null
  private scroll = 0
  private scroller: HTMLElement | null
  private ro: ResizeObserver
  private io: IntersectionObserver
  private ray = new THREE.Raycaster()
  private disposables: { dispose(): void }[] = []

  constructor(opts: HeroSceneOptions) {
    this.opts = opts
    this.renderer = new THREE.WebGLRenderer({ canvas: opts.canvas, antialias: true, alpha: true, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.05
    this.renderer.outputColorSpace = THREE.SRGBColorSpace

    const pmrem = new THREE.PMREMGenerator(this.renderer)
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    pmrem.dispose()
    this.scene.environment = env
    this.scene.environmentIntensity = 0.75
    this.disposables.push(env)

    const key = new THREE.DirectionalLight(0xffffff, 2.2)
    key.position.set(-6, 9, 10)
    const rim = new THREE.DirectionalLight(SHAPER_BLUE, 3.2)
    rim.position.set(8, 3, -8)
    const fill = new THREE.HemisphereLight(0xbfd0ff, 0x1a1208, 0.5)
    this.scene.add(key, rim, fill)

    this.camera.position.set(0, 0, CAM_Z)

    this.scroller = opts.host.closest('.landing')
    this.scroller?.addEventListener('scroll', this.onScroll, { passive: true })
    window.addEventListener('pointermove', this.onPointerMove, { passive: true })
    opts.canvas.addEventListener('pointerdown', this.onPointerDown)
    window.addEventListener('pointerup', this.onPointerUp)
    window.addEventListener('pointercancel', this.onPointerCancel)
    opts.canvas.addEventListener('pointerleave', this.onPointerLeave)
    document.addEventListener('visibilitychange', this.onVisibility)

    this.ro = new ResizeObserver(() => this.resize())
    this.ro.observe(opts.host)
    this.io = new IntersectionObserver(([e]) => {
      this.visible = e.isIntersecting
      this.updateLoop()
    })
    this.io.observe(opts.host)
    this.resize()
    void this.build()
  }

  /**
   * Builds the models one at a time, handing the main thread back between them so the page stays
   * responsive while they load, then compiles their shaders off the main thread (where the browser
   * can) before the first frame, so the entrance doesn't stutter. The loop starts once all is ready.
   */
  private async build() {
    const { opts } = this
    const yieldToPage = () => new Promise<void>((r) => setTimeout(r, 0))
    const halo = haloTexture()
    this.disposables.push(halo)
    for (const [i, id] of opts.order.entries()) {
      await yieldToPage()
      if (this.disposed) return
      const model = BUILDERS[id]()
      // Normalise: centred on its bounds, unit radius.
      const box = new THREE.Box3().setFromObject(model.object)
      const sphere = box.getBoundingSphere(new THREE.Sphere())
      const norm = new THREE.Group()
      norm.add(model.object)
      model.object.position.sub(sphere.center)
      norm.scale.setScalar(1 / sphere.radius)
      const tilt = new THREE.Group()
      tilt.add(norm)
      const holder = new THREE.Group()
      holder.add(tilt)
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, opacity: 0 }))
      this.scene.add(holder)
      this.haloScene.add(sprite)
      this.items.push({
        id,
        model,
        holder,
        tilt,
        halo: sprite,
        label: opts.labels[id],
        base: new THREE.Vector3(),
        radius: 1,
        phase: i * 1.7 + 0.4,
        delay: 0.15 + i * 0.09,
        hover: 0,
        push: new THREE.Vector2(),
        spin: new HeroSpin(),
      })
    }
    for (const it of this.items) {
      it.label.addEventListener('pointerenter', () => this.setHovered(it))
      it.label.addEventListener('pointerleave', () => this.setHovered(null))
      it.label.addEventListener('focus', () => this.setHovered(it))
      it.label.addEventListener('blur', () => this.setHovered(null))
    }
    this.layout()
    try {
      await this.renderer.compileAsync(this.scene, this.camera)
    } catch {
      // Compiling ahead is only an optimisation: the first frame compiles whatever is left.
    }
    if (this.disposed) return
    this.ready = true
    this.updateLoop()
    if (!this.running) this.frame(true)
  }

  // ---------- Layout ----------

  private visibleHeight(z: number) {
    return 2 * (CAM_Z - z) * Math.tan(THREE.MathUtils.degToRad(FOV / 2))
  }

  /** A point in the hero (px) at depth z, in world units. */
  private toWorld(px: number, py: number, z: number, out: THREE.Vector3) {
    const vh = this.visibleHeight(z)
    const vw = vh * (this.w / this.h)
    return out.set((px / this.w - 0.5) * vw, (0.5 - py / this.h) * vh, z)
  }

  private resize() {
    const r = this.opts.host.getBoundingClientRect()
    this.w = Math.max(1, r.width)
    this.h = Math.max(1, r.height)
    this.renderer.setSize(this.w, this.h, false)
    this.camera.aspect = this.w / this.h
    this.camera.updateProjectionMatrix()
    for (const m of lineMaterials) m.resolution.set(this.w, this.h)
    this.layout()
    if (!this.running) this.frame(true)
  }

  private layout() {
    const tr = this.opts.text.getBoundingClientRect()
    const hr = this.opts.host.getBoundingClientRect()
    const wide = getComputedStyle(this.opts.host).getPropertyValue('--hero-layout').trim() !== 'stacked'
    const depths = [0.6, -0.8, 0.3, -0.5, -0.3, 0.8, -0.9, 0.4]
    const jitter = [-0.05, 0.04, -0.02, 0.05, 0.03, -0.04, 0.05, -0.03]
    const slots: { x: number; y: number; r: number }[] = []
    if (wide) {
      // Four columns, two staggered rows, between the text and the right edge.
      const left = tr.right - hr.left + 40
      const right = this.w - Math.max(24, this.w * 0.03)
      const colW = (right - left) / 4
      const rowH = this.h / 2
      const r = Math.min(colW * 0.4, rowH * 0.3, 96)
      for (let i = 0; i < 8; i++) {
        const row = i < 4 ? 0 : 1
        const col = i % 4
        const x = left + (col + 0.5 + (row ? 0.12 : -0.12)) * colW
        const y = (row ? 0.69 : 0.3) * this.h + jitter[i] * rowH
        slots.push({ x, y, r })
      }
    } else {
      // Under the text: rows of four on tablets, a 2 × 4 grid on phones.
      const perRow = this.w >= 640 ? 4 : 2
      const top = tr.bottom - hr.top + (perRow === 2 ? 56 : 24)
      const bottom = this.h - 16
      const rows = Math.ceil(8 / perRow)
      const rowH = (bottom - top) / rows
      const colW = this.w / perRow
      const r = Math.min(colW * (perRow === 2 ? 0.3 : 0.34), rowH * 0.32, 80)
      for (let i = 0; i < 8; i++) {
        const row = Math.floor(i / perRow)
        const inRow = Math.min(perRow, 8 - row * perRow)
        const col = i % perRow
        const x = this.w / 2 + (col - (inRow - 1) / 2) * colW
        const y = top + (row + 0.42) * rowH + jitter[i] * rowH * 0.5
        slots.push({ x, y, r })
      }
    }
    this.items.forEach((it, i) => {
      const s = slots[i]
      const z = depths[i] * (wide ? 1 : 0.4)
      this.toWorld(s.x, s.y, z, it.base)
      it.radius = (s.r * this.visibleHeight(z)) / this.h
      it.label.dataset.side = wide ? 'wide' : 'narrow'
    })
  }

  // ---------- Input ----------

  private onScroll = () => {
    this.scroll = this.scroller?.scrollTop ?? 0
  }

  private localPoint(e: PointerEvent) {
    const r = this.opts.canvas.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top, inside: e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom }
  }

  private pick(x: number, y: number): Item | null {
    const ndc = new THREE.Vector2((x / this.w) * 2 - 1, -(y / this.h) * 2 + 1)
    this.ray.setFromCamera(ndc, this.camera)
    let best: Item | null = null
    let bestD = Infinity
    const s = new THREE.Sphere()
    const hit = new THREE.Vector3()
    for (const it of this.items) {
      // Models are normalised to unit radius, so the holder's scale is the world radius.
      s.set(it.holder.position, it.holder.scale.x * 0.95)
      if (this.ray.ray.intersectSphere(s, hit)) {
        const d = hit.distanceTo(this.camera.position)
        if (d < bestD) {
          bestD = d
          best = it
        }
      }
    }
    return best
  }

  private onPointerMove = (e: PointerEvent) => {
    const p = this.localPoint(e)
    this.mouse.set(p.x, p.y)
    this.mouseN.set((p.x / this.w) * 2 - 1, (p.y / this.h) * 2 - 1)
    if (this.drag && e.pointerId === this.drag.id) {
      const dx = e.clientX - this.drag.x
      const dy = e.clientY - this.drag.y
      const now = performance.now()
      const dt = Math.max(1, now - this.drag.time) / 1000
      this.drag.moved += Math.abs(dx) + Math.abs(dy)
      const it = this.drag.item
      it.spin.drag(dx * 0.012, dy * 0.01, dt)
      this.drag.x = e.clientX
      this.drag.y = e.clientY
      this.drag.time = now
      return
    }
    const overCanvas = e.target === this.opts.canvas
    if (overCanvas && p.inside) this.setHovered(this.pick(p.x, p.y))
    else if (e.target instanceof Node && !this.items.some((it) => it.label.contains(e.target as Node))) this.setHovered(null)
  }

  private onPointerDown = (e: PointerEvent) => {
    const p = this.localPoint(e)
    const it = this.pick(p.x, p.y)
    if (!it) return
    this.drag = { item: it, x: e.clientX, y: e.clientY, moved: 0, time: performance.now(), id: e.pointerId }
    it.spin.stop()
    this.setHovered(it)
    this.opts.canvas.classList.add('is-grabbing')
  }

  private onPointerUp = (e: PointerEvent) => {
    const d = this.drag
    if (!d || e.pointerId !== d.id) return
    this.drag = null
    this.opts.canvas.classList.remove('is-grabbing')
    // A still press is a click: open the feature.
    if (d.moved < 6) this.opts.onOpen(d.item.id)
    else if (performance.now() - d.time > 80) d.item.spin.stop()
  }

  private onPointerCancel = () => {
    this.drag = null
    this.opts.canvas.classList.remove('is-grabbing')
  }

  private onPointerLeave = () => {
    if (!this.drag) this.setHovered(null)
  }

  private setHovered(it: Item | null) {
    if (this.hovered === it) return
    this.hovered?.label.removeAttribute('data-hover')
    this.hovered = it
    it?.label.setAttribute('data-hover', '')
    this.opts.canvas.classList.toggle('is-pointing', !!it)
  }

  private onVisibility = () => this.updateLoop()

  // ---------- Loop ----------

  private updateLoop() {
    const want = this.ready && this.visible && document.visibilityState === 'visible'
    if (want === this.running) return
    this.running = want
    if (want) {
      this.last = performance.now()
      this.renderer.setAnimationLoop(() => this.frame(false))
    } else this.renderer.setAnimationLoop(null)
  }

  private frame(still: boolean) {
    const now = performance.now()
    const dt = still ? 0 : Math.min(0.05, (now - this.last) / 1000)
    this.last = now
    const rm = this.opts.reducedMotion
    this.t += dt
    const t = rm ? 4 : this.t
    const k = (rate: number) => 1 - Math.exp(-rate * dt)

    // Camera follows the cursor a little.
    const cx = this.mouse.x < -9000 ? 0 : this.mouseN.x * 0.7
    const cy = this.mouse.x < -9000 ? 0 : -this.mouseN.y * 0.45
    if (!rm) {
      this.camera.position.x += (cx - this.camera.position.x) * k(2.5)
      this.camera.position.y += (cy - this.camera.position.y) * k(2.5)
    }
    this.camera.lookAt(0, 0, 0)
    this.camera.updateMatrixWorld()

    const unitsPerPx = this.visibleHeight(0) / this.h
    const proj = new THREE.Vector3()
    for (const it of this.items) {
      const e = rm ? 1 : clamp01((this.t - it.delay) / 1.1)
      const appear = rm ? 1 : easeOutBack(e)
      const isHover = this.hovered === it
      it.hover += ((isHover ? 1 : 0) - it.hover) * (dt ? k(10) : 1)

      // Drift, weaker while pointed at.
      const calm = 1 - it.hover * 0.8
      const a = rm ? 0 : it.radius * 0.22 * calm
      const p = it.phase
      const dx = Math.sin(t * 0.37 + p) * a
      const dy = Math.sin(t * 0.53 + p * 1.3) * a * 1.2
      const dz = Math.sin(t * 0.29 + p * 0.7) * a

      // Shy away from the cursor when it comes close but isn't on the model.
      proj.copy(it.base).project(this.camera)
      const sx = (proj.x * 0.5 + 0.5) * this.w
      const sy = (-proj.y * 0.5 + 0.5) * this.h
      const mx = sx - this.mouse.x
      const my = sy - this.mouse.y
      const md = Math.hypot(mx, my)
      const rPx = it.radius / unitsPerPx
      const zone = rPx * 2.4
      const target = new THREE.Vector2()
      if (!isHover && !rm && md < zone && md > 1) {
        const f = (1 - md / zone) * it.radius * 0.35
        target.set((mx / md) * f, (-my / md) * f)
      }
      it.push.lerp(target, dt ? k(4) : 1)

      // Scrolling lifts the models a little faster than the page: depth.
      const lift = this.scroll * unitsPerPx * (0.25 + it.base.z * 0.08)

      it.holder.position.set(it.base.x + dx + it.push.x, it.base.y + dy + it.push.y + lift - (1 - Math.min(1, e * 1.4)) * it.radius, it.base.z + dz)
      const s = it.radius * Math.max(0, appear) * (1 + it.hover * 0.16)
      it.holder.scale.setScalar(s)

      // Spin from dragging, with inertia, easing back to its best side.
      if (this.drag?.item !== it) it.spin.step(dt)
      const wob = rm ? 0 : calm
      it.tilt.rotation.set(
        it.model.pose.x + Math.sin(t * 0.41 + p) * 0.12 * wob,
        it.model.pose.y + Math.sin(t * 0.33 + p * 2) * 0.35 * wob + (rm ? 0 : this.mouseN.x * 0.08),
        (it.model.pose.z ?? 0) + Math.sin(t * 0.27 + p) * 0.05 * wob,
      )
      it.tilt.quaternion.multiply(it.spin.rotation)
      it.model.animate?.(t)

      it.halo.position.copy(it.holder.position)
      it.halo.scale.setScalar(it.radius * 3.4 * Math.max(0, appear))
      it.halo.material.opacity = (0.16 + it.hover * 0.6) * clamp01(e)

      // The label hangs under the model.
      proj.copy(it.holder.position)
      proj.y -= it.radius * 0.86
      proj.project(this.camera)
      const lx = (proj.x * 0.5 + 0.5) * this.w
      const ly = (-proj.y * 0.5 + 0.5) * this.h
      it.label.style.transform = `translate3d(${lx.toFixed(1)}px, ${ly.toFixed(1)}px, 0) translateX(-50%)`
      it.label.style.opacity = rm ? '1' : String(clamp01((this.t - it.delay - 0.35) / 0.6))
    }
    this.renderer.autoClear = true
    this.renderer.render(this.haloScene, this.camera)
    this.renderer.autoClear = false
    this.renderer.clearDepth()
    this.renderer.render(this.scene, this.camera)
  }

  dispose() {
    this.disposed = true
    this.renderer.setAnimationLoop(null)
    this.ro.disconnect()
    this.io.disconnect()
    this.scroller?.removeEventListener('scroll', this.onScroll)
    window.removeEventListener('pointermove', this.onPointerMove)
    this.opts.canvas.removeEventListener('pointerdown', this.onPointerDown)
    window.removeEventListener('pointerup', this.onPointerUp)
    window.removeEventListener('pointercancel', this.onPointerCancel)
    this.opts.canvas.removeEventListener('pointerleave', this.onPointerLeave)
    document.removeEventListener('visibilitychange', this.onVisibility)
    for (const o of [...this.haloScene.children]) if (o instanceof THREE.Sprite) o.material.dispose()
    this.scene.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Sprite) {
        o.geometry.dispose()
        // Shared (cached) materials only lose their GPU copy; three re-uploads them on next use.
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.dispose()
      }
    })
    for (const m of lineMaterials) m.dispose()
    lineMaterials.clear()
    for (const d of this.disposables) d.dispose()
    this.renderer.dispose()
  }
}
