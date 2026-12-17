// Writing the cut files (see cutFiles.ts) as individual files.
// - Desktop app: pick a folder; a sub-folder named after the job gets one file each.
// - Browsers with folder access (Chrome, Edge): the same, through the directory picker.
// - Anywhere else: one zip with the files in it, downloaded.
import { strToU8, zipSync } from 'three/examples/jsm/libs/fflate.module.js'
import { isDesktop } from '../../desktop/runtime'
import { downloadBlob } from '../../io/projectFile'
import type { CutFile } from './cutFiles'

type DirHandle = {
  getDirectoryHandle(name: string, o?: { create?: boolean }): Promise<DirHandle>
  getFileHandle(name: string, o?: { create?: boolean }): Promise<{ createWritable(): Promise<{ write(d: Blob | string): Promise<void>; close(): Promise<void> }> }>
}

const folderName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'cut files'

/** Where the files went, for the confirmation line ("12 files in …"). */
export async function saveCutFiles(files: CutFile[], jobName: string): Promise<string> {
  const dir = folderName(`${jobName} – cut files`)
  if (isDesktop()) {
    const { open } = await import('@tauri-apps/plugin-dialog')
    const { writeTextFile, mkdir } = await import('@tauri-apps/plugin-fs')
    const picked = await open({ directory: true, recursive: true, multiple: false, title: 'Folder for the cut files' })
    if (!picked || Array.isArray(picked)) throw new DOMException('Save cancelled', 'AbortError')
    const sep = picked.includes('\\') && !picked.includes('/') ? '\\' : '/'
    let target = `${picked}${sep}${dir}`
    try {
      await mkdir(target, { recursive: true })
    } catch {
      // No permission to make folders: write straight into the picked one.
      target = picked
    }
    for (const f of files) await writeTextFile(`${target}${sep}${f.name}`, f.text)
    return target
  }
  const w = window as unknown as { showDirectoryPicker?: (o?: { mode?: string; id?: string }) => Promise<DirHandle> }
  if (typeof w.showDirectoryPicker === 'function') {
    const root = await w.showDirectoryPicker({ mode: 'readwrite', id: 'forma-cut-files' })
    const sub = await root.getDirectoryHandle(dir, { create: true })
    for (const f of files) {
      const h = await sub.getFileHandle(f.name, { create: true })
      const ws = await h.createWritable()
      await ws.write(new Blob([f.text], { type: f.name.endsWith('.svg') ? 'image/svg+xml' : 'text/plain' }))
      await ws.close()
    }
    return dir
  }
  const zipped = zipSync(Object.fromEntries(files.map((f) => [`${dir}/${f.name}`, strToU8(f.text)])), { level: 6 })
  downloadBlob(new Blob([zipped as BlobPart], { type: 'application/zip' }), `${dir}.zip`)
  return `${dir}.zip`
}
