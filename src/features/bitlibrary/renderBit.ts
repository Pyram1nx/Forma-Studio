// Studio rendering for the custom bit preview and gallery. Sweep a ground cross-section
// around the planner's profile and shade the visible faces against the catalogue lighting.
// All distances are in mm until projected. The photos are tip up.
import { coneHeight, type Bit } from '../carve3d/bits'
import { bitProfile, type BitShoulder } from './bitProfile'
export type { BitShoulder } from './bitProfile'

export type BitFinish = 'carbide' | 'gold' | 'black'
export type BitHelix = 'up' | 'down' | 'straight'

/** A brazed cutter's steel body in the user's own colour. */
export interface BitBody {
  /** #rrggbb */
  color: string
  finish: 'matte' | 'polished'
}

export interface BitLook {
  /** Left out for the standard tempered, black-oxide steel. */
  body?: BitBody
  finish?: BitFinish
  helix?: BitHelix
  /** Visual helix angle from the tool axis, in degrees. Omit for the catalogue default. */
  helixAngle?: number
  shoulder?: BitShoulder
}

export interface RenderSize {
  width: number
  height: number
}

export const FULL: RenderSize = { width: 840, height: 720 }
export const THUMB: RenderSize = { width: 420, height: 360 }

const TAU = Math.PI * 2
const clamp = (x: number) => Math.min(1, Math.max(0, x))
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}

// In the SF1-8-6F3 photo consecutive cutting edges are about three
// diameters apart. For three flutes this gives atan(pi / 9) ≈ 19°.
export function defaultHelixAngle(bit: Bit) {
  if (bit.flutes === 3) return 19
  return bit.type === 'taperedball' ? 22 : 30
}

export function lookOf(bit: Bit) {
  const cutter = bit.type === 'flat' || bit.type === 'ball' || bit.type === 'taperedball'
  const spiral = bit.spiral || bit.type === 'taperedball' || (cutter && (bit.id.startsWith('custom-') || bit.subtype.includes('clearing')))
  const brazed = (bit.type === 'ball' && bit.subtype === 'coving') ||
    (bit.type === 'undercut' && (bit.subtype === 'dovetail' || bit.subtype === 't-slot'))
  const helix = brazed ? 'straight' : bit.look?.helix ?? (spiral ? (/down/i.test(bit.subtype) ? 'down' : 'up') : 'straight')
  const body = brazed && /^#[0-9a-f]{6}$/i.test(bit.look?.body?.color ?? '') ? bit.look!.body : undefined
  return {
    body,
    finish: bit.look?.finish ?? 'carbide',
    flutes: bit.subtype === 't-slot' ? Math.max(1, Math.round(bit.flutes ?? 1))
      : Math.max(1, Math.min(6, Math.round(bit.flutes ?? 2))),
    direction: helix === 'up' ? 1 : helix === 'down' ? -1 : 0,
    helixAngle: helix === 'straight' ? 0 : bit.look?.helixAngle ?? defaultHelixAngle(bit),
  }
}

export function framing(bit: Bit, size: RenderSize) {
  // At catalogue scale the 1/4" shank is 68 px wide. Pull back for long/wide bits.
  const shank = bit.shankDiameter ?? bit.diameter
  const scale = Math.min(
    size.height / 720 * (bit.type === 'vbit' ? 13 : 10.7),
    size.height * 0.56 / Math.max(0.1, bit.fluteLength, bit.usableLength ?? 0),
    size.width * 0.26 / Math.max(0.1, bit.diameter, shank),
  )
  const top = bit.subtype === 'dovetail' ? 0.327 : bit.subtype === 't-slot' ? 0.267 : 0.25
  return { scale, top: size.height * top, shank }
}

// A polished cylinder maps incident azimuth to (1 + sin(normal angle)) / 2.
// Sampled green-channel levels across the 1/4" flat, ball and engraving shanks.
// Keep the two edges of the light strip, the narrow flag at 43% and the right rim.
const STUDIO = [
  207, 183, 175, 171, 166, 162, 157, 152, 144, 136, 132, 135, 138, 141, 146, 146,
  123, 104, 142, 188, 217, 204, 217, 211, 166, 86, 70, 63, 60, 58, 57, 57,
  58, 62, 72, 144, 155, 160, 170, 195,
]

function reflection(sinNormal: number) {
  const f = clamp((1 + sinNormal) / 2) * STUDIO.length - 0.5
  const i = Math.max(0, Math.min(STUDIO.length - 2, Math.floor(f)))
  return mix(STUDIO[i], STUDIO[i + 1], clamp(f - i))
}

// Stable, zero-centred grain. Interpolate across grinding marks so they follow a flute.
function noise(x: number, y: number) {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263)
  n = Math.imul(n ^ (n >>> 13), 1274126177)
  return (n ^ (n >>> 16)) / 2147483648
}

function grain(x: number, y: number) {
  const i = Math.floor(x)
  const j = Math.floor(y)
  return mix(
    mix(noise(i, j), noise(i + 1, j), x - i),
    mix(noise(i, j + 1), noise(i + 1, j + 1), x - i),
    y - j,
  )
}

