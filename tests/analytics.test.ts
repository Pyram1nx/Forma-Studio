import { describe, expect, it } from 'vitest'
import { pageOnly } from '../src/analytics'

describe('analytics', () => {
  it('reports the page without its query string or fragment', () => {
    expect(pageOnly('https://forma.test/account?page=designs#x')).toBe('https://forma.test/account')
    expect(pageOnly('https://forma.test/studio')).toBe('https://forma.test/studio')
  })
})
