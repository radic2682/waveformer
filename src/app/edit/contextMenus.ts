/**
 * 오른쪽 클릭 메뉴의 항목 목록. 화면 상태는 모르고, 켜짐과 꺼짐 판단과 글자만 맡는다.
 * 실제 동작은 호출하는 쪽이 act 로 넘긴다. 모양과 규칙은 docs/design/context-menus.md.
 *
 * 묶음(2~5개) 단위로 만들고 `joinMenu` 로 잇는다. 이 대상에 해당하지 않는 항목은 목록에서 뺀다.
 * `disabled` 는 이 대상에 해당하지만 지금은 할 수 없는 항목에만 쓴다.
 *
 * 항목을 더하는 방법: 새 기능의 `xxxMenuItems(...)` 를 따로 만들고 `joinMenu(cellMenuItems(ctx), xxxMenuItems(...))`
 * 처럼 잇는다. 지우기 같은 위험한 묶음 앞에 끼우려면 각 ctx 의 `extra` 에 넣는다.
 */
import {
  ArrowBendDownRight,
  Waveform,
  ArrowCounterClockwise,
  ArrowLineDown,
  ArrowLineUp,
  ArrowsHorizontal,
  ArrowsLeftRight,
  Binary,
  BookmarkSimple,
  CaretDown,
  CaretLineRight,
  CaretUp,
  Clock,
  ClipboardText,
  ClockClockwise,
  Columns,
  ColumnsPlusRight,
  Copy,
  CornersOut,
  Eraser,
  FolderOpen,
  Folders,
  FrameCorners,
  ArrowsInLineHorizontal,
  SplitHorizontal,
  LinkBreak,
  LinkSimple,
  ListNumbers,
  MagnifyingGlassMinus,
  MagnifyingGlassPlus,
  MapTrifold,
  MinusCircle,
  PaintBucket,
  PencilSimple,
  SlidersHorizontal,
  Plus,
  Rows,
  Scissors,
  Timer,
  Trash,
  WaveSquare,
  X,
  XCircle,
  XSquare,
  Stack,
  TextT,
  LineSegment,
  GridFour,
  Keyboard,
} from '@phosphor-icons/react'
import { t } from '../../i18n'
import type { RegionColor, RowPreset } from '../../core/model'
import { colorRow } from '../../vcd/menus'
import { type MenuChoice, type MenuEntry, type MenuGroup, joinMenu, tidyMenu } from '../menu/model'
import { getBinding as keysOf } from '../shortcuts'

export { joinMenu, tidyMenu }
export type { MenuEntry, MenuGroup }

type Value = '0' | '1' | 'x' | 'z'

/* ── 사이클 ── */

export interface CycleMenuCtx {
  /** 이 도메인의 사이클 수 */
  cycles: number
  onInsert: () => void
  onDelete: () => void
}

/** 사이클 삽입과 지우기. 지우기는 위험 묶음에 따로 넣을 수 있게 둘로 나눠 돌려준다. */
export function cycleInsertItem(c: CycleMenuCtx): MenuEntry {
  return { key: 'cycle-insert', icon: ColumnsPlusRight, label: t('cycle.insert'), onSelect: c.onInsert }
}
export function cycleDeleteItem(c: CycleMenuCtx): MenuEntry {
  return { key: 'cycle-delete', icon: Trash, label: t('cycle.delete'), danger: true, disabled: c.cycles <= 1, onSelect: c.onDelete }
}
export function cycleMenuItems(c: CycleMenuCtx): MenuEntry[] {
  return [cycleInsertItem(c), cycleDeleteItem(c)]
}

