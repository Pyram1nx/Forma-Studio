import { useRef, useState, type ReactNode } from 'react'
import { openTool } from './fileActions'
import { useStore } from '../state/store'
import { THEME_LABELS, THEME_PREFS, useTheme } from '../state/theme'
import * as Ic from '../ui/icons'
import { listRecent, removeRecent } from '../io/projectFile'
import DesignPreview from '../ui/DesignPreview'
import { getSession, accountsEnabled } from '../account/api'
import { isDesktop } from '../desktop/runtime'
import { CHECK_UPDATES_EVENT } from '../desktop/UpdatePrompt'
import { CloudIcon, cloudAction } from '../account/CloudStatus'
import { useCloud } from '../account/useCloud'
import { isAccountSpace } from '../storage/space'
import { openHome } from '../desktop/windows'
import { duplicateDesign, exportSvg, newDesign, openFromComputer, openRecent, saveLabel, saveToComputer } from './fileActions'
import { goToStudioDialog, switchTool, type StudioDialog, type ToolId } from '../features/toolRoutes'

// The app menu: the drawer the Forma logo (ui/LogoMenuButton) slides open, in the studio and on
// the tool pages that keep designs of their own (Systainer Insert, Joinery). Its top half is the
// open design's file actions; the bottom half goes to the rest of the app.

function Item({ icon, label, onClick, right }: { icon: ReactNode; label: string; onClick: () => void; right?: ReactNode }) {
  return (
    <button className="app-menu__item" onClick={onClick}>
      <span className="app-menu__icon" aria-hidden="true">
        {icon}
      </span>
      <span className="app-menu__label">{label}</span>
      {right}
    </button>
  )
}

/** Saving to the account: how it stands, and a click saves now. Signed out, the way in. */
function CloudItem({ close }: { close: () => void }) {
  const cloud = useCloud()
  if (!accountsEnabled()) return null
  return (
    <button
      className="app-menu__item app-menu__cloud"
      onClick={() => {
        if (cloud && cloud.state !== 'signin') return cloudAction(cloud)()
        close()
        void openHome()
      }}
    >
      <span className="app-menu__icon" aria-hidden="true">
        {cloud ? <CloudIcon state={cloud.state} size={24} /> : <Ic.IconCloud />}
      </span>
      <span className="app-menu__label">
        {cloud ? cloud.label : 'Save to Cloud'}
        <span className="app-menu__cloud-detail">{cloud ? cloud.detail : 'Sign in and your work saves itself, on every device.'}</span>
      </span>
      {cloud?.state === 'waiting' && <span className="ss-muted">Save now</span>}
    </button>
  )
}

/** Studio's short date: 26-11-07. */
function shortDate(when: string | number) {
  const d = new Date(when)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getFullYear() % 100)}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/** A design in Open Recent. */
export interface MenuRecentEntry {
  id: string
  name: string
  updatedAt: string
}

/** Where removing a recent design removes it from. */
const savedWhere = () => (isAccountSpace() ? 'your account' : 'this browser')

function RecentRow({ entry, thumb, selected, onSelect, onOpen, onRemove }: { entry: MenuRecentEntry; thumb: ReactNode; selected: boolean; onSelect: () => void; onOpen: () => void; onRemove?: () => void }) {
  return (
    <div className={'recent__row' + (selected ? ' is-selected' : '')}>
      <button className="recent__pick" aria-pressed={selected} onClick={onSelect} onDoubleClick={onOpen}>
        {thumb}
        <span className="recent__text">
          <span className="recent__name">{entry.name}</span>
          <span className="recent__info">
            Modified<span className="recent__date">{shortDate(entry.updatedAt)}</span>
          </span>
        </span>
      </button>
      {onRemove && (
        <button className="recent__del" aria-label={`Delete ${entry.name} from ${savedWhere()}`} title={`Delete from ${savedWhere()}`} onClick={onRemove}>
          <Ic.IconClose size={16} />
        </button>
      )}
    </div>
  )
}

/** The open design, as the menu's file actions see it: the studio's, or a tool's. */
export interface MenuDesign {
  id: string
  name: string
  /** Changed since it was last saved to the computer (the dot by Save). */
  dirty?: boolean
  rename: (name: string) => void
  save: () => void
  openFromComputer: () => void
  duplicate: () => void
  newDesign: () => void
  /** Items after Open from Computer that only this design has (the studio's exports, Unlock All). */
  extraItems?: (run: (fn: () => void) => () => void) => ReactNode
  /** Saved designs for Open Recent, newest first. */
  listRecent: () => MenuRecentEntry[]
  openRecent: (id: string) => void
  removeRecent: (id: string) => void
  recentThumb: (entry: MenuRecentEntry) => ReactNode
  /** Open Recent's link to every design (the account home's Designs). */
  browseAll?: () => void
}

