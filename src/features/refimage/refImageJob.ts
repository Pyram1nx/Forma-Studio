// What the Reference Image screen is working on: a new file (dropped or picked), or an existing reference
// image whose crop and size are being edited. Kept apart from the editor store because it holds a File.
import { create } from 'zustand'
import type { Pt } from '../../model/types'
import { useStore } from '../../state/store'

export type RefImageJob =
  /** A new picture; `at` is the world point it was dropped on (centre of the view otherwise). */
  | { kind: 'new'; file: File; at?: Pt }
  /** Re-crop / resize an existing reference image shape. */
  | { kind: 'edit'; shapeId: string }

interface JobState {
  job: RefImageJob | null
  /** A dropped SVG waiting for the user to pick shapes or reference image. */
  svgChoice: { file: File; at?: Pt } | null
}

export const useRefImageJob = create<JobState>(() => ({ job: null, svgChoice: null }))

export function openRefImage(job: RefImageJob) {
  useRefImageJob.setState({ job, svgChoice: null })
  const st = useStore.getState()
  st.setPopover(null)
  st.openDialog('refimage')
}

export function closeRefImage() {
  useRefImageJob.setState({ job: null })
  if (useStore.getState().dialog === 'refimage') useStore.getState().openDialog(null)
}

export function askSvgChoice(file: File, at?: Pt) {
  useRefImageJob.setState({ svgChoice: { file, at } })
}

export function clearSvgChoice() {
  useRefImageJob.setState({ svgChoice: null })
}
