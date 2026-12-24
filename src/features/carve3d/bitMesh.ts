import * as THREE from 'three'
import { drawnLength } from '../bitlibrary/bitProfile'
import { bitGrind, bitLighting } from '../bitlibrary/renderBit'
import { coneHeight, taperHalfAngle, type Bit } from './bits'

type Cutter = ReturnType<typeof bitGrind>

/** Rings at the actual changes in profile. Spend the extra samples on the spherical
 * tip and the shoulder, leaving the straight parts of the shank as a single span. */
function profileHeights(cutter: Cutter, top: number) {
  const { bit, length, radius, profile, runout } = cutter
  const { usable, shaftStart, shoulder, specialty } = profile
  const heights = new Set([0, length, usable, top])
  const add = (h: number) => { if (h > 0 && h < top) heights.add(h) }
  if (bit.type === 'vbit') add(Math.min(length, coneHeight(bit)))
  if (bit.type === 'ball' || bit.type === 'taperedball') {
    const taper = bit.type === 'taperedball'
    const r = taper ? bit.tipRadius ?? 0.79375 : radius
    const a = taper ? taperHalfAngle(bit) : 0
    for (let i = 1; i <= 12; i++) {
      add(Math.min(length, r * (1 - Math.cos((Math.PI / 2 - a) * i / 12))))
    }
    if (a > 0) add(Math.min(length, r * (1 - Math.sin(a)) + (radius - r * Math.cos(a)) / Math.tan(a)))
  }
  if (!specialty && runout > 0) {
    for (const t of [0.03, 0.1, 0.2, 0.35, 0.5, 0.65, 0.8, 0.93, 1]) add(length + runout * t)
  }
  if (shaftStart > usable) {
    const n = shoulder === 'fillet' || specialty ? 10 : 1
    for (let i = 1; i <= n; i++) add(usable + (shaftStart - usable) * (i / n))
  }
  return [...heights].sort((a, b) => a - b)
}

/** One indexed sweep, in mm, along +Z from the toolpath point. Duplicate the
 * cutting lips so the rake and relief on opposite sides have distinct reflections. */
function bitGeometry(cutter: Cutter) {
  const { bit, profile, pitch, look, length, twistEnd, twistRate } = cutter
  const top = drawnLength(bit)
  const shaft = (bit.shankDiameter ?? bit.diameter) / 2
  const cove = profile.specialty === 'coving'
  const hand = look.direction || 1
  const positions: number[] = []
  const surface: number[] = []
  const indices: number[] = []
  // Sample the rake more closely than the broad flute floor. Always hit the
  // wheel's changes in slope, including the narrow land at the cutting edge.
  const samples = [0, 0.015, 0.04, 0.08, 0.12]
  const floor = Math.ceil(32 / look.flutes)
  for (let i = 1; i < floor; i++) samples.push(0.12 + 0.66 * i / floor)
  samples.push(0.78, 0.86, 0.94, 0.97, 1)
  if (hand > 0) samples.reverse()
  const stride = samples.length
  const size = stride * look.flutes
  let phase = cove ? 0.5 : cutter.phase

  function ring(h: number, plain = false) {
    const base = plain ? shaft : profile.at(h)
    const row = cutter.section(h, base)
    const start = positions.length / 3
    for (let j = 0; j < look.flutes; j++) {
      for (const u of samples) {
        const angle = (j + hand * (phase - u)) * pitch - Math.PI / 2
        let ground = cutter.relief(u, row.fade)
        let r = plain ? shaft : base * (1 - row.depth * Math.max(0, ground))
        let satin = Math.max(1 - row.nose, Math.min(1, row.fade / 0.19))
        if (row.coneOffset !== null) {
          if (u < 0.18) ground = Math.min(ground, 0.42 - 1.8 * u - row.coneOffset)
          satin = 0
        }
        // The end relief falls away behind each lip. The lip and center still reach Z=0.
        let heel = h === 0 && bit.type === 'flat'
          ? Math.min(length, base) * 0.12 * 4 * u * (1 - u) / Math.max(1, cutter.helixSlope) : 0
        if (cove) {
          // Recess the steel along the normal of the ball. Both carbide wings
          // follow the full cutting radius right around the nose.
          if (h <= length) {
            const inset = Math.min(0.18, 0.18 * u / 0.08, 0.09 * (1 - u) / 0.03)
            r *= 1 - inset
            heel = Math.max(0, cutter.radius - h) * inset
          }
          ground = h < profile.shaftStart ? 1 : -1
          satin = 0
        }
        positions.push(r * Math.cos(angle), r * Math.sin(angle), h + heel)
        surface.push(cove && h > length ? 0.5 : u, plain ? -1 : ground, satin)
      }
    }
    if (start === 0) return
    for (let i = 0; i < size; i++) {
      if ((i + 1) % stride === 0) continue
      const a = start - size + i
      const b = start + i
      // Use the short diagonal in the direction of twist.
      if (hand > 0) indices.push(a, a + 1, b, b, a + 1, b + 1)
      else indices.push(a, a + 1, b + 1, a, b + 1, b)
    }
  }

  let z = 0
  for (const h of profileHeights(cutter, top)) {
    // Integrate the pitch on the changing radius of a tapered/ball cutter.
    // Bound the vertex count even for unusually long, thin custom bits.
    while (z < h && z < twistEnd && look.direction) {
      const step = Math.max(twistEnd / 192, 0.14 / (pitch * twistRate(profile.at(z))))
      const next = Math.min(h, z + step)
      phase += (next - z) * twistRate(profile.at((z + next) / 2))
      z = next
      if (z < h) ring(z)
    }
    z = h
    ring(h)
    if (h === profile.usable && profile.shaftStart === h && profile.delta > 0 && h < top) ring(h, true)
  }

  // Hard edges on both ends. The cap's negative satin weight selects the
  // brushed end face without a second material or draw call.
  function cap(first: number, h: number, sign: number) {
    const center = positions.length / 3
    positions.push(0, 0, h)
    surface.push(0, 0, -1)
    for (let i = 0; i < size; i++) {
      const p = (first + i) * 3
      positions.push(positions[p], positions[p + 1], positions[p + 2])
      surface.push(1, sign < 0 ? surface[p] : 0, -1)
      if (i % stride === 0) continue
      const a = center + i
      if (sign > 0) indices.push(center, a, a + 1)
      else indices.push(center, a + 1, a)
    }
  }
  cap(positions.length / 3 - size, top, 1)
  if (profile.at(0) > 0) cap(0, 0, -1)
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('surface', new THREE.Float32BufferAttribute(surface, 3))
  geometry.setIndex(indices)
  return geometry
}

