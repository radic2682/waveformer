/**
 * The view controls of the toolbar: the cycle count stepper and the fit button.
 * They sit in `seg` frames (32 px) with 26 px controls inside, like the tool and transition shape groups.
 */
import { useEffect, useState } from 'react'
import { ArrowsHorizontal, Minus, Plus } from '@phosphor-icons/react'
import { useT } from '../../i18n/react'

export function CyclesField({ cycles, min, max, onChange }: { cycles: number; min: number; max: number; onChange: (n: number) => void }) {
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
    <div className="seg tb-cycles" role="group" aria-label={t('tb.cyclesGroup')} title={t('tb.cyclesTip')}>
      <button type="button" className="tb-cyc-btn" title={t('tb.cyclesDown')} aria-label={t('tb.cyclesDown')} disabled={cycles <= min} onClick={() => onChange(cycles - 1)}>
        <Minus size={14} />
      </button>
      <input
        className="tb-cyc-num"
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
      <span className="tb-cyc-unit">{t('status.cyclesUnit')}</span>
      <button type="button" className="tb-cyc-btn" title={t('tb.cyclesUp')} aria-label={t('tb.cyclesUp')} disabled={cycles >= max} onClick={() => onChange(cycles + 1)}>
        <Plus size={14} />
      </button>
    </div>
  )
}

export function FitButton({ on, onClick }: { on: boolean; onClick: () => void }) {
  const t = useT()
  return (
    <button type="button" className={on ? 'on' : ''} aria-pressed={on} title={t('tb.fitTip')} onClick={onClick}>
      <ArrowsHorizontal size={16} />
      <span>{t('tb.fit')}</span>
    </button>
  )
}
