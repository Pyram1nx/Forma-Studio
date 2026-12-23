// Drag a number field's units text left / right to slide its value. Shift slows the slide tenfold, a
// right-click puts the old value back, and a mouse drag carries on past the edge of the screen.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { takeScrubSnapshot } from '../state/scrubRestore'

/** Pointer travel before a press on the units counts as a drag. */
const THRESHOLD_PX = 3
export const FINE_FACTOR = 0.1
/** How close to the side of the window the cursor gets before a mouse drag locks the pointer. */
const EDGE_PX = 24
/** Locked movement above this in one event is a browser glitch, not a hand. */
const MAX_LOCKED_PX = 200
/** A sudden turn-around faster than this is one too. */
const MAX_REVERSAL_PX = 50

export interface ScrubStep {
  /** Change in value per pixel of pointer travel. */
  perPx: number
  /** The value is rounded to multiples of this (and of a tenth of it while Shift is held). */
  quantum: number
  /** Multiples the value jumps between while Ctrl / Cmd is held. */
  snap?: number
}

/** Steps by what the field holds, in the units it shows. */
export function scrubStep(unit: 'mm' | 'in' | 'angle' | 'count' | 'ratio' | ''): ScrubStep {
  if (unit === 'in') return { perPx: 0.01, quantum: 0.01 }
  if (unit === 'angle') return { perPx: 1, quantum: 1, snap: 5 }
  if (unit === 'count') return { perPx: 0.1, quantum: 1 }
  if (unit === 'ratio') return { perPx: 0.02, quantum: 0.01 }
  return { perPx: 0.5, quantum: 0.5 }
}

/** Pointer travel as it counts towards the value: a tenth while Shift is held. */
export const scrubTravel = (dx: number, fine: boolean) => dx * (fine ? FINE_FACTOR : 1)

/**
 * One frame of a drag. `raw` is the unrounded running value, so slow movements add up and Shift can be
 * pressed or released mid-drag without the value jumping. Whole-number fields have no finer quantum.
 * `snap` (Ctrl / Cmd held) rounds to the step's own snap, where it has one.
 */
export function scrubMove(raw: number, travel: number, fine: boolean, step: ScrubStep, snap = false): { raw: number; value: number } {
  const next = raw + travel * step.perPx
  const q = snap && step.snap ? step.snap : fine && step.quantum !== 1 ? step.quantum * FINE_FACTOR : step.quantum
  return { raw: next, value: +(Math.round(next / q) * q).toFixed(6) }
}

/** The cursor is heading into a side of the window, where it would soon stop moving. */
export const atEdge = (x: number, dx: number, width: number) => (dx > 0 && x >= width - EDGE_PX) || (dx < 0 && x <= EDGE_PX)

/**
 * Pointer travel to count for one locked movement. Chrome on Windows now and then reports a jump of
 * hundreds of pixels, often backwards, while the pointer is locked; `prev` is the movement before it.
 */
export function lockedDx(movement: number, prev: number): number {
  const size = Math.abs(movement)
  if (size > MAX_LOCKED_PX || (size > MAX_REVERSAL_PX && movement * prev < 0)) return 0
  return movement
}

/**
 * A size slid to `v` on a field that shows negative sizes as a mirrored shape: `sign` is the side of zero
 * it was on. Returns the size to apply, the new side, and whether the shape has to flip.
 */
export function mirrorSlide(v: number, sign: 1 | -1): { size: number; sign: 1 | -1; flip: boolean } {
  const next = v < 0 ? -1 : v > 0 ? 1 : sign
  return { size: Math.abs(v), sign: next, flip: next !== sign }
}

/** Where the drawn cursor sits after travelling to `x`: off one side of the window it comes back on the other. */
export const wrapX = (x: number, width: number) => ((x % width) + width) % width

/** After a right-click cancels a drag, keep its context menu from opening. */
function swallowContextMenu() {
  const swallow = (e: Event) => {
    e.preventDefault()
    e.stopPropagation()
  }
  const released = (e: PointerEvent) => {
    if (e.buttons) return
    window.removeEventListener('pointerup', released, true)
    window.removeEventListener('pointermove', released, true)
    // The menu event follows the button's release.
    setTimeout(() => window.removeEventListener('contextmenu', swallow, true), 50)
  }
  window.addEventListener('contextmenu', swallow, true)
  window.addEventListener('pointerup', released, true)
  window.addEventListener('pointermove', released, true)
}

let continuing = false
/** True while a drag applies a change that belongs to the undo step its first change made. */
export const inScrubContinuation = () => continuing

export interface ScrubOptions {
  /** Current value in display units; null (mixed, unset) cannot be scrubbed. */
  value: number | null
  step: ScrubStep
  /** continued = an earlier change of this drag already took effect (no new undo entry). */
  onScrub: (v: number, continued: boolean) => void
  /** The drag ended, with the last value sent. */
  onEnd?: (v: number) => void
}

