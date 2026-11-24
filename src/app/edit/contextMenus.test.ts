import { describe, expect, it, vi } from 'vitest'
import { type MenuEntry, type MenuItem, isChoiceRow, isItem, isNote, isSeparator } from '../menu/model'
import {
  arrowMenuItems,
  canvasMenuItems,
  cellMenuItems,
  clockRowMenuItems,
  dimMenuItems,
  domainMenuItems,
  groupMenuItems,
  recentMenuItems,
  rulerMenuItems,
  tabMenuItems,
} from './contextMenus'
import { rowMenuItems } from './RowTools'
import { markerItemMenuItems, plotMenuItems, regionItemMenuItems, scopeMenuItems, varMenuItems, viewerRowMenuItems } from '../../vcd/menus'
import { setLangSetting } from '../../i18n'

setLangSetting('ko')

const noop = () => undefined
const items = (l: MenuEntry[]) => l.filter(isItem)
const choices = (l: MenuEntry[]) => l.flatMap((e) => (isChoiceRow(e) ? e.options : []))
const find = (l: MenuEntry[], label: string): MenuItem | undefined => items(l).find((x) => x.label === label)
const choice = (l: MenuEntry[], label: string) => choices(l).find((x) => x.label === label)
const labels = (l: MenuEntry[]) => items(l).map((x) => x.label)
/** 구분선 기준으로 나눈 묶음 */
const groups = (l: MenuEntry[]): MenuEntry[][] => {
  const out: MenuEntry[][] = [[]]
  for (const e of l) {
    if (isSeparator(e)) out.push([])
    else out[out.length - 1]!.push(e)
  }
  return out
}

/** 모든 메뉴가 지켜야 할 규칙: 아이콘, 고유한 key, 구분선 정리, 위험 항목은 마지막 묶음 */
function expectStyle(name: string, l: MenuEntry[]) {
  expect(l.length, name).toBeGreaterThan(0)
  expect(isSeparator(l[0]!), `${name} starts with a separator`).toBe(false)
  expect(isSeparator(l[l.length - 1]!), `${name} ends with a separator`).toBe(false)
  for (let i = 1; i < l.length; i++) expect(isSeparator(l[i]!) && isSeparator(l[i - 1]!), `${name} doubled separator`).toBe(false)
  const keys = [...items(l).map((x) => x.key), ...l.filter(isChoiceRow).map((x) => x.key)]
  expect(new Set(keys).size, `${name} keys unique`).toBe(keys.length)
  for (const it of items(l)) expect(it.icon, `${name}/${it.key} icon`).toBeTruthy()
  for (const e of l.filter(isChoiceRow)) expect(e.icon, `${name}/${e.key} icon`).toBeTruthy()
  const gs = groups(l)
  // 위험 항목은 마지막 묶음에서만 나온다
  gs.slice(0, -1).forEach((g, i) => expect(items(g).some((x) => x.danger), `${name} group ${i} has danger before the last group`).toBe(false))
  // 이름 뒤 "…" 는 있어도 두 번 쓰지 않는다
  for (const it of items(l)) expect(it.label.match(/…/g)?.length ?? 0, `${name}/${it.key}`).toBeLessThanOrEqual(1)
}

const cycles = { cycles: 4, onInsert: noop, onDelete: noop }
const cellAct = {
  set: noop, enterValue: noop, copy: noop, cut: noop, paste: noop, clear: noop, fill: noop, invert: noop,
  increment: noop, pattern: noop, group: noop, selectRow: noop, selectCycle: noop, addMarker: noop, deleteRow: noop,
}
const cell = (o: Partial<Parameters<typeof cellMenuItems>[0]> = {}) =>
  cellMenuItems({ kind: 'bit', onSelection: false, canPaste: false, hasBus: false, canAddMarker: true, cycles, act: cellAct, ...o })