/* ── 보기 ── */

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
  if (z.onFit) items.push({ key: 'fit', icon: ArrowsHorizontal, label: t('sc.fitWidth'), shortcut: keysOf('view.fit'), onSelect: z.onFit })
  if (z.onActual) items.push({ key: 'actual', icon: CornersOut, label: t('sc.actualSize'), shortcut: keysOf('view.actual'), onSelect: z.onActual })
  if (z.onIn) items.push({ key: 'zoom-in', icon: MagnifyingGlassPlus, label: t('sc.zoomIn'), shortcut: keysOf('view.zoomIn'), onSelect: z.onIn })
  if (z.onOut) items.push({ key: 'zoom-out', icon: MagnifyingGlassMinus, label: t('sc.zoomOut'), shortcut: keysOf('view.zoomOut'), onSelect: z.onOut })
  if (z.onSelection) items.push({ key: 'zoom-selection', icon: FrameCorners, label: t('sc.zoomSelection'), shortcut: keysOf('view.zoomSelection'), onSelect: z.onSelection })
  if (z.onOverview) {
    items.push({ key: 'overview', icon: MapTrifold, label: z.overviewShown ? t('ctx.overviewHide') : t('ctx.overviewShow'), shortcut: keysOf('view.overview'), onSelect: z.onOverview })
  }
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
  /** 누른 칸에서 구간을 둘로 나눌 수 있는지(bus·text 행의 구간 한가운데) */
  canSplit?: boolean
  /** 이 자리의 같은 값 구간들을 합칠 수 있는지 */
  canMerge?: boolean
  cycles: CycleMenuCtx
  /** 구조 묶음(표지, 사이클, 물결표) 뒤에 끼울 항목 */
  extra?: readonly MenuEntry[]
  act: {
    set: (v: Value | '') => void
    enterValue: () => void
    copy: () => void
    cut: () => void
    paste: () => void
    clear: () => void
    split?: () => void
    merge?: () => void
    fill: (v: Value) => void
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

const VALUE_CHOICES: { v: Value; label: string; tip: 'fb.lowTip' | 'fb.highTip' | 'fb.xTip' | 'fb.zTip' }[] = [
  { v: '0', label: '0', tip: 'fb.lowTip' },
  { v: '1', label: '1', tip: 'fb.highTip' },
  { v: 'x', label: 'X', tip: 'fb.xTip' },
  { v: 'z', label: 'Z', tip: 'fb.zTip' },
]

/** 채우기 한 줄: 서식 줄과 같은 0 1 X Z 를 작은 단추 넷으로 */
function fillRow(values: readonly Value[], pick: (v: Value) => void): MenuEntry {
  const options: MenuChoice[] = VALUE_CHOICES.filter((o) => values.includes(o.v)).map((o) => ({
    key: o.v,
    label: o.label,
    title: t(o.tip),
    onSelect: () => pick(o.v),
  }))
  return { key: 'fill', heading: t('ctx.fill'), icon: PaintBucket, options }
}

export function cellMenuItems(c: CellMenuCtx): MenuEntry[] {
  const a = c.act
  const sel = c.onSelection
  const paste: MenuEntry = { key: 'paste', icon: ClipboardText, label: t('sc.paste'), shortcut: keysOf('edit.paste'), disabled: !c.canPaste, onSelect: a.paste }
  const selectRow: MenuEntry = { key: 'select-row', icon: Rows, label: t('cm.selectRow'), onSelect: a.selectRow }
  const all: Value[] = ['0', '1', 'x', 'z']

  const value: MenuGroup = sel
    ? [
        fillRow(all, a.fill),
        { key: 'invert', icon: ArrowsLeftRight, label: t('edit.invert'), shortcut: keysOf('edit.invert'), onSelect: a.invert },
        c.hasBus && { key: 'increment', icon: ListNumbers, label: t('edit.increment'), onSelect: a.increment },
        { key: 'pattern', icon: GridFour, label: t('edit.pattern'), onSelect: a.pattern },
      ]
    : c.kind === 'bit'
      ? [fillRow(all, a.set)]
      : c.kind === 'bus'
        ? [{ key: 'enter-value', icon: Keyboard, label: t('cell.enterValue'), onSelect: a.enterValue }, fillRow(['x', 'z'], a.set)]
        : [
            { key: 'enter-value', icon: Keyboard, label: t('cell.enterValue'), onSelect: a.enterValue },
            { key: 'clear', icon: Eraser, label: t('edit.clear'), onSelect: () => a.set('') },
          ]

  const segments: MenuGroup =
    c.kind === 'bit'
      ? null
      : [
          c.canSplit && { key: 'segment-split', icon: SplitHorizontal, label: t('seg.split'), onSelect: () => a.split?.() },
          c.canMerge && { key: 'segment-merge', icon: ArrowsInLineHorizontal, label: t('seg.merge'), onSelect: () => a.merge?.() },
        ]

  const clip: MenuGroup = sel
    ? [
        { key: 'copy', icon: Copy, label: t('edit.copy'), shortcut: keysOf('edit.copy'), onSelect: a.copy },
        { key: 'cut', icon: Scissors, label: t('edit.cut'), shortcut: keysOf('edit.cut'), onSelect: a.cut },
        paste,
        { key: 'clear', icon: Eraser, label: t('edit.clear'), shortcut: 'Del', onSelect: a.clear },
      ]
    : [paste, selectRow, { key: 'select-cycle', icon: Columns, label: t('cm.selectCycle'), onSelect: a.selectCycle }]

  const pick: MenuGroup = sel ? [selectRow, { key: 'group', icon: Folders, label: t('edit.group'), shortcut: keysOf('edit.group'), onSelect: a.group }] : null

  const structure: MenuGroup = [
    ...(sel ? [] : [{ key: 'marker-add', icon: BookmarkSimple, label: t('marker.add'), disabled: !c.canAddMarker, onSelect: a.addMarker } as MenuEntry, cycleInsertItem(c.cycles)]),
    ...(c.extra ?? []),
  ]

  const danger: MenuGroup = [
    !sel && cycleDeleteItem(c.cycles),
    { key: 'row-delete', icon: Trash, label: t('rowMenu.delete'), danger: true, onSelect: a.deleteRow },
  ]
  return joinMenu(value, segments, clip, pick, structure, danger)
}

/* ── 눈금(머리줄) ── */

export interface RulerMenuCtx {
  /** 누른 자리에 이미 있는 표지가 있으면 그 표지 */
  onMarker: boolean
  /** the region under the pointer, with its colour */
  onRegion?: { color: RegionColor } | null
  canAddRegion?: boolean
  markerCount: number
  canAddMarker: boolean
  cycles: CycleMenuCtx
  zoom: ZoomMenuCtx
  extra?: readonly MenuEntry[]
  act: {
    addMarker: () => void
    deleteMarker: () => void
    clearMarkers: () => void
    renameMarker?: () => void
    addRegion?: () => void
    renameRegion?: () => void
    setRegionColor?: (c: RegionColor) => void
    goRegion?: () => void
    deleteRegion?: () => void
  }
}

/** 표지 지우기(Del)와 모두 지우기. 모두 지우기는 표지가 둘 이상일 때만 나온다. */
export function markerMenuItems(c: { markerCount: number; onDelete: () => void; onClearAll: () => void }): MenuEntry[] {
  return [
    { key: 'marker-delete', icon: Trash, label: t('marker.delete'), shortcut: 'Del', danger: true, onSelect: c.onDelete },
    c.markerCount > 1 && { key: 'marker-clear', icon: Trash, label: t('marker.clearAll'), danger: true, onSelect: c.onClearAll },
  ].filter(Boolean) as MenuEntry[]
}

export function rulerMenuItems(c: RulerMenuCtx): MenuEntry[] {
  const reg = c.onRegion
  const danger: MenuGroup = [
    reg && c.act.deleteRegion && { key: 'region-delete', icon: Trash, label: t('cm.deleteRegion'), shortcut: 'Del', danger: true, onSelect: c.act.deleteRegion },
    c.onMarker && { key: 'marker-delete', icon: Trash, label: t('marker.delete'), shortcut: 'Del', danger: true, onSelect: c.act.deleteMarker },
    !reg && c.markerCount > (c.onMarker ? 1 : 0) && { key: 'marker-clear', icon: Trash, label: t('marker.clearAll'), danger: true, onSelect: c.act.clearMarkers },
    !reg && cycleDeleteItem(c.cycles),
  ]
  return joinMenu(
    [
      c.onMarker && c.act.renameMarker && { key: 'marker-rename', icon: PencilSimple, label: t('cm.rename'), onSelect: c.act.renameMarker },
      reg && c.act.renameRegion && { key: 'region-rename', icon: PencilSimple, label: t('cm.rename'), onSelect: c.act.renameRegion },
      reg && c.act.goRegion && { key: 'region-go', icon: ArrowBendDownRight, label: t('ctx.moveRegion'), onSelect: c.act.goRegion },
      reg && c.act.setRegionColor && { ...colorRow(reg.color, (k) => k && c.act.setRegionColor!(k), false), key: 'region-color' },
      !c.onMarker && !reg && { key: 'marker-add', icon: BookmarkSimple, label: t('marker.add'), disabled: !c.canAddMarker, onSelect: c.act.addMarker },
      !c.onMarker && !reg && c.act.addRegion && { key: 'region-add', icon: FrameCorners, label: t('region.add'), disabled: !c.canAddRegion, onSelect: c.act.addRegion },
      !reg && cycleInsertItem(c.cycles),
      ...(c.extra ?? []),
    ],
    zoomMenuItems(c.zoom),
    danger,
  )
}

/* ── 도메인 ── */

export interface DomainMenuCtx {
  domainCount: number
  hasClock: boolean
  extra?: readonly MenuEntry[]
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
      { key: 'rename', icon: PencilSimple, label: t('cm.rename'), onSelect: c.act.rename },
      { key: 'period', icon: Timer, label: t('cm.editPeriod'), onSelect: c.act.editPeriod },
      c.hasClock
        ? { key: 'toggle-clock', icon: LinkBreak, label: t('cm.makeAsync'), onSelect: c.act.toggleClock }
        : { key: 'toggle-clock', icon: ClockClockwise, label: t('ctx.cm.makeClock'), onSelect: c.act.toggleClock },
    ],
    [
      { key: 'add-signal', icon: WaveSquare, label: t('cm.addSignal'), onSelect: () => c.act.addRow('bit') },
      { key: 'add-bus', icon: Binary, label: t('cm.addBus'), onSelect: () => c.act.addRow('bus') },
      { key: 'add-clock', icon: Clock, label: t('cm.addClock'), onSelect: () => c.act.addRow('clock') },
    ],
    c.extra,
    [{ key: 'domain-delete', icon: Trash, label: t('cm.deleteDomain'), danger: true, disabled: c.domainCount <= 1, onSelect: c.act.delete }],
  )
}