/** The units text of a number field, draggable to slide the value. */
export function ScrubAdorn({ children, disabled, ...opts }: ScrubOptions & { children: ReactNode; disabled?: boolean }) {
  // Always the latest render's props: the value and callbacks change while the drag runs.
  const latest = useRef(opts)
  latest.current = opts
  const stop = useRef<(() => void) | null>(null)
  const [dragging, setDragging] = useState(false)
  useEffect(() => () => stop.current?.(), [])

  if (disabled || opts.value == null || children === '') return <span className="ss-input__adorn">{children}</span>

  const start = (e: React.PointerEvent<HTMLSpanElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    stop.current?.()
    // Apply anything still being typed before the drag reads the value.
    if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur()
    const el = e.currentTarget
    const id = e.pointerId
    el.setPointerCapture?.(id)
    const mouse = e.pointerType === 'mouse'
    const startY = e.clientY

    let lastX = e.clientX
    let cursorX = e.clientX
    let cursor: HTMLDivElement | null = null
    let done = false
    let lockAsked = false
    // The first movement after locking can be the cursor's own jump to where the browser holds it.
    let settled = false
    let prev = 0
    let restore: (() => void) | null = null
    let pending = 0
    let fine = e.shiftKey
    let snap = false
    let active = false
    let frame = 0
    let raw = 0
    let from = 0
    let sent: number | null = null
    let changed = false

    // While the pointer is locked the system cursor is hidden and movement has no edges, so draw one.
    const locked = () => document.pointerLockElement === document.body
    const placeCursor = () => {
      if (cursor) cursor.style.transform = `translate(${wrapX(cursorX, window.innerWidth)}px, ${startY}px)`
    }
    const lockChange = () => {
      if (locked()) {
        if (done) return document.exitPointerLock()
        cursor = document.body.appendChild(document.createElement('div'))
        cursor.className = 'ss-scrub-cursor'
        placeCursor()
      } else if (cursor) end() // The browser took the lock away (Esc, another window): keep the value.
    }
    const lock = () => {
      if (lockAsked || !mouse || !document.body.requestPointerLock) return
      lockAsked = true
      document.addEventListener('pointerlockchange', lockChange)
      el.releasePointerCapture?.(id)
      // Refused: the drag still works, up to the edge of the screen.
      const refused = () => {
        if (!done && el.isConnected) el.setPointerCapture?.(id)
      }
      try {
        void (document.body.requestPointerLock() as unknown as Promise<void> | undefined)?.catch(refused)
      } catch {
        refused()
      }
    }

    const flush = () => {
      frame = 0
      const { value, step, onScrub } = latest.current
      if (value == null || !pending) return
      if (sent == null) {
        raw = from = value
        restore = takeScrubSnapshot()
      }
      // The field clamped or refused the last value: carry on from what it holds, so
      // dragging back off a limit responds at once.
      else if (Math.abs(value - sent) > step.perPx * 2) raw = value
      if (Math.abs(value - from) > 1e-9) changed = true
      const next = scrubMove(raw, pending, fine, step, snap)
      pending = 0
      raw = next.raw
      if (next.value === (sent ?? from)) return
      sent = next.value
      continuing = changed
      try {
        onScrub(next.value, changed)
      } finally {
        continuing = false
      }
    }
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return
      // A second button pressed mid-drag arrives as a move, not as a pointerdown.
      if (ev.buttons & 2) return cancel()
      if (!active) {
        if (Math.abs(ev.clientX - lastX) < THRESHOLD_PX) return
        active = true
        setDragging(true)
        document.documentElement.classList.add('is-scrubbing')
      }
      // Shift counts for the travel made while it is held.
      fine = ev.shiftKey
      snap = ev.ctrlKey || ev.metaKey
      let dx = ev.clientX - lastX
      if (locked()) {
        dx = settled ? lockedDx(ev.movementX, prev) : 0
        settled = true
        prev = ev.movementX
      } else {
        lastX = ev.clientX
        prev = dx
        // Elsewhere the cursor's own position is used, which cannot jump.
        if (atEdge(ev.clientX, dx, window.innerWidth)) lock()
      }
      cursorX += dx
      placeCursor()
      pending += scrubTravel(dx, fine)
      frame ||= requestAnimationFrame(flush)
    }
    const release = () => {
      done = true
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      window.removeEventListener('contextmenu', menu, true)
      cancelAnimationFrame(frame)
      cursor?.remove()
      cursor = null
      if (locked()) document.exitPointerLock()
      // Kept a moment longer, so a lock that is still on its way gets let go.
      setTimeout(() => document.removeEventListener('pointerlockchange', lockChange), 1000)
      stop.current = null
      document.documentElement.classList.remove('is-scrubbing')
      setDragging(false)
    }
    function end(ev?: PointerEvent) {
      if (done || (ev && ev.pointerId !== id)) return
      cancelAnimationFrame(frame)
      flush()
      release()
      if (sent != null) latest.current.onEnd?.(sent)
    }
    function cancel() {
      if (done) return
      release()
      swallowContextMenu()
      if (sent == null) return
      // Hand the field its old value, then put back the exact state (and undo history) from before.
      continuing = true
      try {
        latest.current.onScrub(from, true)
      } finally {
        continuing = false
      }
      restore?.()
    }
    const menu = (ev: Event) => {
      ev.preventDefault()
      cancel()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
    window.addEventListener('contextmenu', menu, true)
    stop.current = () => end()
  }

  return (
    <span
      className={'ss-input__adorn ss-scrub' + (dragging ? ' is-active' : '')}
      title={`Drag to change. Hold Shift for fine steps${opts.step.snap ? `, Ctrl or ⌘ for ${opts.step.snap}° steps` : ''}, right-click to cancel.`}
      onPointerDown={start}
      // Inside a <label>, a click would otherwise focus the input (and open the number pad).
      onClick={(e) => e.preventDefault()}
    >
      {children}
    </span>
  )
}
