// A shape can be stacked in layers (the Offset modifier's "Layered" result): each layer fills and
// cuts on its own, so an outline lying over another one doesn't punch a hole through it.
import type { Contour } from '../model/types'

/** The contours grouped by layer, bottom first. A shape without layers is one group. */
export function layersOf(cs: Contour[]): Contour[][] {
  if (!cs.some((c) => c.layer)) return [cs]
  const out: Contour[][] = []
  for (const c of cs) (out[c.layer ?? 0] ??= []).push(c)
  return out.filter(Boolean)
}

/** Tag each group with its place in the stack; a single group carries no tag. */
export function joinLayers(layers: Contour[][]): Contour[] {
  return layers.flatMap((cs, i) =>
    cs.map(({ layer: _, ...c }): Contour => (layers.length > 1 ? { ...c, layer: i } : c)),
  )
}
