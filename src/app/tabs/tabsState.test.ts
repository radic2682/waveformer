import { describe, expect, it } from 'vitest'
import { createDoc } from '../../core/model'
import {
  EMPTY_TABS,
  type TabState,
  type TabsState,
  cycleTabId,
  dropIndex,
  findByPath,
  isDirty,
  isPristine,
  tabsReducer,
} from './tabsState'

function tab(id: string, over: Partial<TabState> = {}): TabState {
  const doc = createDoc()
  return { id, doc, saved: doc, past: [], future: [], file: { path: null, name: '제목 없음' }, zoom: 48, scroll: { left: 0, top: 0 }, ...over }
}
const ids = (s: TabsState) => s.tabs.map((t) => t.id)

describe('tabs reducer', () => {
  it('opens a tab next to the active one and focuses it', () => {
    let s = tabsReducer(EMPTY_TABS, { type: 'open', tab: tab('a') })
    s = tabsReducer(s, { type: 'open', tab: tab('b') })
    s = tabsReducer(s, { type: 'focus', id: 'a' })
    s = tabsReducer(s, { type: 'open', tab: tab('c') })
    expect(ids(s)).toEqual(['a', 'c', 'b'])
    expect(s.activeId).toBe('c')
  })

  it('replaces a tab in place', () => {
    let s = tabsReducer(EMPTY_TABS, { type: 'open', tab: tab('a') })
    s = tabsReducer(s, { type: 'open', tab: tab('b') })
    s = tabsReducer(s, { type: 'open', tab: tab('x'), replaceId: 'b' })
    expect(ids(s)).toEqual(['a', 'x'])
    expect(s.activeId).toBe('x')
  })

  it('closing the active tab moves to the right neighbour, then the left, then nothing', () => {
    let s: TabsState = { tabs: [tab('a'), tab('b'), tab('c')], activeId: 'b' }
    s = tabsReducer(s, { type: 'close', id: 'b' })
    expect(s.activeId).toBe('c')
    s = tabsReducer(s, { type: 'close', id: 'c' })
    expect(s.activeId).toBe('a')
    s = tabsReducer(s, { type: 'close', id: 'a' })
    expect(s).toEqual(EMPTY_TABS)
  })

  it('closing another tab keeps the active one', () => {
    const s = tabsReducer({ tabs: [tab('a'), tab('b'), tab('c')], activeId: 'c' }, { type: 'close', id: 'a' })
    expect(ids(s)).toEqual(['b', 'c'])
    expect(s.activeId).toBe('c')
  })

  it('focus ignores unknown ids', () => {
    const s: TabsState = { tabs: [tab('a')], activeId: 'a' }
    expect(tabsReducer(s, { type: 'focus', id: 'zz' })).toBe(s)
  })

  it('reorders and ignores no-ops', () => {
    const s: TabsState = { tabs: [tab('a'), tab('b'), tab('c')], activeId: 'a' }
    expect(ids(tabsReducer(s, { type: 'reorder', from: 0, to: 2 }))).toEqual(['b', 'c', 'a'])
    expect(ids(tabsReducer(s, { type: 'reorder', from: 2, to: 0 }))).toEqual(['c', 'a', 'b'])
    expect(tabsReducer(s, { type: 'reorder', from: 1, to: 1 })).toBe(s)
    expect(tabsReducer(s, { type: 'reorder', from: 1, to: 9 })).toBe(s)
    expect(tabsReducer(s, { type: 'reorder', from: 0, to: 2 }).activeId).toBe('a')
  })

  it('tracks dirty by document identity', () => {
    const t = tab('a')
    expect(isDirty(t)).toBe(false)
    const edited = { ...t, doc: { ...t.doc, cycles: t.doc.cycles + 1 } }
    expect(isDirty(edited)).toBe(true)
    const s = tabsReducer({ tabs: [t], activeId: 'a' }, { type: 'update', id: 'a', patch: { doc: edited.doc } })
    expect(isDirty(s.tabs[0]!)).toBe(true)
    expect(tabsReducer(s, { type: 'update', id: 'nope', patch: { zoom: 10 } })).toBe(s)
  })

  it('knows a pristine tab', () => {
    expect(isPristine(tab('a'))).toBe(true)
    expect(isPristine(tab('a', { file: { path: null, name: 'SPI 전송' } }))).toBe(false)
    expect(isPristine(tab('a', { past: [createDoc()] }))).toBe(false)
  })

  it('finds an open file by path, ignoring case and slashes on Windows paths', () => {
    const tabs = [tab('a', { file: { path: 'C:\\Work\\Fig.wavejson', name: 'Fig.wavejson' } }), tab('b')]
    expect(findByPath(tabs, 'c:/work/fig.wavejson')?.id).toBe('a')
    expect(findByPath(tabs, 'C:\\Work\\Other.wavejson')).toBeUndefined()
    const posix = [tab('p', { file: { path: '/home/x/A.json', name: 'A.json' } })]
    expect(findByPath(posix, '/home/x/a.json')).toBeUndefined()
  })

  it('cycles with wrap-around', () => {
    const s: TabsState = { tabs: [tab('a'), tab('b'), tab('c')], activeId: 'c' }
    expect(cycleTabId(s, 1)).toBe('a')
    expect(cycleTabId({ ...s, activeId: 'a' }, -1)).toBe('c')
    expect(cycleTabId(EMPTY_TABS, 1)).toBeNull()
  })

  it("works out where a dragged tab lands", () => {
    const rects = [0, 100, 200].map((left) => ({ left, width: 96 }))
    expect(dropIndex(rects, 0, 10)).toBe(0)
    expect(dropIndex(rects, 0, 110)).toBe(1)
    expect(dropIndex(rects, 0, 400)).toBe(2)
    expect(dropIndex(rects, 2, -250)).toBe(0)
    expect(dropIndex(rects, 1, 0)).toBe(1)
  })
})
