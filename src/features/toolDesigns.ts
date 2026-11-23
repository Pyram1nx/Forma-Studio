// Saved designs for the Systainer Insert and Joinery tools: each tool keeps a list of named
// designs, like the studio's, and opens on the last one used. A design's `data` is the tool's
// own JSON (the Systainer layout, the Joinery drafts); this module never looks inside it.
//
// The list is kept per storage space (no account, or each account) in localStorage, on this
// device. It is not an account-synced setting: settings sync as one blob where "this device
// wins", which would drop a design made on another device.
//
// A design saved to the computer is a .forma file like a studio design, with `tool` set, so
// each page can tell the other's files apart (see parseToolFile and projectFile.parseDoc).
import { uid } from '../model/ids'
import { readScoped, SYNCED_SETTINGS, writeScoped } from '../storage/space'

export type DesignTool = 'systainer' | 'joinery'

export interface ToolDesign {
  id: string
  name: string
  createdAt: string
  updatedAt: string
  /** The tool's state as JSON; null = a new design, which the tool opens with its defaults. */
  data: string | null
}

export const TOOL_DESIGN_LABEL: Record<DesignTool, string> = { systainer: 'Systainer Insert', joinery: 'Joinery' }
/** Base of the default names: Systainer-1, Joint-1. */
const NAME_BASE: Record<DesignTool, string> = { systainer: 'Systainer', joinery: 'Joint' }

const listKey = (tool: DesignTool) => `formastudio:${tool}-designs`
/** The design this device opens the tool on (not shared between devices). */
const currentKey = (tool: DesignTool) => `formastudio:${tool}-design-current`
/** Set by an account home page's New button: the next tool page starts a new design. */
const NEW_KEY = 'formastudio:tool-design-new'

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

function valid(d: unknown): d is ToolDesign {
  return (
    isObj(d) &&
    typeof d.id === 'string' &&
    !!d.id &&
    typeof d.name === 'string' &&
    typeof d.createdAt === 'string' &&
    typeof d.updatedAt === 'string' &&
    (d.data === null || typeof d.data === 'string')
  )
}

/** Every saved design of the tool, newest first. */
export function listToolDesigns(tool: DesignTool): ToolDesign[] {
  try {
    const raw = JSON.parse(readScoped(listKey(tool)) ?? '[]') as unknown
    return (Array.isArray(raw) ? raw.filter(valid) : []).sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0))
  } catch {
    return []
  }
}

export const getToolDesign = (tool: DesignTool, id: string) => listToolDesigns(tool).find((d) => d.id === id) ?? null

/** Returns false when storage refused it (full or blocked). */
function writeList(tool: DesignTool, list: ToolDesign[]): boolean {
  return writeScoped(listKey(tool), JSON.stringify(list))
}

/** Add the design, or replace the saved one with its id. Returns false when storage refused it. */
export function putToolDesign(tool: DesignTool, design: ToolDesign): boolean {
  const list = listToolDesigns(tool).filter((d) => d.id !== design.id)
  return writeList(tool, [design, ...list])
}

export function removeToolDesign(tool: DesignTool, id: string) {
  writeList(
    tool,
    listToolDesigns(tool).filter((d) => d.id !== id),
  )
}

export function currentToolDesignId(tool: DesignTool): string | null {
  return readScoped(currentKey(tool))
}

export function setCurrentToolDesign(tool: DesignTool, id: string) {
  writeScoped(currentKey(tool), id)
}

/** The first free default name: Systainer-1, Systainer-2… */
export function nextToolDesignName(tool: DesignTool): string {
  const names = new Set(listToolDesigns(tool).map((d) => d.name))
  let i = 1
  while (names.has(`${NAME_BASE[tool]}-${i}`)) i++
  return `${NAME_BASE[tool]}-${i}`
}

/** A new, unsaved design (put it to keep it). */
export function newToolDesign(tool: DesignTool, data: string | null = null, name = nextToolDesignName(tool)): ToolDesign {
  const now = new Date().toISOString()
  return { id: uid('t'), name, createdAt: now, updatedAt: now, data }
}

/** The account home's New button: the tool page it opens starts a new design. */
export function requestNewToolDesign(tool: DesignTool) {
  try {
    sessionStorage.setItem(NEW_KEY, tool)
  } catch {
    /* storage blocked: the tool opens on its last design */
  }
}

