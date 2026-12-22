// Still pictures of the hero models, for the home page sections that have no photo (Joinery,
// Systainer Insert, Tape Generator). Rendered once in the browser, lit as in the hero, on a
// transparent background the section's frame shows through. One offscreen renderer (and one
// lighting environment) serves every still, rather than a WebGL context each.
import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { BUILDERS, SHAPER_BLUE, type FeatureId } from './heroModels'

interface Stage {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
}

let stage: Stage | null = null
let queue = Promise.resolve()
let idleTimer = 0

function getStage(): Stage {
  if (stage) return stage
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.05
  renderer.outputColorSpace = THREE.SRGBColorSpace
  const scene = new THREE.Scene()
  const pmrem = new THREE.PMREMGenerator(renderer)
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
  pmrem.dispose()
  scene.environmentIntensity = 0.75
  const key = new THREE.DirectionalLight(0xffffff, 2.2)
  key.position.set(-6, 9, 10)
  const rim = new THREE.DirectionalLight(SHAPER_BLUE, 3.2)
  rim.position.set(8, 3, -8)
  scene.add(key, rim, new THREE.HemisphereLight(0xbfd0ff, 0x1a1208, 0.5))
  stage = { renderer, scene }
  return stage
}

/** Free the renderer once no still has been asked for in a while; the next one makes it again. */
function releaseSoon() {
  clearTimeout(idleTimer)
  idleTimer = window.setTimeout(() => {
    if (!stage) return
    stage.scene.environment?.dispose()
    stage.renderer.dispose()
    stage.renderer.forceContextLoss()
    stage = null
  }, 5000)
}

/** Wait for a quiet moment, so a still never lands in the middle of a scroll. */
const idle = () =>
  new Promise<void>((r) => ('requestIdleCallback' in window ? requestIdleCallback(() => r(), { timeout: 600 }) : setTimeout(r, 50)))

function draw(id: FeatureId, w: number, h: number): Promise<Blob | null> {
  const { renderer, scene } = getStage()
  renderer.setSize(w, h, false)
  const model = BUILDERS[id]()
  model.animate?.(2.2)
  const sphere = new THREE.Box3().setFromObject(model.object).getBoundingSphere(new THREE.Sphere())
  model.object.position.sub(sphere.center)
  const norm = new THREE.Group()
  norm.add(model.object)
  norm.scale.setScalar(1 / sphere.radius)
  norm.rotation.set(model.pose.x, model.pose.y, model.pose.z ?? 0)
  scene.add(norm)

  const camera = new THREE.PerspectiveCamera(30, w / h, 0.1, 100)
  // Fit the unit sphere to the frame's shorter side, with a little room.
  const fit = Math.min(1, w / h)
  camera.position.set(0, 0, 1.08 / Math.sin(THREE.MathUtils.degToRad(15)) / fit)
  camera.lookAt(0, 0, 0)
  renderer.render(scene, camera)

  scene.remove(norm)
  norm.traverse((o) => {
    if (o instanceof THREE.Mesh) o.geometry.dispose()
  })
  // WebP keeps the transparency at a fraction of a PNG's size, and encodes off the main thread.
  return new Promise((r) => renderer.domElement.toBlob(r, 'image/webp', 0.92))
}

/** An object URL of the feature's model, w × h CSS pixels. Stills render one at a time. */
export function renderStill(id: FeatureId, w: number, h: number): Promise<string> {
  const job = queue.then(async () => {
    await idle()
    const blob = await draw(id, w, h)
    releaseSoon()
    if (!blob) throw new Error('Still could not be encoded')
    return URL.createObjectURL(blob)
  })
  queue = job.then(
    () => undefined,
    () => undefined,
  )
  return job
}
