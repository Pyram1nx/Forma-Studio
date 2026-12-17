// The gear library: Studio's Make Shape popover (editor/Popovers.tsx ShapesPopover) for the
// Systainer. It opens beside the left rail's Add Gear button, searches every category, and its
// tiles drag into the insert (or add on a click), with larger thumbnails than Studio's templates.
import { useEffect, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from 'react'
import { IconClose, IconCube, IconImportFile, IconTrace } from '../../ui/icons'
import { focusSearch } from '../../ui/focusSearch'
import { CATEGORIES, ITEMS, type CategoryId, type ItemDef } from './catalog'
import { itemThumb } from './thumbs'
import { TRACE_TILE } from './traced'
import { SVG_TILE } from './svgItems'
import { UPLOAD_TILE } from './uploaded'

function Tile({
  def,
  title = `${def.name} — drag into the Systainer, or click to add`,
  icon,
  onPointerDown,
  onAdd,
  onWarm,
}: {
  def: ItemDef
  title?: string
  /** Shown in place of the rendered model (tiles that open something rather than place a model). */
  icon?: ReactNode
  onPointerDown: (e: RPointerEvent, def: ItemDef) => void
  onAdd: (def: ItemDef) => void
  onWarm: (def: ItemDef) => void
}) {
  const [src, setSrc] = useState<string>('')
  useEffect(() => {
    if (icon) return
    // Render after paint so opening the library stays snappy.
    const t = setTimeout(() => setSrc(itemThumb(def)), 0)
    return () => clearTimeout(t)
  }, [def, icon])
  return (
    <button
      type="button"
      className="sys-tile"
      title={title}
      onPointerEnter={() => onWarm(def)}
      onPointerDown={(e) => onPointerDown(e, def)}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onAdd(def))}
    >
      <span className={'sys-tile__img' + (icon ? ' sys-tile__img--icon' : '')}>{icon ?? (src && <img src={src} alt="" draggable={false} />)}</span>
      <span className="sys-tile__label">{def.short}</span>
    </button>
  )
}

/** Tiles that open something (Trace, a file picker) rather than place a model. In every category. */
const TOOL_TILES: { def: ItemDef; icon: ReactNode; title: string; words: string }[] = [
  {
    def: TRACE_TILE,
    icon: <IconTrace size={34} />,
    title: 'Trace a drawing — drag into the Systainer, or click: scan a drawing on paper or the Shaper Trace frame and cut its outline',
    words: 'trace drawing paper scan',
  },
  {
    def: SVG_TILE,
    // Studio's File Import button (editor/Chrome.tsx LeftRail), as on the rail here.
    icon: <IconImportFile size={34} />,
    title: 'Import SVG — drag into the Systainer, or click: bring in an SVG file with the cut types and depths it carries (guides are not cut)',
    words: 'import svg file',
  },
  {
    def: UPLOAD_TILE,
    icon: <IconCube size={34} />,
    title: 'Your 3D model — drag into the Systainer, or click: upload an STL, OBJ, GLB or GLTF file and pocket it like the gear here',
    words: 'your 3d model upload stl obj glb gltf',
  },
]

export interface SystainerLibraryProps {
  cat: CategoryId
  onCat: (c: CategoryId) => void
  /** A tile is being dragged out: the library fades so the whole insert shows under the drop. */
  dragging: boolean
  onClose: () => void
  onTileDown: (e: RPointerEvent, def: ItemDef) => void
  /** Keyboard add (Enter / Space on a tile): place it, or open what a tool tile opens. */
  onAdd: (def: ItemDef) => void
  onWarm: (def: ItemDef) => void
}

export default function SystainerLibrary({ cat, onCat, dragging, onClose, onTileDown, onAdd, onWarm }: SystainerLibraryProps) {
  const [query, setQuery] = useState('')
  const searchRef = useRef<HTMLInputElement>(null)
  // As in Studio's Make Shape: focus the search at once so typing filters, on desktop only
  // (ui/focusSearch: not on touch, where it would pop the keyboard over the library).
  useEffect(() => focusSearch(searchRef.current), [])
  const q = query.trim().toLowerCase()
  const hit = (d: ItemDef, extra = '') => `${d.name} ${d.short} ${extra}`.toLowerCase().includes(q)
  // A search looks through every category; without one, the chosen category shows.
  const tools = q ? TOOL_TILES.filter((t) => hit(t.def, t.words)) : TOOL_TILES
  const gear = q ? ITEMS.filter((d) => hit(d)) : ITEMS.filter((d) => d.cats.includes(cat))
  const catLabel = CATEGORIES.find((c) => c.id === cat)?.label ?? ''
  return (
    <div className={'sys-library' + (dragging ? ' is-dragging' : '')} role="dialog" aria-label="Add gear" onPointerDown={(e) => e.stopPropagation()}>
      <input
        ref={searchRef}
        type="search"
        className="sys-library__search"
        placeholder="Search gear"
        aria-label="Search gear"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <button type="button" className="sys-library__close ss-btn-round" onClick={onClose} aria-label="Close add gear">
        <IconClose />
      </button>
      <div className="sys-library__tabs" role="tablist" aria-label="Category">
        {CATEGORIES.map((c) => {
          const on = !q && cat === c.id
          return (
            <button
              key={c.id}
              type="button"
              role="tab"
              aria-selected={on}
              className={'sys-library__tab' + (on ? ' is-active' : '')}
              onClick={() => {
                setQuery('')
                onCat(c.id)
              }}
            >
              {c.label}
            </button>
          )
        })}
      </div>
      <div className="sys-library__body">
        {tools.length > 0 && (
          <>
            <div className="sys-library__label">bring in your own</div>
            <div className="sys-library__grid">
              {tools.map((t) => (
                <Tile key={t.def.id} def={t.def} icon={t.icon} title={t.title} onPointerDown={onTileDown} onAdd={onAdd} onWarm={() => {}} />
              ))}
            </div>
          </>
        )}
        {gear.length > 0 && (
          <>
            <div className="sys-library__label">{q ? 'gear' : catLabel}</div>
            <div className="sys-library__grid">
              {gear.map((d) => (
                <Tile key={d.id} def={d} onPointerDown={onTileDown} onAdd={onAdd} onWarm={onWarm} />
              ))}
            </div>
          </>
        )}
        {!tools.length && !gear.length && <div className="ss-muted sys-library__none">No gear matches “{query.trim()}”.</div>}
      </div>
      <span className="sys-library__hint ss-muted">Drag into the Systainer, or click to add</span>
    </div>
  )
}
