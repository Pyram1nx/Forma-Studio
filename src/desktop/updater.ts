// In-app updates for the desktop app (Mac, Windows, Linux). The app reads latest.json from
// the newest GitHub Release, and when that names a newer version it downloads the signed
// update for this platform and installer type, installs it over the running app and
// restarts. Nobody has to download an installer by hand.
//
// Every window runs its own copy of this store (each window is its own page). They check
// on their own; the update prompt shows once per version across windows (PROMPTED_KEY),
// while the Update button shows in every window for as long as an update is waiting.
import { create } from 'zustand'
import { emit, listen, type UnlistenFn } from '@tauri-apps/api/event'
import { getVersion } from '@tauri-apps/api/app'
import { check, type Update } from '@tauri-apps/plugin-updater'
import { relaunch } from '@tauri-apps/plugin-process'
import { isDesktop } from './runtime'

/** Sent to every window just before the app restarts into the new version. */
export const PREPARE_RESTART_EVENT = 'formastudio:prepare-restart'
/** Dispatched on window by the app menu to run a check that reports "up to date" too. */
export const CHECK_UPDATES_EVENT = 'formastudio:check-updates'

const AUTO_KEY = 'forma.update.auto.v1'
const PROMPTED_KEY = 'forma.update.prompted.v1'
/** First check a little after launch, so it never competes with opening the app. */
const FIRST_CHECK_MS = 4000
/** Then again while the app stays open. */
const RECHECK_MS = 6 * 60 * 60 * 1000
/** Time the other windows get to write their autosave before the restart. */
const FLUSH_MS = 500

export type UpdatePhase = 'idle' | 'checking' | 'uptodate' | 'available' | 'downloading' | 'installing' | 'error'

interface UpdaterState {
  /** This app's version, once known. */
  current: string | null
  phase: UpdatePhase
  /** The newer version on offer, and its release notes. */
  version: string | null
  notes: string
  /** 0..1 while downloading, null when the size is unknown. */
  progress: number | null
  error: string
  /** Last successful check (ms). */
  checkedAt: number | null
  /** Show the "update available" prompt. */
  prompt: boolean
  auto: boolean
}

export const useUpdater = create<UpdaterState>(() => ({
  current: null,
  phase: 'idle',
  version: null,
  notes: '',
  progress: null,
  error: '',
  checkedAt: null,
  prompt: false,
  auto: readAuto(),
}))

let pending: Update | null = null

function readAuto(): boolean {
  try {
    return localStorage.getItem(AUTO_KEY) !== 'off'
  } catch {
    return true
  }
}

/** Turn the automatic checks on or off (saved on this device). */
export function setAutoCheck(on: boolean) {
  try {
    localStorage.setItem(AUTO_KEY, on ? 'on' : 'off')
  } catch {
    /* not remembered */
  }
  useUpdater.setState({ auto: on })
}

/** Plain-language reason for a failed check or install. */
function describe(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e)
  if (/network|connect|dns|timed? ?out|offline|request|sending/i.test(msg)) return 'No connection to GitHub. Check your internet connection and try again.'
  if (/signature/i.test(msg)) return 'The download did not pass its signature check, so it was not installed.'
  if (/permission|denied|authori[sz]|pkexec|polkit|access/i.test(msg)) return 'The update needs permission to replace the app, and it was not given.'
  return msg || 'Something went wrong.'
}

/**
 * Ask GitHub for a newer version. A manual check (menu, Settings) also reports "up to
 * date" and errors; an automatic one stays quiet unless it finds something.
 */