// Cross-section of one pitch. From the cutting edge the rake drops sharply,
// then curves back out through the flute floor, relief facets and polished land.
// Return the fraction of the full groove depth removed at this angle.
function grind(u: number) {
  if (u < 0.12) return 1 - (1 - u / 0.12) ** 2
  if (u < 0.78) {
    const t = (u - 0.12) / 0.66
    return 1 - t * (0.32 + 0.42 * t)
  }
  if (u < 0.94) return mix(0.26, 0.04, (u - 0.78) / 0.16)
  return (1 - u) * (0.04 / 0.06)
}

// Keep the signed distance to the end of the grind for interpolation on a 3D face.
function relief(u: number, fade: number) {
  return grind(u) - fade * (1 + smooth(0.25, 0.04, u))
}

type Look = ReturnType<typeof lookOf>

// Rough ground faces spread the strip reflection into a broad sheen. The narrow
// polished bevel still sees hard edges as it turns through the light.
function cutterLight(u: number, nx: number, theta: number, pitch: number, look: Look, marks: number) {
  const narrow = look.flutes >= 3
  const side = look.direction || 1
  // The wheel leaves a near-planar relief facet behind each cutting edge.
  // Its normal turns with the helix, so the strip sweeps across the entire facet.
  const bevel = theta + (0.86 - u) * pitch
  if (look.flutes === 3 && look.direction) {
    // The deeper pocket is shielded from the key. A narrow, polished
    // facet on its far wall catches the strip as the flute turns.
    if (u < 0.14) return 49 + 18 * Math.abs(nx) + 128 * smooth(0.06, 0, u) + marks * 0.52
    if (u < 0.47) {
      const strip = smooth(0.34, 0.54, theta) * smooth(1.15, 0.88, theta)
      const floor = 53 + 93 * smooth(0.24, 0.46, u) * smooth(1.25, 0.8, theta)
      return mix(floor + marks, 246 + marks * 0.25, strip)
    }
    if (u < 0.79) return 152 + nx * 29 + 23 * Math.cos(13 * nx) - 109 * smooth(0.9, 1.28, theta) + marks
    if (u < 0.94) return 162 + 93 * smooth(0.17, 0.02, Math.abs(bevel - 0.42)) + marks * 0.56
    return 57 + 94 * smooth(0.93, 1, u) + marks * 0.38
  }
  let value: number
  if (u < 0.12) {
    const key = Math.exp(-(((nx + 0.17) / 0.32) ** 2))
    value = 156 + 97 * key - 88 * smooth(0.18, 0.64, nx)
  } else if (u < 0.78) {
    const key = Math.exp(-(((nx - 0.145) / 0.19) ** 2))
    value = 158 - 76 * smooth(-0.4, 0.16, nx) + 152 * key + 84 * smooth(0.63, 1, nx)
    value += 12 * Math.cos(9 * nx) * smooth(-0.18, -0.5, nx)
  } else if (u < 0.94) {
    const light = reflection(Math.sin(bevel * side - 0.26 + 0.04 * (u - 0.86) + marks / 950))
    value = mix(146 + 44 * Math.abs(nx), 1.28 * light - 14, smooth(-0.28, 0, bevel))
    value += 100 * Math.exp(-(((bevel + 0.16) / 0.098) ** 2))
    marks *= 0.38
  } else {
    value = reflection(nx) + 6
  }
  return (narrow ? Math.max(42, (value - 150) * 1.47 + 110) : value) + marks
}

function shaftLight(position: number, x: number, y: number, speckle: number) {
  return reflection(position) * (1 + (grain(x, y / 22) + speckle) * 0.031)
}

function metal(finish: BitFinish, light: number, ch: number, brazed: boolean) {
  const l = Math.max(24, Math.min(253, light))
  if (finish === 'gold') return l * [1.12, 0.86, 0.43][ch] + Math.max(0, l - 207) * [0, 0.45, 1.4][ch]
  if (finish === 'black') return l * [0.42, 0.44, 0.48][ch] + Math.max(0, l - 200) * 1.2
  const warmth = Math.min(1, l / 94, (264 - l) / 31) * (brazed ? 0.32 : 1)
  return ch === 0 ? l + 3.2 * warmth : ch === 1 ? l : l - 8.6 * warmth
}

// The brazed cutters have a textured dark steel body, bright ground
// inserts, and the same polished shank as the solid cutters.

