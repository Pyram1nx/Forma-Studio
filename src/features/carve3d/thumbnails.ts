// Small still renders of a mesh for the layer / side tiles over the 3D view. One offscreen
// renderer is shared by every tile (a WebGL context per tile would run out fast); each render
// is read back as a data URL and the scene is cleared again.
import * as THREE from 'three'
import { COLORS } from '../../ui/colors'
import { DEFAULT_WOOD, type Wood } from './wood'
import { createWood } from './woodMaterial'

let shared: { renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera; timber: ReturnType<typeof createWood>; material: THREE.MeshStandardMaterial } | null = null

function setup(size: number, height = size) {
  if (!shared) {
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
    renderer.setPixelRatio(1)
    const scene = new THREE.Scene()
    scene.add(new THREE.AmbientLight(0xffffff, 0.6))
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8a7a66, 0.9))
    const sun = new THREE.DirectionalLight(0xffffff, 1.5)
    sun.position.set(-1, -2, 3)
    scene.add(sun)
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100000)
    camera.up.set(0, 0, 1)
    const timber = createWood()
    shared = { renderer, scene, camera, timber, material: timber.material({ side: THREE.DoubleSide }) }
  }
  shared.renderer.setSize(size, height, false)
  return shared
}

/** All chooser tiles share one render target and one readback. The same shader as the
 * viewer draws a face of each sample at a fixed scale, so ring spacing is comparable. */
export function woodSamples(woods: Wood[]) {
  const w = 192, h = 88
  const cols = 4
  const rows = Math.ceil(woods.length / cols)
  const { renderer, scene, timber, material } = setup(cols * w, rows * h)
  const camera = new THREE.OrthographicCamera(-48, 48, 22, -22, 1, 200)
  camera.position.z = 100
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(96, 44), material)
  scene.add(plane)
  renderer.setScissorTest(true)
  try {
    woods.forEach((wood, i) => {
      const x = (i % cols) * w
      const y = (rows - 1 - Math.floor(i / cols)) * h
      renderer.setViewport(x, y, w, h)
      renderer.setScissor(x, y, w, h)
      timber.update(wood)
      renderer.render(scene, camera)
    })
    return { url: renderer.domElement.toDataURL('image/webp', .93), rows, cols }
  } finally {
    scene.remove(plane)
    plane.geometry.dispose()
    renderer.setScissorTest(false)
    renderer.setViewport(0, 0, cols * w, rows * h)
  }
}

/**
 * Render a mesh (triangle soup, or indexed with `indices`) from the 3D view's usual angle,
 * framed to fit. `finished` shades it as wood, otherwise as the grey model.
 * WebP is far smaller, for a picture that is kept (a browser that can't write it gives PNG).
 */
export function renderThumbnail(positions: Float32Array, indices: Uint32Array | null, finished: boolean, size = 128, type: 'image/png' | 'image/webp' = 'image/png', wood = DEFAULT_WOOD): string {
  if (positions.length < 9) return ''
  const { renderer, scene, camera, timber, material } = setup(size * 2)
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  if (indices) geo.setIndex(new THREE.BufferAttribute(indices, 1))
  geo.computeVertexNormals()
  geo.computeBoundingSphere()
  if (finished) timber.update(wood)
  const mat = finished ? material : new THREE.MeshStandardMaterial({ color: COLORS.meshGrey, roughness: 0.75, side: THREE.DoubleSide })
  const mesh = new THREE.Mesh(geo, mat)
  scene.add(mesh)
  const s = geo.boundingSphere!
  const r = Math.max(s.radius, 1)
  const dir = new THREE.Vector3(1.1, -1.6, 1.2).normalize()
  const dist = r / Math.sin(((camera.fov / 2) * Math.PI) / 180)
  camera.position.copy(s.center).addScaledVector(dir, dist * 1.02)
  camera.near = dist / 100
  camera.far = dist * 10
  camera.lookAt(s.center)
  camera.updateProjectionMatrix()
  renderer.render(scene, camera)
  const url = renderer.domElement.toDataURL(type, 0.8)
  scene.remove(mesh)
  geo.dispose()
  if (!finished) mat.dispose()
  return url
}

/** Free the shared renderer (when the 3D Carve dialog closes). */
export function disposeThumbnails() {
  if (!shared) return
  shared.material.dispose()
  shared.timber.dispose()
  shared.renderer.dispose()
  shared.renderer.forceContextLoss()
  shared = null
}
