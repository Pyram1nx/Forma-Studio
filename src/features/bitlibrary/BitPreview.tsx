import { useEffect, useRef, useState } from 'react'
import { fmtLen } from '../../model/factory'
import type { Units } from '../../model/types'
import type { Bit } from '../carve3d/bits'
import { BitShape } from '../carve3d/BitGallery'
import BitPhoto from './BitPhoto'
import { bitProfile } from './bitProfile'
import { livePreview } from './livePreview'
import { framing, FULL, paintBit } from './renderBit'

type Props = {
  bit: Bit
  units: Units
  detail?: boolean
  draft?: { diameter: number | null; shank: number | null; flute: number | null }
}

type Callout = {
  label: string
  value: string
  /** Height above the tip, mm. */
  at: number
  /** How the value is dimensioned on the bit. A note only points at a feature. */
  kind: 'diameter' | 'radius' | 'angle' | 'length' | 'note'
}

// Keep the order of the anchors, moving the text apart when several features
// are close together. Reserve the top-right corner for the preview controls.
function labelPositions(anchors: number[], start: number, end: number) {
  const gap = Math.min(43, (end - start) / Math.max(1, anchors.length - 1))
  let next = start
  return anchors.map((anchor, i) => {
    const y = Math.min(Math.max(next, anchor), end - (anchors.length - 1 - i) * gap)
    next = y + gap
    return y
  })
}

