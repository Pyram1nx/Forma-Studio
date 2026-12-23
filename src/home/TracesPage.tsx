// Account home: the Traces page. The same trace library that Trace opens on in every feature
// (features/paper/TraceLibrary.tsx), here to browse, rename and delete traces, or make new ones
// for later. Using a trace happens in a feature (Trace in the studio or Systainer Insert).
import { lazy, Suspense, useState, type JSX } from 'react'
import type { Units } from '../model/types'
import { savedWhere } from './SavedToolDesigns'
import * as Ic from '../ui/icons'
import { TraceLibraryGrid } from '../features/paper/TraceLibrary'
import { useTraces } from '../features/paper/traceStore'

const TraceHub = lazy(() => import('../features/paper/TraceLibrary'))

export default function TracesPage({ units }: { units: Units }): JSX.Element {
  const traces = useTraces()
  const [selected, setSelected] = useState<string[]>([])
  const [selecting, setSelecting] = useState(false)
  const [tracing, setTracing] = useState(false)
  const [query, setQuery] = useState('')
  const count = traces?.length ?? 0

  return (
    <section className="home-traces">
      <header className="home__head">
        <div>
          <h1>Traces</h1>
          <p className="ss-muted">
            {count ? `${count} ${count === 1 ? 'trace' : 'traces'} saved ${savedWhere()}. ` : `Saved ${savedWhere()}. `}
            Open Trace in the studio or a Systainer insert to use one.
          </p>
        </div>
        <button className="ss-btn ss-btn--primary" onClick={() => setTracing(true)}>
          <Ic.IconTrace size={16} /> New trace
        </button>
      </header>
      <TraceLibraryGrid
        traces={traces}
        units={units}
        selected={selected}
        onSelect={setSelected}
        selecting={selecting}
        onSelecting={setSelecting}
        onNew={() => setTracing(true)}
        query={query}
        onQuery={setQuery}
        active={!tracing}
      />
      {tracing && (
        <Suspense fallback={null}>
          <TraceHub units={units} startNew onClose={() => setTracing(false)} />
        </Suspense>
      )}
    </section>
  )
}
