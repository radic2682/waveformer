import { CaretDown } from '@phosphor-icons/react'
import { useEffect, useRef, useState } from 'react'
import { type TimeUnit, PERIOD_MAX_NS, PERIOD_MIN_NS, TIME_UNITS, formatFrequency, parsePeriod, periodParts, roundNs, toNs, unitLabel, unitOfText } from '../../core/period'
import { ContextMenu } from '../menu/ContextMenu'
import { type MenuEntry, menuLabel } from '../menu/model'
import { useT } from '../../i18n/react'

export interface PeriodChange {
  period: number
  /** the unit to show from now on (remembered per domain) */
  periodUnit?: TimeUnit
}

const inRange = (ns: number | null): ns is number => ns !== null && ns >= PERIOD_MIN_NS && ns <= PERIOD_MAX_NS

/** A text box that commits on Enter or blur and reverts on Escape. */
function CommitInput({ value, onCommit, label, title, className, style }: { value: string; onCommit: (text: string) => boolean; label: string; title?: string; className: string; style?: React.CSSProperties }) {
  const [draft, setDraft] = useState(value)
  useEffect(() => setDraft(value), [value])
  const commit = () => {
    if (draft.trim() === value) return
    if (!onCommit(draft)) setDraft(value)
  }
  return (
    <input
      className={className}
      value={draft}
      aria-label={label}
      title={title}
      inputMode="decimal"
      spellCheck={false}
      style={style}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
        if (e.key === 'Escape') {
          setDraft(value)
          ;(e.target as HTMLInputElement).blur()
        }
      }}
    />
  )
}

/**
 * The period of a domain on its header line: a number, a unit menu (ps, ns, µs, ms, s) and, for a clocked
 * domain, the frequency after a dot. Both the period and the frequency can be typed, with units.
 * The document keeps ns; the unit last chosen is remembered per domain for display.
 */
export function PeriodField({ period, periodUnit, clocked, onChange }: { period: number; periodUnit?: TimeUnit; clocked: boolean; onChange: (c: PeriodChange) => void }) {
  const t = useT()
  const parts = periodParts(period, periodUnit)
  const btnRef = useRef<HTMLButtonElement>(null)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)

  const commitNumber = (text: string): boolean => {
    const ns = parsePeriod(text, parts.unit)
    if (!inRange(ns)) return false
    const unit = unitOfText(text)
    onChange({ period: roundNs(ns), ...(unit ? { periodUnit: unit } : {}) })
    return true
  }
  const commitFreq = (text: string): boolean => {
    const ns = parsePeriod(text, 'MHz')
    if (!inRange(ns)) return false
    onChange({ period: roundNs(ns) })
    return true
  }
  // choosing a unit applies it to the number in the box
  const pickUnit = (u: TimeUnit) => {
    const n = Number(parts.value)
    const ns = toNs(n, u)
    if (Number.isFinite(n) && inRange(ns)) onChange({ period: roundNs(ns), periodUnit: u })
    else onChange({ period, periodUnit: u })
  }
  const entries: MenuEntry[] = TIME_UNITS.map((u) => ({ key: u, label: unitLabel(u), current: u === parts.unit, onSelect: () => pickUnit(u) }))
  const freq = clocked ? formatFrequency(period) : null

  return (
    <>
      <span className="nm-period" title={clocked ? t('domain.periodTip') : t('domain.gridTip')}>
        <CommitInput
          className="nm-period-num"
          label={clocked ? t('fb.period') : t('domain.gridStep')}
          value={parts.value}
          onCommit={commitNumber}
          // grows with the text: up to 7 digits and a decimal point stay visible
          style={{ width: `calc(${Math.max(4, parts.value.length + 1)}ch + 8px)` }}
        />
        <button
          ref={btnRef}
          type="button"
          className="nm-unit"
          title={t('domain.unitTip')}
          aria-label={t('domain.unitTip')}
          aria-haspopup="menu"
          aria-expanded={menu !== null}
          onClick={() => {
            const r = btnRef.current!.getBoundingClientRect()
            setMenu({ x: r.left, y: r.bottom + 4 })
          }}
        >
          {unitLabel(parts.unit)}
          <CaretDown size={9} weight="bold" />
        </button>
      </span>
      {freq !== null && (
        <>
          <span className="nm-dot" aria-hidden="true">·</span>
          <CommitInput className="nm-freq" label={t('domain.frequency')} title={t('domain.frequencyTip')} value={freq} onCommit={commitFreq} style={{ width: `calc(${freq.length}ch + 14px)` }} />
        </>
      )}
      {menu && <ContextMenu x={menu.x} y={menu.y} label={menuLabel(t('domain.unit'))} autoFocus entries={entries} onClose={() => setMenu(null)} />}
    </>
  )
}
