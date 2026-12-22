import { FLASH_MS, wipe } from '../ui/caliperInput'
import * as T from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import { lineMaterials } from './hero/heroModels'
import { galleryModel, measurement, type GalleryModelId } from './galleryModels'

// Vertical field in model units. Keep framing stable as parts move apart.
const heights: Record<GalleryModelId, number> = {
  trace: 280, joinery: 3.8, carve: 4.2,
  systainer: 6.1, caliper: 204, tape: 230,
}

export function createShot(id: GalleryModelId) {
  const { object, pose, animate } = galleryModel(id)
  const pivot = new T.Group()
  pivot.add(object)
  if (id === 'systainer' || id === 'joinery') {
    animate?.(2)
    object.position.sub(new T.Box3().setFromObject(object).getCenter(new T.Vector3()))
  }
  const height = heights[id]
  const camera = new T.OrthographicCamera(-height * 0.9, height * 0.9, height / 2, -height / 2, 0.1, height * 6)
  camera.position.z = height * 3
  return {
    pivot, camera,
    update(t: number) {
      animate?.(t)
      pivot.rotation.set(pose.x, pose.y + 0.14 * Math.sin(t * 0.85), pose.z ?? 0)
    },
  }
}

// A single WebGL context serves all the previews. Retain the last frame in each
// canvas so scrolling and pausing need no redraws of the other previews.
export function mountGallery(host: HTMLElement) {
  const renderer = new T.WebGLRenderer({ alpha: true, antialias: true })
  renderer.toneMapping = T.ACESFilmicToneMapping
  const scene = new T.Scene()
  const pmrem = new T.PMREMGenerator(renderer)
  const room = new RoomEnvironment()
  const environment = pmrem.fromScene(room, 0.04)
  room.dispose()
  pmrem.dispose()
  scene.environment = environment.texture
  scene.environmentIntensity = 0.78
  const key = new T.DirectionalLight(0xfff6e8, 2.3)
  key.position.set(-6, 9, 10)
  const rim = new T.DirectionalLight(0xaccaff, 2.2)
  rim.position.set(6, 4, -8)
  scene.add(key, rim, new T.HemisphereLight(0xffffff, 0x564835, 0.6))

  const previews = Array.from(host.querySelectorAll('canvas'), canvas => ({
    canvas, ctx: canvas.getContext('2d')!, id: canvas.dataset.tool as GalleryModelId,
    visible: false, time: 2.6, shot: undefined as ReturnType<typeof createShot> | undefined,
  }))
  const field = host.querySelector<HTMLInputElement>('.gallery-reading input')
  let reveal: ReturnType<typeof wipe>
  function updateField(time: number) {
    if (!field) return
    const { previous, target, sinceSend } = measurement(time)
    const ms = sinceSend * 1000
    field.value = (ms < 0 ? previous : target).toFixed(2)
    if (ms < 0 || ms >= FLASH_MS) {
      reveal?.cleanup()
      reveal = undefined
    } else {
      reveal ??= wipe(field, previous.toFixed(2), true)
      reveal?.seek(ms)
    }
  }

  let frame = 0
  let last = 0
  function schedule() {
    if (!frame && previews.some(preview => preview.visible)) frame = requestAnimationFrame(draw)
  }
  function draw(now: number) {
    frame = 0
    const playing = host.dataset.paused !== 'true'
    if (playing && now - last < 32) return schedule()
    const delta = Math.min(0.06, (now - last) / 1000)
    last = now
    const width = Math.min(960, Math.round(previews[0].canvas.clientWidth * Math.min(devicePixelRatio, 2)))
    if (!width) return
    const height = Math.round(width / 1.8)
    if (renderer.domElement.width !== width) renderer.setSize(width, height, false)
    for (const preview of previews) {
      if (!preview.visible) continue
      const { canvas, ctx } = preview
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width
        canvas.height = height
      }
      preview.shot ??= createShot(preview.id)
      if (playing) preview.time += delta
      const { pivot, camera, update } = preview.shot
      update(preview.time)
      if (preview.id === 'caliper') updateField(preview.time)
      scene.add(pivot)
      renderer.render(scene, camera)
      scene.remove(pivot)
      ctx.globalCompositeOperation = 'copy'
      ctx.drawImage(renderer.domElement, 0, 0)
    }
    if (playing) schedule()
  }

  const intersection = new IntersectionObserver(entries => {
    for (const entry of entries) previews.find(c => c.canvas === entry.target)!.visible = entry.isIntersecting
    schedule()
  })
  for (const { canvas } of previews) intersection.observe(canvas)
  const resize = new ResizeObserver(schedule)
  resize.observe(host)
  const motion = new MutationObserver(schedule)
  motion.observe(host, { attributes: true, attributeFilter: ['data-paused'] })
  return () => {
    intersection.disconnect()
    resize.disconnect()
    motion.disconnect()
    cancelAnimationFrame(frame)
    reveal?.cleanup()
    for (const { shot } of previews) shot?.pivot.traverse(o => {
      if (!(o instanceof T.Mesh || o instanceof T.Line || o instanceof T.Sprite)) return
      o.geometry.dispose()
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (m instanceof LineMaterial) lineMaterials.delete(m)
        if (m instanceof T.SpriteMaterial || (m instanceof T.MeshBasicMaterial && m.map instanceof T.CanvasTexture)) m.map?.dispose()
        m.dispose()
      }
    })
    environment.dispose()
    renderer.dispose()
    renderer.forceContextLoss()
  }
}
