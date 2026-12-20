// Getting files into the studio: File Import and drag-and-drop share one router.
//   design files (.forma, .formastudio, .shaperstudio, .json)  open, replacing the design (asks first)
//   SVG       File Import: vector shapes. Dropped: asks, shapes or a reference image
//   images    the Reference Image screen (crop, flatten, size), placed where they were dropped
import { useEffect, useRef, useState } from 'react'
import type { Pt } from '../model/types'
import { useStore } from '../state/store'
import { importSVGFile } from '../io/svgImport'
import { parseDoc, pickFile } from '../io/projectFile'
import { replacingDesign } from './fileActions'
import * as Ic from '../ui/icons'
import { isImageFile, isSvgFile } from '../features/refimage/refImage'
import { askSvgChoice, clearSvgChoice, openRefImage, useRefImageJob } from '../features/refimage/refImageJob'
import '../features/refimage/refimage.css'

const DESIGN_RE = /\.(forma|formastudio|shaperstudio|json)$/i

export const IMPORT_ACCEPT = '.svg,image/svg+xml,.forma,.formastudio,.shaperstudio,.json,image/*,.heic,.heif'

const st = useStore.getState

export const IMPORT_MAX_MB = 20

/** Says so, and returns true, when a file is over the size the Import pop-up takes. */
export function tooLarge(file: File): boolean {
  if (file.size <= IMPORT_MAX_MB * 1024 * 1024) return false
  st().showToast(`${file.name} is over ${IMPORT_MAX_MB}MB`)
  return true
}

async function importSvgShapes(file: File) {
  try {
    const payload = await importSVGFile(file)
    if (!payload.shapes.length) st().showToast('No paths found in that SVG')
    else st().importPayload(payload)
  } catch (e) {
    st().showToast('Import failed: ' + (e as Error).message)
  }
}

/** A design file takes the place of the design that is open (the unsaved-changes warning asks first). */
async function openDesignFile(file: File) {
  try {
    st().setDoc(parseDoc(await file.text()))
  } catch (e) {
    st().showToast('Import failed: ' + (e as Error).message)
  }
}

/** Route one file. `dropped` (with the world point it landed on) asks what an SVG should become. */
export async function importFile(file: File, dropped?: { at: Pt }) {
  try {
    if (DESIGN_RE.test(file.name)) {
      replacingDesign('open another design', () => void openDesignFile(file))
      return
    }
    if (isSvgFile(file)) {
      if (dropped) askSvgChoice(file, dropped.at)
      else await importSvgShapes(file)
      return
    }
    if (isImageFile(file)) {
      openRefImage({ kind: 'new', file, at: dropped?.at })
      return
    }
    st().showToast(`Can't import ${file.name}: use an SVG, an image or a Forma design`)
  } catch (e) {
    st().showToast('Import failed: ' + (e as Error).message)
  }
}

/** Select File in the Import pop-up. */
export async function pickAndImport() {
  // The picker takes focus and gives no outside pointer-down, so close the popover first.
  st().setPopover(null)
  try {
    const file = await pickFile(IMPORT_ACCEPT)
    if (!tooLarge(file)) await importFile(file)
  } catch (e) {
    if ((e as Error).message !== 'No file') st().showToast('Import failed: ' + (e as Error).message)
  }
}

/** World point (mm) under a screen point, or null when it is off the canvas. */
function worldAt(clientX: number, clientY: number): Pt | null {
  const el = document.querySelector('.ui-viewport')
  if (!el) return null
  const r = el.getBoundingClientRect()
  if (clientX < r.left || clientX > r.right || clientY < r.top || clientY > r.bottom) return null
  const v = st().view
  return { x: (clientX - r.left - v.panX) / v.zoom, y: (clientY - r.top - v.panY) / v.zoom }
}

const hasFiles = (e: DragEvent) => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')
/** A dialog, or the warning about replacing a design with unsaved changes, is over the canvas. */
const covered = () => !!st().dialog || !!st().unsavedAsk

