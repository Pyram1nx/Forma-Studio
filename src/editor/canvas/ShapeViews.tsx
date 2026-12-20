// Memoised per-shape SVG for Design, Plan and Review. Shapes are immutable, so
// props are primitives plus cached geometry; hover changes only re-render the
// shapes whose flags actually changed.
import { memo } from 'react'
import type { Shape } from '../../model/types'
import { layerDs, world, worldD } from '../geomCache'
import { imageMatrix } from '../../features/refimage/refImage'
import { depthLevel, REVIEW_SHADOW_DY, type CutGeometry } from './canvasMath'

export const DesignShape = memo(function DesignShape({ s, selected, hovered }: { s: Shape; selected: boolean; hovered: boolean }) {
  if (s.kind === 'image') return <RefImageView s={s} selected={selected} hovered={hovered} />
  if (s.locked) {
    // Studio's Reference path: an amber outline with no fill, plus a soft halo when hovered or selected.
    const d = worldD(s)
    const cls = 'cv-ref' + (selected ? ' is-selected' : '') + (hovered ? ' is-hover' : '')
    return (
      <g className={cls}>
        <path d={d} className="cv-ref__halo" fill="none" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        <path d={d} className="cv-ref__path" fill="none" vectorEffect="non-scaling-stroke" />
      </g>
    )
  }
  const closed = world(s).some((c) => c.closed)
  // Stacked 3D slice layers would fill to an opaque block, so draw them as outlines.
  const outlineOnly = !closed || s.meta?.source === '3d'
  const cls = 'cv-shape' + (selected ? ' is-selected' : '') + (hovered ? ' is-hover' : '')
  const paths = layerDs(s).map((d, i) => <path key={i} d={d} fillRule="evenodd" className={cls} fill={outlineOnly ? 'none' : undefined} vectorEffect="non-scaling-stroke" />)
  return paths.length > 1 ? <g>{paths}</g> : paths[0]
})

/**
 * A reference image: the picture mapped onto its four world corners (so any move, scale, rotation or mirror
 * of the corners carries it along), under a thin frame. Locked, the frame turns the reference amber.
 */
function RefImageView({ s, selected, hovered }: { s: Shape; selected: boolean; hovered: boolean }) {
  const m = imageMatrix(world(s))
  const src = typeof s.params?.src === 'string' ? s.params.src : ''
  const opacity = Math.max(0.05, Math.min(1, Number(s.params?.opacity ?? 0.6)))
  const d = worldD(s)
  const frame = s.locked
    ? 'cv-ref' + (selected ? ' is-selected' : '') + (hovered ? ' is-hover' : '')
    : 'cv-refimg__frame' + (selected ? ' is-selected' : '') + (hovered ? ' is-hover' : '')
  return (
    <g className="cv-refimg">
      {m && src && <image href={src} x={0} y={0} width={1} height={1} preserveAspectRatio="none" transform={m} opacity={opacity} style={{ imageRendering: 'auto' }} />}
      {s.locked ? (
        <g className={frame}>
          <path d={d} className="cv-ref__halo" fill="none" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
          <path d={d} className="cv-ref__path" fill="none" vectorEffect="non-scaling-stroke" />
        </g>
      ) : (
        <path d={d} className={frame} fill="transparent" vectorEffect="non-scaling-stroke" />
      )}
    </g>
  )
}

const CUT_CLASS: Record<string, string> = {
  outside: '',
  inside: ' pl-cut--cw',
  online: ' pl-cut--black',
  pocket: '',
}

/**
 * Plan: base path, then (when the band is wanted and ready) the tool band, the
 * pocket pattern, and the marching cut path. `showCut` is selected || hovered ||
 * Cut Path Display.
 */
export const PlanShape = memo(function PlanShape({
  s,
  selected,
  hovered,
  showCut,
  geom,
}: {
  s: Shape
  selected: boolean
  hovered: boolean
  showCut: boolean
  geom: CutGeometry | undefined
}) {
  // Style from the effective type (what the geometry was built for), so a stored
  // type that the shape can't use (e.g. an inside cut on an open path) renders consistently.
  const t = geom?.type ?? s.cut.type
  const pocket = t === 'pocket'
  const cls = 'pl-shape' + (selected ? ' is-selected' : '') + (hovered ? ' is-hover' : '') + (pocket ? ' is-pocket' : '') + (t === 'guide' ? ' is-guide' : '')
  // A guide has no cut path, so it gets no tool band; everything else draws like any other shape.
  const band = t !== 'guide' && showCut && geom
  return (
    <g className={cls}>
      {band && pocket && geom.sweptD && (
        <>
          <path d={geom.sweptD} className="pl-pocket" fillRule="evenodd" vectorEffect="non-scaling-stroke" />
          <path d={geom.sweptD} className="pl-pocket-ticks" fillRule="evenodd" />
        </>
      )}
      {band && !pocket && geom.centreD && (
        <path d={geom.centreD} className="pl-band" fill="none" strokeWidth={s.cut.bitDia} strokeLinecap="round" strokeLinejoin="round" />
      )}
      {layerDs(s).map((d, i) => (
        <path key={i} d={d} className="pl-base" fillRule="evenodd" vectorEffect="non-scaling-stroke" />
      ))}
      {band && !pocket && geom.centreD && (
        <path d={geom.centreD} className={'pl-cut' + (CUT_CLASS[t] ?? '')} fill="none" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
      )}
    </g>
  )
})

/**
 * Review: the swept material filled with the depth-level class, then an inner
 * shadow layer shifted down and clipped to the swept area. Callers draw shallow
 * cuts first so deeper ones sit on top.
 */
export const ReviewShape = memo(function ReviewShape({ s, geom, zoom }: { s: Shape; geom: CutGeometry | undefined; zoom: number }) {
  if (!geom || !geom.sweptD || geom.type === 'guide') return null
  const level = depthLevel(s.cut.depth)
  const clipId = 'rv-clip-' + s.id
  const dy = REVIEW_SHADOW_DY[level] / zoom
  return (
    <g>
      <clipPath id={clipId}>
        <path d={geom.sweptD} clipRule="evenodd" />
      </clipPath>
      <path d={geom.sweptD} className={'rv-depth-' + level} fillRule="evenodd" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
      <g clipPath={`url(#${clipId})`}>
        <path
          d={geom.sweptD}
          className={'rv-shadow-' + level}
          fillRule="evenodd"
          transform={`translate(${0.1 / zoom} ${dy})`}
          vectorEffect="non-scaling-stroke"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      </g>
    </g>
  )
})