// Project a brazed T-slot insert in pixels. Its broad wing and narrow leg
// share one inner edge across the head/neck step. The single-blade photo
// shows the face of the insert. Opposed blades present their edges instead.
function slotSurface(x: number, y: number, r: number, head: number, neck: number, count: number) {
  const ax = Math.abs(x)
  const single = count === 1
  const onHead = y <= head
  const stemWidth = neck * (x < 0 ? 0.14 : 0.24)
  const face = single ? -x - neck * 0.5 : ax - (neck - stemWidth)
  let blade = face
  // Map each exposed face back to the single insert's lighting coordinates.
  // Even a foreshortened blade should show the full polished gradient.
  let bladeX = single ? -x : ax
  if (!single && !onHead) {
    bladeX = mix(neck * 0.5, neck, clamp(face / stemWidth))
  }
  let dist = r - ax
  if (onHead) {
    const bevel = head * (single ? 0.18 : 0.045)
    const top = single ? 0.07 * head * (1 + x / r) : 0.035 * head * (1 - ax / r)
    const heel = head - 0.04 * head * (1 - ax / r)
    const edge = Math.min(y - top, heel - y)
    // At the two-blade viewing angle the steel boss obscures the middle
    // of each wing. The cutting lip remains visible along its outer edge.
    if (!single) {
      const width = r * (x < 0 ? 0.07 : 0.2)
      const end = width - dist
      blade = Math.min(face, Math.max(end, bevel - edge))
      if (end >= 0) bladeX = mix(neck * 0.5, r, end / width)
    }
    if (single) blade = Math.max(face, Math.min(-x, bevel - y))
    const wing = Math.min(edge, single ? blade : face, dist)
    const stem = Math.min(neck - ax, y - bevel)
    const gap = Math.min(y - bevel, head - y - bevel * 0.72)
    const corner = Math.min(head * 0.09, r * 0.12)
    const boss = dist < corner && gap < corner
      ? corner - Math.hypot(corner - gap, corner - dist) : Math.min(dist, gap)
    dist = Math.max(wing, stem, boss)
  }
  // Additional equally spaced blades are projected onto the visible half
  // of the tool. Back-facing inserts are occluded by the steel.
  if (count > 2) {
    const pitch = TAU / count
    const angle = Math.acos(Math.max(-1, Math.min(1, -x / r)))
    const turn = Math.round(angle / pitch) * pitch
    if (turn > 0 && turn < Math.PI) {
      const halfWidth = Math.min(neck * 0.18, r * pitch * 0.16)
      const offset = x + r * Math.cos(turn)
      const front = halfWidth - Math.abs(offset)
      if (front > blade) {
        blade = front
        bladeX = mix(neck * 0.5, r, clamp(0.5 + offset / (2 * halfWidth)))
      }
    }
  }
  return { dist, blade, bladeX }
}

function slotBladeLight(x: number, h: number, head: number, neck: number, grit: number) {
  const stem = smooth(0.9, 1.06, h / head)
  const land = smooth(0.48, 0.65, x / neck)
  return 53 + 73 * Math.abs(x) - 9 * stem + 19 * (1 - land) + grit * (0.25 + 0.36 * stem)
}

// The cove has two curved carbide inserts. Measure their width along the
// normal of the circle, continuing tangent to the short cylindrical land.
function coveSurface(x: number, h: number, radius: number, length: number, scale: number) {
  const z = Math.max(0, radius - h)
  const inset = radius - Math.hypot(x, z)
  const left = x < -h * 0.06
  const width = radius * (left ? 0.17 + 0.08 * h / length : 0.085)
  const blade = clamp(Math.min(width - inset, length - h) * scale + 0.5)
  const normal = Math.abs(x) / radius
  const land = smooth(0.035, 0.008, inset / radius)
  const inner = smooth(0.7, 0.74, inset / width)
  const light = coveBladeLight(left, normal, land, inner)
  const relief = smooth(0, 0.09, (inset - width) / radius)
  return { blade, light, shadow: 0.65 + 0.35 * relief }
}

function coveBladeLight(left: boolean, normal: number, land: number, inner: number) {
  const strip = Math.exp(-(((normal - 0.72) / 0.18) ** 2))
  return (left ? 116 + 69 * strip : 94 + 102 * normal) + 52 * land - 33 * inner
}

function coveBodyLight(x: number, h: number, length: number, grit: number) {
  if (h > length) return 50 + 34 * Math.abs(x) + grit * 0.55
  const t = h / length
  const rake = x + 0.07 + 0.34 * t
  const band = Math.exp(-(((x - 0.35) / 0.37) ** 2))
  const face = rake < 0 ? 34 + 28 * Math.abs(x) : 53 + 42 * band + 24 * Math.abs(x)
  const bevel = 41 * smooth(0.045, 0, Math.abs(rake)) - 16 * smooth(0.12, 0, Math.abs(rake + 0.13))
  return face + bevel + grit * 0.52 - 18 * smooth(0.91, 1, t)
}

/** The strip light's highlight on a polished body, in line with the one down the shank. */
function strip(x: number) {
  return Math.abs(x) < 0.5 ? smooth(160, 217, reflection(x)) : 0
}