/** Whether a new design was asked for this tool; asking clears the request. */
export function takeNewToolDesignRequest(tool: DesignTool): boolean {
  try {
    const v = sessionStorage.getItem(NEW_KEY)
    if (v === null) return false
    sessionStorage.removeItem(NEW_KEY)
    return v === tool
  } catch {
    return false
  }
}

/**
 * The design to open the tool on: the current one, else the newest, else a new one. A new one
 * starts from `legacy` when given: the tool's single autosaved state from before designs existed.
 * The design returned is saved and made current.
 */
export function openingToolDesign(tool: DesignTool, opts: { fresh?: boolean; legacy?: () => string | null } = {}): ToolDesign {
  const list = listToolDesigns(tool)
  let design: ToolDesign | null = null
  if (!opts.fresh) {
    const id = currentToolDesignId(tool)
    design = (id ? list.find((d) => d.id === id) : undefined) ?? list[0] ?? null
  }
  if (!design) {
    design = newToolDesign(tool, !opts.fresh && !list.length ? (opts.legacy?.() ?? null) : null)
    putToolDesign(tool, design)
  }
  setCurrentToolDesign(tool, design.id)
  return design
}

// ---------- The single autosave from before saved designs ----------

/** Joinery's one remembered joint (DovetailDialog's STORE). */
const LEGACY_JOINERY_KEY = 'formastudio:joinery-v2'

/**
 * The tool's single autosaved state from before saved designs. The first design starts from it,
 * so nothing made before is lost.
 */
export function legacyToolState(tool: DesignTool): string | null {
  if (tool === 'systainer') return readScoped(SYNCED_SETTINGS.systainer)
  try {
    return localStorage.getItem(LEGACY_JOINERY_KEY)
  } catch {
    return null
  }
}

/**
 * The open Systainer design is still written to the account-synced layout as well: the account
 * home's Systainers page shows it ("Your insert … opens where you left off").
 */
export function mirrorLegacyToolState(tool: DesignTool, data: string) {
  if (tool === 'systainer' && readScoped(SYNCED_SETTINGS.systainer) !== data) writeScoped(SYNCED_SETTINGS.systainer, data)
}

// ---------- Files ----------

const APP = 'FormaStudio'

/** A design as a .forma file. The tool's data is stored as JSON, not as a string of it. */
export function serializeToolFile(tool: DesignTool, d: ToolDesign): string {
  let data: unknown = null
  try {
    data = d.data === null ? null : JSON.parse(d.data)
  } catch {
    data = null
  }
  return JSON.stringify({ app: APP, version: 1, tool, id: d.id, name: d.name, createdAt: d.createdAt, updatedAt: d.updatedAt, data })
}

/** The tools whose files projectFile.parseDoc should turn away, with where to open them. */
export function toolOfFile(d: unknown): DesignTool | null {
  return isObj(d) && (d.tool === 'systainer' || d.tool === 'joinery') ? d.tool : null
}

/** Read a .forma file for this tool. Throws a message to show when it is not one. */
export function parseToolFile(tool: DesignTool, text: string): ToolDesign {
  let d: unknown
  try {
    d = JSON.parse(text)
  } catch {
    throw new Error('Not a Forma Studio design file')
  }
  if (!isObj(d) || d.app !== APP) throw new Error('Not a Forma Studio design file')
  const other = toolOfFile(d)
  if (other !== tool) {
    if (other) throw new Error(`This is a ${TOOL_DESIGN_LABEL[other]} design. Open it from ${TOOL_DESIGN_LABEL[other]}.`)
    throw new Error(`This is a studio design. Open it from the studio.`)
  }
  if (typeof d.version === 'number' && d.version > 1) throw new Error('This design was made by a newer version of Forma Studio')
  const now = new Date().toISOString()
  return {
    id: typeof d.id === 'string' && /^[\w-]{1,80}$/.test(d.id) ? d.id : uid('t'),
    name: typeof d.name === 'string' && d.name.trim() ? d.name.trim() : nextToolDesignName(tool),
    createdAt: typeof d.createdAt === 'string' ? d.createdAt : now,
    updatedAt: typeof d.updatedAt === 'string' ? d.updatedAt : now,
    data: isObj(d.data) ? JSON.stringify(d.data) : null,
  }
}
