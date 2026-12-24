// Saved wood presets changed here and on another device: keep both devices' work, preset by
// preset. Whatever changed here stays as it is here, everything else follows the account.
type Wood = { species: string }

function parse(raw: string | null): Map<string, Wood> {
  try {
    const list: unknown = JSON.parse(raw ?? '[]')
    return new Map((Array.isArray(list) ? list : []).filter((w) => typeof w?.species === 'string').map((w: Wood) => [w.species, w]))
  } catch {
    return new Map()
  }
}

/** `base` is the list both sides last had in common (null when unknown: then nothing counts as deleted). */
export function mergeWoods(base: string | null, mine: string, theirs: string): string {
  const [was, here, there] = [parse(base), parse(mine), parse(theirs)]
  const same = (a?: Wood, b?: Wood) => JSON.stringify(a) === JSON.stringify(b)
  const out: Wood[] = []
  for (const name of new Set([...here.keys(), ...there.keys()])) {
    const old = was.get(name)
    const [m, t] = [here.get(name), there.get(name)]
    // An edit on either side outlives a delete on the other.
    const pick = same(m, old) ? t : (m ?? (same(t, old) ? undefined : t))
    if (pick) out.push(pick)
  }
  return JSON.stringify(out)
}
