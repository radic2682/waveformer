/**
 * 상태 표시줄 오른쪽의 보기 크기 조절: 사이클 수, 행 높이, 확대.
 * 슬라이더는 입력 칸(range)이라 방향키로도 움직이고, 눌렀을 때 초점 고리가 보인다.
 */
import { useEffect, useState } from 'react'
import { ArrowsHorizontal, MagnifyingGlassMinus, MagnifyingGlassPlus, Minus, Plus, Rows } from '@phosphor-icons/react'
import { useT } from '../../i18n/react'

export interface ZoomControlProps {
  /** 지금 확대 값, 범위, 보이는 퍼센트 */
  zoom: number
  min: number
  max: number
  percent: string
  /** 슬라이더를 쓸 수 있는가(덤프 탭은 보이는 구간 기준이라 끈다) */
  slider: boolean
  onTo: (z: number) => void
  onBy: (factor: number) => void
  onFit: () => void
  /** 맞춤 상태: 창 크기가 바뀌어도 계속 맞춘다 */
  fitOn?: boolean
  onActual: () => void
}

const STEPS = 1000

/** 확대 값을 로그 눈금 0..1000 으로 */
export function zoomToSlider(z: number, min: number, max: number): number {
  const c = Math.max(min, Math.min(max, z))
  return Math.round((Math.log(c / min) / Math.log(max / min)) * STEPS)
}

export function sliderToZoom(v: number, min: number, max: number): number {
  return min * Math.exp((v / STEPS) * Math.log(max / min))
}

export function ZoomControl({ zoom, min, max, percent, slider, onTo, onBy, onFit, fitOn = false, onActual }: ZoomControlProps) {
  const t = useT()
  return (
    <span className="ctl-group" role="group" aria-label={t('status.zoomGroup')}>
      <button type="button" className="ctl-btn" title={t('tb.zoomOutTip')} aria-label={t('tb.zoomOut')} onClick={() => onBy(1 / 1.2)}>
        <MagnifyingGlassMinus size={14} />
      </button>
      <input
        type="range"
        className="ctl-range ctl-zoom"
        min={0}
        max={STEPS}
        step={5}
        value={zoomToSlider(zoom, min, max)}
        style={{ '--fill': `${(zoomToSlider(zoom, min, max) / STEPS) * 100}%` } as React.CSSProperties}
        disabled={!slider}
        aria-label={t('status.zoomSlider')}
        title={t('status.zoomSlider')}
        onChange={(e) => onTo(sliderToZoom(Number(e.currentTarget.value), min, max))}
      />
      <button type="button" className="ctl-btn" title={t('tb.zoomInTip')} aria-label={t('tb.zoomIn')} onClick={() => onBy(1.2)}>
        <MagnifyingGlassPlus size={14} />
      </button>
      <button type="button" className="ctl-pct" title={t('tb.zoomActualTip')} onClick={onActual}>
        {percent}
      </button>
      <button type="button" className={`ctl-btn ctl-fit${fitOn ? ' on' : ''}`} aria-pressed={fitOn} title={t('tb.fitTip')} onClick={onFit}>
        <ArrowsHorizontal size={14} />
        <span>{t('status.fit')}</span>
      </button>
    </span>
  )
}

export function RowHeightControl({ px, min, max, presets, onChange }: { px: number; min: number; max: number; presets: readonly number[]; onChange: (px: number) => void }) {
  const t = useT()
  const tip = t('status.rowHeightTip', { px })
  return (
    <span className="ctl-group" title={tip}>
      <Rows size={14} className="ctl-icon" aria-hidden />
      <input
        type="range"
        className="ctl-range ctl-rowh"
        min={min}
        max={max}
        step={1}
        value={px}
        style={{ '--fill': `${((px - min) / Math.max(1, max - min)) * 100}%` } as React.CSSProperties}
        list="ctl-rowh-presets"
        aria-label={t('status.rowHeight')}
        aria-valuetext={`${px}px`}
        title={tip}
        onChange={(e) => {
          onChange(Number(e.currentTarget.value))
        }}
      />
      <datalist id="ctl-rowh-presets">
        {presets.map((p) => (
          <option key={p} value={p} />
        ))}
      </datalist>
    </span>
  )
}

export function CyclesStepper({ cycles, min, max, onChange }: { cycles: number; min: number; max: number; onChange: (n: number) => void }) {
  const t = useT()
  const [draft, setDraft] = useState(String(cycles))
  useEffect(() => setDraft(String(cycles)), [cycles])
  const commit = () => {
    const n = Math.round(Number(draft))
    if (Number.isFinite(n) && n >= min && n <= max) {
      if (n !== cycles) onChange(n)
    } else setDraft(String(cycles))
  }
  return (
    <span className="ctl-group ctl-cycles" role="group" aria-label={t('tb.cyclesGroup')} title={t('tb.cyclesTip')}>
      <button type="button" className="ctl-btn" title={t('tb.cyclesDown')} aria-label={t('tb.cyclesDown')} disabled={cycles <= min} onClick={() => onChange(cycles - 1)}>
        <Minus size={12} />
      </button>
      <input
        className="ctl-num"
        value={draft}
        inputMode="numeric"
        aria-label={t('tb.cyclesGroup')}
        onChange={(e) => setDraft(e.currentTarget.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
          else if (e.key === 'Escape') {
            setDraft(String(cycles))
            e.currentTarget.blur()
          }
        }}
      />
      <span className="ctl-unit">{t('status.cyclesUnit')}</span>
      <button type="button" className="ctl-btn" title={t('tb.cyclesUp')} aria-label={t('tb.cyclesUp')} disabled={cycles >= max} onClick={() => onChange(cycles + 1)}>
        <Plus size={12} />
      </button>
    </span>
  )
}
