// Core document model. All geometry is stored in millimetres, y axis pointing down
// (SVG convention). Curves are flattened to polylines at creation time so that
// offsetting, booleans, hit testing and export all work on the same representation.

import type { PackedWood } from '../features/carve3d/wood'

export interface Pt {
  x: number
  y: number
}

export interface Contour {
  /** Place in a layered shape, bottom = 0 (geometry/layers). Absent on ordinary shapes. */
  layer?: number
  pts: Pt[]
  closed: boolean
}

/**
 * One anchor of a pen (Bézier) path. Handles are absolute positions in the same frame as the anchor;
 * a missing handle means the segment leaves that side straight. `smooth` keeps both handles collinear.
 */
export interface PenNode {
  x: number
  y: number
  in?: Pt
  out?: Pt
  smooth?: boolean
  /** With `smooth`: the two handles also keep the same length. */
  mirrored?: boolean
}

export interface PenContour {
  nodes: PenNode[]
  closed: boolean
}

export type CutType = 'online' | 'outside' | 'inside' | 'pocket' | 'guide'

export interface CutSettings {
  type: CutType
  /** Cut depth in mm. null = unset (Origin asks at cut time). */
  depth: number | null
  /** Extra offset in mm (positive = away from the material that stays). */
  offset: number
  /** Bit diameter in mm used for planning previews. */
  bitDia: number
}

export type ShapeKind =
  | 'circle'
  | 'ellipse'
  | 'rect'
  | 'polygon'
  | 'triangle'
  | 'template'
  | 'path'
  | 'text'
  | 'import'
  | 'slice'
  | 'sketch'
  /** A reference image (features/refimage): drawn in Design only, never cut or exported. */
  | 'image'

export interface ShapeMeta {
  /** Which feature produced this shape. */
  source?: '3d' | 'paper' | 'svg' | 'offset'
  /** Layer index for 3D slices (0 = top). */
  layer?: number
  /** Role of a generated shape. */
  role?: 'contour' | 'toolpath' | 'pocket' | 'outline' | 'paper' | 'guide' | 'guideLabel'
  /** Bit used to generate this shape (see features/carve3d/bits.ts). */
  bitId?: string
  /** ShapeShifter: ids of the shapes this result was merged from, so the merge can be re-edited. */
  shifterOf?: string[]
  /** ShapeShifter: those sources' contours in this shape's local frame, so the mode can rebuild them once the originals are gone. */
  shifterSources?: Contour[][]
  /** Free-form note shown in the panel. */
  note?: string
  /** SVG import: the element exactly as it was in the file, so export can write it back unchanged. */
  svgSource?: SvgSource
}

/**
 * An imported SVG element as it was in its file: tag, geometry attributes and paint, verbatim. `m` maps the
 * element's own coordinates into the shape's local mm frame (a, b, c, d, e, f as in SVG's matrix()); it is
 * kept in step whenever the shape's curves are moved, so the element can be exported with a transform
 * instead of rewritten numbers.
 */
export interface SvgSource {
  tag: 'path' | 'rect' | 'circle' | 'ellipse' | 'line' | 'polyline' | 'polygon'
  attrs: Record<string, string>
  m: [number, number, number, number, number, number]
  /** Millimetres per user unit of the source file (resolves absolute units in the attributes). */
  unit: number
  /** Computed paint and fill rule in the file, and the cut type they were read as. */
  fill?: string
  stroke?: string
  fillRule?: string
  cutType: CutType
}

export type ModifierType = 'array' | 'radial' | 'mirror' | 'offset' | 'curve'
/** What an offset leaves: the new outline alone, the band between it and the original, or both stacked. */
export type OffsetResult = 'offset' | 'cutout' | 'layered'

/**
 * The curve a modifier follows. `pts` are in reading order (geometry/alongCurve), in the shape's own
 * frame before its rotation; while the
 * shape `id` exists they are kept in step with it (editor/curveLink), and stay as they are after.
 */
export interface CurveRef {
  id: string
  pts: Pt[]
  closed: boolean
}

/**
 * One step of a shape's procedural stack (geometry/modifiers). Lengths are mm and angles degrees,
 * in the shape's own frame before its rotation.
 */
export type Modifier = {
  id: string
  /** Switched off: kept in the stack but not applied. */
  off?: boolean
} & (
  /** `along: 'curve'` spreads the copies over `curve` instead of stepping by dx, dy. */
  | {
      type: 'array'
      count: number
      dx: number
      dy: number
      merge: boolean
      along: 'line' | 'curve'
      curve?: CurveRef
      rotate: boolean
      rise: number
      shift: number
      flip: boolean
    }
  /** Each letter (or separate part) follows the curve. `rise` lifts them off it, `shift` slides them along. */
  | {
      type: 'curve'
      curve?: CurveRef
      spacing: number
      align: 'start' | 'center' | 'end'
      seat: 'above' | 'middle' | 'below'
      rise: number
      shift: number
      flip: boolean
      bend: boolean
      merge: boolean
    }
  | { type: 'radial'; count: number; radius: number; start: number; sweep: number; rotate: boolean; merge: boolean }
  /** `angles` are the sides reflected copies go to (0 = right, 90 = below), any number of them. */
  | { type: 'mirror'; angles: number[]; gap: number; merge: boolean }
  | { type: 'offset'; distance: number; join: 'round' | 'miter' | 'square'; result: OffsetResult }
)

