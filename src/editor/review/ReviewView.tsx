// Review in 3D: the design routed into a sheet of wood, shaded like the 3D Carve. It lies over the
// flat Review canvas, which stays on show until the sheet is ready, or where WebGL isn't available.
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { Shape } from '../../model/types'
import { useStore } from '../../state/store'
import { COLORS, hexNum, paintBackdrop } from '../../ui/colors'
import { IconCustomize } from '../../ui/icons'
import WoodCustomize from '../../features/carve3d/WoodCustomize'
import { packWood, readWood, type Wood } from '../../features/carve3d/wood'
import { createWood } from '../../features/carve3d/woodMaterial'
import { requestCut, subscribeCut } from '../geomCache'
import { NumField } from '../Panels'
import { reviewCamera } from './camera'
import { autoThickness, depthSet, sheetGeometry, type SheetCut } from './sheet'
import '../../features/carve3d/carve3d.css'
import './review.css'

/** Where the camera looks from: over the front edge, so the walls and floors show. */
const FROM = new THREE.Vector3(-0.12, -0.65, 1).normalize()

interface View {
  camera: THREE.PerspectiveCamera
  controls: OrbitControls
  sheet: THREE.Group
  timber: ReturnType<typeof createWood>
  wood: THREE.MeshStandardMaterial
  edge: THREE.LineBasicMaterial
  size: THREE.Vector3
  framed: boolean
  fit: () => void
  /** Draw a frame: the view only renders when something changed. */
  redraw: () => void
}

function clear(group: THREE.Group) {
  for (const child of [...group.children]) {
    ;(child as THREE.Mesh).geometry.dispose()
    group.remove(child)
  }
}

/** The design's cuts once all are worked out (a few ms a frame, see geomCache), else null. */
function useCuts(shapes: Shape[]): SheetCut[] | null {
  const [tick, bump] = useReducer((n: number) => n + 1, 0)
  useEffect(() => subscribeCut(bump), [])
  return useMemo(() => {
    void tick
    const cut = shapes.filter((s) => !s.hidden && !s.locked && s.kind !== 'image' && s.cut.type !== 'guide')
    const geoms = cut.map(requestCut)
    if (geoms.some((g) => !g)) return null
    return cut.map((s, i) => ({ swept: geoms[i]!.swept, depth: s.cut.depth })).filter((c) => c.swept.length)
  }, [shapes, tick])
}

