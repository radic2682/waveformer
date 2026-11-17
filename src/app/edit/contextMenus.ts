/**
 * 오른쪽 클릭 메뉴의 항목 목록. 화면 상태는 모르고, 켜짐과 꺼짐 판단과 글자만 맡는다.
 * 실제 동작은 호출하는 쪽이 act 로 넘긴다. 목록은 그냥 배열이라 `joinMenu` 로 이어 붙여 늘릴 수 있다.
 *
 * 항목을 더하는 방법: 새 기능의 `xxxMenuItems(...)` 를 따로 만들고 `joinMenu(cellMenuItems(ctx), xxxMenuItems(...))`
 * 처럼 잇는다. 지우기 같은 위험한 항목 앞에 끼우려면 각 ctx 의 `extra` 에 넣는다.
 */
import { t } from '../../i18n'
import type { MenuEntry } from '../Floating'
import type { RowPreset } from '../../core/model'

type Group = readonly MenuEntry[] | false | null | undefined

/** 묶음 사이에 구분선을 넣어 이은 목록. 빈 묶음, 겹친 구분선, 처음과 끝의 구분선은 없앤다. */
export function joinMenu(...groups: Group[]): MenuEntry[] {
  const out: MenuEntry[] = []
  for (const g of groups) {
    if (!g || g.length === 0) continue
    if (out.length) out.push('sep')
    out.push(...g)
  }
  return tidyMenu(out)
}

/** 처음, 끝, 겹친 구분선을 정리한다 */
export function tidyMenu(items: readonly MenuEntry[]): MenuEntry[] {
  const out: MenuEntry[] = []
  for (const it of items) {
    if (it === 'sep' && (out.length === 0 || out[out.length - 1] === 'sep')) continue
    out.push(it)
  }
  while (out[out.length - 1] === 'sep') out.pop()
  return out
}

/* ── 사이클 ── */

export interface CycleMenuCtx {
  /** 이 도메인의 사이클 수 */
  cycles: number
  onInsert: () => void
  onDelete: () => void
}

export function cycleMenuItems(c: CycleMenuCtx): MenuEntry[] {
  return [
    { label: t('cycle.insert'), onSelect: c.onInsert },
    { label: t('cycle.delete'), danger: true, disabled: c.cycles <= 1, onSelect: c.onDelete },
  ]
}

/* ── 확대 ── */

export interface ZoomMenuCtx {
  onFit?: () => void
  onActual?: () => void
  onIn?: () => void
  onOut?: () => void
  /** zoom to the selected range; omitted when nothing is selected */
  onSelection?: () => void
  onOverview?: () => void
  overviewShown?: boolean
}

export function zoomMenuItems(z: ZoomMenuCtx): MenuEntry[] {
  const items: MenuEntry[] = []
  if (z.onFit) items.push({ label: t('sc.fitWidth'), hint: 'Ctrl+0', onSelect: z.onFit })
  if (z.onActual) items.push({ label: t('sc.actualSize'), hint: 'Ctrl+1', onSelect: z.onActual })
  if (z.onIn) items.push({ label: t('sc.zoomIn'), hint: 'Ctrl+=', onSelect: z.onIn })
  if (z.onOut) items.push({ label: t('sc.zoomOut'), hint: 'Ctrl+-', onSelect: z.onOut })
  if (z.onSelection) items.push({ label: t('sc.zoomSelection'), onSelect: z.onSelection })
  if (z.onOverview) items.push({ label: t('sc.overview'), hint: 'Ctrl+Shift+M', checked: z.overviewShown, onSelect: z.onOverview })
  return items
}

/* ── 파형 칸 ── */

export interface CellMenuCtx {
  kind: 'bit' | 'bus' | 'text'
  /** 메뉴가 범위 선택에 적용되는지(아니면 누른 칸 하나) */
  onSelection: boolean
  canPaste: boolean
  /** 선택 범위에 버스 행이 있는지(값 자동 증가) */
  hasBus: boolean
  /** 표지를 더 놓을 수 있는지 */
  canAddMarker: boolean
  cycles: CycleMenuCtx
  /** 지우기 앞에 끼울 항목 */
  extra?: MenuEntry[]
  act: {
    set: (v: '0' | '1' | 'x' | 'z' | '') => void
    enterValue: () => void
    copy: () => void
    cut: () => void
    paste: () => void
    clear: () => void
    fill: (v: '0' | '1' | 'x' | 'z') => void
    invert: () => void
    increment: () => void
    pattern: () => void
    group: () => void
    selectRow: () => void
    selectCycle: () => void
    addMarker: () => void
    deleteRow: () => void
  }
}

