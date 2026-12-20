// Edits to the modifier stacks of the selected shapes. Each is one undo step.
import type { Modifier, ModifierType, Shape } from '../model/types'
import { boxJointKind } from '../geometry/boxJoints'
import { createModifier, modifiedLocal } from '../geometry/modifiers'
import { bboxOfContours, recenter } from '../geometry/transform'
import { editableIds, useStore } from '../state/store'
import { follows } from './curveLink'

/** Reference images have no outline to modify, and box joints are laid out by their own settings. */
export const canModify = (s: Shape) =>
  !s.locked && !s.hidden && s.kind !== 'image' && !(s.kind === 'template' && boxJointKind(String(s.params?.template)))

export const modifiableShapes = (shapes: Shape[], selection: readonly string[]) => {
  const sel = new Set(selection)
  return shapes.filter((s) => sel.has(s.id) && canModify(s))
}

function targets(): Shape[] {
  const st = useStore.getState()
  return modifiableShapes(st.doc.shapes, editableIds(st.selection, st.doc))
}

function edit(fn: (mods: Modifier[]) => Modifier[]) {
  const ids = targets().map((s) => s.id)
  if (!ids.length) return
  useStore.getState().updateShapes(ids, (s) => {
    const next = fn(s.modifiers ?? [])
    return { ...s, modifiers: next.length ? next : undefined }
  })
}

/** Add to every selected shape. They share the id, so later edits reach all of them. */
export function addModifier(type: ModifierType) {
  const first = targets()[0]
  if (!first) return
  const b = bboxOfContours(modifiedLocal({ ...first, modifiers: undefined }))
  const mod = createModifier(type, b.maxX - b.minX, b.maxY - b.minY)
  edit((mods) => [...mods, mod])
}

export function updateModifier(id: string, patch: Partial<Modifier>) {
  edit((mods) => mods.map((m) => (m.id === id ? ({ ...m, ...patch } as Modifier) : m)))
}

/** The shape clicked while a modifier was waiting for its curve. */
export function pickCurve(sourceId: string) {
  const st = useStore.getState()
  const id = st.curvePick
  if (!id) return
  if (targets().some((s) => s.id === sourceId || follows(st.doc.shapes, sourceId, s.id))) {
    st.showToast('That shape already follows this one')
    return
  }
  st.setCurvePick(null)
  // The outline itself is filled in from the picked shape (editor/curveLink).
  updateModifier(id, { curve: { id: sourceId, pts: [], closed: false } })
}

export function removeModifier(id: string) {
  edit((mods) => mods.filter((m) => m.id !== id))
}

/** Move a modifier one place earlier (-1) or later (1): the stack runs top to bottom. */
export function moveModifier(id: string, by: -1 | 1) {
  edit((mods) => {
    const i = mods.findIndex((m) => m.id === id)
    const j = i + by
    if (i < 0 || j < 0 || j >= mods.length) return mods
    const next = mods.slice()
    ;[next[i], next[j]] = [next[j], next[i]]
    return next
  })
}

/** The shape with its stack made into real outlines: a plain path, no longer procedural. */
export function applied(s: Shape): Shape {
  if (!s.modifiers?.length) return s
  const contours = modifiedLocal(s).map((c) => ({ ...c, pts: c.pts.map((p) => ({ ...p })) }))
  // The geometry is already scaled, so only the rotation and position are left to the shape.
  const placed: Shape = { ...s, contours, sx: 1, sy: 1, kind: 'path', params: undefined, pen: undefined, modifiers: undefined }
  return recenter(placed)
}

export function applyModifierStacks() {
  const ids = targets().filter((s) => s.modifiers?.length).map((s) => s.id)
  if (ids.length) useStore.getState().updateShapes(ids, applied)
}