function brazedLight(slot: boolean, x: number, h: number, length: number, profile: ReturnType<typeof bitProfile>, grain: number) {
  const { head, usable, shaftStart } = profile
  // x spans -1..1 across the visible section, h is measured from the tip.
  if (profile.specialty === 'coving') return coveBodyLight(x, h, length, grain)
  const t = h / length
  const collar = clamp((h - usable) / (shaftStart - usable))
  const rim = smooth(0.55, 1, Math.abs(x))
  if (slot) {
    if (h <= head) {
      const lip = smooth(0.74, 0.89, h / head) + smooth(0.26, 0.17, h / head)
      return 55 + 43 * rim + 15 * lip - 14 * smooth(0.2, 0.14, x) + grain * 0.34
    }
    const edge = -0.49 - 0.24 * collar + 0.055 * Math.sin(t * Math.PI)
    if (x < edge) return 77 + 27 * rim - 36 * collar + grain * 0.55
    if (x < edge + 0.15) return 39 + grain * 0.3 + 32 * smooth(0.09, 0.15, x - edge)
    const sheen = Math.exp(-(((x + 0.19) / 0.36) ** 2))
    const facet = x < -0.04 - collar * 0.2 ? 18 * collar : 0
    return 52 + (14 + 31 * collar) * sheen + 55 * rim + grain * 0.4 + facet - 16 * smooth(0.86, 0.92, collar)
  }
  // Tapered silver wings straddle the dark recessed centre. The left
  // cutting face catches the broad key, the right one only a thin rim.
  const left = -0.37 - 0.56 * t * t
  if (t <= 1 && x < left) {
    const bevel = smooth(left - 0.19, left, x)
    const edge = x < left - 0.06 ? 21 * bevel : -16
    return 115 + 40 * rim + edge - 24 * t + grain * 0.4
  }
  if (t <= 1 && x > 0.7) return 57 + 84 * smooth(0.8, 0.91, x) + grain * 0.37
  if (t < 0.085) return (x < 0 ? 123 : 51) + 35 * smooth(0.08, 0, t) + grain * 0.25
  const hotspot = Math.exp(-(((x - 0.04) / 0.34) ** 2))
  const relief = smooth(0.15, 0.62, x)
  return 55 + 27 * hotspot - 27 * relief + 47 * rim + grain * (0.28 + 0.64 * hotspot)
}

function dovetailBody(x: number, h: number, length: number) {
  const t = h / length
  return t > 1 || (t >= 0.085 && x >= -0.37 - 0.56 * t * t && x <= 0.7)
}

// A coloured body. Matte keeps the steel's grain; polished is smooth gloss paint,
// as on coated router bits: the colour stays solid under one highlight. `glint`
// is how brightly the metal shank shines at this screen column, so they line up.
function paintedLight(channel: number, finish: BitBody['finish'], x: number, light: number, grit: number, glint: number) {
  const round = Math.sqrt(Math.max(0, 1 - x * x))
  if (finish === 'polished') {
    const lit = channel * (0.72 + 0.32 * round)
    return lit + (255 - lit) * 0.4 * glint
  }
  return channel * (0.6 + 0.4 * round + (light - grit * 0.4 - 55) / 320) + 7 + grit * 0.45
}

// A V-bit has a flat dark rake face at the tip, then exposed cylindrical
// metal between the two ground reliefs. The boundary follows the cone angle.
function engravingLight(u: number, nx: number, heightPastCone: number, marks: number, shaft: number, wide: number) {
  // The broad face on the 90° engraver reflects the strip across the tip.
  // On the steeper 60° tool the same face is almost entirely in shadow.
  const stripe = 80 * smooth(0.15, 0.015, Math.abs(u - 0.06))
  const facet = mix(52, 126 + stripe, wide)
  if (u < 0.18) return heightPastCone < 0.42 - 1.8 * u ? facet + marks * 0.35 : shaft
  if (u < 0.5) return 108 + 110 * smooth(0.5, 0.96, nx) + marks
  const edge = 50 * smooth(0.92, 0.99, u)
  return 143 - 13 * nx - wide * edge + marks * 0.52
}

interface Section {
  look: Look
  pitch: number
  depth: number
  fade: number
  coneOffset: number | null
  wide: number
  fill: number
}

function groundLight(row: Section, theta: number, u: number, cut: number, marks: number, shaft: number) {
  const { look, pitch, depth, fade, coneOffset, fill } = row
  // Polar surface normal: rotate the radial vector by -atan((dr/dtheta) / r).
  const slope = -depth * (grind(u + 0.0001) - grind(u - 0.0001)) / (0.0002 * pitch)
  const normal = theta - Math.atan2(slope, 1 - depth * cut)
  const nx = Math.sin(normal) * (look.direction || 1)
  if (coneOffset !== null) return engravingLight(u, nx, coneOffset, marks, shaft, row.wide)
  const light = cutterLight(u, nx, theta, pitch, look, marks)
  // The wheel leaves a satin finish where the flute runs out into the shank.
  const satin = mix(light, 153 + marks * 0.65 - 22 * nx, smooth(0, 0.19, fade))
  return mix(0.9 * satin + 7, satin, fill)
}

const HALF_TURN = 192
const STEP = Math.PI / HALF_TURN
const SINE = Float64Array.from({ length: 2 * HALF_TURN + 1 }, (_, i) => Math.sin((i - HALF_TURN) * STEP))
const SAMPLES = 2