export function cellMenuItems(c: CellMenuCtx): MenuEntry[] {
  const a = c.act
  const edit: MenuEntry[] = c.onSelection
    ? [
        { label: t('edit.copy'), hint: 'Ctrl+C', onSelect: a.copy },
        { label: t('edit.cut'), hint: 'Ctrl+X', onSelect: a.cut },
        { label: t('sc.paste'), hint: 'Ctrl+V', disabled: !c.canPaste, onSelect: a.paste },
      ]
    : [{ label: t('sc.paste'), hint: 'Ctrl+V', disabled: !c.canPaste, onSelect: a.paste }]
  const value: MenuEntry[] = c.onSelection
    ? [
        { label: t('edit.clear'), hint: 'Del', onSelect: a.clear },
        { label: t('edit.fillHigh'), hint: '1', onSelect: () => a.fill('1') },
        { label: t('edit.fillLow'), hint: '0', onSelect: () => a.fill('0') },
        { label: t('edit.fillX'), hint: 'X', onSelect: () => a.fill('x') },
        { label: t('edit.fillZ'), hint: 'Z', onSelect: () => a.fill('z') },
        { label: t('edit.invert'), hint: 'I', onSelect: a.invert },
        ...(c.hasBus ? [{ label: t('edit.increment'), onSelect: a.increment }] : []),
        { label: t('edit.pattern'), onSelect: a.pattern },
      ]
    : c.kind === 'bit'
      ? [
          { label: 'High', hint: '1', onSelect: () => a.set('1') },
          { label: 'Low', hint: '0', onSelect: () => a.set('0') },
          { label: 'X', hint: `Shift+${t('sc.click')}`, onSelect: () => a.set('x') },
          { label: 'Z', hint: `Alt+${t('sc.click')}`, onSelect: () => a.set('z') },
        ]
      : c.kind === 'text'
        ? [
            { label: t('cell.enterValue'), onSelect: a.enterValue },
            { label: t('edit.clear'), onSelect: () => a.set('') },
          ]
        : [
            { label: t('cell.enterValue'), onSelect: a.enterValue },
            { label: 'X', onSelect: () => a.set('x') },
            { label: 'Z', onSelect: () => a.set('z') },
          ]
  const pick: MenuEntry[] = [
    { label: t('cm.selectRow'), onSelect: a.selectRow },
    { label: t('cm.selectCycle'), onSelect: a.selectCycle },
  ]
  return joinMenu(
    c.onSelection ? edit : value,
    c.onSelection ? value : edit,
    pick,
    c.onSelection ? [{ label: t('edit.group'), hint: 'Ctrl+G', onSelect: a.group }] : null,
    [{ label: t('marker.add'), disabled: !c.canAddMarker, onSelect: a.addMarker }],
    cycleMenuItems(c.cycles),
    c.extra,
    [{ label: t('rowMenu.delete'), danger: true, onSelect: a.deleteRow }],
  )
}

/* ── 눈금(머리줄) ── */

export interface RulerMenuCtx {
  /** 누른 자리에 이미 있는 표지가 있으면 그 표지 */
  onMarker: boolean
  markerCount: number
  canAddMarker: boolean
  cycles: CycleMenuCtx
  zoom: ZoomMenuCtx
  /** 사이클 수를 하나 늘리고 줄이는 동작과 한계 */
  canCyclesUp: boolean
  canCyclesDown: boolean
  extra?: MenuEntry[]
  act: {
    addMarker: () => void
    deleteMarker: () => void
    clearMarkers: () => void
    cyclesUp: () => void
    cyclesDown: () => void
  }
}

export function markerMenuItems(c: { markerCount: number; onDelete: () => void; onClearAll: () => void }): MenuEntry[] {
  return [
    { label: t('marker.delete'), hint: 'Del', danger: true, onSelect: c.onDelete },
    { label: t('marker.clearAll'), danger: true, disabled: c.markerCount < 2, onSelect: c.onClearAll },
  ]
}

export function rulerMenuItems(c: RulerMenuCtx): MenuEntry[] {
  const marker: MenuEntry[] = c.onMarker
    ? markerMenuItems({ markerCount: c.markerCount, onDelete: c.act.deleteMarker, onClearAll: c.act.clearMarkers })
    : [
        { label: t('marker.add'), disabled: !c.canAddMarker, onSelect: c.act.addMarker },
        { label: t('marker.clearAll'), danger: true, disabled: c.markerCount === 0, onSelect: c.act.clearMarkers },
      ]
  return joinMenu(
    marker,
    cycleMenuItems(c.cycles),
    [
      { label: t('tb.cyclesUp'), disabled: !c.canCyclesUp, onSelect: c.act.cyclesUp },
      { label: t('tb.cyclesDown'), disabled: !c.canCyclesDown, onSelect: c.act.cyclesDown },
    ],
    zoomMenuItems(c.zoom),
    c.extra,
  )
}

/* ── 도메인 ── */

export interface DomainMenuCtx {
  domainCount: number
  hasClock: boolean
  extra?: MenuEntry[]
  act: {
    rename: () => void
    editPeriod: () => void
    toggleClock: () => void
    addRow: (preset: RowPreset) => void
    delete: () => void
  }
}