describe('cellMenuItems', () => {
  it('offers the four values as one labelled row on a bit cell and the value box on a bus cell', () => {
    const bit = cell()
    expect(choices(bit).map((x) => x.label)).toEqual(['High', 'Low', 'X', 'Z'])
    expect(find(bit, 'High')).toBeUndefined()
    const bus = cell({ kind: 'bus' })
    expect(find(bus, '값 입력…')).toBeTruthy()
    expect(choices(bus).map((x) => x.label)).toEqual(['X', 'Z'])
  })
  it('disables paste without a clipboard and enables it with one', () => {
    expect(find(cell(), '붙여넣기')?.disabled).toBe(true)
    expect(find(cell({ canPaste: true }), '붙여넣기')?.disabled).toBe(false)
  })
  it('shows range edits only for a selection', () => {
    expect(find(cell(), '반전')).toBeUndefined()
    const sel = cell({ onSelection: true })
    expect(find(sel, '반전')).toBeTruthy()
    expect(find(sel, '복사')).toBeTruthy()
    expect(find(sel, '그룹으로 묶기')).toBeTruthy()
    expect(find(sel, '값 자동 증가')).toBeUndefined()
    expect(find(cell({ onSelection: true, hasBus: true }), '값 자동 증가')).toBeTruthy()
  })
  it('hides cycle and marker items for a range and keeps them for one cell', () => {
    expect(find(cell({ onSelection: true }), '사이클 삽입')).toBeUndefined()
    expect(find(cell(), '사이클 삽입')).toBeTruthy()
  })
  it('disables delete cycle on the last cycle and marker add at the limit', () => {
    expect(find(cell({ cycles: { ...cycles, cycles: 1 } }), '사이클 지우기')?.disabled).toBe(true)
    expect(find(cell(), '사이클 지우기')?.disabled).toBe(false)
    expect(find(cell({ canAddMarker: false }), '표지 추가')?.disabled).toBe(true)
  })
  it('keeps extra items before the destructive group', () => {
    const extra: MenuItem = { key: 'extra', icon: items(cell())[0]!.icon, label: 'extra', onSelect: noop }
    const l = items(cell({ extra: [extra] }))
    expect(l.indexOf(extra)).toBeGreaterThan(-1)
    expect(l[l.length - 1]!.label).toBe('행 지우기')
    expect(l.indexOf(extra)).toBeLessThan(l.findIndex((x) => x.danger))
  })
  it('runs the matching action', () => {
    const set = vi.fn()
    choice(cell({ act: { ...cellAct, set } }), 'Low')!.onSelect()
    expect(set).toHaveBeenCalledWith('0')
    const fill = vi.fn()
    choice(cell({ onSelection: true, act: { ...cellAct, fill } }), 'Z')!.onSelect()
    expect(fill).toHaveBeenCalledWith('z')
  })
  it('stays within a readable size', () => {
    const rows = (l: MenuEntry[]) => l.filter((e) => !isSeparator(e)).length
    expect(rows(cell())).toBeLessThanOrEqual(10)
    expect(rows(cell({ onSelection: true }))).toBeLessThanOrEqual(11)
    expect(rows(cell({ onSelection: true, hasBus: true }))).toBeLessThanOrEqual(12)
  })
  it('follows the style rules for every cell kind', () => {
    for (const kind of ['bit', 'bus', 'text'] as const) {
      expectStyle(`cell ${kind}`, cell({ kind }))
      expectStyle(`cell ${kind} selection`, cell({ kind, onSelection: true, hasBus: true }))
    }
  })
})

const ruler = (o: Partial<Parameters<typeof rulerMenuItems>[0]> = {}) =>
  rulerMenuItems({
    onMarker: false, markerCount: 0, canAddMarker: true, cycles, zoom: { onFit: noop },
    act: { addMarker: noop, deleteMarker: noop, clearMarkers: noop }, ...o,
  })