export default function ReviewView() {
  const shapes = useStore((s) => s.doc.shapes)
  const units = useStore((s) => s.doc.units)
  const saved = useStore((s) => s.doc.settings.wood)
  const chosen = useStore((s) => s.doc.settings.sheet)
  const { setSheet } = useStore.getState()
  const [draft, setDraft] = useState<Wood | null>(null)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)
  const hostRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<View | null>(null)
  const kept = useMemo(() => readWood(saved), [saved])
  const wood = draft ?? kept
  const cuts = useCuts(shapes)
  const thickness = chosen ?? autoThickness(cuts ?? [], units)
  const unset = cuts?.filter((c) => !depthSet(c.depth)).length ?? 0
  const cancel = useCallback(() => setDraft(null), [])

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true })
    } catch {
      setFailed(true)
      return
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    host.append(renderer.domElement)

    const scene = new THREE.Scene()
    const background = new THREE.Color(COLORS.gray50)
    scene.background = background
    const camera = new THREE.PerspectiveCamera(32, 1, 1, 100000)
    camera.up.set(0, 0, 1)
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true

    // The 3D Carve's light, so a species looks the same in both.
    scene.add(new THREE.AmbientLight(0xffffff, 0.5))
    scene.add(new THREE.HemisphereLight(0xffffff, hexNum(COLORS.ground), 1.0))
    const sun = new THREE.DirectionalLight(0xffffff, 1.4)
    sun.position.set(-1, -2, 3)
    scene.add(sun)

    const grid = new THREE.GridHelper(4000, 160, hexNum(COLORS.gray200), hexNum(COLORS.gridMinor))
    grid.rotation.x = Math.PI / 2
    grid.position.z = -0.5
    // Review and its buttons are light in either appearance (tokens.css).
    paintBackdrop(background, grid, 0)
    scene.add(grid)
    const sheet = new THREE.Group()
    scene.add(sheet)

    const timber = createWood()
    let dirty = true
    const v: View = {
      camera, controls, sheet, timber,
      // Pushed back a little so the crease lines on its edges win the depth test.
      wood: timber.material({ polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }),
      edge: new THREE.LineBasicMaterial({ color: hexNum(COLORS.cutLine), transparent: true, opacity: 0.5 }),
      size: new THREE.Vector3(200, 150, 18),
      framed: false,
      redraw: () => {
        dirty = true
      },
      fit: () => {
        // The nearest distance along FROM that keeps every corner of the board in view.
        const right = new THREE.Vector3().crossVectors(camera.up, FROM).normalize()
        const up = new THREE.Vector3().crossVectors(FROM, right)
        const tanV = Math.tan((camera.fov * Math.PI) / 360) * 0.76 // room for the bars above and below
        const tanH = Math.tan((camera.fov * Math.PI) / 360) * camera.aspect * 0.86
        let dist = 10
        const p = new THREE.Vector3()
        for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) {
          p.set((x * v.size.x) / 2, (y * v.size.y) / 2, (z * v.size.z) / 2)
          dist = Math.max(dist, p.dot(FROM) + Math.max(Math.abs(p.dot(right)) / tanH, Math.abs(p.dot(up)) / tanV))
        }
        controls.target.set(0, 0, v.size.z / 2)
        camera.position.copy(controls.target).addScaledVector(FROM, dist)
        camera.near = dist / 200
        camera.far = dist * 50
        camera.updateProjectionMatrix()
        dirty = true
      },
    }

    const ro = new ResizeObserver(() => {
      const w = Math.max(1, host.clientWidth)
      const h = Math.max(1, host.clientHeight)
      renderer.setSize(w, h)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      dirty = true
    })
    ro.observe(host)
    renderer.setAnimationLoop(() => {
      if (!controls.update() && !dirty) return
      dirty = false
      renderer.render(scene, camera)
    })
    viewRef.current = v
    const handle = {
      fit: v.fit,
      zoomBy: (factor: number) => {
        camera.position.sub(controls.target).divideScalar(factor).add(controls.target)
        dirty = true
      },
    }
    reviewCamera.current = handle

    return () => {
      viewRef.current = null
      if (reviewCamera.current === handle) reviewCamera.current = null
      ro.disconnect()
      renderer.setAnimationLoop(null)
      clear(sheet)
      v.wood.dispose()
      v.edge.dispose()
      timber.dispose()
      grid.geometry.dispose()
      ;(grid.material as THREE.Material).dispose()
      controls.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      renderer.domElement.remove()
    }
  }, [])

  useEffect(() => {
    const v = viewRef.current
    if (!v) return
    v.timber.update(wood)
    v.redraw()
  }, [wood])

  // The board, rebuilt when a cut or the thickness changes. Only the first one frames the camera.
  useEffect(() => {
    const v = viewRef.current
    if (!v || !cuts) return
    clear(v.sheet)
    const { mesh, edges, size } = sheetGeometry(cuts, thickness)
    v.sheet.add(new THREE.Mesh(mesh, v.wood), new THREE.LineSegments(edges, v.edge))
    v.size.copy(size)
    if (!v.framed) {
      v.framed = true
      const host = hostRef.current
      if (host) v.camera.aspect = Math.max(1, host.clientWidth) / Math.max(1, host.clientHeight)
      v.fit()
    }
    v.redraw()
    setReady(true)
  }, [cuts, thickness])

  if (failed) return null
  return (
    <div className={'rv3d c3d-main' + (draft ? ' is-wood' : '') + (ready ? ' is-ready' : '')}>
      <div ref={hostRef} className="c3d-viewer" role="img" aria-label="The design cut into a sheet of wood, in 3D" />
      {draft ? (
        <WoodCustomize
          wood={draft}
          units={units}
          onChange={setDraft}
          onCancel={cancel}
          onDone={() => {
            setSheet({ wood: packWood(draft) })
            setDraft(null)
          }}
        />
      ) : (
        <div className="rv3d-bar">
          {unset > 0 && (
            <span className="rv3d-note">
              {unset} cut{unset === 1 ? ' has' : 's have'} no depth yet, shown as a light mark. Set it in Plan.
            </span>
          )}
          <div className="rv3d-bar__row">
            <span>Sheet</span>
            <NumField
              label="Sheet thickness"
              value={thickness}
              units={units}
              onCommit={(mm) => mm > 0 && setSheet({ sheet: mm })}
              onClear={() => setSheet({ sheet: undefined })}
            />
            <button type="button" className="ss-btn" onClick={() => setDraft(wood)}>
              <IconCustomize size={16} />
              Wood
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
