import * as THREE from 'three'
import { cutAway } from './heightfield'
import type { PlacedModel } from './loadModel'
import { sideFrame, type SideId } from './sideAnalysis'
import { DEFAULT_WOOD, type Wood } from './wood'

/** Undo the setup rotation and stack this board back at its height in the blank.
 * The part, the block and every stage then sample the very same piece of wood. */
export function boardFrame(side: SideId, placed: PlacedModel, offsetZ: number) {
  const { fromSide } = sideFrame(side, placed)
  const origin = new THREE.Vector3(...fromSide(0, 0, 0))
  const axis = (x: number, y: number, z: number) => new THREE.Vector3(...fromSide(x, y, z)).sub(origin)
  return new THREE.Matrix4().makeBasis(axis(1, 0, 0), axis(0, 1, 0), axis(0, 0, 1))
    .setPosition(origin.x, origin.y, origin.z + offsetZ)
}

/** The log runs along X. Rotate the board in the log independently of the camera. */
export function grainFrame(wood: Wood, board?: THREE.Matrix4) {
  const m = new THREE.Matrix4().makeRotationZ(-wood.angle * Math.PI / 180)
  if (wood.cut === 'quarter') m.premultiply(new THREE.Matrix4().makeRotationX(Math.PI / 2))
  if (wood.cut === 'end') m.premultiply(new THREE.Matrix4().makeRotationY(Math.PI / 2))
  return board ? m.multiply(board) : m
}

/** One small, filtered noise volume. The wood itself is evaluated in millimetres,
 * without a repeating board image or a UV projection that switches at sharp edges. */
function noiseVolume() {
  const n = 48
  let state = 31971
  const data = new Uint8Array(n ** 3)
  for (let i = 0; i < data.length; i++) {
    state = Math.imul(state, 1664525) + 1013904223
    data[i] = state >>> 24
  }
  const texture = new THREE.Data3DTexture(data, n, n, n)
  texture.format = THREE.RedFormat
  texture.wrapS = texture.wrapT = texture.wrapR = THREE.RepeatWrapping
  texture.magFilter = THREE.LinearFilter
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.needsUpdate = true
  return texture
}

const woodShader = /* glsl */ `
  varying vec3 vTimber;
  varying float vAlong;
  uniform highp sampler3D woodNoise;
  uniform vec3 woodBase, woodGrain, woodOffset;
  uniform vec4 woodGrowth, woodDetail;

  float fibreNoise(vec3 p) {
    return texture(woodNoise, (p + woodOffset) / 48., -0.75).r - .5;
  }

  // Return colour and the fine relief of the vessels, in millimetres.
  vec4 timber() {
    vec3 p = vTimber;
    float spacing = woodGrowth.x, intensity = woodGrowth.y, figure = woodGrowth.z;
    float end = smoothstep(.1, .95, abs(vAlong));
    float pores = woodDetail.x, rays = woodDetail.y, knots = woodDetail.z;
    float footprint = max(length(dFdx(p)), length(dFdy(p)));

    // Knots are branches through the board. The surrounding fibres part and
    // rejoin around each one, even when a pocket cuts through its centre.
    float knot = 0.;
    if (knots > 0.) {
      vec2 cell = (p.xy + p.z * vec2(.21, -.13)) / vec2(124., 79.) + woodOffset.xy;
      vec3 id = vec3(floor(cell), 9.);
      vec2 d = (fract(cell) - .5) * vec2(124., 79.);
      d -= vec2(fibreNoise(id), fibreNoise(id.yzx)) * vec2(39., 12.);
      float r = knots * (10. + 10. * fibreNoise(id.zxy));
      float dist = length(d * vec2(.69, 1.));
      float spread = 1. - smoothstep(0., 2.2 * r, dist);
      p.y -= d.y * spread * .94;
      p.z += spread * r * .34;
      float k = dist / r;
      knot = (1. - smoothstep(.65, 1., k)) * (.72 + .15 * cos(dist * 6.))
           + .44 * (1. - smoothstep(.0, .13, abs(k - .84)));
    }

    // Gently wandering pith and variable ring widths. The cylindrical field
    // creates arches in plain-sawn stock, stripes on quarters and arcs on ends.
    vec3 q = p * vec3(.019, .042, .04);
    vec2 drift = vec2(fibreNoise(q), fibreNoise(q.zxy + 7.3));
    vec2 fine = vec2(fibreNoise(q * 3.8), fibreNoise(q.yzx * 4.2 + 11.));
    vec2 yz = p.yz + figure * (drift * 10. + fine * 1.23);
    yz += vec2(woodOffset.z * .37 - 8., woodGrowth.w + p.x * .034);
    float radius = length(yz);
    float year = radius / spacing;
    year += 1.37 * fibreNoise(vec3(year * .47, .5, 1.)) + figure * .24 * fibreNoise(q * 11.);
    float aa = clamp(fwidth(year), .001, 1.);
    float ring = fract(year);
    float visible = 1. - smoothstep(.22, .82, aa);
    float late = smoothstep(.28, .96, ring) * (1. - smoothstep(.93 - aa * .45, 1., ring));
    float line = 1. - smoothstep(.012, .075 + aa * .5, abs(ring - .91));
    float growth = fibreNoise(vec3(year * .83, 4.5, 12.));
    float bands = mix(.25, .085 + (late * .34 + line * .16) * (1. + growth), visible);

    // Axial fibres and short pores. The same pore is an open dot in end grain
    // and a long broken streak on a face parallel to the grain.
    vec3 fibres = vec3(p.x, yz);
    float streak = fibreNoise(fibres * vec3(.047, 1.45, 1.45));
    float silk = fibreNoise(fibres * vec3(.19, 6.4, 6.4));
    float early = 1. - smoothstep(.0, .35, abs(ring - .16));
    float vessel = smoothstep(.09, .40, -fibreNoise(fibres * vec3(.27, 3.6, 3.6)))
                 * pores * (.28 + .68 * early * visible + .29 * end);
    float ray = smoothstep(.17, .39, fibreNoise(fibres * vec3(.39, 3.2, .14))) * rays;
    float width = .48 * streak + .45 * silk + .26 * drift.x;
    float ink = clamp((bands + width + .58 * vessel - .46 * ray) * intensity + knot, 0., 1.);
    vec3 colour = mix(woodBase, woodGrain, ink);
    colour *= 1. - intensity * (.24 * streak + .21 * silk - .24 * ray + .29 * vessel) - .20 * end - .30 * knot;
    float relief = intensity * (.014 * silk - .026 * vessel + .014 * bands);
    return vec4(colour, relief * (1. - smoothstep(.18, .8, footprint)));
  }
`

