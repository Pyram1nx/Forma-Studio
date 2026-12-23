// The account home's list of saved Systainers, joints or 3D carves: open, or delete.
import { useEffect, useState } from 'react'
import { subscribeDesigns } from '../storage/designStore'
import { isAccountSpace } from '../storage/space'
import * as Ic from '../ui/icons'
import ToolThumb from '../features/ToolThumb'
import { listToolDesigns, removeToolDesign, setCurrentToolDesign, type DesignTool, type ToolDesign } from '../features/toolDesigns'
import { openToolFromAccount, toolIdOf } from '../features/toolRoutes'
import type { Page } from './HomeApp'

/** The tool's saved designs, live. Untouched new ones (no data yet) are left out. */
export function useToolDesigns(tool: DesignTool): ToolDesign[] {
  const read = () => listToolDesigns(tool).filter((d) => d.data !== null)
  const [list, setList] = useState(read)
  useEffect(() => {
    setList(read())
    return subscribeDesigns(() => setList(read()))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool])
  return list
}

/** "Saved in your account" or "in this browser", for the page intros. */
export const savedWhere = () => (isAccountSpace() ? 'in your account' : 'in this browser')

export default function SavedToolDesigns({ tool, page, heading, designs }: { tool: DesignTool; page: Page; heading: string; designs: ToolDesign[] }) {
  if (!designs.length) return null
  const open = (d: ToolDesign) => {
    setCurrentToolDesign(tool, d.id)
    openToolFromAccount(toolIdOf(tool), page)
  }
  const remove = (d: ToolDesign) => {
    const where = isAccountSpace() ? ' from your account? It goes on all your devices.' : ' from this browser?'
    if (window.confirm(`Delete “${d.name}”${where}`)) removeToolDesign(tool, d.id)
  }
  return (
    <section className="home-saved" aria-label={heading}>
      <h2>{heading}</h2>
      <ul className="home-grid">
        {designs.map((d) => (
          <li key={d.id} className="home-saved__item">
            <button className="home-card" onClick={() => open(d)} aria-label={`Open ${d.name}`}>
              <ToolThumb tool={tool} design={d} size={44} className="home-card__thumb home-saved__thumb" />
              <span className="home-card__name">{d.name}</span>
              <span className="home-card__meta">edited {new Date(d.updatedAt).toLocaleDateString(undefined, { dateStyle: 'medium' })}</span>
            </button>
            <button className="home-saved__delete" onClick={() => remove(d)} aria-label={`Delete ${d.name}`} title="Delete">
              <Ic.IconDelete size={16} />
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