export type BitPixels = Uint8ClampedArray<ArrayBuffer>

/** Recycle the unmarked pixels of the previous live preview. */
export interface PreviewFrame {
  bit: Bit
  pixels: BitPixels
}

function threeFluteSpiral(bit: Bit, look: Look) {
  return look.flutes === 3 && bit.type === 'flat' && look.direction !== 0
}

function cutterRunout(bit: Bit, profile: ReturnType<typeof bitProfile>, look: Look) {
  const { usable, shaftStart, shoulder, delta } = profile
  const length = bit.fluteLength
  const radius = Math.max(0.01, bit.diameter / 2)
  if (usable > length) return Math.min(radius * (threeFluteSpiral(bit, look) ? 2 : 0.65), (usable - length) / 2)
  if (delta > 1e-6 && (shoulder === 'straight' || bit.type !== 'taperedball')) return shaftStart - length
  if (bit.type === 'vbit') return radius
  return Math.min((bit.type === 'flat' ? 3.4 : 2) * radius, 0.5 * length)
}

/** The same grinding wheel and helix for the gallery scanlines and the 3D cutter rings.
 * Phase and u are in flute pitches. Heights and radii are in mm from the cutting tip. */
export function bitGrind(bit: Bit) {
  const profile = bitProfile(bit)
  const look = lookOf(bit)
  const pitch = TAU / look.flutes
  const length = bit.fluteLength
  const radius = Math.max(0.01, bit.diameter / 2)
  const engraving = bit.type === 'vbit'
  const tapered = bit.type === 'taperedball'
  const cone = coneHeight(bit)
  const wide = smooth(60, 90, bit.angle ?? 90)
  const threeFlute = threeFluteSpiral(bit, look)
  const runout = cutterRunout(bit, profile, look)
  const helixSlope = Math.tan(look.helixAngle * Math.PI / 180)
  const twistEnd = length + (threeFlute ? runout : 0)
  // Present a cutting edge towards the camera, with the ball nose turned slightly further.
  let phase = look.direction ? 0.4 + (bit.type === 'ball' ? 0.37 : -0.25) / pitch : 0.006
  if (threeFlute) phase += 0.23

  function twistRate(base: number) {
    return helixSlope / (pitch * Math.max(base, radius * 0.35))
  }

  function section(h: number, base: number) {
    const coneOffset = engraving ? (h - cone) / radius : null
    const fade = profile.specialty || h > length + runout ? 1 : clamp((h - length) / Math.max(0.01, runout))
    const nose = bit.type === 'ball' ? smooth(0, radius, h)
      : tapered ? smooth(0, bit.tipRadius ?? radius / 4, h) : 1
    const depth = engraving ? 0.14 : Math.min(tapered ? 0.2 : 0.51, 1 / look.flutes) * mix(0.05, 1, nose)
    const groove = fade === 0 ? grind : (u: number) => Math.max(0, relief(u, fade))
    return { look, pitch, depth, fade, coneOffset, wide, fill: smooth(1.5, 3.175, base), nose, groove }
  }
  return { bit, profile, look, pitch, length, radius, threeFlute, runout, helixSlope, twistEnd, phase, twistRate, section, relief }
}

/** Sample the photo renderer in angle space once, so the 3D view can turn the tool
 * under the same strip lights. Columns cover a full turn (a lip can expose the back
 * of a flute). Rows cover one flute, then the polished shank, satin grind and ends. */
export function bitLighting(cutter: ReturnType<typeof bitGrind>) {
  const { bit, look, profile, length } = cutter
  const width = 192
  const rows = 64
  const height = rows + 3
  const data = new Uint8Array(width * height * 4)
  const row = cutter.section(length, profile.at(length))
  // The actual height of the rake boundary is interpolated on the cone.
  if (row.coneOffset !== null) row.coneOffset = 0
  const cove = profile.specialty === 'coving'
  const paint = look.body && [1, 3, 5].map(i => parseInt(look.body!.color.slice(i, i + 2), 16))
  for (let y = 0; y < height; y++) {
    const u = (y + 0.5) / rows
    const cut = row.groove(u)
    for (let x = 0; x < width; x++) {
      const theta = ((x + 0.5) / width - 0.5) * TAU
      const nx = Math.sin(theta) * (look.direction || 1)
      const shaft = reflection(nx)
      const body = cove && y < rows && u >= 0.08 && u < 0.97
      let light: number
      if (y === rows) light = shaft
      else if (y === rows + 1) light = 153 - 22 * nx
      else if (y === rows + 2) light = 108 + 97 * x / width + 0.23 * (shaft - 135)
      else if (body) light = coveBodyLight(nx, length / 2, length, 0)
      else if (cove) {
        const inset = Math.min(u / 0.08, (1 - u) / 0.03)
        light = coveBladeLight(nx < 0, Math.abs(nx), smooth(0.3, 0, inset), smooth(0.65, 0.8, inset))
      }
      else light = groundLight(row, theta, u, cut, 0, shaft)
      const offset = (y * width + x) * 4
      for (let ch = 0; ch < 3; ch++) {
        const value = body && paint
          ? paintedLight(paint[ch], look.body!.finish, nx, light, 0, strip(nx))
          : metal(cove && (body || y >= rows) ? 'carbide' : look.finish, light, ch, cove && y < rows)
        data[offset + ch] = Math.round(Math.min(255, Math.max(0, value)))
      }
      // The opaque tool leaves the alpha channel free for grain and the size mark.
      if (y >= 32) data[offset + 3] = Math.round(127.5 * (1 + noise(x, y)))
    }
  }
  const mark = sizeMark(bit)
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = 32
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (ctx) {
      ctx.font = '600 24px system-ui, sans-serif'
      ctx.textBaseline = 'middle'
      ctx.fillText(mark.label, 0, 16, width)
      const pixels = ctx.getImageData(0, 0, width, 32).data
      for (let i = 3; i < pixels.length; i += 4) data[i] = pixels[i]
    }
  }
  return { data, width, height, rows, mark }
}

