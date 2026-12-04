import { Eye, Keyboard } from '@phosphor-icons/react'
import type { ToolDef } from '../toolDefs'
import { MODE_ARROW, MODE_COPY_FORMAT, TOOL_EDIT, TOOL_MARKUP, TOOL_SELECT } from '../toolDefs'
import type { Tool } from '../WaveEditor'
import { t } from '../../i18n'
import { useT } from '../../i18n/react'
import type { StatusChipId } from './statusItems'
import { CyclesStepper, RowHeightControl, ZoomControl, type ZoomControlProps } from './StatusControls'
import { MAX_CYCLES, MIN_CYCLES } from '../../core/model'

export type HoverKind = 'cell' | 'handle' | 'color' | 'kind' | 'name' | 'insert' | 'arrow' | 'period' | 'delete' | 'addDomain' | 'overview' | null

/** 마우스가 올라가 있는 요소로 상태 표시줄 도움말의 종류를 정한다 */
export function hoverKindOf(target: EventTarget | null): HoverKind {
  const el = target instanceof Element ? target : null
  if (!el) return null
  if (el.closest('.overview')) return 'overview'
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
      return t('hint.handle')
    case 'color':
      return t('hint.color')
    case 'kind':
      return t('hint.kind')
    case 'name':
      return t('hint.name')
    case 'period':
      return t('hint.period')
    case 'delete':
      return t('hint.delete')
    case 'insert':
      return t('hint.insert')
    case 'addDomain':
      return t('hint.addDomain')
    case 'overview':
      return t('hint.overview')
    case 'arrow':
      return t('hint.arrow')
    default:
  }
  if (o.arrowSelected) return t('hint.arrowSelected')
  if (o.tool === 'select') return t('hint.select')
  if (o.tool === 'painter') return t('ed.hint.painter')
  if (o.tool === 'markup') return t('ed.hint.markup')
  if (o.tool === 'link') return o.alt ? t('hint.pointAlt') : t('hint.point')
  if (o.shift) return t('hint.shift')
  if (o.alt) return t('hint.alt')
  return t('hint.draw')
}

export function StatusBar({
  tool,
  onToggleTool,
  hint,
  onShortcuts,
  draftAt,
  cycles,
  onCyclesChange,
  zoomCtl,
  rowHeight,
  domains,
  arrows,
  onArrows,
  markers,
  update,
  onUpdate,
  viewMode = false,
  extra,
  chips = ['cycles', 'domains', 'arrows'],
  span,
  shown = 0,
}: {
  tool: Tool
  onToggleTool: () => void
  hint: string
  onShortcuts: () => void
  draftAt: number | null
  cycles: number
  onCyclesChange: (n: number) => void
  /** 오른쪽 끝의 확대 조절. 없으면(시작 화면 등) 그리지 않는다. */
  zoomCtl?: ZoomControlProps
  rowHeight?: { px: number; min: number; max: number; presets: readonly number[]; onChange: (px: number) => void }
  domains: number
  arrows: number
  onArrows: () => void
  markers: string | null
  /** 새 버전이 있으면 그 버전. 없으면 칩을 그리지 않는다. */
  update?: string | null
  onUpdate?: () => void
  /** 보기 모드가 켜져 있으면 알약을 보인다. 누르면 끈다. */
  viewMode?: boolean
  /** more chips for the right side (the status of a dump) */
  extra?: React.ReactNode
  /** which counters to show (a dump shows its time range and signal count, a diagram its step, cycles and arrows) */
  chips?: StatusChipId[]
  span?: string
  shown?: number
}) {
  const t = useT()
  return (
    <footer className="statusbar">
      <button type="button" className={`status-tool status-tool-${tool}`} title={tool === 'select' ? t('status.toEditTip') : t('status.toSelectTip')} onClick={onToggleTool}>
        <ToolChipBody def={tool === 'select' ? TOOL_SELECT : tool === 'painter' ? MODE_COPY_FORMAT : tool === 'link' ? MODE_ARROW : tool === 'markup' ? TOOL_MARKUP : TOOL_EDIT} />
      </button>
      <span className="status-hint" title={hint}>
        {hint}
      </span>
      <button type="button" className="status-btn" title={t('status.shortcutsTip')} onClick={onShortcuts}>
        <Keyboard size={14} />
        {t('status.shortcuts')}
      </button>
      <span className="status-sep" />
      <span className="status-meta">
        {update && (
          <button type="button" className="status-chip update" title={t('status.updateTip')} onClick={onUpdate}>
            <span className="status-dot update-dot" />
            {t('status.update', { version: update })}
          </button>
        )}
        {extra}
        {viewMode && (
          <span className="status-chip view-pill static" title={t('status.viewModeTip')}>
            <Eye size={12} weight="bold" />
            {t('status.viewMode')}
          </span>
        )}
        {draftAt !== null && (
          <span className="status-chip status-drop-1" title={t('status.draftTip')}>
            <span className="status-dot" />
            {t('status.draft', { time: clockTime(draftAt) })}
          </span>
        )}
        {markers && <span className="status-chip static status-drop-2" title={t('status.markersTip')}>{markers}</span>}
        {chips.includes('span') && <span className="status-chip static">{t('status.span', { span: span ?? '' })}</span>}
        {chips.includes('shown') && <span className="status-chip static">{t('status.shown', { n: shown })}</span>}
        {chips.includes('domains') && domains > 1 && <span className="status-chip static" title={t('status.domainsTip')}>{t('status.domains', { n: domains })}</span>}
        {chips.includes('arrows') && (
          <button type="button" className="status-chip" title={t('status.toEditTip')} onClick={onArrows}>
            {t('status.arrows', { n: arrows })}
          </button>
        )}
      </span>
      {(chips.includes('cycles') || rowHeight || zoomCtl) && (
        <span className="status-controls">
          {chips.includes('cycles') && <CyclesStepper cycles={cycles} min={MIN_CYCLES} max={MAX_CYCLES} onChange={onCyclesChange} />}
          {rowHeight && <RowHeightControl {...rowHeight} />}
          {zoomCtl && <ZoomControl {...zoomCtl} />}
        </span>
      )}
    </footer>
  )
}

function clockTime(ms: number): string {
  const d = new Date(ms)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`
}

function ToolChipBody({ def }: { def: ToolDef }) {
  const t = useT()
  const Icon = def.icon
  return (
    <>
      <Icon size={14} weight="bold" />
      {t(def.label)}
    </>
  )
}
