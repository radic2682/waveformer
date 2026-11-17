/**
 * VCD 보기 화면의 오른쪽 클릭 메뉴 항목. 편집기 쪽 `app/edit/contextMenus.ts` 와 같은 방식이다.
 * 화면 상태는 모르고 켜짐과 꺼짐 판단과 글자만 맡는다.
 */
import {
  ArrowBendDownRight,
  ArrowsHorizontal,
  BookmarkSimple,
  CaretDown,
  CaretUp,
  Hash,
  LinkSimple,
  ListPlus,
  MagnifyingGlassMinus,
  MagnifyingGlassPlus,
  MinusCircle,
  PaintBucket,
  PencilSimple,
  Plus,
  Selection,
  SelectionPlus,
  Trash,
} from '@phosphor-icons/react'
import { t } from '../i18n'
import { type MenuChoice, type MenuEntry, joinMenu } from '../app/menu/model'
import type { VecRadix } from './query'
import { HIGHLIGHT_KEYS, type HighlightKey } from './session'

const RADIXES: VecRadix[] = ['hex', 'dec', 'bin']
const COLOR_NAME: Record<HighlightKey, 'vcd.color.yellow' | 'vcd.color.green' | 'vcd.color.blue' | 'vcd.color.pink' | 'vcd.color.orange' | 'vcd.color.violet'> = {
  yellow: 'vcd.color.yellow',
  green: 'vcd.color.green',
  blue: 'vcd.color.blue',
  pink: 'vcd.color.pink',
  orange: 'vcd.color.orange',
  violet: 'vcd.color.violet',
}

/** 강조 색 한 줄. 없음은 빗금 동그라미 */
function colorRow(current: HighlightKey | null, pick: (k: HighlightKey | null) => void, withNone: boolean): MenuEntry {
  const options: MenuChoice[] = [
    ...(withNone ? [{ key: 'none', label: t('vcd.noHighlight'), swatch: 'transparent', current: current === null, onSelect: () => pick(null) }] : []),
    ...HIGHLIGHT_KEYS.map((k) => ({ key: k, label: t(COLOR_NAME[k]), swatch: `var(--vcd-hl-${k})`, current: current === k, onSelect: () => pick(k) })),
  ]
  return { key: 'color', heading: t('ctx.highlight'), icon: PaintBucket, options }
}

/** 신호 목록의 모듈 줄 */
export function scopeMenuItems(c: { open: boolean; act: { toggle: () => void; addAll: () => void } }): MenuEntry[] {
  return [
    c.open
      ? { key: 'toggle', icon: CaretUp, label: t('group.collapse'), onSelect: c.act.toggle }
      : { key: 'toggle', icon: CaretDown, label: t('group.expand'), onSelect: c.act.toggle },
    { key: 'add-all', icon: ListPlus, label: t('ctx.addModuleSignals'), onSelect: c.act.addAll },
  ]
}

/** 신호 목록의 신호 줄. 이미 보이는 신호에는 추가 항목을 두지 않는다. */
export function varMenuItems(c: { shown: boolean; pickedCount: number; act: { add: () => void; addPicked: () => void; copyPath: () => void } }): MenuEntry[] {
  const many = c.pickedCount > 1
  return joinMenu(
    [
      many && { key: 'add', icon: Plus, label: t('vcd.pick.addN', { n: c.pickedCount }), onSelect: c.act.addPicked },
      !many && !c.shown && { key: 'add', icon: Plus, label: t('vcd.pick.add'), onSelect: c.act.add },
    ],
    [{ key: 'copy-path', icon: LinkSimple, label: t('cm.copyPath'), onSelect: c.act.copyPath }],
  )
}

