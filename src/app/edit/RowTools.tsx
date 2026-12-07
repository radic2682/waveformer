import { useState } from 'react'
import { Minus, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ArrowCounterClockwise, Binary, Clock, Copy, Files, Folders, PencilSimple, Palette, TextT, Trash, WaveSquare, X } from '@phosphor-icons/react'
import type { RowKind } from '../../core/model'
import { Floating } from '../Floating'
import { type MenuEntry, joinMenu } from '../menu/model'
import { useT } from '../../i18n/react'
import { t } from '../../i18n'
import { getBinding as keysOf } from '../shortcuts'

export interface RowActions {
  onColor: (color: string | null) => void
  onKind: (kind: RowKind) => void
  onMove: (dir: -1 | 1) => void
  onDuplicate: () => void
  onDelete: () => void
  /** 행 밀기: 반 사이클씩 옮기고, null 이면 되돌린다 */
  onShift?: (delta: number | null) => void
  /** 고른 행 위나 아래에 칸막이를 끼운다 */
  onDivider?: (where: 'above' | 'below') => void
}

/** 여러 행을 고르면 이름 열 아래에 뜨는 줄 */
export function BulkBar({
  count,
  colors,
  canUp,
  canDown,
  actions,
  onClear,
}: {
  count: number
  colors: readonly string[]
  canUp: boolean
  canDown: boolean
  actions: RowActions
  onClear: () => void
}) {
  const t = useT()
  const [pop, setPop] = useState<{ x: number; y: number } | null>(null)
  return (
    <div className="bulk-bar" role="toolbar" aria-label={t('bulk.label')} onPointerDown={(e) => e.stopPropagation()}>
      <span className="bulk-count">{t('bulk.count', { count })}</span>
      <span className="bulk-sep" />
      <button
        type="button"
        className="bulk-btn"
        title={t('bulk.colorTip')}
        aria-label={t('bulk.color')}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          setPop({ x: r.left, y: r.top - 104 })
        }}
      >
        <Palette size={15} />
      </button>
      <button type="button" className="bulk-btn bulk-text" title={t('bulk.toBitTip')} onClick={() => actions.onKind('bit')}>
            {t('bulk.signal')}
      </button>
      <button type="button" className="bulk-btn bulk-text" title={t('bulk.toBusTip')} onClick={() => actions.onKind('bus')}>
            {t('bulk.bus')}
      </button>
      <span className="bulk-sep" />
      <button type="button" className="bulk-btn" title={t('bulk.upTip')} aria-label={t('bulk.up')} disabled={!canUp} onClick={() => actions.onMove(-1)}>
        <ArrowUp size={15} />
      </button>
      <button type="button" className="bulk-btn" title={t('bulk.downTip')} aria-label={t('bulk.down')} disabled={!canDown} onClick={() => actions.onMove(1)}>
        <ArrowDown size={15} />
      </button>
      <button type="button" className="bulk-btn" title={t('bulk.duplicateTip')} aria-label={t('bulk.duplicate')} onClick={actions.onDuplicate}>
        <Copy size={15} />
      </button>
      <button type="button" className="bulk-btn bulk-danger" title={t('bulk.deleteTip')} aria-label={t('bulk.delete')} onClick={actions.onDelete}>
        <Trash size={15} />
      </button>
      <span className="bulk-sep" />
      <button type="button" className="bulk-btn" title={t('bulk.clearTip')} aria-label={t('bulk.clear')} onClick={onClear}>
        <X size={15} weight="bold" />
      </button>
      {pop && (
        <ColorPop
          x={pop.x}
          y={pop.y}
          colors={colors}
          onPick={(c) => {
            actions.onColor(c)
            setPop(null)
          }}
          onClose={() => setPop(null)}
        />
      )}
    </div>
  )
}

