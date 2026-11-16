import { Hand, Keyboard, LineSegment, Selection as SelectionIcon } from '@phosphor-icons/react'
import type { Grain } from '../../core/model'
import type { Tool } from '../WaveEditor'

export type HoverKind = 'cell' | 'handle' | 'color' | 'kind' | 'name' | 'insert' | 'arrow' | 'period' | 'delete' | 'addDomain' | null

/** 마우스가 올라가 있는 요소로 상태 표시줄 도움말의 종류를 정한다 */
export function hoverKindOf(target: EventTarget | null): HoverKind {
  const el = target instanceof Element ? target : null
  if (!el) return null
  if (el.closest('.nm-handle')) return 'handle'
  if (el.closest('.nm-color')) return 'color'
  if (el.closest('.nm-kind')) return 'kind'
  if (el.closest('.nm-del')) return 'delete'
  if (el.closest('.nm-name, .nm-domain')) return 'name'
  if (el.closest('.nm-period')) return 'period'
  if (el.closest('.add-domain')) return 'addDomain'
  if (el.closest('.ins-zone')) return 'insert'
  if (el.closest('.arrow-hit')) return 'arrow'
  if (el.closest('.wave-svg')) return 'cell'
  return null
}

export function hintFor(o: { tool: Tool; hover: HoverKind; shift: boolean; alt: boolean; arrowSelected: boolean }): string {
  switch (o.hover) {
    case 'handle':
      return '끌어서 행 순서를 바꿉니다.'
    case 'color':
      return '눌러서 신호 색을 바꿉니다.'
    case 'kind':
      return '눌러서 신호와 버스를 바꿉니다.'
    case 'name':
      return '눌러서 이름을 고칩니다.'
    case 'period':
      return '클럭 주기를 ns 단위로 고칩니다.'
    case 'delete':
      return '눌러서 삭제합니다.'
    case 'insert':
      return '눌러서 이 자리에 신호를 추가합니다. 버스와 클럭도 고를 수 있습니다.'
    case 'addDomain':
      return '주기가 다른 클럭 도메인을 추가합니다.'
    case 'arrow':
      return '더블클릭으로 레이블을 고치고, 우클릭으로 곡선과 직선을 바꿉니다.'
    default:
  }
  if (o.arrowSelected) return 'Del을 누르면 선택한 화살표가 삭제됩니다.'
  if (o.tool === 'select') return '끌어서 칸 범위를 고릅니다. Ctrl+C와 Ctrl+V로 복사하고 붙여넣습니다.'
  if (o.tool === 'point') return o.alt ? '전이에서 끌어 다른 전이에 놓으면 시간 치수가 생깁니다.' : '전이에서 끌어 다른 전이에 놓으면 화살표가 생깁니다. Alt+끌기는 시간 치수입니다.'
  if (o.shift) return '누른 채로 칸을 누르면 X로 칠합니다.'
  if (o.alt) return '누른 채로 칸을 누르면 Z로 칠합니다.'
  return '칸을 누르면 값이 바뀌고, 끌면 같은 값으로 칠해집니다.'
}

export function StatusBar({
  tool,
  onToggleTool,
  hint,
  onShortcuts,
  draftAt,
  grain,
  onToggleGrain,
  cycles,
  onCycles,
  domains,
  arrows,
  onArrows,
  markers,
  update,
  onUpdate,
}: {
  tool: Tool
  onToggleTool: () => void
  hint: string
  onShortcuts: () => void
  draftAt: number | null
  grain: Grain
  onToggleGrain: () => void
  cycles: number
  onCycles: () => void
  domains: number
  arrows: number
  onArrows: () => void
  markers: string | null
  /** 새 버전이 있으면 그 버전. 없으면 칩을 그리지 않는다. */
  update?: string | null
  onUpdate?: () => void
}) {
  return (
    <footer className="statusbar">
      <button type="button" className={`status-tool status-tool-${tool}`} title={tool === 'point' ? '그리기 도구로 바꿉니다 (H)' : tool === 'select' ? '그리기 도구로 바꿉니다 (H)' : '연결 도구로 바꿉니다 (P)'} onClick={onToggleTool}>
        {tool === 'hand' ? <Hand size={12} weight="bold" /> : tool === 'select' ? <SelectionIcon size={12} weight="bold" /> : <LineSegment size={12} weight="bold" />}
        {tool === 'hand' ? '그리기' : tool === 'select' ? '선택' : '연결'}
      </button>
      <span className="status-hint" title={hint}>
        {hint}
      </span>
      <button type="button" className="status-btn" title="단축키 보기 (?)" onClick={onShortcuts}>
        <Keyboard size={14} />
        단축키
      </button>
      <span className="status-sep" />
      <span className="status-meta">
        {update && (
          <button type="button" className="status-chip update" title="새 버전을 설치합니다." onClick={onUpdate}>
            <span className="status-dot update-dot" />
            새 버전 {update}
          </button>
        )}
        {draftAt !== null && (
          <span className="status-chip" title="이 컴퓨터에 임시 저장했습니다.">
            <span className="status-dot" />
            임시 저장 {clockTime(draftAt)}
          </span>
        )}
        {markers && <span className="status-chip static" title="가장 최근에 추가한 두 표지 사이의 간격입니다.">{markers}</span>}
        <button type="button" className="status-chip" title="편집 단위를 바꿉니다 (G)" onClick={onToggleGrain}>
          단위 {grain === 'full' ? '1T' : '½T'}
        </button>
        <button type="button" className="status-chip" title="사이클 수를 고칩니다." onClick={onCycles}>
          {cycles}사이클
        </button>
        {domains > 1 && <span className="status-chip static" title="클럭 도메인 수입니다.">도메인 {domains}개</span>}
        <button type="button" className="status-chip" title="연결 도구로 바꿉니다 (P)" onClick={onArrows}>
          화살표 {arrows}개
        </button>
      </span>
    </footer>
  )
}

function clockTime(ms: number): string {
  const d = new Date(ms)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`
}
