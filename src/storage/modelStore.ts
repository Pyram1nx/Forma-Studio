// 3D model meshes: the ones uploaded to the Systainer insert (features/systainer/uploaded.ts) and
// the ones being carved (features/carve3d/carveSave.ts), kept in this browser.
//
// What uses a model is a small saved item; a mesh can be megabytes, so the triangles live in
// IndexedDB instead, per storage space, in a database of their own (the designs database is
// versioned by designStore.ts). A lightweight model is also packed into an item of its own
// (meshCodec.ts), which follows the account to other devices; a heavy one stays on this device.
// Without IndexedDB (some private modes) models still work for the session; they just aren't
// there after a reload.
import { deleteItem, listItems, saveItem } from './designStore'
import { packMesh, unpackMesh } from './meshCodec'
import { currentSpace, LOCAL_SPACE, storageFrozen, type SpaceId } from './space'

const DB_NAME = 'forma-studio-models'
const STORE = 'models'

export interface StoredModel {
  /** `model:…` (Systainer) or `carve:…`. */
  id: string
  name: string
  /** Triangles, 9 floats each. A Systainer's: mm, z up, resting on z = 0 and centred on x and y. */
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

/** The account's id for a model: item ids have no colon. */
const itemId = (id: string) => id.replace(':', '-')

/** Pack a model into an item that can follow the account, when it is light enough. */
async function share(m: StoredModel): Promise<boolean> {
  const id = itemId(m.id)
  if (listItems('model').some((r) => r.id === id)) return true
  const mesh = await packMesh(m.positions)
  if (mesh) void saveItem('model', { id, name: m.name, updatedAt: new Date().toISOString(), data: JSON.stringify({ id, name: m.name, mesh }) })
  return !!mesh
}

/**
 * Keep a model. Resolves to whether it was light enough to go to the account as well. Throws when
 * this browser would not store it (it may still be in the account).
 */
export async function putModel(m: StoredModel): Promise<{ inAccount: boolean }> {
  if (storageFrozen()) return { inAccount: false }
  const inAccount = await share(m)
  const row: Row = { space: currentSpace(), id: m.id, name: m.name, positions: m.positions }
  await req((await store('readwrite')).put(row))
  return { inAccount }
}

/** The stored models with these ids (missing ones are left out), from this device or the account. */
export async function getModels(ids: readonly string[]): Promise<StoredModel[]> {
  if (!ids.length) return []
  const space = currentSpace()
  let rows: (Row | undefined)[] = []
  try {
    const s = await store('readonly')
    const get = (from: string, id: string) => req(s.get([from, id]) as IDBRequest<Row | undefined>)
    // A design copied into an account from this device still finds the model it was made with.
    rows = await Promise.all(ids.map(async (id) => (await get(space, id)) ?? (await get(LOCAL_SPACE, id))))
  } catch {
    /* no IndexedDB: the account may still have them */
  }
  const out: StoredModel[] = []
  for (const [i, id] of ids.entries()) {
    const row = rows[i]
    if (row) {
      out.push({ id, name: row.name, positions: row.positions })
      void share(row).catch(() => {})
      continue
    }
    const item = listItems('model').find((r) => r.id === itemId(id))
    if (!item) continue
    try {
      out.push({ id, name: item.name, positions: await unpackMesh((JSON.parse(item.data) as { mesh: string }).mesh) })
    } catch (err) {
      console.warn('A saved model could not be read', err)
    }
  }
  return out
}

/** Remove one model, here and in the account. */
export async function removeModel(id: string): Promise<void> {
  void deleteItem('model', itemId(id))
  if (storageFrozen()) return
  await req((await store('readwrite')).delete([currentSpace(), id]))
}

/**
 * Drop this device's models of one sort that nothing uses any more. Their copies in the account
 * go only when `account` is set: until this page has synced, a design that needs one may just not
 * have arrived yet.
 */
export async function pruneModels(prefix: 'model:' | 'carve:', keep: ReadonlySet<string>, account: boolean): Promise<void> {
  if (storageFrozen()) return
  if (account) {
    const kept = new Set([...keep].map(itemId))
    // Not a fresh one: another device may have sent the model and be about to send its design.
    const settled = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
    for (const r of listItems('model')) if (r.id.startsWith(itemId(prefix)) && !kept.has(r.id) && r.updatedAt < settled) void deleteItem('model', r.id)
  }
  const s = await store('readwrite')
  const space = currentSpace()
  const keys = (await req(s.getAllKeys())) as [string, string][]
  for (const k of keys) if (k[0] === space && k[1].startsWith(prefix) && !keep.has(k[1])) s.delete(k)
}

/** Remove a whole space's models from this device (after signing out of an account). */
export async function clearModels(space: SpaceId): Promise<void> {
  if (typeof indexedDB === 'undefined') return
  const s = await store('readwrite')
  for (const k of (await req(s.getAllKeys())) as [string, string][]) if (k[0] === space) s.delete(k)
}