/**
 * Drag-and-drop onto the studio, with a drop highlight while files are over it. Full-screen modes with their
 * own drop zones (Trace) handle their drops first; anything else dropped while a dialog or the unsaved-changes
 * warning is up is ignored (and never opens the file in the tab).
 */
export function FileDropLayer() {
  const [over, setOver] = useState(false)
  const depth = useRef(0)
  // The Import pop-up has its own drop zone, which the highlight would cover.
  const importOpen = useStore((s) => s.popover === 'import')
  useEffect(() => {
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return
      depth.current++
      if (!covered()) setOver(true)
    }
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return
      depth.current = Math.max(0, depth.current - 1)
      if (!depth.current) setOver(false)
    }
    const dragover = (e: DragEvent) => {
      if (!hasFiles(e)) return
      // Always: otherwise the browser opens the file in place of the studio.
      e.preventDefault()
      if (e.dataTransfer) e.dataTransfer.dropEffect = covered() ? 'none' : 'copy'
    }
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return
      depth.current = 0
      setOver(false)
      if (e.defaultPrevented) return
      e.preventDefault()
      if (covered() || useRefImageJob.getState().svgChoice) return
      const files = Array.from(e.dataTransfer?.files ?? [])
      if (!files.length) return
      const file = files.find((f) => isImageFile(f) || DESIGN_RE.test(f.name)) ?? files[0]
      if (files.length > 1) st().showToast(`Importing ${file.name} (one file at a time)`)
      if (st().mode !== 'design' && !DESIGN_RE.test(file.name)) st().setMode('design')
      void importFile(file, { at: worldAt(e.clientX, e.clientY) ?? centre() })
    }
    window.addEventListener('dragenter', enter)
    window.addEventListener('dragleave', leave)
    window.addEventListener('dragover', dragover)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragenter', enter)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('dragover', dragover)
      window.removeEventListener('drop', drop)
    }
  }, [])
  return (
    <>
      {over && !importOpen && (
        <div className="file-drop" aria-hidden="true">
          <div className="file-drop__card">
            Drop to import
            <small>Images become reference images · SVGs become shapes or a reference · .forma designs open</small>
          </div>
        </div>
      )}
      <SvgChoice />
    </>
  )
}

function centre(): Pt {
  const s = st()
  return { x: (s.viewport.w / 2 - s.view.panX) / s.view.zoom, y: (s.viewport.h / 2 - s.view.panY) / s.view.zoom }
}

/** A dropped SVG: cut shapes, or a picture to trace over? */
function SvgChoice() {
  const choice = useRefImageJob((s) => s.svgChoice)
  useEffect(() => {
    if (!choice) return
    const k = (e: KeyboardEvent) => e.key === 'Escape' && clearSvgChoice()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [choice])
  if (!choice) return null
  return (
    <div className="modal-backdrop svg-choice" onPointerDown={clearSvgChoice}>
      <div className="modal-card" role="dialog" aria-modal="true" aria-label="Import SVG" onPointerDown={(e) => e.stopPropagation()}>
        <div className="modal-card__head">
          <Ic.IconImportFile /> Import {choice.file.name}
          <button className="ss-btn-round" onClick={clearSvgChoice} aria-label="Cancel">
            <Ic.IconClose />
          </button>
        </div>
        <div className="svg-choice__actions">
          <button
            className="ss-btn ss-btn--primary ss-btn--block"
            autoFocus
            onClick={() => {
              clearSvgChoice()
              void importSvgShapes(choice.file)
            }}
          >
            Import as Shapes
          </button>
          <button className="ss-btn ss-btn--block" onClick={() => openRefImage({ kind: 'new', file: choice.file, at: choice.at })}>
            Use as Reference Image
          </button>
        </div>
        <div className="ss-muted" style={{ marginTop: 12 }}>
          Shapes can be cut. A reference image is a picture to trace over: it shows in Design only and is never cut.
        </div>
      </div>
    </div>
  )
}
