// Replacing a design that has changes not saved to the computer: the Unsaved progress warning
// (editor/UnsavedWarning) holds the action until the user goes ahead.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { newDoc, useStore } from '../src/state/store'
import { newDesign, replacingDesign } from '../src/editor/fileActions'

const state = () => useStore.getState()
/** The open design has changes that aren't saved to the computer. */
const unsaved = () => useStore.setState({ dirty: true })

beforeEach(() => useStore.setState({ unsavedAsk: null, menuOpen: false, popover: null }))

describe('replacing a design', () => {
  it('goes ahead at once when the design has no unsaved changes', () => {
    state().setDoc(newDoc('Saved'))
    const replace = vi.fn()
    replacingDesign('open another design', replace)
    expect(replace).toHaveBeenCalledOnce()
    expect(state().unsavedAsk).toBeNull()
  })

  it('asks first when it has unsaved changes, and goes ahead only on Continue', () => {
    state().setDoc(newDoc('In progress'))
    unsaved()
    const replace = vi.fn()
    replacingDesign('open another design', replace)
    expect(replace).not.toHaveBeenCalled()
    expect(state().unsavedAsk?.doing).toBe('open another design')

    state().answerUnsaved(false)
    expect(state().unsavedAsk).toBeNull()
    expect(replace).not.toHaveBeenCalled()

    replacingDesign('start a new design', replace)
    state().answerUnsaved(true)
    expect(replace).toHaveBeenCalledOnce()
    expect(state().unsavedAsk).toBeNull()
    // Answered once: a second answer runs nothing.
    state().answerUnsaved(true)
    expect(replace).toHaveBeenCalledOnce()
  })

  it('holds New Design until the user continues', () => {
    state().setDoc(newDoc('In progress'))
    const before = state().doc
    unsaved()
    newDesign()
    expect(state().doc).toBe(before)
    state().answerUnsaved(true)
    expect(state().doc).not.toBe(before)
    expect(state().dirty).toBe(false)
  })

  it('closes the menu and popovers under the warning', () => {
    unsaved()
    useStore.setState({ menuOpen: true, popover: 'settings' })
    replacingDesign('open another design', () => {})
    expect(state().menuOpen).toBe(false)
    expect(state().popover).toBeNull()
  })

  it('keeps the latest request when asked again while the warning is up', () => {
    unsaved()
    const first = vi.fn()
    const second = vi.fn()
    replacingDesign('start a new design', first)
    replacingDesign('open another design', second)
    expect(state().unsavedAsk?.doing).toBe('open another design')
    state().answerUnsaved(true)
    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledOnce()
  })
})