// Past both the shoulder and the flute runout only the polished cylinder
// remains. The extra clearance covers the tip facet on wide, short cutters.
function plainShank(bit: Bit, look: Look) {
  const profile = bitProfile(bit)
  const end = bit.fluteLength + cutterRunout(bit, profile, look)
  return Math.max(profile.shaftStart, end, (bit.shankDiameter ?? bit.diameter) / 2)
}

export function shadePreview(bit: Bit, previous?: PreviewFrame): BitPixels {
  if (!previous) return shadeBit(bit, FULL, true)
  const { bit: old, pixels } = previous
  const { top, scale, shank } = framing(bit, FULL)
  const before = framing(old, FULL)
  let start = 0
  let end = FULL.height
  // Keep only rows that are identical in both frames. A zoom change or
  // specialty cutter invalidates both ends. Include the small shoulder bevel.
  if (bit.type === old.type && bit.type !== 'undercut' && bit.subtype !== 'coving' && old.subtype !== 'coving' &&
      before.scale === scale && before.top === top) {
    const a = lookOf(old)
    const b = lookOf(bit)
    if (old.diameter === bit.diameter && old.angle === bit.angle && old.tipDiameter === bit.tipDiameter &&
        old.tipRadius === bit.tipRadius && JSON.stringify(a) === JSON.stringify(b)) {
      start = Math.max(0, Math.floor(top + scale * Math.min(old.fluteLength, bit.fluteLength)) - 3)
    }
    if (before.shank === shank && a.finish === b.finish) {
      end = Math.min(end, Math.ceil(top + scale * Math.max(plainShank(old, a), plainShank(bit, b))) + 5)
    }
  }
  pixels.fill(0, start * FULL.width * 4, end * FULL.width * 4)
  return renderPixels(bit, FULL, true, pixels, start, end)
}

/** Render on white for pixel comparisons, or with alpha for theme-aware gallery PNGs. */
export function shadeBit(bit: Bit, size: RenderSize = FULL, transparent = false): BitPixels {
  const pixels = new Uint8ClampedArray(size.width * size.height * 4)
  if (!transparent) pixels.fill(255)
  return renderPixels(bit, size, transparent, pixels, 0, size.height)
}

