// The open design on a tool page that keeps designs of its own (Systainer Insert, Joinery): it
// autosaves what the tool reports, and gives the app menu its file actions (Rename, Save and Open
// on the computer, Duplicate, New, Open Recent). Storage is in ./toolDesigns.
import { useEffect, useRef, useState } from 'react'
import { useStore } from '../state/store'
import { openTextFile, saveTextFile, type DocHandle } from '../io/projectFile'
import * as Ic from '../ui/icons'
import type { MenuDesign } from '../editor/AppMenu'
import { readJoineryStart } from './dovetail/joineryStart'
import {
  getToolDesign,
  legacyToolState,
  listToolDesigns,
  mirrorLegacyToolState,
  newToolDesign,
  openingToolDesign,
  parseToolFile,
  putToolDesign,
  removeToolDesign,
  serializeToolFile,
  setCurrentToolDesign,
  takeNewToolDesignRequest,
  type DesignTool,
  type ToolDesign,
} from './toolDesigns'

/** How long edits wait before they are written (drags report every frame). */
const SAVE_DELAY = 400

const opened = new Map<DesignTool, ToolDesign>()
/**
 * The design this page load opens, worked out once: StrictMode runs state initialisers twice,
 * and a start that asks for a new design must not make two.
 */
function openOnce(tool: DesignTool): ToolDesign {
  let d = opened.get(tool)
  if (!d) {
    // The account home's New button, or a Joints-page layout to start from: a new design, so
    // the one open before is kept as it is.
    const fresh = takeNewToolDesignRequest(tool) || (tool === 'joinery' && readJoineryStart() !== null)
    d = openingToolDesign(tool, { fresh, legacy: () => legacyToolState(tool) })
    opened.set(tool, d)
  }
  return d
}

const isAbort = (e: unknown) => (e as Error)?.name === 'AbortError' || (e as Error)?.message === 'No file'
const toast = (msg: string) => useStore.getState().showToast(msg)

export interface ToolDesignSession {
  design: ToolDesign
  /** Changes when another design is opened: the tool remounts on it. */
  generation: number
  /** The tool's state changed: autosave it. */
  onSave: (raw: string) => void
  /** Write anything waiting for the autosave delay now. */
  flush: () => void
  save: (saveAs?: boolean) => Promise<void>
  openFromComputer: () => Promise<void>
  /** The app menu's view of the design. */
  menu: MenuDesign
}

export function useToolDesign(tool: DesignTool): ToolDesignSession {
  const [design, setDesign] = useState<ToolDesign>(() => openOnce(tool))
  const [generation, setGeneration] = useState(0)
  const [dirty, setDirty] = useState(false)
  /** The design as last reported; ahead of `design` while a drag reports every frame. */
  const latest = useRef(design)
  /** Where Save writes without asking (the file it was opened from or last saved to). */
  const handle = useRef<DocHandle | null>(null)
  /** The state when it was opened or last saved to the computer: the Save dot shows when it differs. */
  const fileBase = useRef<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const warned = useRef(false)

  const write = () => {
    clearTimeout(timer.current)
    timer.current = undefined
    const d = latest.current
    if (!putToolDesign(tool, d)) {
      if (!warned.current) toast("Couldn't autosave — browser storage is full. Save to your computer.")
      warned.current = true
      return
    }
    if (d.data !== null) mirrorLegacyToolState(tool, d.data)
  }
  const flush = () => {
    if (timer.current !== undefined) write()
  }

  // Leaving the page (Import, Close, another tool, a reload, the tab closing) writes what's waiting.
  useEffect(() => {
    const onHide = () => flush()
    const onVisibility = () => document.visibilityState === 'hidden' && flush()
    window.addEventListener('pagehide', onHide)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('pagehide', onHide)
      document.removeEventListener('visibilitychange', onVisibility)
      flush()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const onSave = (raw: string) => {
    // The first report after opening is the design as the tool reads it: the baseline for the Save dot.
    if (fileBase.current === null) fileBase.current = raw
    else setDirty(raw !== fileBase.current)
    const cur = latest.current
    if (cur.data === raw) return
    latest.current = { ...cur, data: raw, updatedAt: new Date().toISOString() }
    clearTimeout(timer.current)
    timer.current = setTimeout(write, SAVE_DELAY)
  }

  /** Open another design: saved first, made current, and the tool remounted on it. */
  const switchTo = (d: ToolDesign, fileHandle: DocHandle | null = null) => {
    flush()
    setCurrentToolDesign(tool, d.id)
    latest.current = d
    handle.current = fileHandle
    fileBase.current = null
    setDirty(false)
    setDesign(d)
    setGeneration((g) => g + 1)
  }

  const rename = (name: string) => {
    latest.current = { ...latest.current, name, updatedAt: new Date().toISOString() }
    write()
    setDesign(latest.current)
  }

  const save = async (saveAs = false) => {
    flush()
    const d = latest.current
    try {
      const h = await saveTextFile(serializeToolFile(tool, d), d.name, handle.current, saveAs)
      handle.current = h
      if (latest.current.data === d.data) {
        fileBase.current = d.data
        setDirty(false)
      }
      toast(h ? `Saved ${h.name}` : 'Design downloaded — open it later with “Open from Computer”')
    } catch (e) {
      if (!isAbort(e)) toast('Save failed: ' + (e as Error).message)
    }
  }

  const openFromComputer = async () => {
    try {
      const { text, handle: h } = await openTextFile()
      const d = parseToolFile(tool, text)
      // Opening a design kept here too replaces it with the file's version, as the studio does.
      putToolDesign(tool, d)
      switchTo(d, h)
      toast(`Opened ${d.name}`)
    } catch (e) {
      if (!isAbort(e)) toast('Could not open: ' + (e as Error).message)
    }
  }

  const create = (d: ToolDesign, msg?: string) => {
    flush()
    if (!putToolDesign(tool, d)) return toast("Couldn't save a new design — browser storage is full.")
    switchTo(d)
    if (msg) toast(msg)
  }

  const Icon = tool === 'systainer' ? Ic.IconSystainer : Ic.IconDovetail
  const menu: MenuDesign = {
    id: design.id,
    name: design.name,
    dirty,
    rename,
    save: () => void save(false),
    openFromComputer: () => void openFromComputer(),
    duplicate: () => create(newToolDesign(tool, latest.current.data, latest.current.name + ' copy'), 'Duplicated design'),
    newDesign: () => create(newToolDesign(tool)),
    listRecent: () => {
      flush()
      return listToolDesigns(tool)
    },
    openRecent: (id) => {
      flush()
      const d = getToolDesign(tool, id)
      if (d) switchTo(d)
      else toast('That design could not be opened')
    },
    removeRecent: (id) => removeToolDesign(tool, id),
    recentThumb: () => (
      <span className="recent__thumb recent__thumb--tool" aria-hidden="true">
        <Icon size={28} />
      </span>
    ),
  }

  return { design, generation, onSave, flush, save, openFromComputer, menu }
}