export function domainMenuItems(c: DomainMenuCtx): MenuEntry[] {
  return joinMenu(
    [
      { label: t('cm.renameDomain'), onSelect: c.act.rename },
      { label: t('cm.editPeriod'), onSelect: c.act.editPeriod },
      { label: c.hasClock ? t('cm.makeAsync') : t('cm.showClock'), onSelect: c.act.toggleClock },
    ],
    [
      { label: t('cm.addSignal'), onSelect: () => c.act.addRow('bit') },
      { label: t('cm.addBus'), onSelect: () => c.act.addRow('bus') },
      { label: t('cm.addClock'), onSelect: () => c.act.addRow('clock') },
    ],
    c.extra,
    [{ label: t('cm.deleteDomain'), danger: true, disabled: c.domainCount <= 1, onSelect: c.act.delete }],
  )
}

/** 클럭 행(이름 열) */
export function clockRowMenuItems(c: { act: { editPeriod: () => void; rename: () => void; makeAsync: () => void } }): MenuEntry[] {
  return [
    { label: t('cm.editPeriod'), onSelect: c.act.editPeriod },
    { label: t('cm.renameDomain'), onSelect: c.act.rename },
    'sep',
    { label: t('cm.makeAsync'), onSelect: c.act.makeAsync },
  ]
}

/* ── 화살표, 치수, 그룹 ── */

export function arrowMenuItems(c: { curved: boolean; act: { editLabel: () => void; toggleShape: () => void; delete: () => void } }): MenuEntry[] {
  return [
    { label: t('arrow.editLabel'), onSelect: c.act.editLabel },
    { label: c.curved ? t('arrow.toStraight') : t('arrow.toCurved'), onSelect: c.act.toggleShape },
    'sep',
    { label: t('arrow.delete'), hint: 'Del', danger: true, onSelect: c.act.delete },
  ]
}

export function dimMenuItems(c: { hasCustomText: boolean; above: boolean; act: { edit: () => void; reset: () => void; flip: () => void; delete: () => void } }): MenuEntry[] {
  return [
    { label: t('dim.edit'), onSelect: c.act.edit },
    { label: t('dim.reset'), disabled: !c.hasCustomText, onSelect: c.act.reset },
    { label: c.above ? t('dim.placeBelow') : t('dim.placeAbove'), onSelect: c.act.flip },
    'sep',
    { label: t('dim.delete'), hint: 'Del', danger: true, onSelect: c.act.delete },
  ]
}

export function groupMenuItems(c: { collapsed: boolean; act: { toggle: () => void; rename: () => void; selectRows: () => void; ungroup: () => void } }): MenuEntry[] {
  return [
    { label: c.collapsed ? t('group.expand') : t('group.collapse'), onSelect: c.act.toggle },
    { label: t('group.rename'), onSelect: c.act.rename },
    { label: t('group.selectRows'), onSelect: c.act.selectRows },
    'sep',
    { label: t('group.ungroup'), onSelect: c.act.ungroup },
  ]
}

/* ── 빈 캔버스 ── */

export interface CanvasMenuCtx {
  canPaste: boolean
  /** 행을 더할 도메인이 있는지 */
  canAddRow: boolean
  zoom: ZoomMenuCtx
  extra?: MenuEntry[]
  act: { paste: () => void; addRow: (preset: RowPreset) => void; addDomain: () => void }
}

export function canvasMenuItems(c: CanvasMenuCtx): MenuEntry[] {
  return joinMenu(
    [{ label: t('sc.paste'), hint: 'Ctrl+V', disabled: !c.canPaste, onSelect: c.act.paste }],
    [
      { label: t('cm.addSignal'), disabled: !c.canAddRow, onSelect: () => c.act.addRow('bit') },
      { label: t('cm.addBus'), disabled: !c.canAddRow, onSelect: () => c.act.addRow('bus') },
      { label: t('cm.addClock'), disabled: !c.canAddRow, onSelect: () => c.act.addRow('clock') },
      { label: t('menu.addDomain'), onSelect: c.act.addDomain },
    ],
    c.extra,
    zoomMenuItems(c.zoom),
  )
}

/* ── 탭, 최근 파일 ── */

export function tabMenuItems(c: {
  index: number
  count: number
  hasPath: boolean
  act: { close: () => void; closeOthers: () => void; closeRight: () => void; copyPath: () => void }
}): MenuEntry[] {
  return [
    { label: t('sc.closeTab'), hint: 'Ctrl+W', onSelect: c.act.close },
    { label: t('cm.closeOthers'), disabled: c.count <= 1, onSelect: c.act.closeOthers },
    { label: t('cm.closeRight'), disabled: c.index >= c.count - 1, onSelect: c.act.closeRight },
    'sep',
    { label: t('cm.copyPath'), disabled: !c.hasPath, onSelect: c.act.copyPath },
  ]
}

export function recentMenuItems(c: { hasPath: boolean; act: { open: () => void; remove: () => void; copyPath: () => void } }): MenuEntry[] {
  return [
    { label: t('start.open'), onSelect: c.act.open },
    { label: t('cm.copyPath'), disabled: !c.hasPath, onSelect: c.act.copyPath },
    'sep',
    { label: t('cm.removeRecent'), danger: true, onSelect: c.act.remove },
  ]
}