describe('rulerMenuItems', () => {
  it('adds a marker on empty ruler and deletes on an existing one', () => {
    expect(find(ruler(), '표지 추가')).toBeTruthy()
    expect(find(ruler({ onMarker: true, markerCount: 2 }), '표지 지우기')).toBeTruthy()
    expect(find(ruler({ onMarker: true, markerCount: 2 }), '표지 추가')).toBeUndefined()
  })
  it('shows delete-all only when there is something besides the one under the pointer', () => {
    expect(find(ruler(), '표지 모두 지우기')).toBeUndefined()
    expect(find(ruler({ markerCount: 3 }), '표지 모두 지우기')).toBeTruthy()
    expect(find(ruler({ onMarker: true, markerCount: 1 }), '표지 모두 지우기')).toBeUndefined()
  })
  it('hides zoom items that have no handler and flips the overview label', () => {
    expect(find(ruler(), '화면에 맞추기')).toBeTruthy()
    expect(find(ruler(), '원래 크기')).toBeUndefined()
    expect(find(ruler({ zoom: { onOverview: noop, overviewShown: false } }), '개요 보이기')).toBeTruthy()
    expect(find(ruler({ zoom: { onOverview: noop, overviewShown: true } }), '개요 숨기기')).toBeTruthy()
  })
  it('follows the style rules', () => {
    expectStyle('ruler', ruler({ markerCount: 2, onMarker: true, zoom: { onFit: noop, onActual: noop, onOverview: noop } }))
  })
})

describe('domain, clock, annotation, group menus', () => {
  const dact = { rename: noop, editPeriod: noop, toggleClock: noop, addRow: noop, delete: noop }
  it('cannot delete the only domain', () => {
    expect(find(domainMenuItems({ domainCount: 1, hasClock: true, act: dact }), '도메인 지우기')?.disabled).toBe(true)
    expect(find(domainMenuItems({ domainCount: 2, hasClock: true, act: dact }), '도메인 지우기')?.disabled).toBe(false)
  })
  it('flips the clock label by state', () => {
    expect(find(domainMenuItems({ domainCount: 2, hasClock: true, act: dact }), 'async 도메인으로 바꾸기')).toBeTruthy()
    expect(find(domainMenuItems({ domainCount: 2, hasClock: false, act: dact }), '클럭 도메인으로 바꾸기')).toBeTruthy()
  })
  it('adds rows with the right preset', () => {
    const addRow = vi.fn()
    const l = domainMenuItems({ domainCount: 2, hasClock: true, act: { ...dact, addRow } })
    find(l, '버스 추가')!.onSelect()
    find(l, '클럭 추가')!.onSelect()
    expect(addRow.mock.calls).toEqual([['bus'], ['clock']])
  })
  it('clock row menu has rename, period and make-async, with room for an extra group', () => {
    const act = { editPeriod: noop, rename: noop, makeAsync: noop }
    expect(labels(clockRowMenuItems({ act }))).toEqual(['이름 바꾸기', '주기 바꾸기', 'async 도메인으로 바꾸기'])
    const extra: MenuItem = { key: 'x', icon: items(clockRowMenuItems({ act }))[0]!.icon, label: '여분', onSelect: noop }
    expect(labels(clockRowMenuItems({ act, extra: [extra] }))).toEqual(['이름 바꾸기', '주기 바꾸기', '여분', 'async 도메인으로 바꾸기'])
  })
  it('arrow menu flips the shape label; dimension reset only shows with custom text', () => {
    const act = { editLabel: noop, toggleShape: noop, delete: noop }
    expect(find(arrowMenuItems({ curved: true, act }), '직선으로 바꾸기')).toBeTruthy()
    expect(find(arrowMenuItems({ curved: false, act }), '곡선으로 바꾸기')).toBeTruthy()
    expect(find(arrowMenuItems({ curved: false, act }), '화살표 지우기')?.danger).toBe(true)
    const d = { edit: noop, reset: noop, flip: noop, delete: noop }
    expect(find(dimMenuItems({ hasCustomText: false, above: true, act: d }), '측정값으로 되돌리기')).toBeUndefined()
    expect(find(dimMenuItems({ hasCustomText: true, above: true, act: d }), '측정값으로 되돌리기')).toBeTruthy()
    expect(find(dimMenuItems({ hasCustomText: true, above: true, act: d }), '아래에 놓기')).toBeTruthy()
    expect(find(dimMenuItems({ hasCustomText: true, above: false, act: d }), '위에 놓기')).toBeTruthy()
  })
  it('group menu flips expand and collapse', () => {
    const act = { toggle: noop, rename: noop, selectRows: noop, ungroup: noop }
    expect(find(groupMenuItems({ collapsed: true, act }), '펼치기')).toBeTruthy()
    expect(find(groupMenuItems({ collapsed: false, act }), '접기')).toBeTruthy()
  })
  it('follow the style rules', () => {
    expectStyle('domain', domainMenuItems({ domainCount: 2, hasClock: true, act: dact }))
    expectStyle('clock', clockRowMenuItems({ act: { editPeriod: noop, rename: noop, makeAsync: noop } }))
    expectStyle('arrow', arrowMenuItems({ curved: true, act: { editLabel: noop, toggleShape: noop, delete: noop } }))
    expectStyle('dim', dimMenuItems({ hasCustomText: true, above: true, act: { edit: noop, reset: noop, flip: noop, delete: noop } }))
    expectStyle('group', groupMenuItems({ collapsed: false, act: { toggle: noop, rename: noop, selectRows: noop, ungroup: noop } }))
  })
})