function renderPixels(bit: Bit, size: RenderSize, transparent: boolean, out: BitPixels, startRow: number, endRow: number) {
  const { width: W, height: H } = size
  const { top, scale, shank } = framing(bit, size)
  const cutter = bitGrind(bit)
  const { look, pitch, length, radius, profile, threeFlute } = cutter
  const paint = look.body && [1, 3, 5].map((i) => parseInt(look.body!.color.slice(i, i + 2), 16))
  const engraving = bit.type === 'vbit'
  // A sharp 0° engraving profile collapses to a line. Keep it visible at
  // one pixel without changing the saved tip diameter or cutting geometry.
  const hairline = engraving && bit.angle === 0 && !bit.tipDiameter ? 0.5 / scale : 0
  const grainSlope = look.direction * cutter.helixSlope / Math.tan(Math.PI / 6)
  const { specialty, shaftStart, head, usable } = profile
  const square = !specialty && profile.delta > 1e-6 && profile.shoulder === 'straight'
  const slot = specialty === 't-slot'
  const coving = specialty === 'coving'
  const slotRadius = radius * profile.headProjection
  const direction = look.direction || 1
  const xs = new Float64Array(SINE.length)
  const pixel = 720 / H
  const halo = Math.max(1, 4 / pixel)
  const pad = Math.ceil(halo * 2)
  const cx = W / 2
  let phase = cutter.phase

  for (let py = Math.max(0, Math.floor(top) - pad); py < endRow; py++) {
    for (let sy = 0; sy < SAMPLES; sy++) {
      const y = py + (sy + 0.5) / SAMPLES
      const h = Math.max(0, (y - top) / scale)
      const base = Math.max(hairline, profile.at(h))
      if (base <= 0) continue
      // The tapered cutter has a gentler twist and shallower relief near the narrow tip.
      if (h > 0 && h <= cutter.twistEnd && look.direction) {
        phase += cutter.twistRate(base) / (scale * SAMPLES)
      }
      // Advance the helix even across reused rows to retain the exact phase.
      if (py < startRow) continue
      const phaseAt = (angle: number) => {
        const f = angle / pitch + phase
        return f - Math.floor(f)
      }
      const row = cutter.section(h, base)
      const { fade, nose, depth, groove } = row
      // Below the head and neck a brazed cutter is the same ground cylinder as any other.
      const shaft = h >= shaftStart
      // The wings are slightly turned away from the sensor in the catalogue.
      const projection = specialty === 'dovetail' ? mix(0.88, 1, smooth(length, shaftStart, h))
        : slot && h <= head ? profile.headProjection : 1
      const r = base * scale * projection
      let left = -r
      let right = r
      if (fade < 1) {
        // Sample the back half too. A cutting lip can project past the front
        // silhouette when a deep flute faces the camera.
        left = right = 0
        for (let i = 0; i < xs.length; i++) {
          const u = phaseAt((i - HALF_TURN) * STEP)
          const x = r * (1 - depth * groove(u)) * SINE[i]
          xs[i] = x
          left = Math.min(left, x)
          right = Math.max(right, x)
        }
      }

      // Walk from the centre out. The first intersection at each x is the
      // camera-facing surface, even where one lip occludes the next flute.
      for (const side of [-1, 1]) {
        let i = HALF_TURN
        const dir = side * direction
        const bound = dir > 0 ? right : -left
        const start = side > 0 ? Math.floor(cx) : Math.floor(cx) - 1
        for (let px = start; px >= 0 && px < W && Math.abs(px - cx) < bound + pad; px += side) {
          const screenX = px + 0.5 - cx
          const x = screenX * direction
          let tip = bit.type === 'flat' ? (x + r) * 0.072 : 0
          if (threeFlute) tip = Math.max(0, r * 0.24 - Math.abs(x + r * 0.3) * 0.19)
          if (specialty === 'dovetail') {
            tip = r * (Math.abs(x) < r * 0.18 ? 0.2 : (x < 0 ? 0.05 : 0) + 0.047 * (1 - Math.abs(x / r)))
          }
          let dist = Math.min(bound - Math.abs(x), y - top - tip)
          let blade = 0
          let bladeX = 0
          let bladeLight = 0
          let bodyShade = 1
          if (coving && h <= length) {
            const surface = coveSurface(x / scale, h, radius, length, scale)
            blade = surface.blade
            bladeLight = surface.light
            bodyShade = surface.shadow
          }
          if (slot && h <= length) {
            const surface = slotSurface(x, y - top, r, head * scale, profile.neck * scale, look.flutes)
            dist = surface.dist
            blade = clamp(surface.blade + 0.5)
            bladeX = surface.bladeX
            // Occlusion at the brazed joint and under the overhanging head.
            const joint = smooth(-Math.min(0.1 * r, head * scale * 0.1), 0, surface.blade)
            const underside = h > head ? smooth(head * 1.52, head, h) : 0
            bodyShade = 1 - 0.2 * joint - 0.23 * underside
          } else if (specialty === 'dovetail' && h < length) {
            const corner = Math.min(0.35 * scale, r * 0.15)
            const gap = Math.min(y - top - tip, (length - h) * scale)
            if (gap < corner && r - Math.abs(x) < corner) {
              dist = corner - Math.hypot(corner - gap, corner - r + Math.abs(x))
            }
          }
          const coverage = clamp(dist + 0.5)
          const shadow = coverage < 1 ? 48 * Math.exp(-((Math.max(0, -dist) / halo) ** 2)) : 0
          let light = 0
          let steel = false
          let grit = 0
          let glint = 0
          if (coverage > 0) {
            // Texture in full-size photo coordinates so it stays put in thumbnails.
            const X = screenX * pixel
            const Y = y * pixel
            const speckle = noise(Math.floor(X * 2), Math.floor(Y))
            if (specialty && !shaft) {
              grit = speckle * 16 + grain(X, Y / 5) * 9 + grain(X * 0.5, Y / 40) * 7
              light = brazedLight(slot, x / r, h, length, profile, grit)
              steel = paint !== undefined && (slot || coving || dovetailBody(x / r, h, length))
              if (steel) glint = strip(screenX / (shank / 2 * scale))
              if (blade > 0) {
                if (slot) bladeLight = slotBladeLight(bladeX / (slotRadius * scale), h, head, profile.neck / slotRadius, grit)
                else bladeLight += grit * 0.35
              }
            } else if (fade < 1) {
              // Subpixel edge coverage can place the pixel centre outside the silhouette.
              const target = dir * Math.min(bound, Math.abs(x))
              while (i > 0 && i < xs.length - 1 && dir * (xs[i] - target) < 0) i += dir
              const a = xs[i - dir]
              const b = xs[i]
              const theta = (i - HALF_TURN - dir * (1 - clamp((target - a) / (b - a || 1)))) * STEP
              const u = phaseAt(theta)
              const cut = groove(u)
              if (cut <= 0 || engraving) light = shaftLight(screenX / r, X, Y, speckle)
              if (cut > 0) {
                const travel = grainSlope * Y
                const marks = grain(X + 0.39 * travel, Y / 21) * 16
                  + grain(X + 0.5 * travel, Y / 8) * 9 + speckle * 7
                light = groundLight(row, theta, u, cut, marks, light)
                light = mix(139 + 20 * x / r + speckle * 6, light, nose)
              }
            } else light = shaftLight(screenX / r, X, Y, speckle)
            // Small end facet on a flat cutter.
            const tipDepth = (y - top - tip) / r
            if (bit.type === 'flat' && tipDepth < 0.48 - Math.abs(x / r + 0.1) * 0.87) {
              light = 148 + 58 * x / r + 21 * tipDepth + speckle * 4
            }
            if (square) {
              const gap = (h - usable) * scale * pixel
              // Thin polished edge on the square ledge and a shadow at its root.
              light += gap < 0 ? 30 * smooth(-2, 0, gap) : -38 * smooth(4, 0, gap)
            }
          }
          const o = (py * W + px) * 4
          // Accumulate coverage and black shadow separately from the backdrop.
          // Transparent pixels and antialiased edges must contain no white matte.
          const alpha = coverage + (1 - coverage) * shadow / 255
          const prev = out[o + 3] * SAMPLES / 255
          for (let ch = 0; ch < 3; ch++) {
            const material = steel
              ? paintedLight(paint![ch], look.body!.finish, screenX / r, light, grit, glint)
              : metal(slot || coving ? 'carbide' : look.finish, light, ch, specialty !== null && !shaft)
            const lit = Math.max(0, Math.min(255, blade > 0
              ? mix(material * bodyShade, metal(look.finish, bladeLight, ch, true), blade) : material * bodyShade))
            if (transparent) out[o + ch] = (out[o + ch] * prev + lit * coverage) / (prev + alpha || 1)
            else out[o + ch] -= mix(shadow, 255 - lit, coverage) / SAMPLES
          }
          if (transparent) out[o + 3] = (prev + alpha) * 255 / SAMPLES
        }
      }
    }
  }
  return out
}