/** Where the menu is open: the studio, or a tool page. */
export type MenuPlace = 'studio' | ToolId

export function AppMenuDrawer({ open, onClose, here, design }: { open: boolean; onClose: () => void; here: MenuPlace; design: MenuDesign }) {
  const theme = useTheme()
  const [recentOpen, setRecentOpen] = useState(false)
  const [picked, setPicked] = useState<string | null>(null)
  const [, setRecentVersion] = useState(0)
  const [renaming, setRenaming] = useState(false)
  const cancelRename = useRef(false)
  const st = useStore.getState
  const studio = here === 'studio'
  const close = () => {
    setRecentOpen(false)
    setPicked(null)
    setRenaming(false)
    onClose()
  }
  const run = (fn: () => void) => () => {
    close()
    fn()
  }
  // The home window lists every design; the menu keeps to the latest few.
  const recent = recentOpen ? design.listRecent().slice(0, 30) : []
  const showRecent = (on: boolean) => {
    setPicked(null)
    setRecentOpen(on)
  }
  const openPicked = (id: string | null) => {
    if (!id) return
    if (id !== design.id) design.openRecent(id)
    close()
  }
  const mod = navigator.platform.includes('Mac') ? '⌘' : 'Ctrl+'
  /** A tool: the studio leaves for it; a tool page goes straight there (its own item just closes the menu). */
  const goTool = (t: ToolId) => run(() => (studio ? openTool(t) : t !== here && switchTool(t)))
  /** A studio dialog: opened in place in the studio, else in the studio after going there. */
  const goDialog = (d: StudioDialog) => run(() => (studio ? st().openDialog(d) : goToStudioDialog(d)))

  return (
    <>
      <div className={'app-menu-scrim' + (open ? ' is-open' : '')} onPointerDown={close} />
      <aside className={'app-menu' + (open ? ' is-open' : '')} aria-label="Menu" inert={!open}>
        <div className={'app-menu__leading' + (recentOpen ? ' is-full' : '')}>
          <div className="app-menu__top">
            <div className="app-menu__wordmark">FORMA</div>
            <button className="app-menu__close" onClick={close} aria-label="Close menu">
              <Ic.IconClose />
            </button>
          </div>
          {recentOpen ? (
            <div className="app-menu__separator" />
          ) : renaming ? (
            <input
              className="app-menu__rename"
              aria-label="Design name"
              autoFocus
              defaultValue={design.name}
              onBlur={(e) => {
                const v = e.target.value.trim()
                if (!cancelRename.current && v && v !== design.name) design.rename(v)
                cancelRename.current = false
                setRenaming(false)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                if (e.key === 'Escape') {
                  cancelRename.current = true
                  ;(e.target as HTMLInputElement).blur()
                }
              }}
            />
          ) : (
            <button type="button" className="app-menu__file-name" onClick={() => setRenaming(true)} title="Rename" aria-label={`Rename design, currently ${design.name}`}>
              <span className="app-menu__file-text">{design.name}</span>
            </button>
          )}
          {!recentOpen ? (
            <>
              <Item icon={<Ic.IconPencil />} label="Rename" onClick={() => setRenaming(true)} />
              <Item
                icon={<Ic.IconSave />}
                label={saveLabel()}
                onClick={run(design.save)}
                right={
                  <span className="app-menu__kbd">
                    {design.dirty && !isAccountSpace() && <span className="app-menu__dirty" aria-label="Not saved to your computer" title="Not saved to your computer" />} {mod}S
                  </span>
                }
              />
              <CloudItem close={close} />
              <Item icon={<Ic.IconFolderOpen />} label="Open from Computer" onClick={run(design.openFromComputer)} right={<span className="app-menu__kbd">{mod}O</span>} />
              {design.extraItems?.(run)}
              <div className="app-menu__divider" />
              <Item icon={<Ic.IconCopyDesign />} label="Duplicate Design" onClick={run(design.duplicate)} />
              <Item icon={<Ic.IconNewFile />} label="New Design" onClick={run(design.newDesign)} />
              <Item icon={<Ic.IconRecent />} label="Open Recent" onClick={() => showRecent(true)} right={<Ic.IconChevronRight size={18} />} />
            </>
          ) : (
            <div className="recent">
              <div className="recent__head">
                <Ic.IconRecents />
                <h2 className="recent__title">Recents</h2>
              </div>
              <div className="recent__list">
                {!recent.length && <div className="ss-muted recent__empty">No designs saved here yet.</div>}
                {recent.map((r) => (
                  <RecentRow
                    key={r.id + r.updatedAt}
                    entry={r}
                    thumb={design.recentThumb(r)}
                    selected={picked === r.id}
                    onSelect={() => setPicked(r.id)}
                    onOpen={() => openPicked(r.id)}
                    onRemove={
                      r.id === design.id
                        ? undefined
                        : () => {
                            // From the account it goes on every device, so ask first.
                            if (isAccountSpace() && !window.confirm(`Delete “${r.name}” from your account? It goes on all your devices.`)) return
                            design.removeRecent(r.id)
                            if (picked === r.id) setPicked(null)
                            setRecentVersion((v) => v + 1)
                          }
                    }
                  />
                ))}
              </div>
              <div className="recent__foot">
                <div className="recent__actions">
                  <button className="recent__open-btn" disabled={!picked} onClick={() => openPicked(picked)}>
                    Open
                  </button>
                  <button className="recent__cancel" aria-label="Back to menu" onClick={() => showRecent(false)}>
                    <Ic.IconClose />
                  </button>
                </div>
                {design.browseAll && (
                  <button className="recent__browse" onClick={run(design.browseAll)}>
                    Browse all my Designs
                    <Ic.IconOpenExternal size={15} />
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
        <div className="app-menu__dashboard" hidden={recentOpen}>
          <div className="app-menu__goto">Go To</div>
          <Item icon={<Ic.IconFolderOpen />} label="Designs" onClick={run(() => void openHome())} />
          <Item icon={<Ic.IconCarve />} label="3D Carve" onClick={goTool('carve3d')} right={<span className="ss-badge ss-badge--new">new</span>} />
          <Item icon={<Ic.IconTrace />} label="Trace" onClick={goDialog('trace')} right={<span className="ss-badge ss-badge--new">new</span>} />
          <Item icon={<Ic.IconDovetail />} label="Joinery" onClick={goTool('joinery')} right={<span className="ss-badge ss-badge--new">new</span>} />
          <Item icon={<Ic.IconSystainer />} label="Systainer Insert" onClick={goTool('systainer')} right={<span className="ss-badge ss-badge--new">new</span>} />
          <Item icon={<Ic.IconBitLibrary />} label="Bit Gallery" onClick={goDialog('bits')} />
          <Item
            icon={theme.dark ? <Ic.IconMoon /> : <Ic.IconSun />}
            label="Appearance"
            onClick={() => theme.set(THEME_PREFS[(THEME_PREFS.indexOf(theme.pref) + 1) % THEME_PREFS.length])}
            right={<span className="ss-muted">{THEME_LABELS[theme.pref]}</span>}
          />
          <Item icon={<Ic.IconKeyboard />} label="Keyboard Shortcuts" onClick={goDialog('shortcuts')} />
          {accountsEnabled() && (
            // The account page lives in the home window (/account), with the saved designs.
            <Item icon={<Ic.IconUser />} label="Account" onClick={run(() => void openHome())} right={<span className="ss-muted">{getSession()?.needsSignIn ? 'Sign in again' : (getSession()?.email ?? 'Sign in')}</span>} />
          )}
          {studio && isDesktop() && (
            <Item icon={<Ic.IconDownload />} label="Check for Updates" onClick={run(() => window.dispatchEvent(new Event(CHECK_UPDATES_EVENT)))} />
          )}
          <div className="app-menu__foot ss-muted">
            Forma Studio · {isAccountSpace() ? 'saved on this device and in your account.' : 'runs locally in your browser.'}
            <br />
            Not affiliated with Shaper Tools.
          </div>
        </div>
      </aside>
    </>
  )
}

/** The studio's menu: its design's file actions. */
export default function AppMenu() {
  const open = useStore((s) => s.menuOpen)
  const doc = useStore((s) => s.doc)
  const dirty = useStore((s) => s.dirty)
  const selection = useStore((s) => s.selection)
  const st = useStore.getState
  const selected = doc.shapes.filter((s) => !s.hidden && selection.includes(s.id))

  const design: MenuDesign = {
    id: doc.id,
    name: doc.name,
    dirty,
    rename: (name) => st().rename(name),
    save: () => void saveToComputer(false),
    openFromComputer: () => void openFromComputer(),
    duplicate: duplicateDesign,
    newDesign,
    extraItems: (run) => (
      <>
        <Item icon={<Ic.IconDownload />} label="Export SVG" onClick={run(() => exportSvg(false))} right={<span className="export-count">Unlimited</span>} />
        {selection.length > 0 && (
          <Item icon={<Ic.IconDownload />} label="Export Selection" onClick={run(() => exportSvg(true))} right={<span className="export-count">{selected.length}</span>} />
        )}
        {doc.shapes.some((s) => s.locked) && <Item icon={<Ic.IconUnlock />} label="Unlock All" onClick={run(() => st().unlockAll())} />}
      </>
    ),
    listRecent,
    openRecent,
    removeRecent,
    recentThumb: (r) => <DesignPreview id={r.id} className="recent__thumb" />,
    browseAll: () => void openHome(),
  }

  return <AppMenuDrawer open={open} onClose={() => st().setMenuOpen(false)} here="studio" design={design} />
}
