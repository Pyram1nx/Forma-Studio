// Background sync between this device and the signed-in account. Local-first: the editor
// only ever reads and writes the local copy (designStore, per-space settings); this engine
// pushes local changes up and pulls other devices' changes down, whenever it can.
//
// Rules:
// - Each item carries the server rev it is based on. A push with a stale rev is refused (409).
// - Everything saved by name (designs, Systainers, joints, traces, tape presets, 3D carves) is an
//   item of its own, so work on two devices never overwrites a whole list.
// - Item changed on both sides: nothing is lost. The other device's version is saved as a
//   separate design, "<name> (from another device)", and this device's edits keep the design.
// - The bit kit changed on both sides: merged bit by bit (mergeBits.ts).
// - Saved wood presets the same way, by name (mergeWoods.ts).
// - Other settings changed on both sides: this device wins (it is the one being used right now),
//   except on a device that has never synced the account, where the account wins.
// - Autosave: a few seconds after the last change, and at least every AUTOSAVE_MAX_MS while
//   changes keep coming.
// - One tab syncs at a time (Web Locks), and re-reads storage first, so tabs never race.
import { create } from 'zustand'
import { accountsEnabled, api, ApiError, forgetSession, getSession, refreshSession, selectSession, type Session } from '../account/api'
import { uid } from '../model/ids'
import {
  allDesignRecords,
  applyRemoteDesign,
  clearDesignSpace,
  copyToSpace,
  dropRemoteDeleted,
  flushDesigns,
  getDesignRecord,
  isDraft,
  itemKey,
  markDesignSynced,
  readSpace,
  rebaseDesign,
  reloadFromBackend,
  saveDesign,
  splitKey,
  subscribeDesigns,
  type DesignRecord,
  type ItemKind,
} from './designStore'
import { mergeBits } from './mergeBits'
import { mergeWoods } from './mergeWoods'
import { clearModels } from './modelStore'
import {
  applyRemoteSetting,
  clearScopedSettings,
  currentSpace,
  freezeStorage,
  isAccountSpace,
  LOCAL_SPACE,
  onLocalSettingChange,
  readScoped,
  SYNCED_SETTINGS,
  type SettingKind,
} from './space'

export type SyncStatus = 'off' | 'idle' | 'syncing' | 'offline' | 'signin' | 'error'

interface SyncState {
  status: SyncStatus
  /** Changes made here that have not reached the account yet. */
  pending: number
  lastSyncedAt: string | null
  error: string | null
}

export const useSync = create<SyncState>()(() => ({ status: 'off', pending: 0, lastSyncedAt: null, error: null }))

interface RemoteMeta {
  kind: 'design' | 'setting'
  id: string
  name: string
  shapes: number
  updatedAt: string
  deleted: boolean
  rev: number
}

interface SettingMeta {
  rev: number
  hash: string
  /** The value last synced, for settings that merge (MERGE). */
  base?: string
}

/** Settings combined, rather than one side winning, when both sides changed. */
const MERGE: Partial<Record<SettingKind, (base: string | null, mine: string, theirs: string) => string>> = { bits: mergeBits, woods: mergeWoods }
const settingMeta = (kind: SettingKind, rev: number, raw: string | null): SettingMeta => ({
  rev,
  hash: raw === null ? '' : fingerprint(raw),
  ...(MERGE[kind] && raw !== null ? { base: raw } : {}),
})

const ITEM_KINDS: ReadonlySet<string> = new Set<ItemKind>(['design', 'systainer', 'joinery', 'trace', 'tape', 'carve', 'model'])

interface Meta {
  /** Highest server rev pulled. */
  cursor: number
  settings: Partial<Record<SettingKind, SettingMeta>>
  lastSyncedAt?: string
}

const META_BASE = 'formastudio:sync'

function loadMeta(): Meta {
  try {
    const m = JSON.parse(readScoped(META_BASE) ?? 'null') as Meta | null
    if (m && typeof m.cursor === 'number') return { cursor: m.cursor, settings: m.settings ?? {}, lastSyncedAt: m.lastSyncedAt }
  } catch {
    /* start over */
  }
  return { cursor: 0, settings: {} }
}

function saveMeta(m: Meta) {
  try {
    localStorage.setItem(`formastudio:${currentSpace()}:${META_BASE}`, JSON.stringify(m))
  } catch {
    /* next sync re-pulls */
  }
}