// ---- canvas wrapper ------------------------------------------------------

const cache = new Map<string, string>()

/** Overall length changes the etched text only. */
export function shadingKey(bit: Bit, size: RenderSize = FULL): string {
  return JSON.stringify([
    bit.type, bit.subtype, bit.diameter, bit.shankDiameter, bit.fluteLength,
    bit.angle, bit.flutes, bit.tipDiameter, bit.tipRadius, bit.spiral, lookOf(bit), size.width, size.height,
    bit.neckDiameter, bit.headLength, bit.look?.shoulder, bit.usableLength,
  ])
}

/** The rendered bit as a PNG data URL, or null where there is no canvas (tests, SSR). */
export function renderBitDataUrl(bit: Bit, size: RenderSize = FULL): string | null {
  if (typeof document === 'undefined') return null
  const key = shadingKey(bit, size) + ':' + bit.overallLength
  const hit = cache.get(key)
  if (hit) return hit
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  paintBit(ctx, bit, shadeBit(bit, size, true), size)
  const url = canvas.toDataURL('image/png')
  if (cache.size > 120) cache.delete(cache.keys().next().value as string)
  cache.set(key, url)
  return url
}

function sizeMark(bit: Bit) {
  const shank = bit.shankDiameter ?? bit.diameter
  const { specialty, shaftStart } = bitProfile(bit)
  const start = specialty ? shaftStart + shank * 0.85 : (bit.usableLength ?? bit.fluteLength) + shank * 2.1
  const label = `${trim(bit.diameter)}×${trim(bit.overallLength ?? bit.fluteLength)}`
  return { label, start, shank }
}

export function paintBit(ctx: CanvasRenderingContext2D, bit: Bit, pixels: BitPixels, size = FULL) {
  ctx.putImageData(new ImageData(pixels, size.width, size.height), 0, 0)

  // Laser-etched size mark on the shank, like "25.4×63" on Shaper's own bits.
  const { scale, top, shank } = framing(bit, size)
  const shankW = shank * scale
  const { start, label } = sizeMark(bit)
  const startY = top + start * scale
  if (shankW >= 14 && size.height - startY > 0.1 * size.height) {
    ctx.save()
    ctx.translate(size.width / 2 - shankW * 0.09, startY)
    ctx.rotate(Math.PI / 2)
    ctx.font = `600 ${Math.min(size.height / 46, shankW * 0.23)}px system-ui, sans-serif`
    ctx.fillStyle = 'rgba(247, 245, 231, 0.32)'
    ctx.textBaseline = 'middle'
    ctx.fillText(label, 0, 0)
    ctx.restore()
  }
}

const trim = (mm: number) => (Number.isInteger(mm) ? String(mm) : String(Math.round(mm * 100) / 100))