/** 클럭 행(이름 열). 클럭 행에 더할 항목은 `extra` 로 */
export function clockRowMenuItems(c: { extra?: readonly MenuEntry[]; act: { editPeriod: () => void; rename: () => void; makeAsync: () => void } }): MenuEntry[] {
  return joinMenu(
    [
      { key: 'rename', icon: PencilSimple, label: t('cm.rename'), onSelect: c.act.rename },
      { key: 'period', icon: Timer, label: t('cm.editPeriod'), onSelect: c.act.editPeriod },
    ],
    c.extra,
    [{ key: 'make-async', icon: LinkBreak, label: t('cm.makeAsync'), onSelect: c.act.makeAsync }],
  )
}

/** 클럭 행(분주, 위상, 게이트가 있는 행)의 칸을 오른쪽 클릭했을 때의 메뉴. 값은 규칙에서 나오므로 칸을 고치는 항목이 없다. */
export function derivedClockMenuItems(c: { extra?: readonly MenuEntry[]; cycles: CycleMenuCtx; act: { rename: () => void; settings: () => void } }): MenuEntry[] {
  return joinMenu(
    [
      { key: 'rename', icon: PencilSimple, label: t('cm.rename'), shortcut: 'F2', onSelect: c.act.rename },
      { key: 'clock-settings', icon: SlidersHorizontal, label: t('cm.clockSettings'), onSelect: c.act.settings },
    ],
    c.extra,
    cycleMenuItems(c.cycles),
  )
}