/** Cheap content fingerprint (FNV-1a), to tell whether a setting changed since it was synced. */
export function fingerprint(s: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(36) + ':' + s.length
}

const dirtyCount = () => {
  let n = allDesignRecords().filter((r) => r.dirty).length
  const meta = loadMeta()
  for (const kind of Object.keys(SYNCED_SETTINGS) as SettingKind[]) {
    const raw = readScoped(SYNCED_SETTINGS[kind])
    if (raw !== null && meta.settings[kind]?.hash !== fingerprint(raw)) n++
  }
  return n
}

const designBody = (r: DesignRecord) => ({ name: r.name, shapes: r.shapes, updatedAt: r.updatedAt, data: r.data, baseRev: r.rev })

/** A copy of a serialized design under a new id and name. */
function renamedCopy(data: string, id: string, name: string): string {
  try {
    return JSON.stringify({ ...JSON.parse(data), id, name })
  } catch {
    return data
  }
}

const itemPath = (kind: string, id: string) => `/item?kind=${kind}&id=${encodeURIComponent(id)}`
const recPath = (key: string) => itemPath(splitKey(key).kind, splitKey(key).id)

const fetchSetting = (kind: SettingKind) => api<RemoteMeta & { data: string | null }>('GET', itemPath('setting', kind), { auth: true })

/** One item with its data, by store key; the reply's id is the store key too. */
async function fetchItem(key: string) {
  const remote = await api<RemoteMeta & { data: string | null }>('GET', recPath(key), { auth: true })
  return { ...remote, id: key }
}

/**
 * Both sides changed a design. Keep the account's version as a new design and move this
 * device's copy onto the account's rev, so the next push replaces it.
 */
async function keepBoth(local: DesignRecord, remoteRev: number) {
  const remote = await fetchItem(local.id)
  // The same content on both sides (a push whose reply was lost, say) is not a second version.
  if (!remote.deleted && remote.data === local.data) {
    await markDesignSynced(local.id, remote.rev, local.data, false)
    return
  }
  if (!remote.deleted && remote.data) {
    const id = uid()
    const name = `${remote.name} (from another device)`
    await saveDesign({ id: itemKey(splitKey(local.id).kind, id), name, updatedAt: remote.updatedAt, shapes: remote.shapes, data: renamedCopy(remote.data, id, name) })
  }
  await rebaseDesign(local.id, remote.rev || remoteRev)
}

async function pull(meta: Meta, since: number, seen: Set<string>) {
  let cursor = since
  for (;;) {
    const page = await api<{ items: RemoteMeta[]; cursor: number; more: boolean }>('GET', `/items?since=${cursor}`, { auth: true })
    for (const item of page.items) {
      seen.add(`${item.kind}:${item.id}`)
      if (ITEM_KINDS.has(item.kind)) await pullDesign({ ...item, id: itemKey(item.kind as ItemKind, item.id) })
      else if (item.kind === 'setting' && item.id in SYNCED_SETTINGS) await pullSetting(meta, item)
    }
    cursor = Math.max(cursor, page.cursor)
    if (!page.more) break
  }
  meta.cursor = Math.max(meta.cursor, cursor)
}

async function pullDesign(item: RemoteMeta) {
  const local = getDesignRecord(item.id)
  if (local && local.rev >= item.rev) return
  if (item.deleted) {
    if (local && !local.dirty) await dropRemoteDeleted(item.id)
    return
  }
  if (local?.dirty) {
    if (local.deleted) {
      // Deleted here, edited elsewhere: the edits win, nothing is lost.
      const remote = await fetchItem(item.id)
      if (remote.data) {
        await markDesignSynced(item.id, remote.rev, local.data, true)
        await applyRemoteDesign(remote, remote.data)
      }
      return
    }
    await keepBoth(local, item.rev)
    return
  }
  const remote = await fetchItem(item.id)
  if (remote.data) await applyRemoteDesign(remote, remote.data)
}

