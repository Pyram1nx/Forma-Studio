// What the start screen says when a saved carve opens without its model.
/** A saved carve without its model: it is on its way, or the file has to be added again. */
export function ResumeModel({ name, thumb, opening }: { name: string; thumb: string | null; opening: boolean }) {
  return (
    <>
      {thumb && <img className="c3d-resume__thumb" src={thumb} alt="" />}
      <h2 className="c3d-start__title">{opening ? `Opening ${name}…` : `Add ${name} to carry on`}</h2>
      {!opening && (
        <p className="ss-muted">
          Your sizes, bits, sides and bridges are saved. The model was too large to save with them, so add the file again and the cut paths come back as you left them.
        </p>
      )}
    </>
  )
}