export interface Shape {
  id: string
  name: string
  kind: ShapeKind
  /** Geometry in local mm coordinates, centred around (0,0) where practical. */
  contours: Contour[]
  /** World translation in mm. */
  x: number
  y: number
  /** Rotation in degrees, clockwise (screen). */
  rotation: number
  /** Angle of the selection box in degrees, clockwise in the world (missing = upright). It turns with the shape, or on its own. */
  boxAngle?: number
  sx: number
  sy: number
  /** Parametric data used to regenerate contours (e.g. rect w/h/r, text string). */
  params?: Record<string, number | string | boolean>
  /** Pen tool paths: the editable Bézier source of `contours` (one per contour, same local frame). */
  pen?: PenContour[]
  /** Procedural modifiers, applied over the contours in order without changing them. */
  modifiers?: Modifier[]
  cut: CutSettings
  hidden?: boolean
  locked?: boolean
  groupId?: string
  meta?: ShapeMeta
}

export interface Group {
  id: string
  name: string
  /** Where the group came from; 'user' = made with Group (always plain, never a feature's outline group). */
  source?: '3d' | 'paper' | 'svg' | 'user'
  /** Optional metadata, e.g. bit summary for a 3D slice set. */
  info?: Record<string, string | number>
  /** The group's own anchor (fractions of the group's bounds), used when the whole group is selected. */
  anchor?: FreeOrigin
}

export type Units = 'in' | 'mm'

/** Point of the selection bounding box used as the origin when Origin Anchor is on (3x3 grid, centre by default). */
export type OriginPoint = 'tl' | 'tc' | 'tr' | 'ml' | 'mc' | 'mr' | 'bl' | 'bc' | 'br'
/** A free origin picked on the canvas: fractions of the selection bounds (0..1 inside, outside allowed), so it moves with the shapes. */
export type FreeOrigin = { fx: number; fy: number }
/** The origin: one of the nine bounds points (snapped) or a free point. */
export type OriginRef = OriginPoint | FreeOrigin

/** What Smart Alignment can snap to (each toggled in Design settings; all on by default). */
export const SNAP_KINDS = ['points', 'midpoints', 'edges', 'bounds', 'centers', 'origin'] as const
export type SnapKind = (typeof SNAP_KINDS)[number]

export interface DocSettings {
  smartAlignment: boolean
  /** Per-target Smart Alignment toggles; a missing entry means on. */
  snap?: Partial<Record<SnapKind, boolean>>
  showPosition: boolean
  /** Position sub-options (Studio's Show grid / Snap to grid / Show position labels); a missing entry means off. */
  showGrid?: boolean
  snapToGrid?: boolean
  positionLabels?: boolean
  /** Grid spacing in mm; a missing entry means 1 in or 10 mm by the document units. */
  gridSize?: number
  originAnchor: boolean
  /** Optional so documents saved before the picker existed load with the centre. */
  originPoint?: OriginRef
  /** A free point picked on the canvas, kept as a marker until cleared (Studio's custom anchor). */
  customAnchor?: Pt
  /** The shapes selected when the custom anchor was picked; it goes away with them. */
  customAnchorFor?: string[]
  /** Plan mode: show tool band + cut path for every shape, not only the selection. */
  cutPathDisplay: boolean
  /** Review: the sheet's thickness in mm; a missing entry follows the units and the deepest cut. */
  sheet?: number
  /** Review: the sheet's wood; a missing entry is the default species. */
  wood?: PackedWood
}

export interface StudioDoc {
  app: 'FormaStudio'
  version: 1
  id: string
  name: string
  units: Units
  shapes: Shape[]
  groups: Group[]
  settings: DocSettings
  createdAt: string
  updatedAt: string
}

export type Mode = 'design' | 'plan' | 'review'

export const MM_PER_IN = 25.4

export const DEFAULT_CUT: CutSettings = {
  type: 'outside',
  depth: null,
  offset: 0,
  bitDia: 3.175,
}

/** One group of a multi-group import: the group (name, metadata, anchor) and the shapes it wraps. */
export interface ImportPart {
  group: Omit<Group, 'id'>
  shapes: Omit<Shape, 'id'>[]
}

/** An import of loose shapes, optionally wrapped in one group (SVG files, icons, most dialogs). */
export type ShapesImport = {
  group?: Omit<Group, 'id'>
  shapes: Omit<Shape, 'id'>[]
  /** Non-fatal problems to show the user (unsupported content, skipped elements). */
  warnings?: string[]
}

/**
 * Payload a feature dialog (3D carve, paper scan, SVG import) hands back to the
 * editor. Shapes are placed as-is (world coordinates in mm); the editor assigns
 * the group id and selects them. Without a group the shapes import as separate,
 * independently movable objects. `parts` imports several groups at once, each
 * wrapping its own shapes (the dovetail dialog's two board layouts).
 */
export type ImportPayload = ShapesImport | {
  parts: (ImportPart | ShapesImport)[]
  /** Non-fatal problems to show the user (unsupported content, skipped elements). */
  warnings?: string[]
}
