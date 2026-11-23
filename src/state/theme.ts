// Light or dark appearance for the studio, the home window and the bit gallery. The landing
// page keeps its own look and never turns dark. Saved on this device; 'system' follows the OS.
// index.html applies the saved choice before the first paint, so the loading screen matches.
import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'

export type ThemePref = 'system' | 'light' | 'dark'
export const THEME_PREFS: ThemePref[] = ['system', 'light', 'dark']
export const THEME_LABELS: Record<ThemePref, string> = { system: 'System', light: 'Light', dark: 'Dark' }

// index.html reads this key too; keep the two in step.
const KEY = 'forma.theme.v1'

const parse = (v: string | null): ThemePref => (v === 'light' || v === 'dark' ? v : 'system')

function load(): ThemePref {
  try {
    return parse(localStorage.getItem(KEY))
  } catch {
    return 'system'
  }
}

const darkQuery = () => (typeof window !== 'undefined' ? window.matchMedia?.('(prefers-color-scheme: dark)') : undefined)
const resolve = (pref: ThemePref) => pref === 'dark' || (pref === 'system' && !!darkQuery()?.matches)

interface ThemeState {
  pref: ThemePref
  /** What is showing, after resolving 'system'. Stays false on pages that never go dark. */
  dark: boolean
  set: (pref: ThemePref) => void
}

let installed = false

export const useTheme = create<ThemeState>()((set) => ({
  pref: load(),
  dark: false,
  set: (pref) => {
    try {
      localStorage.setItem(KEY, pref)
    } catch {
      /* no storage */
    }
    set({ pref, dark: installed && resolve(pref) })
  },
}))

/** Whether the page is dark right now, for canvases and 3D scenes that draw their own colours. */
export const useIsDark = () => useTheme((s) => s.dark)

// The token fade in tokens.css: 450ms on the standard curve.
const FADE_MS = 450

/** cubic-bezier(0.4, 0, 0.2, 1), solved by bisection on x (the CSS curve the tokens fade on). */
function easeStandard(p: number): number {
  const at = (a: number, b: number, t: number) => 3 * t * (1 - t) * (1 - t) * a + 3 * t * t * (1 - t) * b + t * t * t
  let lo = 0
  let hi = 1
  let t = p
  for (let i = 0; i < 24; i++) {
    t = (lo + hi) / 2
    if (at(0.4, 0.2, t) < p) lo = t
    else hi = t
  }
  return at(0, 1, t)
}

/**
 * The dark appearance as an eased 0→1 fade on the same clock as the CSS token fade, so WebGL scenes
 * can cross-fade their backdrop and materials with the DOM instead of snapping. Settles instantly
 * on mount (no fade-in of the appearance that was already showing).
 */
export function useDarkFade(): number {
  const dark = useTheme((s) => s.dark)
  const [fade, setFade] = useState(dark ? 1 : 0)
  const fadeRef = useRef(fade)
  useEffect(() => {
    const target = dark ? 1 : 0
    const from = fadeRef.current
    if (from === target) return
    const start = performance.now()
    let raf = 0
    const tick = (now: number) => {
      const p = Math.min((now - start) / FADE_MS, 1)
      fadeRef.current = from + (target - from) * easeStandard(p)
      setFade(fadeRef.current)
      if (p < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [dark])
  return fade
}

/**
 * Keep <html data-theme> in step with the saved choice, the OS setting and other windows.
 * Pages that keep their own look (the landing page) do not call this.
 */
export function installTheme() {
  installed = true
  const root = document.documentElement
  const meta = document.querySelector('meta[name="theme-color"]')
  const sync = () => useTheme.setState((s) => ({ dark: resolve(s.pref) }))
  const apply = (dark: boolean) => {
    root.dataset.theme = dark ? 'dark' : 'light'
    meta?.setAttribute('content', dark ? '#18191b' : '#fdfdfe')
  }
  useTheme.subscribe((s, prev) => {
    if (s.dark !== prev.dark || !root.dataset.theme) apply(s.dark)
  })
  sync()
  apply(useTheme.getState().dark)
  darkQuery()?.addEventListener('change', sync)
  // Another window (home vs studio in the desktop app, or another tab) changed it.
  window.addEventListener('storage', (e) => {
    if (e.key === KEY) useTheme.getState().set(parse(e.newValue))
  })
}
