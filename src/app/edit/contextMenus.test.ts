import { describe, expect, it, vi } from 'vitest'
import type { MenuEntry, MenuItem } from '../Floating'
import {
  arrowMenuItems,
  canvasMenuItems,
  cellMenuItems,
  clockRowMenuItems,
  dimMenuItems,
  domainMenuItems,
  groupMenuItems,
  joinMenu,
  recentMenuItems,
  rulerMenuItems,
  tabMenuItems,
  tidyMenu,
} from './contextMenus'
import { markerItemMenuItems, plotMenuItems, regionItemMenuItems, scopeMenuItems, varMenuItems, viewerRowMenuItems } from '../../vcd/menus'

const items = (l: MenuEntry[]) => l.filter((x): x is MenuItem => x !== 'sep')
const find = (l: MenuEntry[], label: string) => items(l).find((x) => x.label === label)
const noop = () => undefined

describe('joinMenu', () => {
  const a: MenuItem = { label: 'a', onSelect: noop }
  const b: MenuItem = { label: 'b', onSelect: noop }
  it('puts one separator between non-empty groups', () => {
    expect(joinMenu([a], [], null, false, [b])).toEqual([a, 'sep', b])
  })
  it('drops leading, trailing and doubled separators', () => {
    expect(tidyMenu(['sep', a, 'sep', 'sep', b, 'sep'])).toEqual([a, 'sep', b])
    expect(joinMenu(['sep', a], [b, 'sep'])).toEqual([a, 'sep', b])
  })
  it('returns an empty list for nothing', () => {
    expect(joinMenu([], null)).toEqual([])
  })
})

const cycles = { cycles: 4, onInsert: noop, onDelete: noop }
const cellAct = {
  set: noop, enterValue: noop, copy: noop, cut: noop, paste: noop, clear: noop, fill: noop, invert: noop,
  increment: noop, pattern: noop, group: noop, selectRow: noop, selectCycle: noop, addMarker: noop, deleteRow: noop,
}
const cell = (o: Partial<Parameters<typeof cellMenuItems>[0]> = {}) =>
  cellMenuItems({ kind: 'bit', onSelection: false, canPaste: false, hasBus: false, canAddMarker: true, cycles, act: cellAct, ...o })

