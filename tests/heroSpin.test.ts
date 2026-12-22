import { expect, it } from 'vitest'
import { MathUtils, Quaternion } from 'three'
import { HeroSpin } from '../src/landing/hero/HeroSpin'

it.each([[350, 0], [0, -350], [-710, 720], [350, -350], [160, 170]])(
  'returns directly from yaw %i and pitch %i without unwinding',
  (yaw, pitch) => {
    const spin = new HeroSpin()
    const home = new Quaternion()
    spin.drag(MathUtils.degToRad(yaw), MathUtils.degToRad(pitch), 1)
    spin.stop()
    const distance = spin.rotation.angleTo(home)
    let travel = 0
    for (let i = 0; i < 300; i++) {
      const before = spin.rotation.clone()
      spin.step(1 / 60)
      travel += before.angleTo(spin.rotation)
    }
    expect(travel).toBeCloseTo(distance, 2)
    expect(spin.rotation.angleTo(home)).toBeLessThan(0.002)
  },
)
