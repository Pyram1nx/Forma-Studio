import { radiusAtHeight, type Bit } from '../carve3d/bits'

export type BitShoulder = 'chamfer' | 'fillet' | 'straight'

/** Allow space for a shank in the SVG fallback when overall length is unknown. */
export function drawnLength(bit: Bit) {
  const usable = Math.max(bit.fluteLength, bit.usableLength ?? 0)
  return Math.max(usable, bit.overallLength ?? usable + 20)
}

/** Side profile for gallery images and the animated cutter. The planner still rejects undercuts. */
export function bitProfile(bit: Bit) {
  const radius = bit.diameter / 2
  const shaft = (bit.shankDiameter ?? bit.diameter) / 2
  const length = bit.fluteLength
  const usable = Math.max(length, bit.usableLength ?? 0)
  const specialty = bit.type === 'ball' && bit.subtype === 'coving' ? 'coving'
    : bit.type === 'undercut' && (bit.subtype === 't-slot' || bit.subtype === 'dovetail')
    ? bit.subtype : null
  const head = Math.min(bit.headLength ?? length * 5 / 13, length)
  // The single T-slot blade is turned slightly away from the camera.
  const headProjection = specialty === 't-slot' && (bit.flutes ?? 1) === 1 ? 0.9 : 1
  const neck = Math.min(radius, (bit.neckDiameter ?? bit.diameter * 5 / 10.5) / 2)
  const slope = Math.tan(Math.min(89, Math.max(0, bit.angle ?? 15)) * Math.PI / 180)
  const end = radiusAtHeight(bit, length)
  const delta = Math.abs(end - shaft)
  const shoulder = bit.look?.shoulder ?? (bit.subtype.includes('clearing') ? 'straight' : 'chamfer')
  const transition = shoulder === 'straight' ? 0 : shoulder === 'fillet' ? delta : delta * 1.7
  // The brazed heads have a short collar below the usable cutting length.
  const collar = specialty === 'coving' ? Math.min(shaft, radius * 0.34)
    : specialty === 't-slot' ? 1.9 * shaft : specialty === 'dovetail' ? 0.53 * shaft : transition
  const shaftStart = usable + collar

  function at(h: number) {
    if (h >= shaftStart && h > usable) return shaft
    if (specialty === 'coving') {
      if (h <= length) return radiusAtHeight(bit, h)
      // The brazed wings stop at the flat back of the head. Only the
      // recessed steel boss sweeps down into the cylindrical shank.
      const t = Math.min(1, (h - length) / collar)
      return shaft + (end - shaft) * (1 - Math.sqrt(t)) ** 2
    }
    if (specialty === 't-slot') {
      if (h <= head) return radius
      if (h <= usable) return neck
      const t = (h - usable) / collar
      // Swept neck flares into a small rim, then breaks back to the shank.
      const lip = Math.max(neck, shaft) * 1.15
      return t < 0.88 ? neck + (lip - neck) * (t / 0.88) ** 2 : shaft + (lip - shaft) * (1 - t) / 0.12
    }
    if (specialty === 'dovetail') {
      const r = Math.max(radius * 0.05, radius - Math.min(h, length) * slope)
      return h <= usable ? r : r + (shaft - r) * ((h - usable) / collar) ** 2
    }
    if (h <= length) return radiusAtHeight(bit, h)
    if (h <= usable) return end
    const t = (h - usable) / transition
    // Circular fillet, tangent to the smaller cylinder in either direction.
    const curve = (x: number) => 1 - Math.sqrt(Math.max(0, 1 - x * x))
    const blend = shoulder !== 'fillet' ? t : end < shaft ? curve(t) : 1 - curve(1 - t)
    return end + (shaft - end) * blend
  }
  return { at, head, headProjection, neck, specialty, usable, shaftStart, shoulder, delta }
}

/**
 * Closed side profile in mm, SVG coordinates (x right, y down, tip at y = 0). The right side
 * follows the cutter, shoulder and shank to the overall length; the left side
 * mirrors it.
 */
export function profilePath(bit: Bit): string {
  const L = bit.fluteLength
  const O = drawnLength(bit)
  const shankR = (bit.shankDiameter ?? bit.diameter) / 2
  const N = 48
  const profile = bitProfile(bit)
  const right: [number, number][] = []
  let slotStep = profile.specialty === 't-slot'
  for (let i = 0; i <= N; i++) {
    const h = (L * i) / N
    if (slotStep && h > profile.head) {
      right.push([bit.diameter / 2, -profile.head], [profile.neck, -profile.head])
      slotStep = false
    }
    right.push([profile.at(h), -h])
  }
  const join = Math.min(O, profile.shaftStart)
  if (profile.usable > L) right.push([profile.at(profile.usable), -profile.usable])
  for (let i = 1; i < 16 && join > profile.usable; i++) {
    const h = profile.usable + (join - profile.usable) * i / 16
    right.push([profile.at(h), -h])
  }
  right.push([shankR, -join], [shankR, -O])
  const left = right.slice().reverse().map(([x, y]) => [-x, y] as [number, number])
  // The mirrored side runs from the shank top back down to the tip.
  const pts = [...right, ...left]
  return 'M ' + pts.map(([x, y]) => `${x.toFixed(3)} ${y.toFixed(3)}`).join(' L ') + ' Z'
}
