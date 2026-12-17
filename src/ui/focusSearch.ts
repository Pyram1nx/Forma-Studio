// The search field of a picker popup (Studio's Make Shape, the Systainer's Add Gear and its lid
// logo library) takes the focus as the popup opens, so typing filters at once. Not on touch
// devices (phones and tablets, whose primary pointer is coarse), where focusing would pop the
// on-screen keyboard up over the popup.

/** True when the primary pointer is a finger: a phone or tablet. */
export const isTouchPrimary = () => !!window.matchMedia?.('(pointer: coarse)').matches

/** Focus a popup's search field on desktop; leave it be on touch. */
export function focusSearch(el: HTMLInputElement | null) {
  if (isTouchPrimary()) return
  // Without scrolling: a popup inside a clipped view (the Systainer's) would scroll the view instead.
  el?.focus({ preventScroll: true })
}
