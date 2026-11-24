import { describe, expect, it } from 'vitest'
import { type DraftStorage, loadSession, saveSession } from '../../core/draft'
import { createDoc, rowValues, setRange } from '../../core/model'
import {
  EMPTY_TABS,
  type TabState,
  type TabsState,
  cycleTabId,
  dirtyTabs,
  dropIndex,
  findByPath,
  isDirty,
  isPristine,
  sessionInput,
  withoutTabs,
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

function memory(): DraftStorage {
  const data = new Map<string, string>()
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) }
}

/** 고친 탭: doc 가 saved 와 다른 객체 */
function dirtyTab(id: string, over: Partial<TabState> = {}): TabState {
  const saved = createDoc()
  const doc = setRange(saved, saved.domains[0]!.rows[0]!.id, 1, 3, '1')
  return tab(id, { doc, saved, ...over })
}

describe('closing several tabs', () => {
  it('drops the given tabs and hands focus to the right neighbour, then the left', () => {
    const s: TabsState = { tabs: [tab('a'), tab('b'), tab('c'), tab('d')], activeId: 'b' }
    expect(withoutTabs(s, ['b', 'c'])).toMatchObject({ activeId: 'd' })
    expect(ids(withoutTabs(s, ['b', 'c']))).toEqual(['a', 'd'])
    expect(withoutTabs({ ...s, activeId: 'd' }, ['c', 'd']).activeId).toBe('b')
    expect(withoutTabs(s, ['a', 'b', 'c', 'd'])).toEqual(EMPTY_TABS)
    expect(withoutTabs(s, ['x'])).toBe(s)
    expect(tabsReducer(s, { type: 'closeMany', ids: ['a', 'c', 'd'] })).toEqual({ tabs: [s.tabs[1]], activeId: 'b' })
  })

  it('lists only the dirty tabs among the ones being closed', () => {
    const s: TabsState = { tabs: [tab('a'), dirtyTab('b'), dirtyTab('c')], activeId: 'a' }
    expect(dirtyTabs(s).map((t) => t.id)).toEqual(['b', 'c'])
    expect(dirtyTabs(s, ['a', 'c']).map((t) => t.id)).toEqual(['c'])
  })
})

describe('session after closing', () => {
  const file = { path: 'C:\w\a.wavejson', name: 'a.wavejson' }

  it('a tab closed with "Don\'t save" is gone on the next launch, discarded edits included', () => {
    const store = memory()
    // 고치는 동안 적힌 세션: 고친 탭이 들어 있다
    const open: TabsState = { tabs: [dirtyTab('a', { file }), tab('b')], activeId: 'a' }
    saveSession(sessionInput(open), store)
    expect(loadSession(store)!.tabs.map((t) => t.id)).toEqual(['a', 'b'])
    // 저장 안 함으로 닫고 바로 세션을 다시 쓴다
    const after = tabsReducer(open, { type: 'close', id: 'a' })
    saveSession(sessionInput(after), store)
    const back = loadSession(store)!
    expect(back.tabs.map((t) => t.id)).toEqual(['b'])
    expect(back.activeId).toBe('b')
  })

  it('window close: discarded tabs leave the session, saved and clean tabs stay', () => {
    const store = memory()
    const saved = createDoc()
    const open: TabsState = {
      tabs: [dirtyTab('discard', { file }), tab('clean'), { ...tab('saved', { file: { path: 'C:\w\s.wavejson', name: 's.wavejson' } }), doc: saved, saved }],
      activeId: 'discard',
    }
    // 저장 안 함을 고른 탭만 아직 dirty 로 남는다
    const discarded = dirtyTabs(open).map((t) => t.id)
    expect(discarded).toEqual(['discard'])
    saveSession(sessionInput(open, discarded), store)
    const back = loadSession(store)!
    expect(back.tabs.map((t) => t.id)).toEqual(['clean', 'saved'])
    expect(back.tabs.every((t) => !t.dirty)).toBe(true)
    expect(back.activeId).toBe('clean')
  })

  it('a saved tab restores clean with the saved content', () => {
    const store = memory()
    const edited = dirtyTab('a', { file })
    // 저장하면 saved 가 doc 를 따라간다
    const afterSave: TabsState = { tabs: [{ ...edited, saved: edited.doc }], activeId: 'a' }
    saveSession(sessionInput(afterSave, dirtyTabs(afterSave).map((t) => t.id)), store)
    const back = loadSession(store)!
    expect(back.tabs[0]).toMatchObject({ id: 'a', dirty: false, file })
    expect(rowValues(back.tabs[0]!.doc.domains[0]!.rows[0]!, 4)).toEqual(['0', '1', '1', '0'])
  })

  it('cancel changes nothing, and closing everything leaves an empty session', () => {
    const store = memory()
    const open: TabsState = { tabs: [dirtyTab('a'), dirtyTab('b')], activeId: 'a' }
    expect(sessionInput(open).tabs.map((t) => [t.id, t.dirty])).toEqual([['a', true], ['b', true]])
    saveSession(sessionInput(withoutTabs(open, ['a', 'b'])), store)
    expect(loadSession(store)).toMatchObject({ tabs: [], activeId: null })
  })
})