describe('row menu', () => {
  const actions = { onColor: noop, onKind: noop, onMove: noop, onDuplicate: noop, onDelete: noop }
  const row = (o: Partial<Parameters<typeof rowMenuItems>[0]> = {}) => rowMenuItems({ count: 1, canUp: true, canDown: true, actions, onColor: noop, onGroup: noop, ...o })
  it('names the count for several rows and puts delete last', () => {
    expect(find(row({ count: 3 }), '행 3개 복제')).toBeTruthy()
    const l = items(row({ count: 3 }))
    expect(l[l.length - 1]!.label).toBe('행 3개 지우기')
    expect(find(row(), '행 지우기')?.danger).toBe(true)
  })
  it('disables moves that cannot happen', () => {
    expect(find(row({ canUp: false }), '위로 옮기기')?.disabled).toBe(true)
    expect(find(row(), '아래로 옮기기')?.disabled).toBe(false)
  })
  it('follows the style rules', () => {
    expectStyle('row', row())
  })
})

describe('canvas, tab and recent menus', () => {
  const act = { paste: noop, addRow: noop, addDomain: noop }
  it('canvas menu disables paste, hides row adds when impossible and ends with a hint', () => {
    const l = canvasMenuItems({ canPaste: false, canAddRow: false, zoom: { onFit: noop }, act })
    expect(find(l, '붙여넣기')?.disabled).toBe(true)
    expect(find(l, '신호 추가')).toBeUndefined()
    expect(find(l, '도메인 추가')).toBeTruthy()
    expect(isNote(l[l.length - 1]!)).toBe(true)
    expectStyle('canvas', canvasMenuItems({ canPaste: true, canAddRow: true, zoom: { onFit: noop, onActual: noop, onOverview: noop }, act }))
  })
  it('tab menu hides what does not apply', () => {
    const tact = { close: noop, closeOthers: noop, closeRight: noop, closeAll: noop, copyPath: noop }
    const one = tabMenuItems({ index: 0, count: 1, hasPath: false, act: tact })
    expect(labels(one)).toEqual(['탭 닫기'])
    const mid = tabMenuItems({ index: 0, count: 3, hasPath: true, act: tact })
    expect(labels(mid)).toEqual(['탭 닫기', '다른 탭 닫기', '오른쪽 탭 닫기', '모든 탭 닫기', '경로 복사'])
    const last = tabMenuItems({ index: 2, count: 3, hasPath: true, act: tact })
    expect(find(last, '오른쪽 탭 닫기')).toBeUndefined()
    expectStyle('tab', mid)
  })
  it('recent menu hides copy path for browser entries', () => {
    const ract = { open: noop, remove: noop, copyPath: noop }
    expect(find(recentMenuItems({ hasPath: false, act: ract }), '경로 복사')).toBeUndefined()
    expect(find(recentMenuItems({ hasPath: true, act: ract }), '목록에서 빼기')).toBeTruthy()
    expectStyle('recent', recentMenuItems({ hasPath: true, act: ract }))
  })
})

