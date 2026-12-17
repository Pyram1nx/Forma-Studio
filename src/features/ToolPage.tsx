// The standalone pages for /3d-carve, /joinery and /systainer. Each shows one tool full
// screen; Import takes its shapes to the studio's design, Close goes back to the studio.
// Systainer Insert and Joinery keep designs of their own (./useToolDesign), with the Forma logo
// in the top left corner opening the studio's app menu for them.
import { lazy, Suspense, useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react'
import type { ImportPayload, Units } from '../model/types'
import { defaultUnits, rememberUnits, useStore } from '../state/store'
import { autosave, loadLast, setLastDesign } from '../io/projectFile'
import { flushDesigns, persistPendingNow } from '../storage/designStore'
import { onPrepareRestart } from '../desktop/updater'
import LoadingDomino from '../ui/LoadingDomino'
import { LogoMenuButton } from '../ui/LogoMenuButton'
import { AppMenuDrawer } from '../editor/AppMenu'
import { Toast } from '../editor/Chrome'
import { clearToolReturn, goToStudio, leaveTool, readHandoff, writeHandoff, type ToolId } from './toolRoutes'
import { useToolDesign } from './useToolDesign'
import type { DesignTool } from './toolDesigns'
import '../styles/app.css'
import '../styles/mobile-dialogs.css'
import '../styles/desktop.css'
import '../styles/no-select.css'

/** What every tool takes. */
interface ToolProps {
  units: Units
  onClose: () => void
  onImport: (p: ImportPayload) => void
  onUnitsChange: (u: Units) => void
}

/** What a tool that keeps designs takes as well (SystainerDialog, DovetailDialog). */
interface DesignToolProps extends ToolProps {
  saved: string | null
  onSave: (raw: string) => void
  menuButton: ReactNode
}

const TOOLS = {
  carve3d: { title: '3D Carve', Component: lazy(() => import('./carve3d/Carve3DDialog')) as ComponentType<ToolProps> },
  joinery: { title: 'Joinery', Component: lazy(() => import('./dovetail/DovetailDialog')) as ComponentType<DesignToolProps> },
  systainer: { title: 'Systainer Insert', Component: lazy(() => import('./systainer/SystainerDialog')) as ComponentType<DesignToolProps> },
} satisfies Record<ToolId, unknown>

const isDesignTool = (tool: ToolId): tool is DesignTool => tool === 'systainer' || tool === 'joinery'

// The page's keys, ahead of the tool's own: a capturing listener on window added before any tool
// mounts (listeners on one target run in the order they were added), so Escape closes the menu
// rather than reaching a tool that would close itself on it.
let pageKeys: ((e: KeyboardEvent) => void) | null = null
if (typeof window !== 'undefined') window.addEventListener('keydown', (e) => pageKeys?.(e), true)

const inField = (t: EventTarget | null) => !!(t as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable]')

/**
 * Too large to hand over in sessionStorage: add it to the last design here and save that
 * (the studio opens it as usual, but the import is not an undo step there).
 */
async function importIntoLastDesign(payload: ImportPayload) {
  const st = useStore.getState()
  const last = loadLast()
  if (last) st.setDoc(last)
  st.importPayload(payload)
  const doc = useStore.getState().doc
  setLastDesign(doc.id)
  await autosave(doc)
  await flushDesigns()
  writeHandoff({ docId: doc.id, dirty: true })
}

export default function ToolPage({ tool }: { tool: ToolId }) {
  const { title } = TOOLS[tool]
  // Units follow the design the shapes will land in.
  const [units, setUnits] = useState<Units>(() => loadLast()?.units ?? defaultUnits())
  const [busy, setBusy] = useState(false)
  const importing = useRef(false)

  /** A tool's units picker: the pick re-labels the tool at once, is remembered for new designs
      (as the studio's setUnits does), and moves the design these shapes will land in with it. */
  const changeUnits = (u: Units) => {
    setUnits(u)
    rememberUnits(u)
    const last = loadLast()
    if (last && last.units !== u) void autosave({ ...last, units: u }).then(() => flushDesigns())
  }

  // Restarting into an update (started from the home window): write saves still in flight.
  useEffect(() => onPrepareRestart(persistPendingNow), [])

  useEffect(() => {
    // A tool with designs names the open one too (DesignToolPage).
    if (!isDesignTool(tool)) document.title = `Forma Studio | ${title}`
  }, [tool, title])

  const onImport = (payload: ImportPayload) => {
    importing.current = true
    setBusy(true)
    void (async () => {
      if (!writeHandoff({ ...readHandoff(), payload })) await importIntoLastDesign(payload)
      clearToolReturn()
      goToStudio()
    })()
  }

  // The tool calls onClose right after onImport; that navigation is already under way.
  // Opened from the account home, Close goes back there instead of to the studio.
  const onClose = () => {
    if (!importing.current) leaveTool()
  }

  const props: ToolProps = { units, onClose, onImport, onUnitsChange: changeUnits }
  const Carve = TOOLS.carve3d.Component
  return (
    <div className="App theme--design tool-page">
      {isDesignTool(tool) ? (
        <DesignToolPage tool={tool} props={props} />
      ) : (
        <Suspense fallback={<LoadingDomino withOverlay />}>
          <Carve {...props} />
        </Suspense>
      )}
      {busy && <LoadingDomino withOverlay />}
    </div>
  )
}

/** Systainer Insert or Joinery: the open design, the logo and the app menu it opens. */
function DesignToolPage({ tool, props }: { tool: DesignTool; props: ToolProps }) {
  const { title, Component } = TOOLS[tool]
  const session = useToolDesign(tool)
  const [menuOpen, setMenuOpen] = useState(false)

  useEffect(() => {
    document.title = `Forma Studio | ${title} · ${session.design.name}`
  }, [title, session.design.name])

  const onKey = (e: KeyboardEvent) => {
    const mod = e.metaKey || e.ctrlKey
    const k = e.key.toLowerCase()
    // The studio's file shortcuts, on this tool's design.
    if (mod && !e.altKey && (k === 's' || k === 'o')) {
      e.preventDefault()
      e.stopImmediatePropagation()
      setMenuOpen(false)
      if (k === 's') void session.save(e.shiftKey)
      else void session.openFromComputer()
      return
    }
    if (!menuOpen) return
    // The menu's rename field keeps its own keys (Escape cancels the rename there).
    if (inField(e.target) && (e.target as HTMLElement).closest('.app-menu')) return
    // Nothing reaches the tool behind the open menu; Escape closes the menu.
    e.stopImmediatePropagation()
    if (e.key === 'Escape') {
      e.preventDefault()
      setMenuOpen(false)
    }
  }
  // Re-registered each render, so it sees this render's menu state and design.
  useEffect(() => {
    pageKeys = onKey
    return () => {
      if (pageKeys === onKey) pageKeys = null
    }
  })

  return (
    <>
      <Suspense fallback={<LoadingDomino withOverlay />}>
        <Component
          key={session.design.id + ':' + session.generation}
          {...props}
          saved={session.design.data}
          onSave={session.onSave}
          menuButton={<LogoMenuButton open={menuOpen} onOpen={() => setMenuOpen(true)} />}
        />
      </Suspense>
      <div className="tool-page__menu">
        <AppMenuDrawer open={menuOpen} onClose={() => setMenuOpen(false)} here={tool} design={session.menu} />
      </div>
      <Toast />
    </>
  )
}
