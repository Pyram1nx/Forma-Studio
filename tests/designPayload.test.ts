import { describe, expect, it } from 'vitest'
import { designPayload } from '../src/editor/designPayload'
import type { StudioDoc } from '../src/model/types'

describe('designPayload', () => {
  it('keeps groups together and drops the old ids', () => {
    const doc = {
      shapes: [{ id: 'a', groupId: 'g1' }, { id: 'b' }, { id: 'c', groupId: 'g1' }, { id: 'd', groupId: 'gone' }],
      groups: [{ id: 'g1', name: 'Pair' }, { id: 'g2', name: 'Empty' }],
    } as unknown as StudioDoc
    expect(designPayload(doc)).toEqual({ parts: [{ group: { name: 'Pair' }, shapes: [{}, {}] }, { shapes: [{}, {}] }] })
  })
})