/** 색 칸. y 는 상자의 아래쪽 끝이 닿을 자리(위로 펼친다). */
export function ColorPop({
  x,
  y,
  colors,
  onPick,
  onClose,
}: {
  x: number
  y: number
  colors: readonly string[]
  onPick: (color: string | null) => void
  onClose: () => void
}) {
  const t = useT()
  return (
    <Floating x={x} y={Math.max(4, y)} onClose={onClose} className="pop">
      <div className="pop-title">{t('color.line')}</div>
      <div className="swatches">
        <button type="button" className="swatch swatch-default" title={t('color.default')} aria-label={t('color.default')} onClick={() => onPick(null)} />
        {colors.map((c) => (
          <button key={c} type="button" className="swatch" style={{ background: c }} title={c} aria-label={c} onClick={() => onPick(c)} />
        ))}
      </div>
    </Floating>
  )
}

/** 이름 열에서 행을 오른쪽 클릭했을 때의 메뉴 */
export function rowMenuItems({
  count,
  canUp,
  canDown,
  actions,
  onColor,
  onGroup,
  extra,
  kind,
  onRename,
  shifted,
}: {
  count: number
  canUp: boolean
  canDown: boolean
  actions: RowActions
  onColor: () => void
  onGroup: () => void
  /** 위험 묶음 앞에 끼울 항목 */
  extra?: readonly MenuEntry[]
  /** 행 하나를 골랐을 때 그 행의 종류. 이미 그 종류인 "바꾸기"는 숨긴다. */
  kind?: RowKind
  /** 행 하나를 골랐을 때만 */
  onRename?: () => void
  /** 고른 행 중 밀린 행이 있는가("밀기 초기화"를 켠다) */
  shifted?: boolean
}): MenuEntry[] {
  const many = count > 1
  return joinMenu(
    [
      onRename && { key: 'rename', icon: PencilSimple, label: t('cm.rename'), shortcut: 'F2', onSelect: onRename },
      { key: 'duplicate', icon: Files, label: many ? t('rowMenu.duplicateN', { count }) : t('rowMenu.duplicate'), shortcut: keysOf('edit.duplicate'), onSelect: actions.onDuplicate },
      { key: 'color', icon: Palette, label: t('rowMenu.color'), onSelect: onColor },
    ],
    [
      kind !== 'divider' && kind !== 'bit' && { key: 'to-bit', icon: WaveSquare, label: t('rowMenu.toBit'), onSelect: () => actions.onKind('bit') },
      kind !== 'divider' && kind !== 'bus' && { key: 'to-bus', icon: Binary, label: t('rowMenu.toBus'), onSelect: () => actions.onKind('bus') },
      kind !== 'divider' && kind !== 'text' && { key: 'to-text', icon: TextT, label: t('rowMenu.toText'), onSelect: () => actions.onKind('text') },
      kind !== 'divider' && kind !== 'clock' && { key: 'to-clock', icon: Clock, label: t('rowMenu.toClock'), onSelect: () => actions.onKind('clock') },
    ],
    [
      { key: 'up', icon: ArrowUp, label: t('rowMenu.up'), disabled: !canUp, onSelect: () => actions.onMove(-1) },
      { key: 'down', icon: ArrowDown, label: t('rowMenu.down'), disabled: !canDown, onSelect: () => actions.onMove(1) },
      { key: 'group', icon: Folders, label: t('edit.group'), shortcut: keysOf('edit.group'), onSelect: onGroup },
    ],
    actions.onDivider && [
      { key: 'divider-above', icon: Minus, label: t('rowMenu.dividerAbove'), onSelect: () => actions.onDivider?.('above') },
      { key: 'divider-below', icon: Minus, label: t('rowMenu.dividerBelow'), onSelect: () => actions.onDivider?.('below') },
    ],
    actions.onShift && [
      { key: 'shift-left', icon: ArrowLeft, label: t('rowMenu.shiftLeft'), shortcut: 'Alt+Shift+←', onSelect: () => actions.onShift?.(-0.5) },
      { key: 'shift-right', icon: ArrowRight, label: t('rowMenu.shiftRight'), shortcut: 'Alt+Shift+→', onSelect: () => actions.onShift?.(0.5) },
      { key: 'shift-reset', icon: ArrowCounterClockwise, label: t('rowMenu.shiftReset'), disabled: !shifted, onSelect: () => actions.onShift?.(null) },
    ],
    extra,
    [{ key: 'delete', icon: Trash, label: many ? t('rowMenu.deleteN', { count }) : t('rowMenu.delete'), danger: true, onSelect: actions.onDelete }],
  )
}
