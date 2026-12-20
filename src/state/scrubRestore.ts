// What a right-click during a drag on a field's units puts back. Whoever holds state a number field can
// change (and any undo history for it) registers a snapshot here.
import { useEffect, useLayoutEffect, useRef } from 'react'

/** Takes a snapshot now and returns the function that puts it back. */
export type ScrubSnapshot = () => () => void

const snapshots = new Set<ScrubSnapshot>()

export function registerScrubSnapshot(take: ScrubSnapshot) {
  snapshots.add(take)
  return () => void snapshots.delete(take)
}

/** Snapshot everything registered; the result restores all of it. */
export function takeScrubSnapshot() {
  const restores = [...snapshots].map((take) => take())
  return () => restores.forEach((restore) => restore())
}

/** A component's own state: `take` sees the values of the latest render. */
export function useScrubRestore(take: ScrubSnapshot) {
  const latest = useRef(take)
  useLayoutEffect(() => {
    latest.current = take
  })
  useEffect(() => registerScrubSnapshot(() => latest.current()), [])
}
