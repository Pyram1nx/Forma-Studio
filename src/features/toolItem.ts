// How a Systainer, Joinery or 3D Carve design is kept in the item store (storage/designStore.ts).
import type { DesignRecord, ItemInput } from '../storage/designStore'
import type { ToolDesign } from './toolDesigns'

export function validToolDesign(d: unknown): d is ToolDesign {
  const t = d as ToolDesign | null
  return (
    !!t &&
    typeof t === 'object' &&
    typeof t.id === 'string' &&
    /^[\w-]{1,80}$/.test(t.id) &&
    typeof t.name === 'string' &&
    typeof t.createdAt === 'string' &&
    typeof t.updatedAt === 'string' &&
    (t.data === null || typeof t.data === 'string')
  )
}

export const toolItem = (d: ToolDesign): ItemInput => ({
  id: d.id,
  name: d.name,
  updatedAt: d.updatedAt,
  data: JSON.stringify({ id: d.id, name: d.name, createdAt: d.createdAt, data: d.data }),
})

export function toolDesignOf(r: DesignRecord): ToolDesign | null {
  try {
    const v = JSON.parse(r.data) as Partial<ToolDesign>
    const d = { id: r.id, name: r.name, createdAt: v.createdAt ?? r.updatedAt, updatedAt: r.updatedAt, data: v.data ?? null }
    return validToolDesign(d) ? d : null
  } catch {
    return null
  }
}