export function BitMeasurements({ bit, units, draft, detail }: Props) {
  const svg = useRef<SVGSVGElement>(null)
  const [{ width, height }, setSize] = useState(detail ? { width: 440, height: 377 } : { width: 392, height: 490 })
  useEffect(() => {
    if (!svg.current) return
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (width && height) setSize({ width, height })
    })
    observer.observe(svg.current)
    return () => observer.disconnect()
  }, [])

  // Project the same object-fit: cover crop, vertical position and zoom as
  // the existing image. Only the leaders move when the sheet is resized.
  const frame = framing(bit, FULL)
  const fit = Math.max(width / FULL.width, height / FULL.height)
  const zoom = detail ? 1 : 1.1
  const offset = (height - FULL.height * fit) * (detail ? 0.5 : 0.28)
  const top = height / 2 + (offset + frame.top * fit - height / 2) * zoom
  const scale = frame.scale * fit * zoom
  const profile = bitProfile(bit)
  const length = (mm: number) => fmtLen(mm, units)
  const diameter = draft ? draft.diameter : bit.diameter
  const shank = draft ? draft.shank ?? diameter : bit.shankDiameter
  const flute = draft ? draft.flute : bit.fluteLength
  const left: Callout[] = []
  const right: Callout[] = []
  if (bit.tipRadius != null && diameter != null) left.push({ kind: 'radius', label: 'Tip radius', value: length(bit.tipRadius), at: bit.tipRadius / 2 })
  if (bit.tipDiameter != null) left.push({ kind: 'diameter', label: 'Tip Ø', value: length(bit.tipDiameter), at: 0 })
  if (bit.angle != null) {
    left.push({ kind: 'angle', label: bit.subtype === 'dovetail' ? 'Side angle' : 'Included angle', value: `${bit.angle}°`, at: bit.fluteLength * 0.22 })
  }
  if (diameter != null) {
    const at = profile.specialty === 'coving' ? Math.min(bit.fluteLength, diameter / 2)
      : profile.specialty === 'dovetail' ? 0
      : profile.specialty ? profile.head * 0.4 : bit.fluteLength * (bit.type === 'flat' ? 0.18 : 0.89)
    left.push({ kind: 'diameter', label: 'Cutter Ø', value: length(diameter), at })
  }
  if (profile.specialty === 'coving') {
    left.push({ kind: 'note', label: 'Blades', value: '2', at: bit.fluteLength * 0.58 })
  } else if (profile.specialty === 't-slot') {
    left.push({ kind: 'note', label: 'Blades', value: String(bit.flutes ?? 1), at: profile.head + (bit.fluteLength - profile.head) * 0.22 })
  } else if (bit.flutes != null || bit.look?.helixAngle != null) {
    const angle = bit.look?.helixAngle
    const value = [bit.flutes, angle != null ? `${angle}°` : null].filter(v => v != null).join(' · ')
    const label = angle == null ? 'Flutes' : bit.flutes == null ? 'Helix angle' : 'Flutes · Helix'
    left.push({ kind: 'note', label, value, at: bit.fluteLength * 0.56 })
  }
  if (bit.neckDiameter != null) left.push({ kind: 'diameter', label: 'Neck Ø', value: length(bit.neckDiameter), at: (profile.head + profile.usable) / 2 })
  if (shank != null) left.push({ kind: 'diameter', label: 'Shank Ø', value: length(shank), at: profile.shaftStart + 2 })
  if (bit.headLength != null) right.push({ kind: 'length', label: 'Head thickness', value: length(bit.headLength), at: bit.headLength })
  if (flute != null) right.push({ kind: 'length', label: 'Cutter length', value: length(flute), at: flute })
  if (bit.usableLength != null) right.push({ kind: 'length', label: 'Usable length', value: length(bit.usableLength), at: bit.usableLength })
  if (bit.maxDepth != null && bit.maxDepth !== bit.usableLength) right.push({ kind: 'length', label: 'Max depth', value: length(bit.maxDepth), at: bit.maxDepth })
  if (bit.overallLength != null) right.push({ kind: 'length', label: 'Overall length', value: length(bit.overallLength), at: bit.overallLength })

  const center = width / 2
  const inset = width < 330 ? 10 : 16
  const reach = width < 330 ? 78 : 88
  // Half-width of the drawn bit in pixels at a height in mm.
  const half = (h: number) => profile.at(h) * scale * (h <= profile.head ? profile.headProjection : 1)

  // Length dimensions sit in their own columns beside the bit, shortest inside.
  const lengths = right.map(item => item.at).sort((a, b) => a - b)
  const widest = Math.max(half(0), half(bit.fluteLength * 0.5), half(bit.fluteLength), half(profile.shaftStart))
  const firstColumn = center + widest + 18
  const columnGap = Math.max(10, Math.min(30, (width - inset - reach - 6 - firstColumn) / Math.max(1, lengths.length - 1)))

  // The drawing for one measurement and the point its label leads to.
  function dimension({ kind, at }: Callout, side: -1 | 1) {
    const y = top + at * scale
    if (kind === 'length') {
      const x = firstColumn + lengths.indexOf(at) * columnGap
      const tick = Math.min(8, columnGap / 2 - 1)
      // The shank often continues below this close-up: end in an arrow there
      // instead of marking a false end on the bit.
      const clipped = y > height - 10
      const end = clipped ? height - 6 : y
      const foot = clipped ? `M${x - 3} ${end - 5}L${x} ${end}l3 -5` : `M${x - tick} ${end}h${tick * 2}`
      return { x, y: end, span: [top, end], d: `M${x - tick} ${top}h${tick * 2}M${x} ${top}V${end}${foot}` }
    }
    if (kind === 'radius') {
      const r = at * 2 * scale + 6
      const cy = top + at * 2 * scale
      const point = (deg: number, radius: number) =>
        `${center + radius * Math.cos(deg * Math.PI / 180)} ${cy + radius * Math.sin(deg * Math.PI / 180)}`
      const d = `M${point(180, r)}A${r} ${r} 0 0 1 ${point(285, r)}`
        + [180, 285].map(deg => `M${point(deg, r - 3)}L${point(deg, r + 3)}`).join('')
      return { x: center + r * Math.cos(220 * Math.PI / 180), y: cy + r * Math.sin(220 * Math.PI / 180), d }
    }
    if (kind === 'angle') {
      // A line along the flank and one parallel to the axis, meeting where the
      // flank is widest, with an arc between them.
      const slope = Math.tan(Math.max(1, Math.min(170, bit.angle ?? 0)) * Math.PI / 360)
      const cone = profile.specialty === 'dovetail' ? profile.head
        : Math.min(bit.fluteLength, bit.diameter / 2 / slope)
      const [a, b] = (profile.specialty === 'dovetail' ? [0, cone] : [cone * 0.15, cone * 0.6])
        .map(h => ({ x: center - half(h) - 4, y: top + h * scale }))
      const [corner, far] = a.x < b.x ? [a, b] : [b, a]
      const size = Math.hypot(far.x - corner.x, far.y - corner.y) || 1
      const ux = (far.x - corner.x) / size
      const uy = (far.y - corner.y) / size
      const up = Math.sign(far.y - corner.y) || -1
      const r = size * 0.6
      const d = `M${corner.x} ${corner.y + up * (size + 4)}L${corner.x} ${corner.y}L${far.x + ux * 4} ${far.y + uy * 4}`
        + `M${corner.x} ${corner.y + up * r}A${r} ${r} 0 0 ${up < 0 ? 1 : 0} ${corner.x + ux * r} ${corner.y + uy * r}`
      // The leader stops where the arc starts, leaving the arc itself visible.
      return { x: corner.x, y: corner.y + up * r, d }
    }
    // The shank is measured a little below its shoulder, while that is in view.
    const shoulder = top + profile.shaftStart * scale
    const isShank = kind === 'diameter' && at >= profile.shaftStart
    const lineY = isShank && shoulder < height - 14 ? Math.min(shoulder + 18, height - 10) : y
    const radius = half(at)
    if (lineY > height - 8 || kind === 'note') return { x: center + side * radius, y: lineY }
    const d = `M${center - radius - 6} ${lineY}H${center + radius + 6}`
      + `M${center - radius} ${lineY - 8}v16M${center + radius} ${lineY - 8}v16`
    return { x: center + side * (radius + 6), y: lineY, d }
  }

  function leaders(items: Callout[], side: -1 | 1) {
    const placed = items.map(item => ({ ...item, mark: dimension(item, side) }))
    placed.sort((a, b) => a.mark.y - b.mark.y)
    const rows = labelPositions(placed.map(item => item.mark.y), side === 1 ? 66 : 24, height - 23)
    const textX = side === 1 ? width - inset : inset
    const lineX = textX - side * reach
    let below = 0
    return placed.map(({ label, value, kind, mark }, i) => {
      const y = rows[i]
      // A feature below the close-up gets a continuation arrow.
      const clipped = kind !== 'length' && mark.y > height - 10
      const endY = clipped ? height - 9 : mark.y
      const endX = clipped ? mark.x + side * (6 + below++ * 11) : mark.x
      const bend = lineX + (endX - lineX) * 0.28
      // A length label meets its dimension line level, if the line passes by.
      const level = mark.span && y >= mark.span[0] && y <= mark.span[1]
      return (
        <g key={label} textAnchor={side === 1 ? 'end' : 'start'}>
          <text x={textX} y={y - 3}>{label}</text>
          <text className="bl-dim__value" x={textX} y={y + 12}>{value}</text>
          <path className="bl-dim__line" d={level
            ? `M${lineX} ${y}H${endX}`
            : `M${lineX} ${y}H${bend}L${endX} ${clipped ? endY - 8 : endY}`} />
          {mark.d && <path className="bl-dim__mark" d={mark.d} />}
          {clipped && <path className="bl-dim__line" d={`M${endX} ${endY - 8}v8m-3 -3l3 3 3 -3`} />}
          {kind === 'note' && !clipped && <circle cx={endX} cy={endY} r="2.5" />}
        </g>
      )
    })
  }

  return (
    <svg ref={svg} className="bl-dim" aria-label="Bit measurements">
      {leaders(left, -1)}
      {leaders(right, 1)}
    </svg>
  )
}

