import { articulatedCaliper } from '../features/systainer/caliper'
import * as T from 'three'
import {
  BUILDERS, dominoTexture,
  systainer, TAPE_R, TAPE_W, tapeRoll, type FeatureId, type HeroModel,
} from './hero/heroModels'

const tau = Math.PI * 2
const ease = T.MathUtils.smoothstep

export type GalleryModelId = Exclude<FeatureId, 'studio' | 'bits'>

/**
 * Three rolls laying tape on an unseen surface. The print is on the outside of the wrap, so the tape
 * has to come over the top of the roll and down behind it to land face up. The roll therefore turns
 * against its direction of travel, held just clear of the surface.
 */
function tape(): HeroModel {
  const object = new T.Group()
  const radius = TAPE_R + 0.12
  const length = tau * radius
  const floor = -radius - 3
  // Side profile of the hanging tape, relative to the roll's axis: off the roll at a tangent, straight
  // down at `slope`, then round a bend on to the surface. Listed from the surface up to the roll.
  const slope = 0.95
  const bend = 32
  const drop = radius * Math.cos(slope) - floor
  const straight = (drop - bend * (1 - Math.cos(slope))) / Math.sin(slope)
  const landing = -radius * Math.sin(slope) - straight * Math.cos(slope) - bend * Math.sin(slope)
  const hanging = bend * slope + straight
  const steps = 24
  const profile = Array.from({ length: steps + 1 }, (_, i) => {
    const a = slope * i / steps
    return { x: landing + bend * Math.sin(a), y: floor + bend * (1 - Math.cos(a)), s: bend * a }
  })
  profile.push({ x: -radius * Math.sin(slope), y: radius * Math.cos(slope), s: hanging })

  const lanes = [-1, 0, 1].map((lane, i) => {
    const roll = tapeRoll()
    const print = dominoTexture(5, length, 10 + 5 * i)
    print.wrapS = T.RepeatWrapping
    // One print for the wrap and the loose tape, so dominoes carry on unbroken where it leaves the roll.
    const material = new T.MeshStandardMaterial({ map: print, roughness: 0.5 })
    ;(roll.children[0] as T.Mesh).material = material
    roll.position.z = -TAPE_W / 2
    // Column 0 is the cut end on the surface; the rest follow `profile`.
    const geometry = new T.PlaneGeometry(1, TAPE_W, profile.length, 1)
    const position = geometry.getAttribute('position')
    const uv = geometry.getAttribute('uv')
    const columns = profile.length + 1
    for (let v = 0; v < position.count; v++) {
      const { x, y } = profile[v % columns - 1] ?? { x: landing - 1, y: floor }
      position.setXYZ(v, x, y, -position.getY(v))
      uv.setY(v, 1 - uv.getY(v))
    }
    geometry.computeVertexNormals()
    const strip = new T.Mesh(geometry, material)
    strip.frustumCulled = false // Its length changes every frame.
    const group = new T.Group()
    group.position.z = lane * 49
    group.add(roll, strip)
    object.add(group)
    return { group, roll, position, uv, columns }
  })
  const reach = 0.87 * length
  const left = -(reach - landing + radius) / 2
  return {
    object, pose: { x: 0.82, y: 0.2 },
    animate(t) {
      lanes.forEach(({ group, roll, position, uv, columns }, i) => {
        const laid = length * (0.47 - 0.4 * Math.cos(t * 0.96 - i * 0.86))
        group.position.x = left + laid - landing
        for (let v = 0; v < position.count; v++) {
          const point = profile[v % columns - 1]
          if (!point) position.setX(v, landing - laid)
          // Measured from the cut end, so the print stays put on the surface.
          uv.setX(v, point ? -(laid + point.s) / length : 0)
        }
        position.needsUpdate = uv.needsUpdate = true
        // Line the wrap's print up with the loose tape's at the point where they part.
        roll.rotation.z = Math.PI + slope + tau * (laid + hanging) / length
      })
    },
  }
}

// Alternate measurements so the previous reading stays put until the next send.
export function measurement(t: number) {
  const phase = t % 5.5
  const wide = t % 11 < 5.5
  const previous = wide ? 24.5 : 68.25
  const target = wide ? 68.25 : 24.5
  const opening = T.MathUtils.lerp(previous, target, ease(phase, 0.3, 1.8))
  return { previous, target, opening, sinceSend: phase - 2.2 }
}