/** 보는 화면 왼쪽의 신호 줄 */
export function viewerRowMenuItems(c: {
  /** 이 줄만 따로 정한 진법. 없으면 전체 진법 */
  radix: VecRadix | null
  color: HighlightKey | null
  isBus: boolean
  extra?: readonly MenuEntry[]
  act: { setRadix: (r: VecRadix | null) => void; setColor: (k: HighlightKey | null) => void; remove: () => void; copyPath: () => void }
}): MenuEntry[] {
  return joinMenu(
    [
      c.isBus && {
        key: 'radix',
        heading: t('ctx.radix'),
        icon: Hash,
        options: [
          { key: 'default', label: t('cm.radixDefault'), title: t('ctx.radixDefaultTip'), current: c.radix === null, onSelect: () => c.act.setRadix(null) },
          ...RADIXES.map((r) => ({ key: r, label: t(`vcd.radix.${r}`), current: c.radix === r, onSelect: () => c.act.setRadix(r) })),
        ],
      },
      colorRow(c.color, c.act.setColor, true),
    ],
    [{ key: 'copy-path', icon: LinkSimple, label: t('cm.copyPath'), onSelect: c.act.copyPath }],
    c.extra,
    [{ key: 'remove', icon: MinusCircle, label: t('cm.removeSignal'), danger: true, onSelect: c.act.remove }],
  )
}

/** 눈금자와 파형 위. 구간 안이면 그 구간을, 표지 위면 그 표지를 다루는 항목이 붙는다. */
export function plotMenuItems(c: {
  inRegion: boolean
  onMarker: boolean
  canFit: boolean
  extra?: readonly MenuEntry[]
  act: {
    addMarker: () => void
    addRegion: () => void
    zoomRegion: () => void
    deleteRegion: () => void
    deleteMarker: () => void
    fit: () => void
    zoomIn: () => void
    zoomOut: () => void
  }
}): MenuEntry[] {
  return joinMenu(
    [
      !c.onMarker && { key: 'marker-add', icon: BookmarkSimple, label: t('marker.add'), shortcut: 'M', onSelect: c.act.addMarker },
      { key: 'region-add', icon: SelectionPlus, label: t('cm.regionHere'), onSelect: c.act.addRegion },
      c.inRegion && { key: 'region-zoom', icon: Selection, label: t('cm.zoomRegion'), onSelect: c.act.zoomRegion },
    ],
    [
      { key: 'fit', icon: ArrowsHorizontal, label: t('sc.fitWidth'), shortcut: 'F', disabled: !c.canFit, onSelect: c.act.fit },
      { key: 'zoom-in', icon: MagnifyingGlassPlus, label: t('sc.zoomIn'), shortcut: '+', onSelect: c.act.zoomIn },
      { key: 'zoom-out', icon: MagnifyingGlassMinus, label: t('sc.zoomOut'), shortcut: '-', onSelect: c.act.zoomOut },
    ],
    c.extra,
    [
      c.inRegion && { key: 'region-delete', icon: Trash, label: t('cm.deleteRegion'), danger: true, onSelect: c.act.deleteRegion },
      c.onMarker && { key: 'marker-delete', icon: Trash, label: t('marker.delete'), danger: true, onSelect: c.act.deleteMarker },
    ],
  )
}

/** 구간 목록의 한 줄 */
export function regionItemMenuItems(c: { color: HighlightKey; act: { goTo: () => void; rename: () => void; setColor: (k: HighlightKey) => void; delete: () => void } }): MenuEntry[] {
  return joinMenu(
    [
      { key: 'go', icon: ArrowBendDownRight, label: t('ctx.moveRegion'), onSelect: c.act.goTo },
      { key: 'rename', icon: PencilSimple, label: t('cm.rename'), onSelect: c.act.rename },
      colorRow(c.color, (k) => k && c.act.setColor(k), false),
    ],
    [{ key: 'delete', icon: Trash, label: t('cm.deleteRegion'), danger: true, onSelect: c.act.delete }],
  )
}

/** 표지 목록의 한 줄 */
export function markerItemMenuItems(c: { act: { goTo: () => void; delete: () => void } }): MenuEntry[] {
  return joinMenu(
    [{ key: 'go', icon: ArrowBendDownRight, label: t('ctx.moveMarker'), onSelect: c.act.goTo }],
    [{ key: 'delete', icon: Trash, label: t('marker.delete'), danger: true, onSelect: c.act.delete }],
  )
}
