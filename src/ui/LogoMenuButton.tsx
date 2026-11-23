import * as Ic from './icons'

/**
 * The Forma logo in the top left corner, which slides the app menu (editor/AppMenu) open. The
 * studio, Systainer Insert and Joinery all use it.
 */
export function LogoMenuButton({ onOpen, open = false }: { onOpen: () => void; open?: boolean }) {
  return (
    <button type="button" className="app-launcher__logo" onClick={onOpen} aria-label="Open menu" aria-haspopup="dialog" aria-expanded={open}>
      <Ic.FormaLogo size={40} />
    </button>
  )
}

/**
 * The logo on its own in the top left corner, where the studio has it (app.css .app-launcher).
 * The studio's corner also carries the design name, so it renders LogoMenuButton itself.
 */
export function LogoCorner({ onOpen, open, className }: { onOpen: () => void; open?: boolean; className?: string }) {
  return (
    <div className={'app-launcher' + (className ? ' ' + className : '')}>
      <LogoMenuButton onOpen={onOpen} open={open} />
    </div>
  )
}
