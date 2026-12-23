// Account home: saved 3D carves, and a way into a new one.
import * as Ic from '../ui/icons'
import { requestNewToolDesign } from '../features/toolDesigns'
import { openToolFromAccount } from '../features/toolRoutes'
import SavedToolDesigns, { savedWhere, useToolDesigns } from './SavedToolDesigns'

export default function CarvesPage() {
  const designs = useToolDesigns('carve')
  const openNew = () => {
    requestNewToolDesign('carve')
    openToolFromAccount('carve3d', 'carves')
  }
  return (
    <section>
      <header className="home__head">
        <div>
          <h1>3D carves</h1>
          <p className="ss-muted">Settings, bits and cut paths are saved {savedWhere()} as you work. Light models are saved with them; for a heavy one, add the file again to carry on.</p>
        </div>
        <button className="ss-btn ss-btn--primary" onClick={openNew}>
          <Ic.IconCarve size={16} /> New 3D carve
        </button>
      </header>
      {designs.length ? (
        <SavedToolDesigns tool="carve" page="carves" heading="Your carves" designs={designs} />
      ) : (
        <div className="home-empty">
          <Ic.IconCarve size={36} />
          <h2>No carves yet</h2>
          <p className="ss-muted">Add a 3D model and it turns into cut paths for Origin.</p>
          <button className="ss-btn ss-btn--primary" onClick={openNew}>
            New 3D carve
          </button>
        </div>
      )}
    </section>
  )
}
