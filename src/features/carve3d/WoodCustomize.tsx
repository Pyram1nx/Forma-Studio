import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { fmtLen } from '../../model/factory'
import type { Units } from '../../model/types'
import { onRemoteSetting, readScoped, SYNCED_SETTINGS, writeScoped } from '../../storage/space'
import { IconCheck, IconSearch } from '../../ui/icons'
import { woodSamples } from './thumbnails'
import { DEFAULT_WOOD, packWood, readWood, WOODS, woodRanges, type Wood } from './wood'
import './wood.css'

/** The user's own woods. They follow the account, so they are kept as small as the designs' are. */
const libraryKey = SYNCED_SETTINGS.woods
function customWoods(): Wood[] {
  try {
    const saved = JSON.parse(readScoped(libraryKey) ?? '[]')
    return Array.isArray(saved) ? saved.filter(w => typeof w?.species === 'string').map(readWood) : []
  } catch {
    return []
  }
}

const sliders = [
  ['angle', 'Direction'], ['spacing', 'Ring spacing'], ['contrast', 'Contrast'],
  ['figure', 'Waviness'], ['pores', 'Pores'], ['rays', 'Ray flecks'], ['knots', 'Knots'],
] as const

export function Choices<T extends string>({ label, value, options, onChange }: {
  label: string
  value: T
  options: [T, string][]
  onChange: (choice: T) => void
}) {
  return (
    <div className="ss-seg" role="group" aria-label={label}>
      {options.map(([id, name]) => (
        <button key={id} type="button" aria-pressed={id === value} onClick={() => onChange(id)}>{name}</button>
      ))}
    </div>
  )
}

