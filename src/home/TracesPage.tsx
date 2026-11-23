// Account home: the Traces page. The same trace library that Trace opens on in every feature
// (features/paper/TraceLibrary.tsx), here to browse, rename and delete traces, or make new ones
// for later. Using a trace happens in a feature (Trace in the studio or Systainer Insert).
import { lazy, Suspense, useState, type JSX } from 'react'
import type { Units } from '../model/types'
import * as Ic from '../ui/icons'
import { TraceLibraryGrid } from '../features/paper/TraceLibrary'
import { useTraces } from '../features/paper/traceStore'

const TraceHub = lazy(() => import('../features/paper/TraceLibrary'))

export default function TracesPage({ units }: { units: Units }): JSX.Element {
  const traces = useTraces()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [tracing, setTracing] = useState(false)
  const [query, setQuery] = useState('')
  const count = traces?.length ?? 0

  return (
    <section className="home-traces">
      <header className="home__head">
        <div>
          <h1>Traces</h1>
          <p className="ss-muted">
            {count ? `${count} ${count === 1 ? 'trace' : 'traces'} saved in this browser. ` : 'Saved in this browser. '}
            Open Trace in the studio or a Systainer insert to use one.
          </p>
        </div>
        <button className="ss-btn ss-btn--primary" onClick={() => setTracing(true)}>
          <Ic.IconTrace size={16} /> New trace
        </button>
      </header>
      {count > 6 && (
        <label className="tlib__search home-traces__search">
          <Ic.IconSearch size={16} />
          <input type="search" placeholder="Search traces" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search traces" />
        </label>
      )}
      <TraceLibraryGrid traces={traces} units={units} selectedId={selectedId} onSelect={setSelectedId} onNew={() => setTracing(true)} query={query} />
      {tracing && (
        <Suspense fallback={null}>
          <TraceHub units={units} startNew onClose={() => setTracing(false)} />
        </Suspense>
      )}
    </section>
  )
}
