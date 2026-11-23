// The selected item's outline: its silhouette as seen from the camera, traced on screen.
//
// The item is drawn alone, flat white, into a mask (whole, ignoring whatever stands in front of
// it), and a full-screen pass then paints the pixels just *outside* the mask that lie within the
// line width of it. So the line follows only the projected shape's outer edge — it can never run
// into the shape, whatever the item's creases, holes or steps — and it looks the same from any
// angle, in 3D and from straight above.
import * as THREE from 'three'

/** Layer the selected item's meshes join for the mask pass (layer 0 keeps them in the scene). */
const LAYER = 7
/** Longest reach the shader loops to, device pixels (the line width is clamped to it). */
const MAX_R = 8
/** Directions sampled round each pixel. */
const DIRS = 32

const vertexShader = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`

const fragmentShader = /* glsl */ `
uniform sampler2D uMask;
uniform vec2 uTexel;
uniform float uRadius;
uniform vec3 uColor;
varying vec2 vUv;
void main() {
  float inside = texture2D(uMask, vUv).r;
  if (inside > 0.999) discard;
  // The nearest covered pixel within reach, its coverage faded over the line's last pixel (the
  // mask is multisampled, so its edge pixels carry part coverage: the line comes out smooth).
  float a = 0.0;
  for (int i = 0; i < ${DIRS}; i++) {
    float ang = float(i) * ${(Math.PI * 2) / DIRS};
    vec2 dir = vec2(cos(ang), sin(ang)) * uTexel;
    for (int j = 1; j <= ${MAX_R}; j++) {
      float d = float(j);
      if (d > uRadius + 0.5) break;
      a = max(a, texture2D(uMask, vUv + dir * d).r * clamp(uRadius + 0.5 - d, 0.0, 1.0));
    }
  }
  // Only outside the shape: where the mask is part covered the line gives way to the item.
  a *= 1.0 - inside;
  if (a <= 0.0) discard;
  gl_FragColor = vec4(uColor, a);
}`

export interface SelectionOutline {
  /** Outline `objs` (none: nothing) over what `renderer` has just drawn of `scene` from `cam`. */
  draw(scene: THREE.Scene, cam: THREE.Camera, objs: readonly THREE.Object3D[]): void
  dispose(): void
}

/** `color` is written to the screen as is (sRGB hex); `width` is the line width in CSS pixels. */
export function selectionOutline(renderer: THREE.WebGLRenderer, color: number, width = 2.5): SelectionOutline {
  const mask = new THREE.WebGLRenderTarget(1, 1, { samples: 4 })
  const maskMat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide })
  const lineMat = new THREE.ShaderMaterial({
    uniforms: {
      uMask: { value: mask.texture },
      uTexel: { value: new THREE.Vector2() },
      uRadius: { value: 1 },
      uColor: { value: new THREE.Vector3(((color >> 16) & 255) / 255, ((color >> 8) & 255) / 255, (color & 255) / 255) },
    },
    vertexShader,
    fragmentShader,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  })
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), lineMat)
  quad.frustumCulled = false
  const quadScene = new THREE.Scene()
  quadScene.add(quad)
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)

  let tagged: readonly THREE.Object3D[] = []
  const tag = (os: readonly THREE.Object3D[], on: boolean) => {
    for (const o of os) o.traverse((c) => (on ? c.layers.enable(LAYER) : c.layers.disable(LAYER)))
  }

  const buf = new THREE.Vector2()
  const box = new THREE.Box3()
  const one = new THREE.Box3()
  const v = new THREE.Vector3()
  const clear = new THREE.Color()

  /** The items' on-screen bounds (CSS px, y up), padded by the line; null when off screen. */
  const screenRect = (objs: readonly THREE.Object3D[], cam: THREE.Camera, w: number, h: number, pad: number): [number, number, number, number] | null => {
    box.makeEmpty()
    for (const o of objs) box.union(one.setFromObject(o))
    if (box.isEmpty()) return null
    let x0 = Infinity
    let y0 = Infinity
    let x1 = -Infinity
    let y1 = -Infinity
    for (let i = 0; i < 8; i++) {
      v.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z)
      // A corner at or behind the camera's near plane doesn't project: take the whole view.
      if ((cam as THREE.PerspectiveCamera).isPerspectiveCamera && v.clone().applyMatrix4(cam.matrixWorldInverse).z > -(cam as THREE.PerspectiveCamera).near) return [0, 0, w, h]
      v.project(cam)
      x0 = Math.min(x0, v.x)
      x1 = Math.max(x1, v.x)
      y0 = Math.min(y0, v.y)
      y1 = Math.max(y1, v.y)
    }
    const l = Math.max(0, Math.floor((x0 * 0.5 + 0.5) * w - pad))
    const b = Math.max(0, Math.floor((y0 * 0.5 + 0.5) * h - pad))
    const r = Math.min(w, Math.ceil((x1 * 0.5 + 0.5) * w + pad))
    const t = Math.min(h, Math.ceil((y1 * 0.5 + 0.5) * h + pad))
    return r > l && t > b ? [l, b, r - l, t - b] : null
  }

  return {
    draw(scene, cam, objs) {
      if (objs.length !== tagged.length || objs.some((o, i) => o !== tagged[i])) {
        tag(tagged, false)
        tag(objs, true)
        tagged = [...objs]
      }
      if (!objs.length) return
      const dpr = renderer.getPixelRatio()
      renderer.getDrawingBufferSize(buf)
      const cssW = buf.x / dpr
      const cssH = buf.y / dpr
      const rect = screenRect(objs, cam, cssW, cssH, width + 2)
      if (!rect) return
      if (mask.width !== buf.x || mask.height !== buf.y) mask.setSize(buf.x, buf.y)

      // Mask: the item alone, flat, on a cleared target. No shadow pass for it.
      const saved = {
        background: scene.background,
        override: scene.overrideMaterial,
        layers: cam.layers.mask,
        alpha: renderer.getClearAlpha(),
        target: renderer.getRenderTarget(),
        autoClear: renderer.autoClear,
        shadows: renderer.shadowMap.autoUpdate,
      }
      renderer.getClearColor(clear)
      scene.background = null
      scene.overrideMaterial = maskMat
      cam.layers.set(LAYER)
      renderer.shadowMap.autoUpdate = false
      renderer.autoClear = true
      renderer.setRenderTarget(mask)
      renderer.setClearColor(0x000000, 0)
      renderer.render(scene, cam)
      scene.background = saved.background
      scene.overrideMaterial = saved.override
      cam.layers.mask = saved.layers
      renderer.setClearColor(clear, saved.alpha)

      // The line, over the frame already drawn, only round the item.
      renderer.setRenderTarget(saved.target)
      renderer.autoClear = false
      lineMat.uniforms.uTexel.value.set(1 / buf.x, 1 / buf.y)
      lineMat.uniforms.uRadius.value = Math.min(MAX_R - 0.5, width * dpr)
      renderer.setScissor(...rect)
      renderer.setScissorTest(true)
      renderer.render(quadScene, quadCam)
      renderer.setScissorTest(false)
      renderer.autoClear = saved.autoClear
      renderer.shadowMap.autoUpdate = saved.shadows
    },
    dispose() {
      tag(tagged, false)
      tagged = []
      mask.dispose()
      maskMat.dispose()
      lineMat.dispose()
      quad.geometry.dispose()
    },
  }
}
