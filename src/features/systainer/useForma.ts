import { useEffect, useState } from 'react'
import { formaGlyphs } from './look'

/** FORMA's unit glyphs as one path (y up, so drawn under a y-flipping transform). */
export function useForma() {
  const [g, setG] = useState<{ d: string; aspect: number } | null>(null)
  useEffect(() => {
    let live = true
    formaGlyphs()
      .then((f) => live && setG({ d: f.contours.map((c) => 'M' + c.pts.map((p) => `${+p.x.toFixed(4)} ${+p.y.toFixed(4)}`).join('L') + 'Z').join(''), aspect: f.aspect }))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])
  return g
}