/* ── 화살표, 치수, 그룹 ── */

export function arrowMenuItems(c: {
  curved: boolean
  extra?: readonly MenuEntry[]
  act: { editLabel: () => void; toggleShape: () => void; resetLabel?: () => void; delete: () => void }
}): MenuEntry[] {
  return joinMenu(
    [
      { key: 'label', icon: TextT, label: t('arrow.editLabel'), onSelect: c.act.editLabel },
      c.act.resetLabel && { key: 'label-reset', icon: ArrowCounterClockwise, label: t('arrow.resetLabel'), onSelect: c.act.resetLabel },
      c.curved
        ? { key: 'shape', icon: LineSegment, label: t('arrow.toStraight'), onSelect: c.act.toggleShape }
        : { key: 'shape', icon: ArrowBendDownRight, label: t('arrow.toCurved'), onSelect: c.act.toggleShape },
    ],
    c.extra,
    [{ key: 'delete', icon: Trash, label: t('arrow.delete'), shortcut: 'Del', danger: true, onSelect: c.act.delete }],
  )
}

export function dimMenuItems(c: {
  hasCustomText: boolean
  above: boolean
  extra?: readonly MenuEntry[]
  act: { edit: () => void; reset: () => void; flip: () => void; delete: () => void }
}): MenuEntry[] {
  return joinMenu(
    [
      { key: 'edit', icon: PencilSimple, label: t('dim.edit'), onSelect: c.act.edit },
      c.hasCustomText && { key: 'reset', icon: ArrowCounterClockwise, label: t('dim.reset'), onSelect: c.act.reset },
      c.above
        ? { key: 'side', icon: ArrowLineDown, label: t('dim.placeBelow'), onSelect: c.act.flip }
        : { key: 'side', icon: ArrowLineUp, label: t('dim.placeAbove'), onSelect: c.act.flip },
    ],
    c.extra,
    [{ key: 'delete', icon: Trash, label: t('dim.delete'), shortcut: 'Del', danger: true, onSelect: c.act.delete }],
  )
}

