import { isAccountSpace } from '../storage/space'
import { newDoc, selectedShapes, useStore, type ReplaceAction } from '../state/store'
import { autosave, downloadBlob, loadRecent, nextUntitledName, openDocFromComputer, saveDoc, supportsFileSystemAccess } from '../io/projectFile'
import { exportSVG } from '../io/svgExport'
import { uid } from '../model/ids'
import { persistPendingNow } from '../storage/designStore'
import { goToTool, type ToolId } from '../features/toolRoutes'

const isAbort = (e: unknown) => (e as Error)?.name === 'AbortError'

/**
 * Replace the open design with another one (New, Open, Import, Open Recent, Duplicate). `replace`
 * runs at once when the design has no unsaved changes, otherwise once the user goes ahead from
 * the Unsaved progress warning (UnsavedWarning): inside that click, as it may open a file picker.
 */
export function replacingDesign(doing: ReplaceAction, replace: () => void, opts: { keepsThis?: boolean } = {}) {
  // With an account the design left behind is autosaved to it, and reopens from Recents. A file
  // from the computer still asks: it can be an older version of this very design.
  if (opts.keepsThis && isAccountSpace()) replace()
  else if (useStore.getState().dirty) useStore.getState().askUnsaved(doing, replace)
  else replace()
}

export async function saveToComputer(saveAs = false) {
  const st = useStore.getState()
  const doc = st.doc
  try {
    const h = await saveDoc(doc, st.fileHandle, saveAs)
    st.setFileHandle(h)
    // Only clears dirty if nothing changed while the file was being written.
    useStore.getState().markSaved(doc)
    st.showToast(h ? `Saved ${h.name}` : 'Design downloaded — open it later with “Open from Computer”')
  } catch (e) {
    if (!isAbort(e)) st.showToast('Save failed: ' + (e as Error).message)
  }
}

export function openFromComputer() {
  replacingDesign('open another design', async () => {
    const st = useStore.getState()
    try {
      const { doc, handle } = await openDocFromComputer()
      st.setDoc(doc, handle)
      st.showToast(`Opened ${doc.name}`)
    } catch (e) {
      if (!isAbort(e) && (e as Error).message !== 'No file') st.showToast('Could not open: ' + (e as Error).message)
    }
  })
}

/** Open a design from browser storage (Open Recent). */
export function openRecent(id: string) {
  replacingDesign('open another design', () => {
    const st = useStore.getState()
    const doc = loadRecent(id)
    if (!doc) {
      st.showToast('That design could not be opened')
      return
    }
    st.setDoc(doc, null)
    st.showToast(`Opened ${doc.name}`)
  }, { keepsThis: true })
}

export function exportSvg(selectionOnly = false) {
  const st = useStore.getState()
  const only = selectionOnly && st.selection.length ? selectedShapes(st) : undefined
  if (!(only ?? st.doc.shapes).some((s) => !s.hidden && !s.locked)) {
    st.showToast('Nothing to export yet')
    return
  }
  const svg = exportSVG(st.doc, only)
  downloadBlob(new Blob([svg], { type: 'image/svg+xml' }), st.doc.name.replace(/[\\/:*?"<>|]+/g, '-') + '.svg')
}

export function newDesign() {
  replacingDesign('start a new design', () => useStore.getState().setDoc(newDoc(nextUntitledName())), { keepsThis: true })
}

export function duplicateDesign() {
  replacingDesign('duplicate this design', () => {
    const st = useStore.getState()
    const copy = { ...structuredClone(st.doc), id: uid('d'), name: st.doc.name + ' copy' }
    st.setDoc(copy)
    // The copy only exists in memory/autosave until it's saved.
    useStore.setState({ dirty: true })
    st.showToast('Duplicated design')
  }, { keepsThis: true })
}

export const saveLabel = () => (supportsFileSystemAccess() ? 'Save to Computer' : 'Download Design File')

/**
 * Leave the studio for a tool page (3D Carve, Joinery, Systainer Insert). The design is
 * saved first; the tool's Import brings its shapes back into it.
 */
export function openTool(tool: ToolId) {
  const st = useStore.getState()
  goToTool(tool, { docId: st.doc.id, dirty: st.dirty }, () => {
    void autosave(st.doc)
    persistPendingNow()
  })
}
