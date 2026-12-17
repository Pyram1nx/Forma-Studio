// The welcome tour (src/editor/WelcomeTour.tsx) shows only until it has been closed once on a device.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { markWelcomeSeen, welcomeSeen } from '../src/editor/WelcomeTour'

const store = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
})

beforeEach(() => store.clear())

describe('welcome tour', () => {
  it('shows on a first visit and not after it is closed', () => {
    expect(welcomeSeen()).toBe(false)
    markWelcomeSeen()
    expect(welcomeSeen()).toBe(true)
  })

  it('stays hidden when storage is blocked, rather than showing on every visit', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked')
      },
    })
    expect(welcomeSeen()).toBe(true)
  })
})
