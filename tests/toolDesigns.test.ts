// Saved designs for the Systainer Insert and Joinery tools (src/features/toolDesigns.ts).
import { beforeEach, describe, expect, it, vi } from 'vitest'

class MemStorage implements Storage {
  private m = new Map<string, string>()
  get length() {
    return this.m.size
  }
  clear() {
    this.m.clear()
  }
  getItem(k: string) {
    return this.m.has(k) ? this.m.get(k)! : null
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null
  }
  removeItem(k: string) {
    this.m.delete(k)
  }
  setItem(k: string, v: string) {
    this.m.set(k, String(v))
  }
}

type Mod = typeof import('../src/features/toolDesigns')
let td: Mod
let store: typeof import('../src/storage/designStore')
let parseDoc: typeof import('../src/io/projectFile').parseDoc

beforeEach(async () => {
  vi.resetModules()
  vi.stubGlobal('localStorage', new MemStorage())
  vi.stubGlobal('sessionStorage', new MemStorage())
  td = await import('../src/features/toolDesigns')
  store = await import('../src/storage/designStore')
  parseDoc = (await import('../src/io/projectFile')).parseDoc
})

describe('tool designs', () => {
  it('opens on a new design when there are none, and on the current one after that', () => {
    const first = td.openingToolDesign('systainer')
    expect(first.name).toBe('Systainer-1')
    expect(first.data).toBeNull()
    expect(td.listToolDesigns('systainer').map((d) => d.id)).toEqual([first.id])
    expect(td.openingToolDesign('systainer').id).toBe(first.id)
  })

  it('starts the first design from the single autosave made before designs existed', () => {
    const d = td.openingToolDesign('joinery', { legacy: () => '{"kind":"knapp"}' })
    expect(d.data).toBe('{"kind":"knapp"}')
    // Only the first: a later new design starts empty.
    expect(td.openingToolDesign('joinery', { fresh: true, legacy: () => '{"kind":"knapp"}' }).data).toBeNull()
  })

  it('keeps each tool’s designs apart, newest first, with free default names', () => {
    const a = td.newToolDesign('systainer')
    td.putToolDesign('systainer', a)
    const b = { ...td.newToolDesign('systainer'), updatedAt: new Date(Date.now() + 1000).toISOString() }
    expect(b.name).toBe('Systainer-2')
    td.putToolDesign('systainer', b)
    td.putToolDesign('joinery', td.newToolDesign('joinery'))
    expect(td.listToolDesigns('systainer').map((d) => d.id)).toEqual([b.id, a.id])
    expect(td.listToolDesigns('joinery')).toHaveLength(1)
    expect(td.nextToolDesignName('joinery')).toBe('Joint-2')
  })

  it('replaces a design saved under the same id, and removes one', () => {
    const a = td.newToolDesign('systainer', '{"size":"T1"}')
    td.putToolDesign('systainer', a)
    td.putToolDesign('systainer', { ...a, name: 'Router kit', data: '{"size":"T2"}' })
    expect(td.listToolDesigns('systainer')).toEqual([{ ...a, name: 'Router kit', data: '{"size":"T2"}' }])
    td.removeToolDesign('systainer', a.id)
    expect(td.listToolDesigns('systainer')).toEqual([])
  })

  it('drops malformed entries instead of failing', () => {
    void store.saveItem('systainer', { id: 'x', name: 'Bad', updatedAt: 'b', data: '{not json' })
    void store.saveItem('systainer', { id: 'ok', name: 'A', updatedAt: 'b', data: '{"createdAt":"a","data":null}' })
    expect(td.listToolDesigns('systainer')).toEqual([{ id: 'ok', name: 'A', createdAt: 'a', updatedAt: 'b', data: null }])
  })

  it('moves the lists earlier versions kept in localStorage, once', async () => {
    const old = { id: 'ok', name: 'A', createdAt: 'a', updatedAt: 'b', data: '{"size":"T1"}' }
    localStorage.setItem('formastudio:systainer-designs', JSON.stringify([{ id: 'x' }, 7, old]))
    localStorage.setItem('formastudio:joinery-designs', '{not json')
    const { pendingMigrations } = await import('../src/storage/migrate')
    await store.initDesignStore({ backend: store.memoryBackend(), space: 'local', migrations: pendingMigrations })
    expect(td.listToolDesigns('systainer')).toEqual([old])
    expect(td.listToolDesigns('joinery')).toEqual([])
    expect(localStorage.getItem('formastudio:systainer-designs')).toBeNull()
    expect(await pendingMigrations()).toEqual([])
  })

  it('keeps an untouched new design as a draft: here, but nothing to sync', () => {
    const d = td.openingToolDesign('carve')
    expect(d.name).toBe('Carve-1')
    expect(store.allDesignRecords().map((r) => store.isDraft(r))).toEqual([true])
    td.putToolDesign('carve', { ...d, data: '{}' })
    expect(store.allDesignRecords().map((r) => store.isDraft(r))).toEqual([false])
    // Once kept it stays kept.
    td.putToolDesign('carve', { ...d, data: '{"a":1}' }, { draft: true })
    expect(store.allDesignRecords().map((r) => store.isDraft(r))).toEqual([false])
  })

  it('takes a New request from the account home once, for its own tool only', () => {
    td.requestNewToolDesign('joinery')
    expect(td.takeNewToolDesignRequest('systainer')).toBe(false)
    td.requestNewToolDesign('joinery')
    expect(td.takeNewToolDesignRequest('joinery')).toBe(true)
    expect(td.takeNewToolDesignRequest('joinery')).toBe(false)
  })

  it('round-trips a design through its .forma file', () => {
    const d = td.newToolDesign('joinery', JSON.stringify({ kind: 'finepin', units: 'mm' }), 'Drawer')
    const text = td.serializeToolFile('joinery', d)
    expect(JSON.parse(text)).toMatchObject({ app: 'FormaStudio', tool: 'joinery', name: 'Drawer', data: { kind: 'finepin' } })
    expect(td.parseToolFile('joinery', text)).toEqual(d)
  })

  it('turns away files made for another page, saying where to open them', () => {
    const sys = td.serializeToolFile('systainer', td.newToolDesign('systainer', '{}'))
    expect(() => td.parseToolFile('joinery', sys)).toThrow('This is a Systainer Insert design. Open it from Systainer Insert.')
    expect(() => parseDoc(sys)).toThrow('Open it from Systainer Insert')
    const studio = JSON.stringify({ app: 'FormaStudio', version: 1, shapes: [] })
    expect(() => td.parseToolFile('systainer', studio)).toThrow('This is a studio design')
    expect(() => td.parseToolFile('systainer', 'nope')).toThrow('Not a Forma Studio design file')
  })

  it('starts from the one Systainer layout an earlier version synced', () => {
    localStorage.setItem('formastudio:systainer-layout', '{"size":"T3"}')
    expect(td.legacyToolState('systainer')).toBe('{"size":"T3"}')
    expect(td.legacyToolState('joinery')).toBeNull()
  })
})

describe('systainer customization in saved designs', () => {
  it('keeps the look (part and shape colours, lid art) through storage and a .forma file', async () => {
    const { cleanLook } = await import('../src/features/systainer/look')
    const look = {
      colors: { lid: '#57a639', handle: '#18171c' },
      art: {
        top: [{ id: 'a1', kind: 'svg' as const, svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="5" height="5"/></svg>', aspect: 1, name: 'logo', x: 0, y: -50, h: 20, colors: { 0: '#db011c' } }],
        front: [],
      },
    }
    const layout = JSON.stringify({ size: 105, items: [], look })
    const d = td.newToolDesign('systainer', layout, 'Kit')
    td.putToolDesign('systainer', d)
    // Browser storage.
    const stored = td.getToolDesign('systainer', d.id)!
    expect(cleanLook(JSON.parse(stored.data!).look)).toEqual(look)
    // Saved to the computer and opened again.
    const opened = td.parseToolFile('systainer', td.serializeToolFile('systainer', stored))
    expect(cleanLook(JSON.parse(opened.data!).look)).toEqual(look)
  })
})