export async function checkForUpdates(manual = false): Promise<UpdatePhase> {
  if (!isDesktop()) return 'idle'
  const s = useUpdater.getState()
  if (s.phase === 'checking' || s.phase === 'downloading' || s.phase === 'installing') return s.phase
  useUpdater.setState({ phase: 'checking', error: '' })
  try {
    const found = await check({ timeout: 30_000 })
    if (!found) {
      pending = null
      useUpdater.setState({ phase: 'uptodate', version: null, notes: '', checkedAt: Date.now() })
      return 'uptodate'
    }
    if (pending && pending !== found) void pending.close().catch(() => {})
    pending = found
    let prompted = ''
    try {
      prompted = localStorage.getItem(PROMPTED_KEY) ?? ''
    } catch {
      /* ignore */
    }
    useUpdater.setState({
      phase: 'available',
      version: found.version,
      notes: found.body?.trim() ?? '',
      checkedAt: Date.now(),
      // Prompt once per version; asking again is the Update button's job.
      prompt: manual || prompted !== found.version,
    })
    return 'available'
  } catch (e) {
    // Offline, or no release published yet: the app works the same, so stay quiet.
    console.warn('Update check failed', e)
    const phase: UpdatePhase = manual ? 'error' : pending ? 'available' : 'idle'
    useUpdater.setState({ phase, error: manual ? describe(e) : '' })
    return phase
  }
}

/** Close the prompt; the Update button stays. */
export function dismissPrompt() {
  const v = useUpdater.getState().version
  try {
    if (v) localStorage.setItem(PROMPTED_KEY, v)
  } catch {
    /* ignore */
  }
  useUpdater.setState({ prompt: false })
}

/**
 * Download, install and restart. Every open window saves its work first. On Windows the
 * installer closes the app itself and opens the new version; elsewhere the app restarts.
 */
export async function installUpdate(): Promise<void> {
  const update = pending
  if (!update) return
  const s = useUpdater.getState()
  if (s.phase === 'downloading' || s.phase === 'installing') return
  try {
    localStorage.setItem(PROMPTED_KEY, update.version)
  } catch {
    /* ignore */
  }
  useUpdater.setState({ phase: 'downloading', progress: 0, error: '' })
  try {
    let total = 0
    let got = 0
    await update.download((ev) => {
      if (ev.event === 'Started') {
        total = ev.data.contentLength ?? 0
        useUpdater.setState({ progress: total ? 0 : null })
      } else if (ev.event === 'Progress') {
        got += ev.data.chunkLength
        if (total) useUpdater.setState({ progress: Math.min(1, got / total) })
      }
    })
    useUpdater.setState({ phase: 'installing', progress: 1 })
    await emit(PREPARE_RESTART_EVENT)
    await new Promise((r) => setTimeout(r, FLUSH_MS))
    await update.install()
    await relaunch()
  } catch (e) {
    console.error('Update failed', e)
    useUpdater.setState({ phase: 'error', progress: null, error: describe(e), prompt: true })
  }
}

/**
 * Start the checks for this window: one shortly after launch and then every few hours,
 * if automatic checks are on, plus the menu's Check for Updates, whose outcome goes to
 * `report` unless it found an update (the prompt shows that). Returns a cleanup.
 */
export function startUpdateChecks(report?: (message: string) => void): () => void {
  if (!isDesktop()) return () => {}
  void getVersion()
    .then((v) => useUpdater.setState({ current: v }))
    .catch(() => {})
  const auto = () => {
    if (useUpdater.getState().auto) void checkForUpdates(false)
  }
  const first = window.setTimeout(auto, FIRST_CHECK_MS)
  const again = window.setInterval(auto, RECHECK_MS)
  const onManual = () =>
    void checkForUpdates(true).then((phase) => {
      if (phase === 'uptodate') report?.(`Forma Studio is up to date${useUpdater.getState().current ? ` (${useUpdater.getState().current})` : ''}`)
      else if (phase === 'error') report?.('Could not check for updates. ' + useUpdater.getState().error)
    })
  window.addEventListener(CHECK_UPDATES_EVENT, onManual)
  return () => {
    window.clearTimeout(first)
    window.clearInterval(again)
    window.removeEventListener(CHECK_UPDATES_EVENT, onManual)
  }
}

/** Run `save` in this window when the app is about to restart for an update. */
export function onPrepareRestart(save: () => void): () => void {
  if (!isDesktop()) return () => {}
  let stop: UnlistenFn | null = null
  let gone = false
  void listen(PREPARE_RESTART_EVENT, () => save()).then((fn) => {
    if (gone) fn()
    else stop = fn
  })
  return () => {
    gone = true
    stop?.()
  }
}
