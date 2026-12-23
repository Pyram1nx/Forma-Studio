// The bit kit changed here and on another device since they last agreed: combine the two instead
// of letting one win, so a custom bit added on either is never lost. Three-way, bit by bit:
// whatever changed here stays as it is here, everything else follows the account.

type Json = Record<string, unknown>
interface Kit {
  owned: Record<string, unknown>
  custom: (Json & { id: string })[]
}

function parse(raw: string | null | undefined): Kit {
  let v: Partial<Kit> = {}
  try {
    v = (JSON.parse(raw ?? '{}') as Partial<Kit> | null) ?? {}
  } catch {
    /* an unreadable side counts as empty */
  }
  return {
    owned: v.owned && typeof v.owned === 'object' ? v.owned : {},
    custom: (Array.isArray(v.custom) ? v.custom : []).filter((b) => !!b && typeof b.id === 'string'),
  }
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/**
 * `base` is the kit both sides last had in common (null when unknown: then nothing counts as
 * deleted). Two different bits that were given the same id both stay; the account's gets a new id.
 */
export function mergeBits(base: string | null, mine: string, theirs: string): string {
  const b = parse(base)
  const m = parse(mine)
  const t = parse(theirs)

  const baseBits = new Map(b.custom.map((x) => [x.id, x]))
  const myBits = new Map(m.custom.map((x) => [x.id, x]))
  const taken = new Set([...b.custom, ...m.custom, ...t.custom].map((x) => x.id))
  const theirOwned = { ...t.owned }

  const custom: Kit['custom'] = []
  const done = new Set<string>()
  for (const bit of t.custom) {
    const was = baseBits.get(bit.id)
    const here = myBits.get(bit.id)
    done.add(bit.id)
    if (!here) {
      // Deleted here: gone, unless the other device changed it since.
      if (!was || !same(was, bit)) custom.push(bit)
    } else if (!was && !same(here, bit)) {
      // Added on both devices under one id.
      custom.push(here)
      let n = 2
      while (taken.has(`${bit.id}-${n}`)) n++
      const id = `${bit.id}-${n}`
      taken.add(id)
      custom.push({ ...bit, id })
      if (theirOwned[bit.id]) {
        theirOwned[id] = theirOwned[bit.id]
        delete theirOwned[bit.id]
      }
    } else custom.push(was && same(was, here) ? bit : here)
  }
  for (const bit of m.custom) {
    if (done.has(bit.id)) continue
    // Not in the account: new here, or deleted there and unchanged here.
    const was = baseBits.get(bit.id)
    if (!was || !same(was, bit)) custom.push(bit)
  }

  const kept = new Set(custom.map((x) => x.id))
  const owned: Kit['owned'] = {}
  for (const id of new Set([...Object.keys(theirOwned), ...Object.keys(m.owned)])) {
    const changedHere = !same(b.owned[id], m.owned[id])
    const v = base === null ? (m.owned[id] ?? theirOwned[id]) : changedHere ? m.owned[id] : theirOwned[id]
    if (v !== undefined && (!id.startsWith('custom-') || kept.has(id))) owned[id] = v
  }
  return JSON.stringify({ owned, custom })
}
