import { useState } from 'react'
import { ArrowDown, ArrowUp, Copy, Palette, Trash, X } from '@phosphor-icons/react'
import type { RowKind } from '../../core/model'
import { Floating, type MenuItem } from '../Floating'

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
  const [pop, setPop] = useState<{ x: number; y: number } | null>(null)
  return (
    <div className="bulk-bar" role="toolbar" aria-label="고른 행" onPointerDown={(e) => e.stopPropagation()}>
      <span className="bulk-count">{count}개 행</span>
      <span className="bulk-sep" />
      <button
        type="button"
        className="bulk-btn"
        title="고른 행의 색을 바꿉니다."
        aria-label="색"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          setPop({ x: r.left, y: r.top - 104 })
        }}
      >
        <Palette size={15} />
      </button>
      <button type="button" className="bulk-btn bulk-text" title="고른 행을 신호로 바꿉니다." onClick={() => actions.onKind('bit')}>
        신호
      </button>
      <button type="button" className="bulk-btn bulk-text" title="고른 행을 버스로 바꿉니다." onClick={() => actions.onKind('bus')}>
        버스
      </button>
      <span className="bulk-sep" />
      <button type="button" className="bulk-btn" title="위로 옮깁니다." aria-label="위로" disabled={!canUp} onClick={() => actions.onMove(-1)}>
        <ArrowUp size={15} />
      </button>
      <button type="button" className="bulk-btn" title="아래로 옮깁니다." aria-label="아래로" disabled={!canDown} onClick={() => actions.onMove(1)}>
        <ArrowDown size={15} />
      </button>
      <button type="button" className="bulk-btn" title="복제합니다 (Ctrl+D)" aria-label="복제" onClick={actions.onDuplicate}>
        <Copy size={15} />
      </button>
      <button type="button" className="bulk-btn bulk-danger" title="고른 행을 삭제합니다." aria-label="삭제" onClick={actions.onDelete}>
        <Trash size={15} />
      </button>
      <span className="bulk-sep" />
      <button type="button" className="bulk-btn" title="선택을 풉니다 (Esc)" aria-label="선택 풀기" onClick={onClear}>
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
  return (
    <Floating x={x} y={Math.max(4, y)} onClose={onClose} className="pop">
      <div className="pop-title">선 색</div>
      <div className="swatches">
        <button type="button" className="swatch swatch-default" title="기본색" aria-label="기본색" onClick={() => onPick(null)} />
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
    { label: many ? `${count}개 행 복제` : '행 복제', hint: 'Ctrl+D', onSelect: actions.onDuplicate },
    { label: '색 바꾸기…', onSelect: onColor },
    { label: '신호로 바꾸기', onSelect: () => actions.onKind('bit') },
    { label: '버스로 바꾸기', onSelect: () => actions.onKind('bus') },
    'sep',
    { label: '위로', disabled: !canUp, onSelect: () => actions.onMove(-1) },
    { label: '아래로', disabled: !canDown, onSelect: () => actions.onMove(1) },
    'sep',
    { label: many ? `${count}개 행 삭제` : '행 삭제', danger: true, onSelect: actions.onDelete },
  ]
}
