import { describe, expect, it } from 'vitest'
import { type DraftStorage, loadSession, parseSession, saveDraft, saveSession, serializeSession } from './draft'
import { createDoc, rowValues, setRange } from './model'

function memory(): DraftStorage & { data: Map<string, string> } {
  const data = new Map<string, string>()
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) }
}

describe('session', () => {
  it('round-trips tabs, the active tab, dirty flags and zoom', () => {
    const store = memory()
    const docA = createDoc()
    const edited = setRange(docA, docA.domains[0]!.rows[0]!.id, 2, 4, '1')
    const at = saveSession(
      {
        tabs: [
          { id: 't1', doc: edited, file: { path: 'C:\\a.wavejson', name: 'a.wavejson' }, dirty: true, zoom: 60 },
          { id: 't2', doc: createDoc(), file: { path: null, name: '제목 없음' }, dirty: false, zoom: null },
        ],
        activeId: 't2',
      },
      store,
    )
    expect(at).not.toBeNull()
    const back = loadSession(store)!
    expect(back.activeId).toBe('t2')
    expect(back.tabs.map((t) => t.id)).toEqual(['t1', 't2'])
    expect(back.tabs[0]).toMatchObject({ dirty: true, zoom: 60, file: { path: 'C:\\a.wavejson', name: 'a.wavejson' } })
    expect(rowValues(back.tabs[0]!.doc.domains[0]!.rows[0]!, 4)).toEqual(['0', '0', '1', '1'])
    expect(back.tabs[1]!.zoom).toBeNull()
  })

  it('an empty session stays empty and does not fall back to the old draft', () => {
    const store = memory()
    saveDraft({ doc: createDoc(), file: { path: null, name: 'old' }, dirty: true }, store)
    saveSession({ tabs: [], activeId: null }, store)
    const back = loadSession(store)!
    expect(back.tabs).toEqual([])
    expect(back.activeId).toBeNull()
  })

  it('upgrades a single old draft to one tab', () => {
    const store = memory()
    saveDraft({ doc: createDoc(), file: { path: null, name: 'old' }, dirty: true }, store)
    const back = loadSession(store)!
    expect(back.tabs).toHaveLength(1)
    expect(back.tabs[0]).toMatchObject({ dirty: true, file: { name: 'old' } })
    expect(back.activeId).toBe(back.tabs[0]!.id)
  })

  it('skips broken and duplicate tabs and repairs the active id', () => {
    const good = createDoc()
    const raw = serializeSession(
      {
        tabs: [
          { id: 'a', doc: good, file: { path: null, name: 'a' }, dirty: false, zoom: null },
          { id: 'a', doc: good, file: { path: null, name: 'dup' }, dirty: false, zoom: null },
          { id: 'c', doc: good, file: { path: null, name: 'c' }, dirty: false, zoom: null },
        ],
        activeId: 'gone',
      },
      1,
    )
    const broken = JSON.parse(raw) as { tabs: unknown[] }
    broken.tabs.splice(1, 0, { id: 'bad', doc: { nope: true } }, 42)
    const s = parseSession(JSON.stringify(broken))!
    expect(s.tabs.map((t) => t.id)).toEqual(['a', 'c'])
    expect(s.tabs[0]!.file.name).toBe('a')
    expect(s.activeId).toBe('a')
  })

  it('ignores garbage and tolerates a failing storage', () => {
    expect(parseSession('{not json')).toBeNull()
    expect(parseSession(null)).toBeNull()
    expect(parseSession('{"tabs": 3}')).toBeNull()
    const broken: DraftStorage = {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota')
      },
    }
    expect(saveSession({ tabs: [], activeId: null }, broken)).toBeNull()
  })
})
