// The trace library: every trace the user confirms is kept here, so it can be used again in any
// feature that hosts Trace (the studio, Systainer Insert, and whatever comes next) without
// photographing the drawing a second time. See TraceLibrary.tsx for the screen.
//
// Kept in this browser in IndexedDB (its own database, so the designs database is untouched),
// falling back to localStorage where IndexedDB is unavailable. The list is held in memory as
// well so the screen renders it synchronously. Every write is announced through a localStorage
// key so other pages (the account home, the studio) refresh their copy.
import { useEffect, useState } from 'react'
import type { TraceResult } from './TraceMode'
import { uid } from '../../model/ids'

export interface SavedTrace {
  id: string
  name: string
  createdAt: string
  updatedAt: string
  /** The kept vectors, as Trace's Confirm hands them to a host. */
  result: TraceResult
}

type Listener = (traces: SavedTrace[]) => void

const DB_NAME = 'forma-traces'
const STORE = 'traces'
const LS_KEY = 'forma.traces'
const PING_KEY = 'forma.traces.changed'

interface Backend {
  all(): Promise<SavedTrace[]>
  put(t: SavedTrace): Promise<void>
  remove(id: string): Promise<void>
}

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
}

async function openIdb(): Promise<Backend> {
  if (typeof indexedDB === 'undefined') throw new Error('No IndexedDB')
  const open = indexedDB.open(DB_NAME, 1)
  open.onupgradeneeded = () => {
    if (!open.result.objectStoreNames.contains(STORE)) open.result.createObjectStore(STORE, { keyPath: 'id' })
  }
  const db = await req(open)
  const store = (mode: IDBTransactionMode) => db.transaction(STORE, mode).objectStore(STORE)
  return {
    all: () => req(store('readonly').getAll() as IDBRequest<SavedTrace[]>),
    put: async (t) => void (await req(store('readwrite').put(t))),
    remove: async (id) => void (await req(store('readwrite').delete(id))),
  }
}

function localBackend(): Backend {
  const read = (): SavedTrace[] => {
    try {
      const v = JSON.parse(localStorage.getItem(LS_KEY) ?? '[]')
      return Array.isArray(v) ? v : []
    } catch {
      return []
    }
  }
  const write = (list: SavedTrace[]) => localStorage.setItem(LS_KEY, JSON.stringify(list))
  return {
    all: async () => read(),
    put: async (t) => write([...read().filter((x) => x.id !== t.id), t]),
    remove: async (id) => write(read().filter((x) => x.id !== id)),
  }
}

let backend: Promise<Backend> | null = null
const getBackend = () => (backend ??= openIdb().catch(() => localBackend()))

let cache: SavedTrace[] | null = null
let loading: Promise<SavedTrace[]> | null = null
const listeners = new Set<Listener>()

const newestFirst = (a: SavedTrace, b: SavedTrace) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0)

const valid = (t: SavedTrace | null | undefined): t is SavedTrace =>
  !!t && typeof t.id === 'string' && !!t.result && Array.isArray(t.result.groups)

function emit() {
  const list = cache ?? []
  for (const l of listeners) l(list)
}

async function reload(): Promise<SavedTrace[]> {
  const b = await getBackend()
  cache = (await b.all()).filter(valid).sort(newestFirst)
  emit()
  return cache
}

function ping() {
  try {
    localStorage.setItem(PING_KEY, String(Date.now()))
  } catch {
    /* storage blocked: other pages refresh on their next load */
  }
}

/** The saved traces, newest first (loads them on first call). */
export function loadTraces(): Promise<SavedTrace[]> {
  if (cache) return Promise.resolve(cache)
  return (loading ??= reload().finally(() => (loading = null)))
}

/** What is already in memory (null until loaded). */
export const cachedTraces = (): SavedTrace[] | null => cache

/** Called with the list whenever it changes, here or in another page. */
export function subscribeTraces(fn: Listener): () => void {
  listeners.add(fn)
  if (listeners.size === 1 && typeof window !== 'undefined') window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(fn)
    if (!listeners.size && typeof window !== 'undefined') window.removeEventListener('storage', onStorage)
  }
}

function onStorage(e: StorageEvent) {
  if (e.key === PING_KEY || e.key === LS_KEY) void reload()
}

/** The next free "Trace n" name. */
export function nextTraceName(list: SavedTrace[] = cache ?? []): string {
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

async function write(t: SavedTrace) {
  await loadTraces()
  await (await getBackend()).put(t)
  cache = [...(cache ?? []).filter((x) => x.id !== t.id), t].sort(newestFirst)
  emit()
  ping()
}

/** Keep a newly confirmed trace. Returns the saved record. */
export async function saveTrace(result: TraceResult, name?: string): Promise<SavedTrace> {
  const list = await loadTraces()
  const now = new Date().toISOString()
  const t: SavedTrace = { id: uid('trace'), name: name?.trim() || nextTraceName(list), createdAt: now, updatedAt: now, result }
  await write(t)
  return t
}

export async function renameTrace(id: string, name: string): Promise<void> {
  const t = (await loadTraces()).find((x) => x.id === id)
  const clean = name.trim()
  if (!t || !clean || clean === t.name) return
  await write({ ...t, name: clean, updatedAt: new Date().toISOString() })
}

export async function deleteTrace(id: string): Promise<void> {
  await deleteTraces([id])
}

/** Remove several traces in one go (one refresh for listeners). */
export async function deleteTraces(ids: string[]): Promise<void> {
  if (!ids.length) return
  await loadTraces()
  const b = await getBackend()
  for (const id of ids) await b.remove(id)
  const gone = new Set(ids)
  cache = (cache ?? []).filter((x) => !gone.has(x.id))
  emit()
  ping()
}

/** Put deleted traces back exactly as they were (same ids, names and dates): Undo of a delete. */
export async function restoreTraces(list: SavedTrace[]): Promise<void> {
  if (!list.length) return
  await loadTraces()
  const b = await getBackend()
  for (const t of list) await b.put(t)
  const ids = new Set(list.map((t) => t.id))
  cache = [...(cache ?? []).filter((x) => !ids.has(x.id)), ...list].sort(newestFirst)
  emit()
  ping()
}

/** The saved traces, live (null while the first load runs). */
export function useTraces(): SavedTrace[] | null {
  const [list, setList] = useState<SavedTrace[] | null>(cachedTraces)
  useEffect(() => {
    const off = subscribeTraces(setList)
    void loadTraces().then(setList, () => setList([]))
    return off
  }, [])
  return list
}
