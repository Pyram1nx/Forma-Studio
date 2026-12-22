import { Quaternion, Vector3 } from 'three'

const x = new Vector3(1, 0, 0)
const y = new Vector3(0, 1, 0)
const home = new Quaternion()
const delta = new Quaternion()

/** Drag relative to the moving rest pose, so settling can take one shortest arc
 * even after combined horizontal and vertical spins or a grab mid-return. */
export class HeroSpin {
  readonly rotation = new Quaternion()
  private yawSpeed = 0
  private pitchSpeed = 0

  stop() {
    this.yawSpeed = this.pitchSpeed = 0
  }

  private rotate(yaw: number, pitch: number) {
    this.rotation.premultiply(delta.setFromAxisAngle(x, pitch))
    this.rotation.multiply(delta.setFromAxisAngle(y, yaw)).normalize()
  }

  drag(yaw: number, pitch: number, dt: number) {
    this.rotate(yaw, pitch)
    this.yawSpeed = yaw / dt
    this.pitchSpeed = pitch / dt
  }

  step(dt: number) {
    if (Math.hypot(this.yawSpeed, this.pitchSpeed) < 0.6) {
      this.stop()
      this.rotation.slerp(home, 1 - Math.exp(-1.6 * dt))
      return
    }
    this.rotate(this.yawSpeed * dt, this.pitchSpeed * dt)
    this.yawSpeed *= Math.exp(-2.2 * dt)
    this.pitchSpeed *= Math.exp(-3 * dt)
  }
}