const shade = /* glsl */ `
  vec4 timberSample = timber();
  diffuseColor.rgb *= timberSample.rgb;
  roughnessFactor = clamp(woodDetail.w - timberSample.a * 2., .16, 1.);
  // Surface gradient from screen-space derivatives, independent of UVs and tessellation.
  vec3 dxWood = dFdx(-vViewPosition), dyWood = dFdy(-vViewPosition);
  vec3 sWood = cross(dyWood, normal), tWood = cross(normal, dxWood);
  float detWood = dot(dxWood, sWood);
  vec3 gradWood = sWood * dFdx(timberSample.a) + tWood * dFdy(timberSample.a);
  normal = normalize(normal - sign(detWood) * gradWood / max(abs(detWood), 1e-8));
`

/** One set of uniforms shared by the part, both stock faces and the running replay.
 * Adjusting the wood never rebuilds geometry, recompiles shaders or rewinds a cut. */
export function createWood() {
  const noise = noiseVolume()
  const dust = new THREE.Color()
  const uniforms = {
    woodNoise: { value: noise },
    woodFrame: { value: new THREE.Matrix4() },
    woodBase: { value: new THREE.Color() },
    woodGrain: { value: new THREE.Color() },
    woodOffset: { value: new THREE.Vector3() },
    woodGrowth: { value: new THREE.Vector4() },
    woodDetail: { value: new THREE.Vector4() },
  }
  function update(wood: Wood, board?: THREE.Matrix4) {
    const seed = wood.seed
    const roughness = { raw: .87, satin: .52, gloss: .25 }[wood.finish]
    uniforms.woodFrame.value.copy(grainFrame(wood, board))
    uniforms.woodBase.value.set(wood.base)
    uniforms.woodGrain.value.set(wood.grain)
    dust.copy(uniforms.woodBase.value).lerp(uniforms.woodGrain.value, .18)
    uniforms.woodOffset.value.set((seed * 7.36) % 48, (seed * 17.64) % 48, (seed * 23.75) % 48)
    uniforms.woodGrowth.value.set(wood.spacing, wood.contrast / 60, wood.figure / 100, wood.cut === 'end' ? 16 : 68)
    uniforms.woodDetail.value.set(wood.pores / 100, wood.rays / 100, wood.knots / 100, roughness)
  }
  function material(params: THREE.MeshStandardMaterialParameters = {}, through = false) {
    const mat = new THREE.MeshStandardMaterial(params)
    if (through) cutAway(mat)
    const prepare = mat.onBeforeCompile
    mat.customProgramCacheKey = () => through ? 'wood-through' : 'wood'
    mat.onBeforeCompile = (shader, renderer) => {
      prepare.call(mat, shader, renderer)
      Object.assign(shader.uniforms, uniforms)
      shader.vertexShader = 'uniform mat4 woodFrame; varying vec3 vTimber; varying float vAlong;\n' +
        shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
          vTimber = (woodFrame * vec4(position, 1.)).xyz;
          vAlong = (mat3(woodFrame) * normal).x;`)
      shader.fragmentShader = woodShader + shader.fragmentShader.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + shade)
    }
    return mat
  }
  update(DEFAULT_WOOD)
  return { material, update, dust, dispose: () => noise.dispose() }
}