async function pullSetting(meta: Meta, item: RemoteMeta) {
  const kind = item.id as SettingKind
  const base = SYNCED_SETTINGS[kind]
  const m = meta.settings[kind]
  if (m && item.rev <= m.rev) return
  const raw = readScoped(base)
  const merge = MERGE[kind]
  if (merge && raw !== null && !item.deleted && m?.hash !== fingerprint(raw)) {
    const remote = await fetchSetting(kind)
    // Settled on the account's copy; the merged kit then differs from it and is pushed below.
    if (remote.data !== null) applyRemoteSetting(base, merge(m?.base ?? null, readScoped(base) ?? raw, remote.data))
    meta.settings[kind] = settingMeta(kind, remote.rev, remote.data)
    return
  }
  const changedHere = raw !== null && !!m && m.hash !== fingerprint(raw)
  if (changedHere) {
    // This device wins; the push below overwrites the account's copy.
    meta.settings[kind] = { rev: item.rev, hash: m.hash }
    return
  }
  const remote = item.deleted ? null : await fetchSetting(kind)
  const data = remote?.data ?? null
  applyRemoteSetting(base, data)
  meta.settings[kind] = settingMeta(kind, remote?.rev ?? item.rev, data)
}

async function pushDesigns() {
  for (const rec of allDesignRecords().filter((r) => r.dirty)) {
    try {
      await pushDesign(rec)
    } catch (e) {
      if (e instanceof ApiError && (e.status === 409 || e.status === 0 || e.status === 401)) throw e
      // Too large, account full: tell the person, keep the rest syncing.
      useSync.setState({ error: `“${rec.name}”: ${(e as Error).message}` })
    }
  }
}

async function pushDesign(rec: DesignRecord, retry = true): Promise<void> {
  try {
    if (rec.deleted) {
      if (rec.rev === 0) {
        await markDesignSynced(rec.id, 0, rec.data, true)
        return
      }
      const out = await api<{ rev: number }>('DELETE', `${recPath(rec.id)}&baseRev=${rec.rev}`, { auth: true })
      await markDesignSynced(rec.id, out.rev, rec.data, true)
      return
    }
    const out = await api<{ rev: number }>('PUT', recPath(rec.id), { body: designBody(rec), auth: true })
    await markDesignSynced(rec.id, out.rev, rec.data, false)
  } catch (e) {
    if (!(e instanceof ApiError) || e.status !== 409 || !retry) throw e
    // Someone pushed between our pull and this push.
    if (rec.deleted) {
      const remote = await fetchItem(rec.id)
      await markDesignSynced(rec.id, remote.rev, rec.data, true)
      if (remote.data) await applyRemoteDesign(remote, remote.data)
      return
    }
    await keepBoth(rec, Number(e.body.rev) || 0)
    const next = getDesignRecord(rec.id)
    if (next?.dirty) await pushDesign(next, false)
  }
}

async function pushSettings(meta: Meta) {
  for (const kind of Object.keys(SYNCED_SETTINGS) as SettingKind[]) {
    const base = SYNCED_SETTINGS[kind]
    const put = async (raw: string, baseRev: number) => {
      const body = { name: kind, shapes: 0, updatedAt: new Date().toISOString(), data: raw, baseRev }
      const out = await api<{ rev: number }>('PUT', itemPath('setting', kind), { body, auth: true })
      meta.settings[kind] = settingMeta(kind, out.rev, raw)
    }
    const raw = readScoped(base)
    const m = meta.settings[kind]
    if (raw === null || m?.hash === fingerprint(raw)) continue
    try {
      await put(raw, m?.rev ?? 0)
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 409) throw e
      // Another device got in first.
      const merge = MERGE[kind]
      if (!merge) {
        await put(raw, Number(e.body.rev) || 0)
        continue
      }
      const remote = await fetchSetting(kind)
      const merged = remote.data === null ? raw : merge(m?.base ?? null, raw, remote.data)
      applyRemoteSetting(base, merged)
      await put(merged, remote.rev)
    }
  }
}

/**
 * When this page first syncs: settings the account does not have yet start from this device's no-account settings (a new account keeps the kit and presets set up
 * before signing up; a setting that newly became synced comes along too). Designs are never copied automatically; see copyLocalDesigns.
 */
function seedSettings(seen: Set<string>) {
  for (const kind of Object.keys(SYNCED_SETTINGS) as SettingKind[]) {
    const base = SYNCED_SETTINGS[kind]
    if (seen.has(`setting:${kind}`) || readScoped(base) !== null) continue
    const fromLocal = readScoped(base, LOCAL_SPACE)
    if (fromLocal !== null) applyRemoteSetting(base, fromLocal)
  }
}

