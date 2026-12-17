// The lid art editor's logo library: the logos of the brands whose tools come in Systainers, to
// put on the lid. Built like the Add Gear library (SystainerLibrary.tsx): a search across every
// logo that takes the focus on desktop (ui/focusSearch), a close button, and tiles; a tile adds its
// logo to the field as an SVG layer (sized, tidied and counted against the art allowance like an
// upload). On phones it is a bottom sheet, as Add Gear is.
import { useEffect, useRef, useState } from 'react'
import { IconClose } from '../../ui/icons'
import { focusSearch } from '../../ui/focusSearch'
import { LID_LOGOS, logoUrl, type LidLogo } from './lidLogos'

export interface LogoLibraryProps {
  onPick: (logo: LidLogo) => void
  onClose: () => void
}

/** Marks the toolbar button that opens it, so a press there toggles instead of closing-then-opening. */
export const LOGO_TOGGLE = 'data-logo-toggle'

export default function LogoLibrary({ onPick, onClose }: LogoLibraryProps) {
  const [query, setQuery] = useState('')
  const searchRef = useRef<HTMLInputElement>(null)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => focusSearch(searchRef.current), [])

  // A press anywhere else closes it.
  const closeRef = useRef(onClose)
  useEffect(() => {
    closeRef.current = onClose
  })
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const t = e.target as Element
      if (ref.current?.contains(t) || t.closest?.(`[${LOGO_TOGGLE}]`)) return
      closeRef.current()
    }
    window.addEventListener('pointerdown', onDown, true)
    return () => window.removeEventListener('pointerdown', onDown, true)
  }, [])

  const q = query.trim().toLowerCase()
  const logos = q ? LID_LOGOS.filter((l) => `${l.brand} ${l.words ?? ''}`.toLowerCase().includes(q)) : LID_LOGOS
  return (
    <div ref={ref} className="sys-library sys-library--logos" role="dialog" aria-label="Logo library" onPointerDown={(e) => e.stopPropagation()}>
      <input
        ref={searchRef}
        type="search"
        className="sys-library__search"
        placeholder="Search logos"
        aria-label="Search logos"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <button type="button" className="sys-library__close ss-btn-round" onClick={onClose} aria-label="Close logo library">
        <IconClose />
      </button>
      <div className="sys-library__body">
        {logos.length > 0 && (
          <>
            <div className="sys-library__label">{q ? 'logos' : 'brands that use Systainers'}</div>
            <div className="sys-library__grid">
              {logos.map((l) => (
                <button key={l.id} type="button" className="sys-tile sys-tile--logo" title={`${l.brand}: add to the lid`} onClick={() => onPick(l)}>
                  <span className="sys-tile__img">
                    <img src={logoUrl(l)} alt="" draggable={false} loading="lazy" />
                  </span>
                  <span className="sys-tile__label">{l.brand}</span>
                </button>
              ))}
            </div>
          </>
        )}
        {!logos.length && <div className="ss-muted sys-library__none">No logos match “{query.trim()}”.</div>}
      </div>
      <span className="sys-library__hint ss-muted">Click a logo to add it. Logos are their owners’ trademarks.</span>
    </div>
  )
}
