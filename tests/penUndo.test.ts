import { beforeEach, describe, expect, it, vi } from 'vitest'
import { newDoc, useStore } from '../src/state/store'

const draft = (canUndo: boolean, canRedo = false) => ({ canUndo, canRedo, undo: vi.fn(), redo: vi.fn() })

describe('undo while the pen is drawing', () => {
  beforeEach(() => {
    const before = newDoc()
    useStore.setState({ doc: { ...before, name: 'after' }, past: [{ ...before, name: 'before' }], future: [], tool: 'pen', draftHistory: null })
  })

  it('takes back points first and leaves the design and the tool alone', () => {
    const d = draft(true)
    useStore.setState({ draftHistory: d })
    useStore.getState().undo()
    expect(d.undo).toHaveBeenCalledOnce()
    expect(useStore.getState()).toMatchObject({ tool: 'pen', doc: { name: 'after' } })
  })

  it('undoes the design and leaves the pen once no points are left', () => {
    useStore.setState({ draftHistory: draft(false, true) })
    useStore.getState().undo()
    expect(useStore.getState()).toMatchObject({ tool: 'select', doc: { name: 'before' } })
  })

  it('keeps the pen when there is nothing older to undo', () => {
    useStore.setState({ past: [] })
    useStore.getState().undo()
    expect(useStore.getState().tool).toBe('pen')
  })

  it('redoes points, and never the design under an unfinished path', () => {
    const d = draft(true, true)
    useStore.setState({ draftHistory: d, future: [{ ...newDoc(), name: 'later' }] })
    useStore.getState().redo()
    expect(d.redo).toHaveBeenCalledOnce()
    useStore.setState({ draftHistory: draft(true) })
    useStore.getState().redo()
    expect(useStore.getState().doc.name).toBe('after')
  })
})