const withLock = <T>(fn: () => Promise<T>): Promise<T> => {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined
  return locks ? (locks.request('forma-sync:' + currentSpace(), fn) as Promise<T>) : fn()
}

/** This page has everything the account holds (or there is no account). */
export const syncSettled = () => !isAccountSpace() || (!firstCycle && useSync.getState().status === 'idle')

/** Run once this page has synced (at once without an account). Returns how to call it off. */
export function onceSettled(fn: () => void): () => void {
  if (syncSettled()) {
    fn()
    return () => {}
  }
  const off = useSync.subscribe(() => {
    if (!syncSettled()) return
    off()
    fn()
  })
  return off
}

let running: Promise<void> | null = null
let stopped = false
let again = false
let firstCycle = true

async function cycle() {
  const session = getSession()
  if (!session) return useSync.setState({ status: 'off' })
  if (session.needsSignIn) return useSync.setState({ status: 'signin', pending: dirtyCount() })
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return useSync.setState({ status: 'offline', pending: dirtyCount() })
  useSync.setState({ status: 'syncing', error: null })
  try {
    await withLock(async () => {
      await reloadFromBackend()
      const meta = loadMeta()
      const seen = new Set<string>()
      // Each page start re-reads the full list (metadata only), which also catches any
      // write that committed out of rev order; later cycles only ask for what is new.
      await pull(meta, firstCycle ? 0 : meta.cursor, seen)
      if (firstCycle) seedSettings(seen)
      firstCycle = false
      await pushDesigns()
      await pushSettings(meta)
      meta.lastSyncedAt = new Date().toISOString()
      saveMeta(meta)
    })
    const s = useSync.getState()
    useSync.setState({ status: s.error ? 'error' : 'idle', lastSyncedAt: new Date().toISOString(), pending: dirtyCount() })
  } catch (e) {
    const status = e instanceof ApiError ? (e.status === 0 ? 'offline' : e.status === 401 ? 'signin' : 'error') : 'error'
    useSync.setState({ status, error: status === 'error' ? (e as Error).message : null, pending: dirtyCount() })
  }
}

/** Run a sync now (or right after the one in progress). Resolves when it has finished. */
export function syncNow(): Promise<void> {
  if (stopped || !isAccountSpace() || !accountsEnabled()) return Promise.resolve()
  if (running) {
    again = true
    return running
  }
  running = (async () => {
    do {
      again = false
      await cycle()
    } while (again && !stopped)
  })().finally(() => {
    running = null
  })
  return running
}

/** Autosave to the account this long after the last change... */
export const AUTOSAVE_IDLE_MS = 3_000
/** ...and at least this often while changes keep coming. */
export const AUTOSAVE_MAX_MS = 20_000
/** Changes that could not be saved are retried this often. */
const RETRY_MS = 60_000
/** With nothing to save, how often an open page looks for other devices' changes (so does coming
 * back to the page). Rare on purpose: a free database goes to sleep between requests. */
const PULL_MS = 10 * 60_000

let timer: ReturnType<typeof setTimeout> | undefined
/** When the oldest change still waiting for its autosave was made. */
let waitingSince: number | null = null

function schedule(ms: number) {
  clearTimeout(timer)
  timer = setTimeout(() => {
    waitingSince = null
    void syncNow()
  }, ms)
}

/** How long a change made now waits, given when the oldest unsaved one was made. */
export const autosaveDelay = (now: number, since: number) => Math.max(0, Math.min(AUTOSAVE_IDLE_MS, since + AUTOSAVE_MAX_MS - now))

/** Something changed: count it, and autosave soon. */
function changed() {
  const pending = dirtyCount()
  useSync.setState({ pending })
  if (!pending) return
  const now = Date.now()
  waitingSince ??= now
  schedule(autosaveDelay(now, waitingSince))
}

let started = false

