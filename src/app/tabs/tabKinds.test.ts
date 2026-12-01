import { describe, expect, it } from 'vitest'
import { type DraftStorage, loadSession, saveSession } from '../../core/draft'
import { createDoc } from '../../core/model'
import { createDumpDoc } from '../../vcd/dumpDoc'
import { type TabState, type TabsState, EMPTY_TABS, dirtyTabs, findByPath, isDirty, isPristine, sessionInput, tabsReducer } from './tabsState'
import { viewModeOf } from '../edit/viewMode'

function memory(): DraftStorage {
  const m = new Map<string, string>()
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) }
}

const diagram = (id: string, over: Partial<TabState> = {}): TabState => {
  const doc = createDoc()
  return { id, doc, saved: doc, past: [], future: [], file: { path: null, name: '제목 없음' }, zoom: 48, scroll: { left: 0, top: 0 }, ...over }
}

const vcd = (id: string, session: string | null = null, over: Partial<TabState> = {}): TabState => {
  const doc = createDumpDoc({ name: 'dump.vcd', start: 0, end: 100, tick: 1e-9 })
  return {
    id,
    kind: 'vcd',
    vcd: { name: 'dump.vcd', size: 1234, path: 'C:/work/dump.vcd', session },
    doc,
    saved: doc,
    past: [],
    future: [],
    file: { path: 'C:/work/dump.vcd', name: 'dump.vcd' },
    zoom: 48,
    scroll: { left: 0, top: 0 },
    ...over,
  }
}

describe('tab kinds', () => {
  it('lets a diagram tab and a VCD tab sit side by side and switch', () => {
    let s = tabsReducer(EMPTY_TABS, { type: 'open', tab: diagram('a') })
    s = tabsReducer(s, { type: 'open', tab: vcd('v') })
    s = tabsReducer(s, { type: 'open', tab: diagram('b') })
    expect(s.tabs.map((t) => t.id)).toEqual(['a', 'v', 'b'])
    s = tabsReducer(s, { type: 'focus', id: 'v' })
    expect(s.activeId).toBe('v')
    s = tabsReducer(s, { type: 'closeMany', ids: ['v'] })
    expect(s.tabs.map((t) => t.id)).toEqual(['a', 'b'])
  })

  it('never counts a VCD tab as unsaved or as a blank tab to reuse', () => {
    const v = vcd('v', null, { saved: createDoc() })
    expect(isDirty(v)).toBe(false)
    const conv = vcd('c', null, { doc: createDoc(), saved: createDoc() })
    expect(isDirty(conv)).toBe(true)
    expect(isPristine(vcd('v', null, { file: { path: null, name: '제목 없음' } }))).toBe(false)
    expect(dirtyTabs({ tabs: [v, diagram('a')], activeId: 'v' })).toEqual([])
  })

  it('finds a VCD tab by its path, so opening the same file twice goes to the same tab', () => {
    const tabs = [diagram('a'), vcd('v')]
    expect(findByPath(tabs, 'c:\\work\\DUMP.vcd')?.id).toBe('v')
  })

  it('keeps a VCD tab, its view session and view mode through the saved session', () => {
    const store = memory()
    const sessionText = JSON.stringify({ version: 1, rows: [{ path: 'top.clk' }], radix: 'bin' })
    const locked = diagram('d', { viewMode: true })
    const state: TabsState = { tabs: [diagram('a'), vcd('v', sessionText), locked], activeId: 'v' }
    saveSession(sessionInput(state), store)
    const back = loadSession(store)!
    expect(back.tabs.map((t) => [t.id, t.kind ?? 'diagram'])).toEqual([
      ['a', 'diagram'],
      ['v', 'vcd'],
      ['d', 'diagram'],
    ])
    expect(back.tabs[1]).toMatchObject({ dirty: false, doc: { dump: { name: 'dump.vcd' } }, vcd: { name: 'dump.vcd', size: 1234, path: 'C:/work/dump.vcd', session: sessionText } })
    expect(back.tabs[2]!.viewMode).toBe(true)
    expect(back.tabs[0]!.viewMode).toBeUndefined()
    expect(back.activeId).toBe('v')
  })

  it('drops a VCD tab that lost its file info and keeps the rest', () => {
    const store = memory()
    store.setItem('waveformer.session.v1', JSON.stringify({ tabs: [{ id: 'bad', kind: 'vcd' }, { id: 'x', kind: 'vcd', vcd: { name: 'a.vcd' } }], activeId: 'x' }))
    const back = loadSession(store)!
    expect(back.tabs.map((t) => t.id)).toEqual(['x'])
    expect(back.tabs[0]!.vcd).toEqual({ name: 'a.vcd', size: 0, path: null, session: null })
  })

  it('treats a VCD tab as view mode always and a diagram tab by its switch', () => {
    const v = vcd('v')
    expect(viewModeOf(v, v.doc)).toBe(true)
    expect(viewModeOf(diagram('a'), createDoc())).toBe(false)
    expect(viewModeOf(diagram('a', { viewMode: true }), createDoc())).toBe(true)
  })

  it('the view-mode flag survives an update patch of the active tab', () => {
    let s = tabsReducer(EMPTY_TABS, { type: 'open', tab: diagram('a', { viewMode: true }) })
    s = tabsReducer(s, { type: 'update', id: 'a', patch: { zoom: 60 } })
    expect(s.tabs[0]!.viewMode).toBe(true)
    s = tabsReducer(s, { type: 'update', id: 'a', patch: { viewMode: false } })
    expect(viewModeOf(s.tabs[0])).toBe(false)
  })
})