// Lit segments per digit: a top, b/c right, d bottom, e/f left, g middle.
const SEGMENTS = ['abcdef', 'bc', 'abged', 'abgcd', 'fgbc', 'afgcd', 'afgedc', 'abc', 'abcdefg', 'abcdfg']
const LCD_W = 736
const LCD_H = 224

/** The Connected Caliper's LCD in mm mode, traced by eye from Shaper's product photo: tall, slightly
 * slanted seven-segment digits with mitred joints, and the unit small at the lower left. */
function drawLcd(ctx: CanvasRenderingContext2D, reading: string) {
  const w = 80, h = 188, s = 21, gap = 2.5, pitch = 98, slant = 0.1, point = 26
  const mid = h / 2
  const horizontal = [[gap, 0], [w - gap, 0], [w - s - gap, s], [s + gap, s]]
  const vertical = [[0, gap], [s, s + gap], [s, mid - s / 2 - gap], [s / 2, mid - gap], [0, mid - gap - s / 4]]
  const middle = [
    [s / 2 + gap, mid], [s + gap, mid - s / 2], [w - s - gap, mid - s / 2],
    [w - s / 2 - gap, mid], [w - s - gap, mid + s / 2], [s + gap, mid + s / 2],
  ]
  // Each segment is one of three shapes, mirrored across the digit's centre lines.
  const shapes: Record<string, [number[][], boolean, boolean]> = {
    a: [horizontal, false, false], d: [horizontal, false, true], g: [middle, false, false],
    f: [vertical, false, false], b: [vertical, true, false], e: [vertical, false, true], c: [vertical, true, true],
  }

  const glass = ctx.createLinearGradient(0, 0, 0, LCD_H)
  glass.addColorStop(0, '#8fc9b3')
  glass.addColorStop(1, '#a3d8c3')
  ctx.fillStyle = glass
  ctx.fillRect(0, 0, LCD_W, LCD_H)
  ctx.fillStyle = '#0c1512'
  ctx.font = 'bold 40px Arial, sans-serif'
  ctx.textAlign = 'left'
  ctx.fillText('mm', 18, 176)

  ctx.save()
  ctx.transform(1, 0, -slant, 1, 176 + slant * h, (LCD_H - h) / 2)
  const [whole, decimals] = reading.split('.')
  // Four fixed digit cells. The point is oversized and has its own space so it survives at page size.
  ;(whole.padStart(2) + decimals).split('').forEach((digit, cell) => {
    if (digit === ' ') return
    const x0 = cell * pitch + (cell > 1 ? point : 0)
    for (const segment of SEGMENTS[Number(digit)]) {
      const [points, flipX, flipY] = shapes[segment]
      ctx.beginPath()
      for (const [x, y] of points) ctx.lineTo(x0 + (flipX ? w - x : x), flipY ? h - y : y)
      ctx.fill()
    }
  })
  ctx.fillRect(pitch + w + 9, h - point, point, point)
  ctx.restore()
}

function caliper(): HeroModel {
  const { object, slider, send } = articulatedCaliper()
  const buttonY = send.position.y
  const screen = document.createElement('canvas')
  screen.width = LCD_W
  screen.height = LCD_H
  const ctx = screen.getContext('2d')!
  const map = new T.CanvasTexture(screen)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 8
  const lcd = new T.Mesh(new T.PlaneGeometry(46, 14), new T.MeshBasicMaterial({ map, toneMapped: false }))
  lcd.position.set(31, 1.65, 14.9)
  slider.add(lcd)
  object.position.set(-126, -15, 0)
  object.rotation.x = -0.22
  let last = ''
  return {
    object, pose: { x: 0, y: 0.13, z: -0.08 },
    animate(t) {
      const { opening, sinceSend } = measurement(t)
      slider.position.x = opening
      send.position.y = buttonY - 0.85 * Math.sin(Math.PI * ease(sinceSend, -0.14, 0.14))
      const digits = opening.toFixed(2)
      if (last === digits) return
      last = digits
      drawLcd(ctx, digits)
      map.needsUpdate = true
    },
  }
}

export function galleryModel(id: GalleryModelId): HeroModel {
  switch (id) {
    case 'caliper': return caliper()
    case 'tape': return tape()
    case 'systainer': return systainer(true)
    default: return BUILDERS[id]()
  }
}