describe('cellMenuItems', () => {
  it('offers the four values on a bit cell and the value box on a bus cell', () => {
    const bit = cell()
    for (const l of ['High', 'Low', 'X', 'Z']) expect(find(bit, l)).toBeTruthy()
    const bus = cell({ kind: 'bus' })
    expect(find(bus, '값 입력…')).toBeTruthy()
    expect(find(bus, 'High')).toBeUndefined()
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
  it('disables delete cycle on the last cycle and marker add at the limit', () => {
    expect(find(cell({ cycles: { ...cycles, cycles: 1 } }), '사이클 삭제')?.disabled).toBe(true)
    expect(find(cell(), '사이클 삭제')?.disabled).toBe(false)
    expect(find(cell({ canAddMarker: false }), '표지 추가')?.disabled).toBe(true)
  })
  it('keeps extra items before the destructive row delete', () => {
    const extra: MenuItem = { label: 'extra', onSelect: noop }
    const l = items(cell({ extra: [extra] }))
    expect(l.indexOf(extra)).toBeGreaterThan(-1)
    expect(l[l.length - 1]!.label).toBe('행 삭제')
    expect(l.indexOf(extra)).toBeLessThan(l.length - 1)
  })
  it('runs the matching action', () => {
    const set = vi.fn()
    find(cell({ act: { ...cellAct, set } }), 'Low')!.onSelect()
    expect(set).toHaveBeenCalledWith('0')
  })
})

const ruler = (o: Partial<Parameters<typeof rulerMenuItems>[0]> = {}) =>
  rulerMenuItems({
    onMarker: false, markerCount: 0, canAddMarker: true, cycles, zoom: { onFit: noop }, canCyclesUp: true, canCyclesDown: true,
    act: { addMarker: noop, deleteMarker: noop, clearMarkers: noop, cyclesUp: noop, cyclesDown: noop }, ...o,
  })

describe('rulerMenuItems', () => {
  it('adds a marker on empty ruler and deletes on an existing one', () => {
    expect(find(ruler(), '표지 추가')).toBeTruthy()
    expect(find(ruler({ onMarker: true, markerCount: 2 }), '표지 삭제')).toBeTruthy()
    expect(find(ruler({ onMarker: true, markerCount: 2 }), '표지 추가')).toBeUndefined()
  })
  it('disables clear-all with no markers and cycle limits at the ends', () => {
    expect(find(ruler(), '표지 모두 삭제')?.disabled).toBe(true)
    expect(find(ruler({ markerCount: 3 }), '표지 모두 삭제')?.disabled).toBe(false)
    expect(find(ruler({ canCyclesUp: false }), '사이클 늘리기')?.disabled).toBe(true)
    expect(find(ruler({ canCyclesDown: false }), '사이클 줄이기')?.disabled).toBe(true)
  })
  it('hides zoom items that have no handler', () => {
    expect(find(ruler(), '화면에 맞추기')).toBeTruthy()
    expect(find(ruler(), '원래 크기')).toBeUndefined()
  })
})

describe('domain, clock, annotation, group menus', () => {
  const dact = { rename: noop, editPeriod: noop, toggleClock: noop, addRow: noop, delete: noop }
  it('cannot delete the only domain', () => {
    expect(find(domainMenuItems({ domainCount: 1, hasClock: true, act: dact }), '도메인 삭제')?.disabled).toBe(true)
    expect(find(domainMenuItems({ domainCount: 2, hasClock: true, act: dact }), '도메인 삭제')?.disabled).toBe(false)
  })
  it('toggles the clock label by state', () => {
    expect(find(domainMenuItems({ domainCount: 2, hasClock: true, act: dact }), 'async 도메인으로 바꾸기')).toBeTruthy()
    expect(find(domainMenuItems({ domainCount: 2, hasClock: false, act: dact }), '클럭 행 표시')).toBeTruthy()
  })
  it('adds rows with the right preset', () => {
    const addRow = vi.fn()
    const l = domainMenuItems({ domainCount: 2, hasClock: true, act: { ...dact, addRow } })
    find(l, '버스 추가')!.onSelect()
    find(l, '클럭 추가')!.onSelect()
    expect(addRow.mock.calls).toEqual([['bus'], ['clock']])
  })
  it('clock row menu has period, rename and make-async', () => {
    const l = clockRowMenuItems({ act: { editPeriod: noop, rename: noop, makeAsync: noop } })
    expect(items(l).map((x) => x.label)).toEqual(['주기 고치기', '도메인 이름 바꾸기', 'async 도메인으로 바꾸기'])
  })
  it('arrow menu flips the shape label and dimension reset needs custom text', () => {
    const act = { editLabel: noop, toggleShape: noop, delete: noop }
    expect(find(arrowMenuItems({ curved: true, act }), '직선으로 바꾸기')).toBeTruthy()
    expect(find(arrowMenuItems({ curved: false, act }), '곡선으로 바꾸기')).toBeTruthy()
    const d = { edit: noop, reset: noop, flip: noop, delete: noop }
    expect(find(dimMenuItems({ hasCustomText: false, above: true, act: d }), '측정값으로 되돌리기')?.disabled).toBe(true)
    expect(find(dimMenuItems({ hasCustomText: true, above: true, act: d }), '아래에 놓기')).toBeTruthy()
  })
  it('group menu flips expand and collapse', () => {
    const act = { toggle: noop, rename: noop, selectRows: noop, ungroup: noop }
    expect(find(groupMenuItems({ collapsed: true, act }), '펼치기')).toBeTruthy()
    expect(find(groupMenuItems({ collapsed: false, act }), '접기')).toBeTruthy()
  })
})

describe('canvas, tab and recent menus', () => {
  const act = { paste: noop, addRow: noop, addDomain: noop }
  it('canvas menu disables paste and row adds when impossible', () => {
    const l = canvasMenuItems({ canPaste: false, canAddRow: false, zoom: {}, act })
    expect(find(l, '붙여넣기')?.disabled).toBe(true)
    expect(find(l, '신호 추가')?.disabled).toBe(true)
    expect(find(l, '클럭 도메인 추가')?.disabled).toBeUndefined()
  })
  it('tab menu disables close others for one tab, close right for the last tab, copy path without a file', () => {
    const tact = { close: noop, closeOthers: noop, closeRight: noop, copyPath: noop }
    const one = tabMenuItems({ index: 0, count: 1, hasPath: false, act: tact })
    expect(find(one, '다른 탭 닫기')?.disabled).toBe(true)
    expect(find(one, '오른쪽 탭 닫기')?.disabled).toBe(true)
    expect(find(one, '경로 복사')?.disabled).toBe(true)
    const mid = tabMenuItems({ index: 0, count: 3, hasPath: true, act: tact })
    expect(find(mid, '다른 탭 닫기')?.disabled).toBe(false)
    expect(find(mid, '오른쪽 탭 닫기')?.disabled).toBe(false)
    expect(find(mid, '경로 복사')?.disabled).toBe(false)
  })
  it('recent menu disables copy path for browser entries', () => {
    const ract = { open: noop, remove: noop, copyPath: noop }
    expect(find(recentMenuItems({ hasPath: false, act: ract }), '경로 복사')?.disabled).toBe(true)
    expect(find(recentMenuItems({ hasPath: true, act: ract }), '목록에서 빼기')).toBeTruthy()
  })
})

describe('vcd menus', () => {
  it('signal tree: shown signals cannot be added again, several picked add together', () => {
    const act = { add: noop, addPicked: noop, copyPath: noop }
    expect(find(varMenuItems({ shown: true, pickedCount: 1, act }), '추가')?.disabled).toBe(true)
    expect(find(varMenuItems({ shown: false, pickedCount: 1, act }), '추가')?.disabled).toBe(false)
    expect(find(varMenuItems({ shown: false, pickedCount: 3, act }), '추가 3개')).toBeTruthy()
    expect(find(scopeMenuItems({ open: true, act: { toggle: noop, addAll: noop } }), '접기')).toBeTruthy()
  })
  it('viewer row: radix only for vectors, current choice is checked', () => {
    const act = { setRadix: noop, setColor: noop, remove: noop, copyPath: noop }
    const bit = viewerRowMenuItems({ radix: null, color: null, isBus: false, act })
    expect(find(bit, '16진')).toBeUndefined()
    const bus = viewerRowMenuItems({ radix: 'dec', color: 'blue', isBus: true, act })
    expect(find(bus, '10진')?.checked).toBe(true)
    expect(find(bus, '16진')?.checked).toBe(false)
    expect(find(bus, '파랑')?.checked).toBe(true)
    expect(find(bus, '신호 빼기')?.danger).toBe(true)
  })
  it('plot menu: region and marker items depend on what is under the pointer', () => {
    const act = { addMarker: noop, addRegion: noop, zoomRegion: noop, deleteRegion: noop, deleteMarker: noop, fit: noop, zoomIn: noop, zoomOut: noop }
    const plain = plotMenuItems({ inRegion: false, onMarker: false, canFit: true, act })
    expect(find(plain, '이 구간으로 확대')).toBeUndefined()
    expect(find(plain, '여기에 구간 추가')).toBeTruthy()
    const on = plotMenuItems({ inRegion: true, onMarker: true, canFit: true, act })
    expect(find(on, '이 구간으로 확대')).toBeTruthy()
    expect(find(on, '표지 삭제')).toBeTruthy()
    expect(find(on, '표지 추가')?.disabled).toBe(true)
  })
  it('panel items: region colors are checked, marker has go to and delete', () => {
    const r = regionItemMenuItems({ color: 'green', act: { goTo: noop, rename: noop, setColor: noop, delete: noop } })
    expect(find(r, '초록')?.checked).toBe(true)
    expect(find(markerItemMenuItems({ act: { goTo: noop, delete: noop } }), '표지 삭제')).toBeTruthy()
  })
})
