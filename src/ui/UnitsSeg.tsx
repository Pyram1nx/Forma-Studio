import type { Units } from '../model/types'

const UNITS: Units[] = ['in', 'mm']

/** The in / mm switch. Lengths are stored in mm, so a pick only changes how they are shown and typed. */
export function UnitsSeg({ units, onChange }: { units: Units; onChange: (u: Units) => void }) {
  return (
    <div className="ss-seg ss-seg--units" role="group" aria-label="Units">
      {UNITS.map((u) => (
        <button key={u} type="button" aria-pressed={units === u} className={units === u ? 'is-active' : ''} onClick={() => onChange(u)}>
          {u}
        </button>
      ))}
    </div>
  )
}
