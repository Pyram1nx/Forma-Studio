// The warning before the open design is replaced while it has changes that aren't saved to the
// computer: Open from Computer, Open Recent, New Design, Duplicate Design, a design file imported
// or dropped. What is waiting to go ahead is in the store (unsavedAsk); Continue runs it.
import { useEffect } from 'react'
import { useStore } from '../state/store'
import { isAccountSpace } from '../storage/space'
import * as Ic from '../ui/icons'

export function UnsavedWarning() {
  const ask = useStore((s) => s.unsavedAsk)
  const name = useStore((s) => s.doc.name)
  const dirty = useStore((s) => s.dirty)

  // The editor behind the warning gets none of the keys: Escape answers no, Tab stays on the
  // warning's buttons, and the rest belong to them (Enter, Space). ⌘/Ctrl with a letter goes on to
  // the app's own key handler, which lets the file shortcuts through and, as over a dialog, keeps
  // editing keys away.
  useEffect(() => {
    if (!ask) return
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && /^[a-z]$/i.test(e.key)) return
      e.stopImmediatePropagation()
      if (e.key === 'Escape') {
        e.preventDefault()
        useStore.getState().answerUnsaved(false)
      } else if (e.key === 'Tab') {
        e.preventDefault()
        const [first, second] = document.querySelectorAll<HTMLElement>('.unsaved-warn button')
        ;(document.activeElement === first ? second : first)?.focus()
      }
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [ask])

  // Saved while the question was up (⌘S works over it): nothing unsaved is left to warn about.
  useEffect(() => {
    if (ask && !dirty) useStore.getState().answerUnsaved(false)
  }, [ask, dirty])

  if (!ask) return null
  const answer = useStore.getState().answerUnsaved

  return (
    <div className="modal-backdrop unsaved-warn" onPointerDown={() => answer(false)}>
      <div
        className="modal-card"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="unsaved-warn-title"
        aria-describedby="unsaved-warn-body"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="modal-card__head unsaved-warn__head" id="unsaved-warn-title">
          <Ic.IconWarning />
          Unsaved progress
        </div>
        <div className="unsaved-warn__body" id="unsaved-warn-body">
          <p>
            You have unsaved progress in <strong>“{name}”</strong>. Those changes aren’t saved to your computer{isAccountSpace() ? ', only to your account' : ''}.
          </p>
          <p>Are you sure you want to {ask.doing}?</p>
        </div>
        <div className="unsaved-warn__actions">
          {/* Cancel is the default: Enter or Escape keeps the design and its changes. */}
          <button className="ss-btn" autoFocus onClick={() => answer(false)}>
            Cancel
          </button>
          <button className="ss-btn ss-btn--primary" onClick={() => answer(true)}>
            Continue
          </button>
        </div>
      </div>
    </div>
  )
}
