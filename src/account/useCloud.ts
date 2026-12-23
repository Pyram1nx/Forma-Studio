import { useEffect, useState } from 'react'
import { isAccountSpace } from '../storage/space'
import { useSync } from '../storage/sync'

export type CloudState = 'saved' | 'waiting' | 'saving' | 'offline' | 'signin' | 'error'

export interface Cloud {
  state: CloudState
  /** "Saved to cloud" */
  label: string
  /** The sentence under it. */
  detail: string
}

/** A save is shown at least this long, so a quick one reads as a save and not a flicker. */
const MIN_SAVING_MS = 900

export function ago(iso: string | null): string {
  if (!iso) return ''
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000)
  if (s < 45) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  return new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' })
}

/** How saving to the account is going, in words and as an icon state. Null without an account. */
export function useCloud(): Cloud | null {
  const { status, pending, lastSyncedAt, error } = useSync()
  // Looking for other devices' changes is not a save: only sending something counts.
  const sending = status === 'syncing' && pending > 0
  const [held, setHeld] = useState(false)
  useEffect(() => {
    if (sending) {
      setHeld(true)
      return
    }
    const t = setTimeout(() => setHeld(false), MIN_SAVING_MS)
    return () => clearTimeout(t)
  }, [sending])
  // Re-render now and then so "2 min ago" stays true.
  const [, tick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 30_000)
    return () => clearInterval(t)
  }, [])

  if (!isAccountSpace() || status === 'off') return null
  if (status === 'signin') return { state: 'signin', label: 'Sign in to save', detail: 'Your session ended. Your work is safe on this device.' }
  if (status === 'offline') return { state: 'offline', label: 'Offline', detail: 'Saved on this device. It goes to the cloud when you are back online.' }
  if (status === 'error') return { state: 'error', label: 'Not saved to cloud', detail: error ?? 'It will try again shortly.' }
  if (sending || held) return { state: 'saving', label: 'Saving to cloud…', detail: 'Keep working, this happens in the background.' }
  if (pending > 0) return { state: 'waiting', label: 'Changes to save', detail: 'They save to the cloud in a few seconds.' }
  const when = ago(lastSyncedAt)
  return { state: 'saved', label: 'Saved to cloud', detail: when ? `Last checked ${when}. Autosaves as you work.` : 'Autosaves as you work.' }
}
