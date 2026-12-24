/** The Review view's camera while it is on screen, for the studio's zoom buttons and shortcuts. */
export const reviewCamera: { current: { fit: () => void; zoomBy: (factor: number) => void } | null } = { current: null }
