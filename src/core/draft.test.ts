import { describe, expect, it } from 'vitest'
import { type DraftStorage, loadDraft, saveDraft } from './draft'
import { createDoc, insertRow, rowValues, setRange } from './model'

function memory(): DraftStorage & { data: Map<string, string> } {
  const data = new Map<string, string>()
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) }
}

describe('draft', () => {
  it('round-trips the doc, file and dirty flag', () => {
    const store = memory()
    let doc = createDoc()
    doc = setRange(doc, doc.domains[0]!.rows[0]!.id, 2, 4, '1')
    expect(saveDraft({ doc, file: { path: 'C:\\a.json', name: 'a.json' }, dirty: true }, store)).not.toBeNull()
    const back = loadDraft(store)!
    expect(back.dirty).toBe(true)
    expect(back.file).toEqual({ path: 'C:\\a.json', name: 'a.json' })
    expect(rowValues(back.doc.domains[0]!.rows[0]!, 4)).toEqual(['0', '0', '1', '1'])
  })

  it('ignores missing or broken drafts', () => {
    const store = memory()
    expect(loadDraft(store)).toBeNull()
    store.data.set('waveformer.draft.v1', '{not json')
    expect(loadDraft(store)).toBeNull()
  })

  it('a failing storage does not throw', () => {
    const broken: DraftStorage = { getItem: () => null, setItem: () => { throw new Error('quota') } }
    expect(saveDraft({ doc: createDoc(), file: { path: null, name: 'x' }, dirty: false }, broken)).toBeNull()
  })
})

describe('insert presets', () => {
  it('clock preset toggles every half cycle; bus preset starts empty', () => {
    let doc = createDoc()
    const d = doc.domains[0]!
    doc = insertRow(doc, d.id, 0, 'clock', 'rc').doc
    doc = insertRow(doc, d.id, 0, 'bus', 'rb').doc
    const [bus, clk] = doc.domains[0]!.rows
    expect(clk!.name).toBe('clk0')
    expect(rowValues(clk!, 4)).toEqual(['1', '0', '1', '0'])
    expect(bus!.kind).toBe('bus')
    expect(bus!.name).toBe('data0')
    expect(rowValues(bus!, 2)).toEqual(['x', 'x'])
  })
})

describe('serializeSession', () => {
  it('writes what the plain stringify of the packed tabs writes, also on a second call with the same document', async () => {
    const { serializeSession } = await import('./draft')
    const { packDoc } = await import('./model')
    const doc = createDoc()
    const input = { tabs: [{ id: 'a', doc, file: { path: null, name: 'x' }, dirty: true, zoom: 40 }, { id: 'b', doc, file: { path: 'p', name: 'y' }, dirty: false, zoom: null, viewMode: true }], activeId: 'b' }
    const want = JSON.parse(JSON.stringify({ tabs: input.tabs.map((t) => ({ ...t, doc: packDoc(t.doc) })), activeId: 'b', at: 5 }))
    expect(JSON.parse(serializeSession(input, 5))).toEqual(want)
    expect(JSON.parse(serializeSession({ ...input, tabs: [{ ...input.tabs[0]!, zoom: 80 }] }, 6))).toEqual({ ...want, tabs: [{ ...want.tabs[0], zoom: 80 }], activeId: 'b', at: 6 })
  })
})