function WoodColor({ label, value, onChange }: { label: string; value: string; onChange: (hex: string) => void }) {
  const [hex, setHex] = useState<string | null>(null)
  return (
    <div>
      {label}
      <div className="wood-color">
        <input type="color" aria-label={label + ' color'} value={value} onChange={e => onChange(e.target.value)} />
        <input type="text" aria-label={label + ' hex'} spellCheck={false} maxLength={7} value={hex ?? value}
          onBlur={() => setHex(null)}
          onChange={e => {
            const text = e.target.value
            setHex(text)
            if (/^#?[a-f0-9]{6}$/i.test(text)) onChange('#' + text.replace('#', ''))
          }} />
      </div>
    </div>
  )
}

interface Props {
  wood: Wood
  units: Units
  /** What the view behind shows: the tool's own switch, beside the title. */
  view?: ReactNode
  onChange: (wood: Wood) => void
  onCancel: () => void
  onDone: () => void
}

export default function WoodCustomize({ wood, units, view, onChange, onCancel, onDone }: Props) {
  const [tab, setTab] = useState<'species' | 'settings'>('species')
  const [query, setQuery] = useState('')
  const [saved, setSaved] = useState(customWoods)
  // Woods saved on another device or in another tab.
  useEffect(() => onRemoteSetting(libraryKey, () => setSaved(customWoods())), [])
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [removing, setRemoving] = useState(false)
  const woods = useMemo(() => [...saved, ...WOODS], [saved])
  const [samples, setSamples] = useState<ReturnType<typeof woodSamples> | null>(null)
  useEffect(() => {
    const id = requestAnimationFrame(() => setSamples(woodSamples(woods)))
    return () => cancelAnimationFrame(id)
  }, [woods])
  // Escape drops the changes, before the page's own shortcuts see it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopImmediatePropagation()
      onCancel()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onCancel])
  const preset = woods.find(w => w.species === wood.species)
  const patch = (change: Partial<Wood>) => onChange({ ...wood, ...change })
  const filter = query.trim().toLowerCase()
  const matches = (w: Wood) => w.species.toLowerCase().includes(filter)
  function save(list: Wood[]) {
    if (!writeScoped(libraryKey, JSON.stringify(list.map(packWood)))) {
      setError('Couldn’t save woods on this device.')
      return false
    }
    setError('')
    setSaved(list)
    setRemoving(false)
    return true
  }

  return (
    <>
      <div className="c3d-top wood-top">
        <span className="c3d-top__info">Customize wood</span>
        {view}
        <div className="c3d-top__end">
          <button type="button" className="ss-btn" onClick={onCancel}>Cancel</button>
          <button type="button" className="ss-btn ss-btn--primary" onClick={onDone}>Done</button>
        </div>
      </div>
      <div className="wood-panels" data-tab={tab}>
        <div className="wood-tabs">
          <Choices label="Customize wood" value={tab} options={ [['species', 'Woods'], ['settings', 'Settings']] } onChange={setTab} />
        </div>
        <section className="ss-panel wood-library" aria-label="Wood library">
          <div className="wood-row"><span className="ss-panel__header">Woods</span><span className="ss-muted">{woods.filter(matches).length}</span></div>
          <label className="wood-search">
            <IconSearch size={16} />
            <input type="search" aria-label="Search woods" placeholder="Search woods" value={query} onChange={e => setQuery(e.target.value)} />
          </label>
          <div className="wood-grid" style={samples ? {
            '--samples': 'url(' + samples.url + ')',
            '--scale': samples.cols * 100 + '% ' + samples.rows * 100 + '%',
          } as CSSProperties : undefined}>
            {woods.map((w, i) => {
              if (!matches(w)) return null
              const active = w === preset
              const x = samples ? i % samples.cols * 100 / (samples.cols - 1) : 0
              const y = samples ? Math.floor(i / samples.cols) * 100 / Math.max(1, samples.rows - 1) : 0
              return (
                <button type="button" key={w.species} className="wood-tile" title={w.species} aria-pressed={active}
                  onClick={() => { onChange(w); setRemoving(false); setError('') }}>
                  <span className="wood-sample" style={{ backgroundColor: w.base, backgroundPosition: x + '% ' + y + '%' }}>
                    {active && <IconCheck size={17} />}
                  </span>
                  <span>{w.species}</span>
                </button>
              )
            })}
            {!woods.some(matches) && <span className="ss-muted">No woods found. Adjust a preset in Settings to make your own.</span>}
          </div>
        </section>

        <section className="ss-panel wood-editor" aria-label="Wood settings">
          <div className="wood-row">
            <strong title={wood.species}>{wood.species}</strong>
            <button type="button" className="wood-action" onClick={() => onChange(preset ?? DEFAULT_WOOD)}>Reset</button>
          </div>
          <div className="wood-colors">
            <WoodColor label="Base" value={wood.base} onChange={base => patch({ base })} />
            <WoodColor label="Grain" value={wood.grain} onChange={grain => patch({ grain })} />
          </div>
          <div className="wood-options">
            Cut
            <Choices label="Cut" value={wood.cut} options={ [['plain', 'Plain sawn'], ['quarter', 'Quarter'], ['end', 'End grain']] } onChange={cut => patch({ cut })} />
          </div>
          <div className="wood-options">
            Finish
            <Choices label="Finish" value={wood.finish} options={ [['raw', 'Raw'], ['satin', 'Satin'], ['gloss', 'Gloss']] } onChange={finish => patch({ finish })} />
          </div>
          <div className="wood-grain">
            <div className="wood-row">
              <span className="ss-panel__header">Grain</span>
              <button type="button" className="wood-action" title="Try a different board with these settings" onClick={() => patch({ seed: wood.seed % 9999 + 1 })}>New pattern</button>
            </div>
            {sliders.map(([key, label]) => {
              const [min, max] = woodRanges[key]
              return (
                <label key={key} className="wood-slider">
                  {label}
                  <input type="range" min={min} max={max} step={key === 'spacing' ? .1 : 1}
                    aria-label={label} value={wood[key]} onChange={e => patch({ [key]: e.target.valueAsNumber })} />
                  <span>{key === 'spacing' ? fmtLen(wood.spacing, units) : wood[key] + (key === 'angle' ? '°' : '%')}</span>
                </label>
              )
            })}
          </div>
          <form className="wood-save" onSubmit={e => {
            e.preventDefault()
            const species = name.trim()
            if (!species) return
            if (woods.some(w => w.species.toLowerCase() === species.toLowerCase())) {
              setError('Choose a different name.')
              return
            }
            const next = { ...wood, species }
            if (save([next, ...saved])) {
              onChange(next)
              setQuery('')
              setName('')
            }
          }}>
            <input aria-label="Preset name" placeholder="Name your wood" maxLength={40} value={name} onChange={e => { setName(e.target.value); setError('') }} />
            <button className="ss-btn" disabled={!name.trim()} title="Save this wood to use again">Save preset</button>
          </form>
          {error && <div role="alert">{error}</div>}
          {preset && saved.includes(preset) && (
            <div className="wood-row">
              <button type="button" className="wood-action" onClick={() => removing ? save(saved.filter(w => w !== preset)) : setRemoving(true)}>
                {removing ? 'Confirm removal' : 'Remove saved preset'}
              </button>
              {removing && <button type="button" className="wood-action" onClick={() => setRemoving(false)}>Keep</button>}
            </div>
          )}
        </section>
      </div>
    </>
  )
}
