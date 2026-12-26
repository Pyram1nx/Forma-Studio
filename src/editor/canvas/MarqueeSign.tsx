import type { CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { IconMarquee } from '../../ui/icons'

/** Where the finger rests, in client px. */
export interface MarqueeSignAt {
  x: number
  y: number
}

const W = 56
const H = 44
/** From the finger's centre up to the arrow's tip, so the fingertip does not cover the sign. */
const GAP = 38
const ARROW = 9
const EDGE = 8

/** The sign over a held finger: dragging now marquee selects. Rendered into body, so the top bar never covers it. */
export function MarqueeSign({ x, y, leaving, onGone }: MarqueeSignAt & { leaving: boolean; onGone: () => void }) {
  const left = Math.max(EDGE, Math.min(window.innerWidth - W - EDGE, x - W / 2))
  const top = Math.max(EDGE, y - GAP - ARROW - H)
  // The arrow stays over the finger when the screen edge pushes the box aside, short of its round corners.
  const arrow = Math.max(20, Math.min(W - 20, x - left))
  return createPortal(
    <div
      className={'marquee-sign' + (leaving ? ' is-leaving' : '')}
      style={{ left, top, width: W, height: H, '--arrow-x': arrow + 'px' } as CSSProperties}
      onAnimationEnd={() => leaving && onGone()}
      role="status"
      aria-label="Drag to select"
    >
      <IconMarquee size={26} />
    </div>,
    document.body,
  )
}