/** Start background sync for the page's account space. No-op without an account. */
export function startSync() {
  if (started || !isAccountSpace() || !accountsEnabled()) return
  started = true
  useSync.setState({ status: 'idle', pending: dirtyCount(), lastSyncedAt: loadMeta().lastSyncedAt ?? null })
  void refreshSession()
    .catch(() => {})
    .finally(() => schedule(0))
  subscribeDesigns(changed)
  onLocalSettingChange(changed)
  window.addEventListener('online', () => schedule(0))
  window.addEventListener('focus', () => schedule(500))
  document.addEventListener('visibilitychange', () => {
    // Leaving the page: push what is pending while the page can still run.
    if (document.visibilityState === 'hidden' && dirtyCount()) void syncNow()
  })
  let lastPoll = Date.now()
  setInterval(() => {
    if (document.visibilityState !== 'visible') return
    if (!useSync.getState().pending && Date.now() - lastPoll < PULL_MS) return
    lastPoll = Date.now()
    void syncNow()
  }, RETRY_MS)
}

// ---------- switching accounts ----------

const CLEAR_KEY = 'formastudio:clear-spaces'

function markForClearing(space: string) {
  try {
    const list = JSON.parse(localStorage.getItem(CLEAR_KEY) ?? '[]') as string[]
    localStorage.setItem(CLEAR_KEY, JSON.stringify([...new Set([...list, space])]))
  } catch {
    /* the in-page clear still runs */
  }
}

/** On start-up: remove what is left of accounts signed out of on this device. */
export async function finishPendingClears() {
  let list: string[] = []
  try {
    list = JSON.parse(localStorage.getItem(CLEAR_KEY) ?? '[]')
  } catch {
    /* ignore */
  }
  if (!Array.isArray(list) || !list.length) return
  const rest: string[] = []
  for (const space of list) {
    // Signed back in to that account before the clear ran: keep it.
    if (space === currentSpace() || space === LOCAL_SPACE) continue
    try {
      await clearDesignSpace(space)
      await clearModels(space).catch(() => {})
      clearScopedSettings(space)
    } catch {
      rest.push(space)
    }
  }
  try {
    if (rest.length) localStorage.setItem(CLEAR_KEY, JSON.stringify(rest))
    else localStorage.removeItem(CLEAR_KEY)
  } catch {
    /* ignore */
  }
}

/** Let the sync in progress finish, start no more, and stop all writes to this space. */
async function stopEverything() {
  stopped = true
  clearTimeout(timer)
  if (running) await running
  await flushDesigns()
  freezeStorage()
}

/** Select an account on this device and reload into its space. */
export async function enterAccount(session: Session) {
  await stopEverything()
  selectSession(session)
  window.location.reload()
}

/**
 * Sign out. When everything has reached the account, its copy on this device is removed
 * (it is in the account, and this may be a shared computer). With `keepUnsynced`, changes
 * that have not synced stay on this device and sync the next time this account signs in.
 */
export async function leaveAccount({ keepUnsynced }: { keepUnsynced: boolean }) {
  const space = currentSpace()
  const keep = keepUnsynced && dirtyCount() > 0
  await stopEverything()
  if (!keep && space !== LOCAL_SPACE) {
    // Also finished by the next page load (finishPendingClears), in case anything still
    // writes to this space while the page unloads, or the browser closes first.
    markForClearing(space)
    await clearDesignSpace(space)
    await clearModels(space).catch(() => {})
    clearScopedSettings(space)
  }
  forgetSession()
  window.location.reload()
}

/** No-account items on this device that are not in the signed-in account yet. */
const localToCopy = async () => (await readSpace(LOCAL_SPACE)).filter((r) => !isDraft(r) && !getDesignRecord(r.id))

/** How many there are, uploaded models aside: they come with the Systainer that uses them. */
export async function countLocalDesignsToCopy(): Promise<number> {
  if (!isAccountSpace()) return 0
  return (await localToCopy()).filter((r) => splitKey(r.id).kind !== 'model').length
}

/**
 * Copy this device's no-account designs into the signed-in account. The originals stay
 * where they are and show again after signing out. Designs already copied are skipped.
 */
export async function copyLocalDesigns(): Promise<number> {
  if (!isAccountSpace()) return 0
  let n = 0
  for (const r of await localToCopy()) {
    await saveDesign({ id: r.id, name: r.name, updatedAt: r.updatedAt, shapes: r.shapes, data: r.data })
    if (splitKey(r.id).kind !== 'model') n++
  }
  void syncNow()
  return n
}

/** Before deleting an account: keep its designs on this device as no-account designs. */
export async function keepAccountDesignsOnDevice() {
  if (!isAccountSpace()) return
  await copyToSpace(LOCAL_SPACE, allDesignRecords(), uid)
}
