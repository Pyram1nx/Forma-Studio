// The bit an on-line cut (an imported SVG's single lines) is cut with, picked from the user's bit
// library: the bits they own first, then Shaper's flat bits, or any diameter typed in. Only the
// diameter shapes the cut (Design draws the kerf it leaves, Plan strokes the line with it); the
// bit's id is kept so the picker, the cut file and the flute check name the bit that was chosen.
import { lazy, Suspense, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Units } from '../../model/types'
import { fmtLen } from '../../model/factory'
import { NumField } from '../../editor/Panels'
import { Field } from '../carve3d/fields'
import { BITS, reachDepth, type Bit } from '../carve3d/bits'
import { allBits, useBitLibrary } from '../bitlibrary/library'
import { LINE_BIT_MAX, LINE_BIT_MIN } from './svgItems'

const BitLibraryDialog = lazy(() => import('../bitlibrary/BitLibrary').then((m) => ({ default: m.BitLibraryDialog })))

/** Bits that leave a kerf as wide as they are: flat and ball-nose cutters (a V-bit's depends on its depth). */
const cutsOwnWidth = (b: Bit) => b.type === 'flat' || b.type === 'ball' || b.type === 'undercut'
const same = (a: number, b: number) => Math.abs(a - b) < 1e-3
const CUSTOM = 'custom'

/** The bit a stored pick names, or the first listed bit of that diameter (owned first), or none. */
function lineBitOf(bits: Bit[], dia: number, id?: string): Bit | undefined {
  const named = id ? bits.find((b) => b.id === id) : undefined
  return named && same(named.diameter, dia) ? named : bits.find((b) => same(b.diameter, dia))
}

/** The bits the picker lists, the user's own first. */
function useLineBits(): { owned: Bit[]; shaper: Bit[]; all: Bit[] } {
  const owned = useBitLibrary((s) => s.owned)
  const custom = useBitLibrary((s) => s.custom)
  return useMemo(() => {
    const mine = allBits({ custom }).filter((b) => cutsOwnWidth(b) && (owned[b.id] || custom.includes(b)))
    // The bits in the Origin box first: a diameter from a file most likely means one of those.
    const shaper = BITS.filter((b) => b.type === 'flat' && !mine.includes(b)).sort((a, b) => Number(b.inBox) - Number(a.inBox))
    return { owned: mine, shaper, all: [...mine, ...shaper] }
  }, [owned, custom])
}

interface Props {
  /** Diameter, mm; null when the selection mixes bits. */
  dia: number | null
  bitId?: string
  /** How deep the line is cut, mm, to check the bit reaches. */
  depth?: number | null
  units: Units
  onPick: (dia: number, bitId: string | undefined) => void
}

export default function LineBitField({ dia, bitId, depth, units, onPick }: Props) {
  const bits = useLineBits()
  const [gallery, setGallery] = useState(false)
  const L = (mm: number) => fmtLen(mm, units)
  const bit = dia != null ? lineBitOf(bits.all, dia, bitId) : undefined
  const value = dia == null ? '' : (bit?.id ?? CUSTOM)
  const reach = bit ? reachDepth(bit) : null
  const clamp = (v: number) => Math.min(LINE_BIT_MAX, Math.max(LINE_BIT_MIN, v))
  const option = (b: Bit) => (
    <option key={b.id} value={b.id}>
      {b.name}
    </option>
  )
  return (
    <Field label="bit">
      <select
        className="ss-select"
        aria-label="Bit for the on-line cut"
        title={bit?.name ?? 'A bit of this diameter'}
        value={value}
        onChange={(e) => {
          const b = bits.all.find((x) => x.id === e.target.value)
          if (b) onPick(clamp(b.diameter), b.id)
        }}
      >
        {dia == null && (
          <option value="" disabled>
            Mixed bits
          </option>
        )}
        {bits.owned.length > 0 && <optgroup label="Your bits">{bits.owned.map(option)}</optgroup>}
        <optgroup label={bits.owned.length ? 'Shaper bits' : 'Shaper bits (mark yours in the Bit Gallery)'}>{bits.shaper.map(option)}</optgroup>
        <option value={CUSTOM} disabled={value !== CUSTOM}>
          Custom diameter
        </option>
      </select>
      <NumField label="Bit diameter" adorn="Ø" units={units} value={dia} placeholder="mixed" onCommit={(v) => v > 0 && (dia == null || !same(v, dia)) && onPick(clamp(v), lineBitOf(bits.all, clamp(v))?.id)} />
      {bit && reach != null && depth != null && depth > reach + 1e-6 && <div className="c3d-warn">Deeper than the {bit.name} reaches ({L(reach)}).</div>}
      <span className="sys-panel__note">
        Cut on line: the kerf is the bit’s width.{' '}
        <button type="button" className="dt-link sys-link" title="Mark the bits you own so they are listed first" onClick={() => setGallery(true)}>
          bit gallery
        </button>
      </span>
      {gallery &&
        createPortal(
          <Suspense fallback={null}>
            <BitLibraryDialog units={units} onClose={() => setGallery(false)} />
          </Suspense>,
          document.body,
        )}
    </Field>
  )
}
