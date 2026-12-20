// The File Import pop-up, as Shaper Studio's: a drop zone and file picker, or a saved file from
// My Files (MyFiles.tsx, loaded when it is first opened).
import { lazy, Suspense, useEffect, useState } from 'react'
import { useStore } from '../state/store'
import * as Ic from '../ui/icons'
import { importFile, IMPORT_MAX_MB, pickAndImport, tooLarge } from './fileImport'
import { dismissPopover, useOutsideDismiss } from './Popovers'
import '../styles/import-menu.css'

const MyFiles = lazy(() => import('./MyFiles'))

const INSIDE = '.import-menu, .hover-btn, .mode-switcher, .settings-pop'

export function ImportMenu() {
  const open = useStore((s) => s.popover === 'import' && s.mode === 'design')
  return open ? <Menu /> : null
}

/** Mounted while open, so it always opens on the Import view. */
function Menu() {
  const [files, setFiles] = useState(false)
  const [over, setOver] = useState(false)
  useOutsideDismiss(true, INSIDE)
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && dismissPopover()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [])

  // Handled here (preventDefault), so the studio's own drop handler leaves it alone.
  const drop = (e: React.DragEvent) => {
    e.preventDefault()
    setOver(false)
    const file = e.dataTransfer.files[0]
    if (!file || tooLarge(file)) return
    dismissPopover()
    void importFile(file)
  }

  return (
    <div className={'import-menu' + (files ? ' import-menu--files' : '')} role="dialog" aria-label={files ? 'My Files' : 'Import'}>
      {files ? (
        <Suspense fallback={<div className="import-menu__heading">My Files</div>}>
          <MyFiles />
        </Suspense>
      ) : (
        <div className="import-menu__body">
          <div className="import-menu__title">Import</div>
          <div
            className={'import-menu__drop' + (over ? ' is-over' : '')}
            onDragOver={(e) => {
              if (!e.dataTransfer.types.includes('Files')) return
              e.preventDefault()
              setOver(true)
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false)
            }}
            onDrop={drop}
          >
            <Ic.IconImportFile size={48} />
            <div className="import-menu__lead">Drag and drop here</div>
            <div className="import-menu__types">SVG, image, design, {IMPORT_MAX_MB}MB max</div>
            <button type="button" className="import-menu__select" onClick={() => void pickAndImport()}>
              Select File
            </button>
          </div>
          <div className="import-menu__or">or</div>
          <button type="button" className="import-menu__myfiles" onClick={() => setFiles(true)}>
            My Files
          </button>
        </div>
      )}
      <button type="button" className="import-menu__close" onClick={dismissPopover} aria-label="Close import">
        <Ic.IconClose />
      </button>
    </div>
  )
}
