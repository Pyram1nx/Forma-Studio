// The open design on a tool page that keeps designs of its own (Systainer Insert, Joinery, 3D Carve): it
// autosaves what the tool reports, and gives the app menu its file actions (Rename, Save and Open
// on the computer, Duplicate, New, Open Recent). Storage is in ./toolDesigns.
import { useEffect, useRef, useState } from 'react'
import { uid } from '../model/ids'
import { useStore } from '../state/store'
import { itemKey, onRemoteDesignChange } from '../storage/designStore'
import { openTextFile, saveTextFile, type DocHandle } from '../io/projectFile'
import ToolThumb from './ToolThumb'
import type { MenuDesign } from '../editor/AppMenu'
import { readJoineryStart } from './dovetail/joineryStart'
import {
  getToolDesign,
  isDefaultToolName,
  legacyToolState,
  listToolDesigns,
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
  /** Name the design after what is in it, while it still has its default name. */
  suggestName: (name: string) => void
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
  /** Nothing has been done to it yet: a new design as the tool opens it. Kept here, not synced. */
  const draft = useRef(design.data === null)

  const write = () => {
    clearTimeout(timer.current)
    timer.current = undefined
    putToolDesign(tool, latest.current, { draft: draft.current })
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
    // Not an edit, so opening a design neither redates it nor sends it to the account again.
    const cur = latest.current
    if (fileBase.current === null) {
      fileBase.current = raw
      latest.current = { ...cur, data: raw }
      if (cur.data === null) write()
      return
    }
    setDirty(raw !== fileBase.current)
    if (cur.data === raw) return
    draft.current = false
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
    draft.current = d.data === null
    setDirty(false)
    setDesign(d)
    setGeneration((g) => g + 1)
  }

  // Account sync brought a newer version of the open design from another device.
  const onRemote = (key: string) => {
    if (key !== itemKey(tool, latest.current.id)) return
    const remote = getToolDesign(tool, latest.current.id)
    if (!remote || (remote.data === latest.current.data && remote.name === latest.current.name)) return
    if (timer.current !== undefined) {
      // Edits here are about to save over it: keep the other device's version as a copy.
      putToolDesign(tool, { ...remote, id: uid('t'), name: `${remote.name} (from another device)` })
      toast(`“${remote.name}” was also changed on another device. That version is saved as a copy.`)
      return
    }
    switchTo(remote, handle.current)
    toast('Updated with changes from another device')
  }
  const remoteRef = useRef(onRemote)
  useEffect(() => {
    remoteRef.current = onRemote
  })
  useEffect(() => onRemoteDesignChange((key) => remoteRef.current(key)), [])

  const rename = (name: string) => {
    draft.current = false
    latest.current = { ...latest.current, name, updatedAt: new Date().toISOString() }
    write()
    setDesign(latest.current)
  }

  const suggestName = (name: string) => {
    if (name.trim() && isDefaultToolName(tool, latest.current.name)) rename(name.trim())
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
    putToolDesign(tool, d, { draft: d.data === null })
    switchTo(d)
    if (msg) toast(msg)
  }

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
    recentThumb: (entry) => <ToolThumb tool={tool} design={entry as ToolDesign} className="recent__thumb recent__thumb--tool" />,
  }

  return { design, generation, onSave, suggestName, flush, save, openFromComputer, menu }
}
