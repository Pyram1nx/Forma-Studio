// Work saved by earlier versions, in places the account never saw: the Systainer and Joinery
// lists (localStorage, per space) and the trace library (its own database, shared by every
// space). Moved into the item store once; the old copy goes only after the new one is written.
import type { SavedTrace } from '../features/paper/traceStore'
import type { ToolDesign } from '../features/toolDesigns'
import { traceItem } from '../features/paper/traceItem'
import { toolItem, validToolDesign } from '../features/toolItem'
import type { ItemMigration } from './designStore'
import { currentSpace, LOCAL_SPACE, scopedKey, type SpaceId } from './space'

const TOOLS = ['systainer', 'joinery'] as const

/** The spaces to fill: the no-account one, and the account in use. */
const spaces = (): SpaceId[] => [...new Set([LOCAL_SPACE, currentSpace()])]

function toolLists(): ItemMigration[] {
  const out: ItemMigration[] = []
  for (const space of spaces())
    for (const tool of TOOLS) {
      const key = scopedKey(`formastudio:${tool}-designs`, space)
      const raw = localStorage.getItem(key)
      if (raw === null) continue
      let list: ToolDesign[] = []
      try {
        const v = JSON.parse(raw) as unknown
        if (Array.isArray(v)) list = v.filter(validToolDesign)
      } catch {
        /* unreadable: nothing to bring over */
      }
      out.push({ space, kind: tool, items: list.filter((d) => d.data !== null).map(toolItem), done: () => localStorage.removeItem(key) })
    }
  return out
}

const OLD_TRACE_DB = 'forma-traces'
const OLD_TRACE_LS = 'forma.traces'
const TRACES_MOVED = 'formastudio:traces-moved'

const ask = <T>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })

/** The old trace database, or null when this browser never had one. */
async function openOldTraces(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return null
  const open = indexedDB.open(OLD_TRACE_DB)
  let isNew = false
  open.onupgradeneeded = () => {
    // Opening is the only way to find out; undo the empty database it would make.
    isNew = true
    open.transaction?.abort()
  }
  try {
    return await Promise.race([ask(open), new Promise<never>((_, reject) => setTimeout(() => reject(new Error('The old traces did not open')), 4000))])
  } catch (err) {
    if (isNew) return null
    throw err
  }
}

async function traces(): Promise<ItemMigration[]> {
  if (localStorage.getItem(TRACES_MOVED)) return []
  const list: SavedTrace[] = []
  try {
    const v = JSON.parse(localStorage.getItem(OLD_TRACE_LS) ?? '[]') as unknown
    if (Array.isArray(v)) list.push(...(v as SavedTrace[]))
  } catch {
    /* unreadable */
  }
  const db = await openOldTraces()
  if (db?.objectStoreNames.contains('traces')) list.push(...(await ask(db.transaction('traces').objectStore('traces').getAll() as IDBRequest<SavedTrace[]>)))
  const items = list.filter((t) => typeof t?.id === 'string' && Array.isArray(t.result?.groups)).map(traceItem)
  // They were in view with and without the account, so they go to both.
  const targets = spaces()
  return targets.map((space, i) => ({
    space,
    kind: 'trace' as const,
    items,
    done: () => {
      if (i < targets.length - 1) return
      localStorage.setItem(TRACES_MOVED, '1')
      localStorage.removeItem(OLD_TRACE_LS)
      db?.close()
      if (db) indexedDB.deleteDatabase(OLD_TRACE_DB)
    },
  }))
}

export async function pendingMigrations(): Promise<ItemMigration[]> {
  const lists = toolLists()
  try {
    return [...lists, ...(await traces())]
  } catch (err) {
    console.warn('Could not move the saved traces; trying again next time', err)
    return lists
  }
}