export function groupMenuItems(c: {
  collapsed: boolean
  extra?: readonly MenuEntry[]
  act: { toggle: () => void; rename: () => void; selectRows: () => void; ungroup: () => void }
}): MenuEntry[] {
  return joinMenu(
    [
      { key: 'rename', icon: PencilSimple, label: t('group.rename'), onSelect: c.act.rename },
      c.collapsed
        ? { key: 'toggle', icon: CaretDown, label: t('group.expand'), onSelect: c.act.toggle }
        : { key: 'toggle', icon: CaretUp, label: t('group.collapse'), onSelect: c.act.toggle },
      { key: 'select-rows', icon: Rows, label: t('group.selectRows'), onSelect: c.act.selectRows },
    ],
    c.extra,
    [{ key: 'ungroup', icon: Stack, label: t('group.ungroup'), onSelect: c.act.ungroup }],
  )
}

/* ── 빈 캔버스 ── */

export interface CanvasMenuCtx {
  canPaste: boolean
  /** 행을 더할 도메인이 있는지 */
  canAddRow: boolean
  zoom: ZoomMenuCtx
  extra?: readonly MenuEntry[]
  act: { paste: () => void; addRow: (preset: RowPreset) => void; addDomain: () => void }
}

export function canvasMenuItems(c: CanvasMenuCtx): MenuEntry[] {
  return joinMenu(
    [{ key: 'paste', icon: ClipboardText, label: t('sc.paste'), shortcut: keysOf('edit.paste'), disabled: !c.canPaste, onSelect: c.act.paste }],
    [
      c.canAddRow && { key: 'add-signal', icon: WaveSquare, label: t('cm.addSignal'), onSelect: () => c.act.addRow('bit') },
      c.canAddRow && { key: 'add-bus', icon: Binary, label: t('cm.addBus'), onSelect: () => c.act.addRow('bus') },
      c.canAddRow && { key: 'add-clock', icon: Clock, label: t('cm.addClock'), onSelect: () => c.act.addRow('clock') },
      { key: 'add-domain', icon: Plus, label: t('menu.addDomain'), onSelect: c.act.addDomain },
    ],
    c.extra,
    zoomMenuItems(c.zoom),
    [{ note: t('ctx.canvasHint') }],
  )
}

/* ── 탭, 최근 파일 ── */

export function tabMenuItems(c: {
  index: number
  count: number
  hasPath: boolean
  /** a tab made from a dump keeps a link to it */
  openSource?: () => void
  act: { close: () => void; closeOthers: () => void; closeRight: () => void; closeAll: () => void; copyPath: () => void }
}): MenuEntry[] {
  return joinMenu(
    [
      { key: 'close', icon: X, label: t('sc.closeTab'), shortcut: keysOf('file.closeTab'), onSelect: c.act.close },
      c.count > 1 && { key: 'close-others', icon: XCircle, label: t('cm.closeOthers'), onSelect: c.act.closeOthers },
      c.index < c.count - 1 && { key: 'close-right', icon: CaretLineRight, label: t('cm.closeRight'), onSelect: c.act.closeRight },
      c.count > 1 && { key: 'close-all', icon: XSquare, label: t('cm.closeAll'), shortcut: keysOf('file.closeAll'), onSelect: c.act.closeAll },
    ],
    [c.openSource && { key: 'open-source', icon: Waveform, label: t('tab.openSourceVcd'), onSelect: c.openSource }, c.hasPath && { key: 'copy-path', icon: LinkSimple, label: t('cm.copyPath'), onSelect: c.act.copyPath }],
  )
}

export function recentMenuItems(c: { hasPath: boolean; act: { open: () => void; remove: () => void; copyPath: () => void } }): MenuEntry[] {
  return joinMenu(
    [
      { key: 'open', icon: FolderOpen, label: t('start.open'), onSelect: c.act.open },
      c.hasPath && { key: 'copy-path', icon: LinkSimple, label: t('cm.copyPath'), onSelect: c.act.copyPath },
    ],
    [{ key: 'remove', icon: MinusCircle, label: t('cm.removeRecent'), onSelect: c.act.remove }],
  )
}

