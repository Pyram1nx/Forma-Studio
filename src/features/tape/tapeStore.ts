// The tape generator's saved state: the options as last left (a setting that follows the
// account), and the presets the user keeps by name (items of their own, like designs).
import { useEffect, useState } from 'react'
import { uid } from '../../model/ids'
import { deleteItem, listItems, saveItem, subscribeDesigns } from '../../storage/designStore'
import { readScoped, SYNCED_SETTINGS, writeScoped } from '../../storage/space'
import { DEFAULT_TAPE_OPTIONS, DOMINO_COUNT, type TapeOptions } from './tapeGeometry'

export interface TapePreset {
  id: string
  name: string
  options: TapeOptions
}

const CHOICES = { page: ['letter', 'a4', 'custom'], orientation: ['portrait', 'landscape'], mode: ['strips', 'sheet'] } as const

/** Options from storage: anything missing or of the wrong kind takes its default. */
export function cleanTapeOptions(v: unknown): TapeOptions {
  const from = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  const out: Record<string, unknown> = { ...DEFAULT_TAPE_OPTIONS }
  for (const [k, d] of Object.entries(DEFAULT_TAPE_OPTIONS)) {
    const x = from[k]
    if (k in CHOICES ? (CHOICES[k as keyof typeof CHOICES] as readonly unknown[]).includes(x) : typeof d === 'number' ? typeof x === 'number' && Number.isFinite(x) && x >= 0 : typeof x === typeof d) out[k] = x
  }
  out.start = Math.floor(out.start as number) % DOMINO_COUNT
  return out as unknown as TapeOptions
}

const parse = (raw: string | null): unknown => {
  try {
    return JSON.parse(raw ?? 'null')
  } catch {
    return null
  }
}

export const parseTapeOptions = (raw: string | null) => cleanTapeOptions(parse(raw))
export const loadTapeOptions = () => parseTapeOptions(readScoped(SYNCED_SETTINGS.tape))

export function rememberTapeOptions(o: TapeOptions) {
  const next = JSON.stringify(o)
  const now = readScoped(SYNCED_SETTINGS.tape)
  // Looking at the page is not a change to save.
  if (now === next || (now === null && next === JSON.stringify(DEFAULT_TAPE_OPTIONS))) return
  writeScoped(SYNCED_SETTINGS.tape, next)
}

/** Whether two sets of options print the same tape. Which sheet of it is up is not part of that. */
export const sameTape = (a: TapeOptions, b: TapeOptions) => (Object.keys(DEFAULT_TAPE_OPTIONS) as (keyof TapeOptions)[]).every((k) => k === 'start' || a[k] === b[k])

/** Saved presets, by name. */
export const listTapePresets = (): TapePreset[] =>
  listItems('tape')
    .map((r) => ({ id: r.id, name: r.name, options: cleanTapeOptions((parse(r.data) as { options?: unknown } | null)?.options) }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))

export function putTapePreset(p: TapePreset) {
  void saveItem('tape', { id: p.id, name: p.name, updatedAt: new Date().toISOString(), data: JSON.stringify(p) })
}

export function addTapePreset(name: string, options: TapeOptions): TapePreset {
  const p = { id: uid('tape'), name: name.trim() || 'My tape', options }
  putTapePreset(p)
  return p
}

export const removeTapePreset = (id: string) => void deleteItem('tape', id)

/** The presets, live (another page or device may change them). */
export function useTapePresets(): TapePreset[] {
  const [list, setList] = useState(listTapePresets)
  useEffect(() => subscribeDesigns(() => setList(listTapePresets())), [])
  return list
}
