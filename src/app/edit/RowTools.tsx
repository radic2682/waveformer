import { useState } from 'react'
import { ArrowDown, ArrowUp, Copy, Palette, Trash, X } from '@phosphor-icons/react'
import type { RowKind } from '../../core/model'
import { Floating, type MenuItem } from '../Floating'
import { useT } from '../../i18n/react'
import { t } from '../../i18n'

export interface RowActions {
  onColor: (color: string | null) => void
  onKind: (kind: RowKind) => void
  onMove: (dir: -1 | 1) => void
  onDuplicate: () => void
  onDelete: () => void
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
        <X size={14} weight="bold" />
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
}: {
  count: number
  canUp: boolean
  canDown: boolean
  actions: RowActions
  onColor: () => void
}): (MenuItem | 'sep')[] {
  const many = count > 1
  return [
    { label: many ? t('rowMenu.duplicateN', { count }) : t('rowMenu.duplicate'), hint: 'Ctrl+D', onSelect: actions.onDuplicate },
    { label: t('rowMenu.color'), onSelect: onColor },
    { label: t('rowMenu.toBit'), onSelect: () => actions.onKind('bit') },
    { label: t('rowMenu.toBus'), onSelect: () => actions.onKind('bus') },
    { label: t('rowMenu.toText'), onSelect: () => actions.onKind('text') },
    'sep',
    { label: t('rowMenu.up'), disabled: !canUp, onSelect: () => actions.onMove(-1) },
    { label: t('rowMenu.down'), disabled: !canDown, onSelect: () => actions.onMove(1) },
    'sep',
    { label: many ? t('rowMenu.deleteN', { count }) : t('rowMenu.delete'), danger: true, onSelect: actions.onDelete },
  ]
}
