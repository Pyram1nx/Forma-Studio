// Uploaded 3D models for the Systainer insert (see uploaded.ts), kept in this browser.
//
// The insert layout itself is a small synced setting (localStorage, and the account); a mesh can
// be megabytes, so the triangles live in IndexedDB instead, per storage space, in a database of
// their own (the designs database is versioned by designStore.ts). Without IndexedDB (some
// private modes) models still work for the session; they just aren't there after a reload.
import { currentSpace, storageFrozen } from '../../storage/space'

const DB_NAME = 'forma-studio-models'
const STORE = 'models'

export interface StoredModel {
  /** Item id, `model:…`. */
  id: string
  name: string
  /** Triangles, mm, z up, resting on z = 0 and centred on x and y (9 floats each). */
  positions: Float32Array
}

interface Row extends StoredModel {
  space: string
}

const req = <T,>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })

let dbp: Promise<IDBDatabase> | null = null
function db(): Promise<IDBDatabase> {
  dbp ??= (async () => {
    if (typeof indexedDB === 'undefined') throw new Error('No IndexedDB')
    const open = indexedDB.open(DB_NAME, 1)
    open.onupgradeneeded = () => open.result.createObjectStore(STORE, { keyPath: ['space', 'id'] })
    const d = await Promise.race([
      req(open),
      // Some private modes leave the open request hanging forever.
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('IndexedDB did not open')), 4000)),
    ])
    d.onversionchange = () => d.close()
    return d
  })()
  dbp.catch(() => (dbp = null))
  return dbp
}

const store = async (mode: IDBTransactionMode) => (await db()).transaction(STORE, mode).objectStore(STORE)

export async function putModel(m: StoredModel): Promise<void> {
  if (storageFrozen()) return
  const row: Row = { space: currentSpace(), id: m.id, name: m.name, positions: m.positions }
  await req((await store('readwrite')).put(row))
}

/** The stored models with these ids (missing ones are left out). */
export async function getModels(ids: readonly string[]): Promise<StoredModel[]> {
  if (!ids.length) return []
  const s = await store('readonly')
  const space = currentSpace()
  const rows = await Promise.all(ids.map((id) => req(s.get([space, id]) as IDBRequest<Row | undefined>)))
  return rows.filter((r): r is Row => !!r).map(({ id, name, positions }) => ({ id, name, positions }))
}

/** Drop this space's models that nothing uses any more. */
export async function pruneModels(keep: ReadonlySet<string>): Promise<void> {
  if (storageFrozen()) return
  const s = await store('readwrite')
  const space = currentSpace()
  const keys = (await req(s.getAllKeys())) as [string, string][]
  for (const k of keys) if (k[0] === space && !keep.has(k[1])) s.delete(k)
}
