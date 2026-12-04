/**
 * 마크업 항목의 오른쪽 클릭 메뉴. docs/design/context-menus.md 를 따른다:
 * 고치기 -> 종류별 -> 순서 -> 복사 -> 지우기(맨 끝, 위험).
 * 항목을 가리키지 않은 빈 곳이면 붙여넣기와 전체 선택 같은 캔버스 메뉴가 된다.
 */
import { ArrowLineDown, ArrowLineUp, ClipboardText, Copy, CopySimple, Palette, SelectionAll, TextT, Trash, Crosshair, LineSegments, PaintBucket } from '@phosphor-icons/react'
import { t } from '../../i18n'
import type { MessageKey } from '../../i18n/ko'
import { type MarkupItem, type MarkupDash, type MarkupFill, type WaveDoc, reorderMarkup, replaceMarkup } from '../../core/model'
import { MARKUP_COLORS, MARKUP_COLOR_NAMES, calloutDefaultTip } from '../../core/markup'
import { screenRowColor } from '../../core/laneColor'
import { type MenuEntry, type MenuGroup, joinMenu } from '../menu/model'
import { getBinding as keysOf } from '../shortcuts'

export interface MarkupMenuArgs {
  /** 가리킨 항목(여럿이면 선택한 것 모두). 비면 빈 곳 메뉴. */
  items: MarkupItem[]
  /** 문서 안 마크업 개수 */
  total: number
  canPaste: boolean
  apply: (fn: (doc: WaveDoc) => WaveDoc) => void
  act: {
    edit: () => void
    duplicate: () => void
    copy: () => void
    paste: () => void
    selectAll: () => void
    remove: () => void
    clearAll: () => void
  }
}

const hasDash = (i: MarkupItem) => i.kind !== 'text'
const hasFill = (i: MarkupItem) => i.kind === 'rect' || i.kind === 'round' || i.kind === 'ellipse' || i.kind === 'text'

export function markupMenuItems(a: MarkupMenuArgs): MenuEntry[] {
  const { items, act, apply } = a
  const ids = items.map((i) => i.id)
  const patch = (fn: (i: MarkupItem) => Partial<MarkupItem>) => apply((d) => replaceMarkup(d, (d.markup ?? []).filter((m) => ids.includes(m.id)).map((m) => ({ ...m, ...fn(m) }))))

  if (items.length === 0) {
    const group: MenuGroup = [
      a.canPaste && { key: 'mk-paste', icon: ClipboardText, label: t('mk.menu.paste'), shortcut: keysOf('edit.paste'), onSelect: act.paste },
      a.total > 0 && { key: 'mk-select-all', icon: SelectionAll, label: t('mk.menu.selectAll'), shortcut: keysOf('edit.selectAll'), onSelect: act.selectAll },
    ]
    return joinMenu(group, a.total > 0 && [{ key: 'mk-clear-all', icon: Trash, label: t('mk.menu.clearAll'), danger: true, onSelect: act.clearAll }], [{ note: t('mk.menu.hint') }])
  }

  const one = items.length === 1 ? items[0]! : null
  const editGroup: MenuGroup = [
    one && (one.kind === 'text' || one.kind === 'span') && { key: 'mk-edit', icon: TextT, label: t('mk.menu.edit'), onSelect: act.edit },
    one && one.kind === 'text' && {
      key: 'mk-pointer',
      icon: Crosshair,
      label: one.points.length > 1 ? t('mk.menu.removePointer') : t('mk.menu.addPointer'),
      onSelect: () => patch((m) => ({ points: m.points.length > 1 ? [m.points[0]!] : [m.points[0]!, calloutDefaultTip(m)], head: m.points.length > 1 ? m.head : 'end' })),
    },
    { key: 'mk-duplicate', icon: CopySimple, label: t('mk.menu.duplicate'), shortcut: keysOf('edit.duplicate'), onSelect: act.duplicate },
  ]

  const colorOf = items.every((i) => i.color === items[0]!.color) ? items[0]!.color : null
  const styleGroup: MenuGroup = [
    {
      key: 'mk-color',
      heading: t('mk.color'),
      dense: true,
      icon: Palette,
      options: MARKUP_COLORS.map((c, i) => ({
        key: `mk-color-${c}`,
        label: t(`mk.color.${MARKUP_COLOR_NAMES[i]}` as MessageKey),
        swatch: c === 'text' ? 'var(--text)' : (screenRowColor(c) ?? c),
        onSelect: () => patch(() => ({ color: c })),
        current: colorOf === c,
      })),
    },
    items.some(hasDash) && {
      key: 'mk-dash',
      heading: t('mk.menuDash'),
      dense: true,
      icon: LineSegments,
      options: (['solid', 'dashed', 'dotted'] as MarkupDash[]).map((d) => ({
        key: `mk-dash-${d}`,
        label: t(`mk.menuDash.${d}` as MessageKey),
        title: t(`mk.dash.${d}` as MessageKey),
        onSelect: () => patch(() => ({ dash: d })),
        current: items.every((i) => i.dash === d),
      })),
    },
    items.some(hasFill) && {
      key: 'mk-fill',
      heading: t('mk.fill'),
      dense: true,
      icon: PaintBucket,
      options: (['none', 'tint', 'solid'] as MarkupFill[]).map((f) => ({
        key: `mk-fill-${f}`,
        label: t(`mk.fillShort.${f}` as MessageKey),
        title: t(`mk.fill.${f}` as MessageKey),
        onSelect: () => patch(() => ({ fill: f })),
        current: items.every((i) => i.fill === f),
      })),
    },
  ]

  const arrange: MenuGroup = [
    { key: 'mk-front', icon: ArrowLineUp, label: t('mk.menu.front'), onSelect: () => apply((d) => reorderMarkup(d, ids, 'front')) },
    { key: 'mk-back', icon: ArrowLineDown, label: t('mk.menu.back'), onSelect: () => apply((d) => reorderMarkup(d, ids, 'back')) },
  ]
  const copy: MenuGroup = [
    { key: 'mk-copy', icon: Copy, label: t('mk.menu.copy'), shortcut: keysOf('edit.copy'), onSelect: act.copy },
    a.canPaste && { key: 'mk-paste', icon: ClipboardText, label: t('mk.menu.paste'), shortcut: keysOf('edit.paste'), onSelect: act.paste },
  ]
  const danger: MenuGroup = [{ key: 'mk-delete', icon: Trash, label: items.length > 1 ? t('mk.menu.deleteMany') : t('mk.menu.delete'), shortcut: 'Del', danger: true, onSelect: act.remove }]
  return joinMenu(editGroup, styleGroup, arrange, copy, danger)
}
