// Import > My Files: pick a saved design or trace and add it to the open design.
import { useState, useSyncExternalStore, type ReactNode } from 'react'
import type { ImportPayload, StudioDoc } from '../model/types'
import { listRecent, loadRecent } from '../io/projectFile'
import { subscribeDesigns } from '../storage/designStore'
import { useTraces } from '../features/paper/traceStore'
import { TracePreview } from '../features/paper/TraceLibrary'
import { traceToPayload } from '../features/paper/traceImport'
import { useStore } from '../state/store'
import DesignPreview from '../ui/DesignPreview'
import { dismissPopover } from './Popovers'
import { designPayload } from './designPayload'

const CATEGORIES = ['All', 'Studio', 'Trace', 'Hardware'] as const
type Category = (typeof CATEGORIES)[number]

interface Entry {
  key: string
  name: string
  kind: 'Studio' | 'Trace'
  date: string
  preview: ReactNode
  payload: () => ImportPayload | null
}

/** listRecent() builds a new array each call, so the snapshot is a string that only changes with it. */
const designsKey = () => JSON.stringify(listRecent())

export default function MyFiles() {
  const [category, setCategory] = useState<Category>('All')
  const [selected, setSelected] = useState<string | null>(null)
  const designs = JSON.parse(useSyncExternalStore(subscribeDesigns, designsKey)) as ReturnType<typeof listRecent>
  const traces = useTraces()

  const entries: Entry[] = [
    ...designs.map((d): Entry => ({
      key: 'design:' + d.id,
      name: d.name,
      kind: 'Studio',
      date: d.updatedAt,
      preview: <DesignPreview key={d.updatedAt} id={d.id} />,
      payload: () => {
        const doc: StudioDoc | null = loadRecent(d.id)
        return doc && designPayload(doc)
      },
    })),
    ...(traces ?? []).map((t): Entry => ({
      key: 'trace:' + t.id,
      name: t.name,
      kind: 'Trace',
      date: t.updatedAt,
      preview: <TracePreview result={t.result} />,
      payload: () => traceToPayload(t.result),
    })),
  ].sort((a, b) => b.date.localeCompare(a.date))

  const shown = entries.filter((e) => category === 'All' || e.kind === category)
  const choice = shown.find((e) => e.key === selected)

  const add = (entry: Entry) => {
    const st = useStore.getState()
    try {
      const payload = entry.payload()
      if (!payload) return st.showToast(`Couldn't read ${entry.name}`)
      dismissPopover()
      st.importPayload(payload)
    } catch (e) {
      st.showToast('Import failed: ' + (e as Error).message)
    }
  }

  return (
    <>
      <div className="import-menu__heading">My Files</div>
      <div className="import-menu__chips" role="group" aria-label="Show">
        {CATEGORIES.map((c) => (
          <button key={c} type="button" className="import-menu__chip" aria-pressed={category === c} onClick={() => setCategory(c)}>
            {c}
          </button>
        ))}
      </div>
      <div className="import-menu__list">
        {shown.map((e) => (
          <button key={e.key} type="button" className="import-menu__file" aria-pressed={selected === e.key} onClick={() => setSelected(e.key)} onDoubleClick={() => add(e)}>
            <span className="import-menu__preview">{e.preview}</span>
            <span className="import-menu__name">{e.name}</span>
          </button>
        ))}
        {!shown.length && <div className="import-menu__empty">{traces === null && category === 'Trace' ? 'Loading…' : 'No files yet'}</div>}
      </div>
      <div className="import-menu__footer">
        <button type="button" className="import-menu__import" disabled={!choice} onClick={() => choice && add(choice)}>
          Import
        </button>
      </div>
    </>
  )
}
