/**
 * VCD 보기 화면의 오른쪽 클릭 메뉴 항목. 편집기 쪽 `app/edit/contextMenus.ts` 와 같은 방식이다.
 * 화면 상태는 모르고 켜짐과 꺼짐 판단과 글자만 맡는다.
 */
import { t } from '../i18n'
import type { MenuEntry } from '../app/Floating'
import { joinMenu } from '../app/edit/contextMenus'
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

/** 신호 목록의 모듈 줄 */
export function scopeMenuItems(c: { open: boolean; act: { toggle: () => void; addAll: () => void } }): MenuEntry[] {
  return [
    { label: c.open ? t('group.collapse') : t('group.expand'), onSelect: c.act.toggle },
    { label: t('vcd.pick.addAll'), onSelect: c.act.addAll },
  ]
}

/** 신호 목록의 신호 줄. 이미 보이는 신호는 추가할 수 없다. */
export function varMenuItems(c: { shown: boolean; pickedCount: number; act: { add: () => void; addPicked: () => void; copyPath: () => void } }): MenuEntry[] {
  const many = c.pickedCount > 1
  return [
    many ? { label: t('vcd.pick.addN', { n: c.pickedCount }), onSelect: c.act.addPicked } : { label: t('vcd.pick.add'), disabled: c.shown, onSelect: c.act.add },
    { label: t('cm.copyPath'), onSelect: c.act.copyPath },
  ]
}

/** 보는 화면 왼쪽의 신호 줄 */
export function viewerRowMenuItems(c: {
  /** 이 줄만 따로 정한 진법. 없으면 전체 진법 */
  radix: VecRadix | null
  color: HighlightKey | null
  isBus: boolean
  act: { setRadix: (r: VecRadix | null) => void; setColor: (k: HighlightKey | null) => void; remove: () => void; copyPath: () => void }
}): MenuEntry[] {
  return joinMenu(
    c.isBus
      ? [
          { label: t('cm.radixDefault'), checked: c.radix === null, onSelect: () => c.act.setRadix(null) },
          ...RADIXES.map((r) => ({ label: t(`vcd.radix.${r}`), checked: c.radix === r, onSelect: () => c.act.setRadix(r) })),
        ]
      : null,
    [
      { label: t('vcd.noHighlight'), checked: c.color === null, onSelect: () => c.act.setColor(null) },
      ...HIGHLIGHT_KEYS.map((k) => ({ label: t(COLOR_NAME[k]), checked: c.color === k, onSelect: () => c.act.setColor(k) })),
    ],
    [{ label: t('cm.copyPath'), onSelect: c.act.copyPath }],
    [{ label: t('cm.removeSignal'), danger: true, onSelect: c.act.remove }],
  )
}

/** 눈금자와 파형 위. 구간 안이면 그 구간을, 표지 위면 그 표지를 다루는 항목이 앞에 붙는다. */
export function plotMenuItems(c: {
  inRegion: boolean
  onMarker: boolean
  canFit: boolean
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
    c.inRegion
      ? [
          { label: t('cm.zoomRegion'), onSelect: c.act.zoomRegion },
          { label: t('cm.deleteRegion'), danger: true, onSelect: c.act.deleteRegion },
        ]
      : null,
    c.onMarker ? [{ label: t('marker.delete'), danger: true, onSelect: c.act.deleteMarker }] : null,
    [
      { label: t('marker.add'), disabled: c.onMarker, hint: 'M', onSelect: c.act.addMarker },
      { label: t('cm.regionHere'), onSelect: c.act.addRegion },
    ],
    [
      { label: t('sc.fitWidth'), hint: 'F', disabled: !c.canFit, onSelect: c.act.fit },
      { label: t('sc.zoomIn'), hint: '+', onSelect: c.act.zoomIn },
      { label: t('sc.zoomOut'), hint: '-', onSelect: c.act.zoomOut },
    ],
  )
}

/** 구간 목록의 한 줄 */
export function regionItemMenuItems(c: { color: HighlightKey; act: { goTo: () => void; rename: () => void; setColor: (k: HighlightKey) => void; delete: () => void } }): MenuEntry[] {
  return joinMenu(
    [
      { label: t('cm.goTo'), onSelect: c.act.goTo },
      { label: t('cm.rename'), onSelect: c.act.rename },
    ],
    HIGHLIGHT_KEYS.map((k) => ({ label: t(COLOR_NAME[k]), checked: c.color === k, onSelect: () => c.act.setColor(k) })),
    [{ label: t('cm.deleteRegion'), danger: true, onSelect: c.act.delete }],
  )
}

/** 표지 목록의 한 줄 */
export function markerItemMenuItems(c: { act: { goTo: () => void; delete: () => void } }): MenuEntry[] {
  return [
    { label: t('cm.goTo'), onSelect: c.act.goTo },
    'sep',
    { label: t('marker.delete'), danger: true, onSelect: c.act.delete },
  ]
}
