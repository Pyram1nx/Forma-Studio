import type { ImportPayload, Shape, ShapesImport, StudioDoc } from '../model/types'

/** A saved design as an import: its shapes, still grouped, to be added to the open design. */
export function designPayload(doc: StudioDoc): ImportPayload {
  const loose: Shape[] = []
  const members = new Map<string, Shape[]>(doc.groups.map((g) => [g.id, []]))
  for (const s of doc.shapes) ((s.groupId && members.get(s.groupId)) || loose).push(s)
  // importPayload hands out new ids.
  const bare = ({ id: _id, groupId: _group, ...rest }: Shape) => rest
  const parts: ShapesImport[] = doc.groups
    .filter((g) => members.get(g.id)!.length)
    .map(({ id, ...group }) => ({ group, shapes: members.get(id)!.map(bare) }))
  if (loose.length) parts.push({ shapes: loose.map(bare) })
  return { parts }
}
