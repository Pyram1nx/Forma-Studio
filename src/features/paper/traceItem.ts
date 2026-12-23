// How a trace is kept in the item store (storage/designStore.ts).
import type { DesignRecord, ItemInput } from '../../storage/designStore'
import type { SavedTrace } from './traceStore'

export const traceItem = (t: SavedTrace): ItemInput => ({
  id: t.id,
  name: t.name,
  updatedAt: t.updatedAt,
  shapes: t.result.groups.length,
  data: JSON.stringify({ id: t.id, name: t.name, createdAt: t.createdAt, result: t.result }),
})

export function traceOf(r: DesignRecord): SavedTrace | null {
  try {
    const v = JSON.parse(r.data) as Partial<SavedTrace>
    if (!v.result || !Array.isArray(v.result.groups)) return null
    return { id: r.id, name: r.name, createdAt: v.createdAt ?? r.updatedAt, updatedAt: r.updatedAt, result: v.result }
  } catch {
    return null
  }
}
