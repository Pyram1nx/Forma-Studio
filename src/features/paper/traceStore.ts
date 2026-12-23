// The trace library: every trace the user confirms is kept here, so it can be used again in any
// feature that hosts Trace (the studio, Systainer Insert, and whatever comes next) without
// photographing the drawing a second time. See TraceLibrary.tsx for the screen.
//
// Each trace is an item in the shared store (storage/designStore.ts): kept in this browser, and in
// the account when signed in.
import { useEffect, useState } from 'react'
import type { TraceResult } from './TraceMode'
import { uid } from '../../model/ids'
import { deleteItem, listItems, saveItem, subscribeDesigns } from '../../storage/designStore'
import { traceItem, traceOf } from './traceItem'

export interface SavedTrace {
  id: string
  name: string
  createdAt: string
  updatedAt: string
  /** The kept vectors, as Trace's Confirm hands them to a host. */
  result: TraceResult
}

type Listener = (traces: SavedTrace[]) => void

const newestFirst = (a: SavedTrace, b: SavedTrace) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0)

/** Parsed traces by their stored text, so an unrelated save does not re-parse the library. */
let parsed = new Map<string, SavedTrace | null>()
let cache: SavedTrace[] = []

/** The saved traces, newest first. The same array until one of them changes. */
export function cachedTraces(): SavedTrace[] {
  const next = new Map<string, SavedTrace | null>()
  for (const r of listItems('trace')) {
    const key = r.updatedAt + r.data
    next.set(key, parsed.has(key) ? parsed.get(key)! : traceOf(r))
  }
  const changed = next.size !== parsed.size || [...next.keys()].some((k) => !parsed.has(k))
  parsed = next
  if (changed) cache = [...next.values()].filter((t): t is SavedTrace => !!t).sort(newestFirst)
  return cache
}

export const loadTraces = (): Promise<SavedTrace[]> => Promise.resolve(cachedTraces())

/** Called with the list whenever it changes, here, in another page or on another device. */
export function subscribeTraces(fn: Listener): () => void {
  let last = cachedTraces()
  return subscribeDesigns(() => {
    const list = cachedTraces()
    if (list === last) return
    last = list
    fn(list)
  })
}

/** The next free "Trace n" name. */
export function nextTraceName(list: SavedTrace[] = cachedTraces()): string {
  const n = Math.max(0, ...list.map((t) => Number(/^Trace (\d+)$/.exec(t.name)?.[1] ?? 0))) + 1
  return `Trace ${n}`
}

/** A cheap fingerprint of a result's geometry, so confirming the same trace twice saves it once. */
export function traceSignature(r: TraceResult): string {
  let n = 0
  let sx = 0
  let sy = 0
  for (const g of r.groups)
    for (const c of g)
      for (const p of c.pts) {
        n++
        sx += p.x
        sy += p.y
      }
  return `${r.mode}|${r.groups.length}|${n}|${sx.toFixed(2)}|${sy.toFixed(2)}|${r.wMm.toFixed(2)}x${r.hMm.toFixed(2)}`
}

/** Keep a newly confirmed trace. Returns the saved record. */
export async function saveTrace(result: TraceResult, name?: string): Promise<SavedTrace> {
  const now = new Date().toISOString()
  const t: SavedTrace = { id: uid('trace'), name: name?.trim() || nextTraceName(), createdAt: now, updatedAt: now, result }
  await saveItem('trace', traceItem(t))
  return t
}

export async function renameTrace(id: string, name: string): Promise<void> {
  const t = cachedTraces().find((x) => x.id === id)
  const clean = name.trim()
  if (!t || !clean || clean === t.name) return
  await saveItem('trace', traceItem({ ...t, name: clean, updatedAt: new Date().toISOString() }))
}

export async function deleteTrace(id: string): Promise<void> {
  await deleteTraces([id])
}

/** Remove several traces in one go. */
export async function deleteTraces(ids: string[]): Promise<void> {
  await Promise.all(ids.map((id) => deleteItem('trace', id)))
}

/** Put deleted traces back exactly as they were (same ids, names and dates): Undo of a delete. */
export async function restoreTraces(list: SavedTrace[]): Promise<void> {
  await Promise.all(list.map((t) => saveItem('trace', traceItem(t))))
}

/** The saved traces, live. */
export function useTraces(): SavedTrace[] | null {
  const [list, setList] = useState<SavedTrace[]>(cachedTraces)
  useEffect(() => {
    setList(cachedTraces())
    return subscribeTraces(setList)
  }, [])
  return list
}