/** Camera-relative strip lights, like the gallery photograph. Only the flute
 * coordinates rotate with the tool, so the polished shaft's highlights stay put. */
function bitMaterial(cutter: Cutter) {
  const { data, width, height, rows, mark } = bitLighting(cutter)
  const cove = cutter.profile.specialty === 'coving'
  const studio = new THREE.DataTexture(data, width, height)
  studio.magFilter = studio.minFilter = THREE.LinearFilter
  studio.wrapS = THREE.RepeatWrapping
  studio.needsUpdate = true
  const material = new THREE.ShaderMaterial({
    uniforms: {
      studio: { value: studio },
      hand: { value: cutter.look.direction || 1 },
      rows: { value: rows },
      mark: { value: new THREE.Vector2(mark.start, mark.shank) },
      coveRadius: { value: cove ? cutter.radius : 0 },
      grit: { value: cove ? (cutter.look.body?.finish === 'polished' ? 0 : 0.055) : 0.12 },
    },
    vertexShader: `
      attribute vec3 surface;
      varying vec3 vSurface, vLocal;
      varying vec2 vRadial;
      void main() {
        vec3 eye = isOrthographic ? vec3(0., 0., 1.) : -modelViewMatrix[3].xyz;
        vec2 axisView = (eye * mat3(modelViewMatrix)).xy;
        if (dot(axisView, axisView) < 1e-10) axisView = vec2(0., -1.);
        axisView = normalize(axisView);
        vRadial = vec2(dot(position.xy, axisView), dot(position.xy, vec2(-axisView.y, axisView.x)));
        vSurface = surface;
        vLocal = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      uniform sampler2D studio;
      uniform float hand, rows, coveRadius, grit;
      uniform vec2 mark;
      varying vec3 vSurface, vLocal;
      varying vec2 vRadial;
      vec3 strip(float x, float row) {
        return texture2D(studio, vec2(x, (row + 0.5) / (rows + 3.))).rgb;
      }
      void main() {
        float angle = atan(vRadial.y, vRadial.x + 1e-8);
        float x = 0.5 - hand * angle / 6.2831853;
        vec3 color = strip(x, rows);
        float edge = clamp(fwidth(vSurface.y) * 0.5, 0.0001, 0.035);
        float cut = smoothstep(-edge, 0., vSurface.y);
        if (vSurface.z < 0.) {
          color = strip(0.5 + 0.49 * sin(angle) * vSurface.x, rows + 2.);
          float facet = vSurface.y / max(0.001, vSurface.x);
          color *= 1. - 0.48 * smoothstep(0., 0.12, facet) * (1. - smoothstep(0.12, 0.65, facet));
          color += 0.13 * smoothstep(0.96, 1., vSurface.x);
        } else if (cut > 0.) {
          if (coveRadius > 0. && (vSurface.x < 0.08 || vSurface.x > 0.97)) {
            x = 0.5 - asin(clamp(vRadial.y / coveRadius, -1., 1.)) / 6.2831853;
          }
          vec3 flute = strip(x, clamp(vSurface.x * rows - 0.5, 0., rows - 1.));
          vec3 ground = mix(flute, strip(x, rows + 1.), vSurface.z);
          color = mix(color, ground, cut);
        }
        // Grinding marks follow the tool, with a much finer finish on the shank.
        // Fade subpixel detail before it can sparkle during fast rotation.
        float detail = 1. - smoothstep(0.08, 0.38, length(fwidth(vLocal)));
        if (detail > 0.) {
          float across = mix(vLocal.x * 0.065, vSurface.x * 0.6, cut);
          float grain = texture2D(studio, vec2(across, 0.51 + 0.47 * fract(vLocal.z * 0.035))).a;
          color += (grain - 0.5) * mix(0.043, grit, cut) * detail;
          vec2 letter = vec2((vLocal.z - mark.x) / mark.y / 0.23 * 24. / 192.,
                             (vLocal.x / mark.y - 0.09) / 0.23 * 24. + 16.);
          if (vLocal.y < 0. && letter.x > 0. && letter.x < 1. && letter.y > 0. && letter.y < 31.) {
            float ink = texture2D(studio, vec2(letter.x, letter.y / (rows + 3.))).a;
            color = mix(color, vec3(0.969, 0.961, 0.906), 0.32 * ink * detail);
          }
        }
        gl_FragColor = sRGBTransferEOTF(vec4(color, 1.));
        #include <colorspace_fragment>
      }`,
  })
  material.addEventListener('dispose', () => studio.dispose())
  return material
}

export function buildBitMesh(bit: Bit) {
  const cutter = bitGrind(bit)
  return new THREE.Mesh(bitGeometry(cutter), bitMaterial(cutter))
}