describe('vcd menus', () => {
  it('signal tree: shown signals get no add item, several picked add together', () => {
    const act = { add: noop, addPicked: noop, copyPath: noop }
    expect(find(varMenuItems({ shown: true, pickedCount: 1, act }), '신호 추가')).toBeUndefined()
    expect(find(varMenuItems({ shown: false, pickedCount: 1, act }), '신호 추가')).toBeTruthy()
    expect(find(varMenuItems({ shown: false, pickedCount: 3, act }), '신호 3개 추가')).toBeTruthy()
    expect(find(scopeMenuItems({ open: true, act: { toggle: noop, addAll: noop } }), '접기')).toBeTruthy()
    expectStyle('var', varMenuItems({ shown: false, pickedCount: 1, act }))
    expectStyle('scope', scopeMenuItems({ open: false, act: { toggle: noop, addAll: noop } }))
  })
  it('viewer row: radix only for vectors, current choice is marked', () => {
    const act = { setRadix: noop, setColor: noop, remove: noop, copyPath: noop }
    const bit = viewerRowMenuItems({ radix: null, color: null, isBus: false, act })
    expect(choice(bit, '16진')).toBeUndefined()
    const bus = viewerRowMenuItems({ radix: 'dec', color: 'blue', isBus: true, act })
    expect(choice(bus, '10진')?.current).toBe(true)
    expect(choice(bus, '16진')?.current).toBe(false)
    expect(choices(bus).find((x) => x.swatch && x.current)?.label).toBe('파랑')
    expect(find(bus, '신호 빼기')?.danger).toBe(true)
    expectStyle('viewer bit', bit)
    expectStyle('viewer bus', bus)
  })
  it('plot menu: region and marker items depend on what is under the pointer', () => {
    const act = { addMarker: noop, addRegion: noop, zoomRegion: noop, deleteRegion: noop, deleteMarker: noop, fit: noop, zoomIn: noop, zoomOut: noop }
    const plain = plotMenuItems({ inRegion: false, onMarker: false, canFit: true, act })
    expect(find(plain, '구간 확대')).toBeUndefined()
    expect(find(plain, '구간 추가')).toBeTruthy()
    expect(find(plain, '구간 지우기')).toBeUndefined()
    const on = plotMenuItems({ inRegion: true, onMarker: true, canFit: true, act })
    expect(find(on, '구간 확대')).toBeTruthy()
    expect(find(on, '표지 지우기')).toBeTruthy()
    expect(find(on, '표지 추가')).toBeUndefined()
    expectStyle('plot', plain)
    expectStyle('plot on', on)
  })
  it('panel items: region colors are marked, marker has go to and delete', () => {
    const r = regionItemMenuItems({ color: 'green', act: { goTo: noop, rename: noop, setColor: noop, delete: noop } })
    expect(choices(r).find((x) => x.current)?.label).toBe('초록')
    expect(find(r, '구간 지우기')?.danger).toBe(true)
    const m = markerItemMenuItems({ act: { goTo: noop, delete: noop } })
    expect(find(m, '표지 지우기')).toBeTruthy()
    expectStyle('region', r)
    expectStyle('marker', m)
  })
})