function LiveBit({ bit }: { bit: Bit }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const preview = useRef<ReturnType<typeof livePreview> | null>(null)
  const [unavailable, setUnavailable] = useState(false)
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx) {
      setUnavailable(true)
      return
    }
    const renderer = livePreview((tool, pixels) => paintBit(ctx, tool, pixels))
    preview.current = renderer
    return () => {
      renderer.dispose()
      preview.current = null
    }
  }, [])
  useEffect(() => preview.current?.update(bit), [bit])
  if (unavailable) return <BitShape bit={bit} className="bl-form__preview-img is-drawn" />
  return <canvas ref={canvas} width={FULL.width} height={FULL.height} className="bl-form__preview-img" aria-hidden="true" />
}

export default function BitPreview({ bit, units, detail, draft }: Props) {
  const [measuring, setMeasuring] = useState(false)
  const label = measuring ? 'Hide measurements' : 'Show measurements'
  return (
    <div className={`${detail ? 'bl-hero' : 'bl-form__preview'}${measuring ? ' is-measuring' : ''}`} aria-label="Rendered preview">
      {detail
        ? <BitPhoto bit={bit} className="bl-hero__img" large />
        : <LiveBit bit={bit} />}
      <BitMeasurements bit={bit} units={units} draft={draft} detail={detail} />
      <button type="button" className="bl-measure" aria-label={label} title={label}
        aria-pressed={measuring} onClick={() => setMeasuring(!measuring)}>
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
          <g transform="rotate(-45 12 12)">
            <rect x="2" y="7" width="20" height="10" rx="1.5" />
            <path d="M6 7v4 M9 7v2.5 M12 7v4 M15 7v2.5 M18 7v4" />
          </g>
        </svg>
      </button>
    </div>
  )
}
