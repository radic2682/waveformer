import { useEffect, useMemo, useState } from 'react'
import { RADIX_SHORT } from '../../core/busvalue'
import type { Radix, WaveDoc } from '../../core/model'
import { DEFAULT_PATTERN, type PatternSpec, applyPattern, patternApplies, patternError, patternValues } from '../../core/patterns'
import { type Selection, hasBusRow, hasBitRow, selectedRows } from '../../core/selection'
import type { MessageKey } from '../../i18n'
import { Floating } from '../Floating'
import { useT } from '../../i18n/react'

const TABS: [PatternSpec['kind'], MessageKey][] = [
  ['repeat', 'pattern.repeat'],
  ['toggle', 'pattern.toggle'],
  ['pulse', 'pattern.pulse'],
  ['counter', 'pattern.counter'],
]

/** 마지막으로 쓴 패턴. 팝오버를 다시 열어도 이어서 쓴다. */
const last: Partial<Record<PatternSpec['kind'], PatternSpec>> = {}

function num(text: string, min = 1): number {
  const n = Math.round(Number(text))
  return Number.isFinite(n) ? Math.max(min, n) : min
}

/**
 * 범위 선택에 패턴을 채우는 작은 창. 값이 바뀔 때마다 onPreview 로 적용한 모습을 알려 주고(닫으면 null),
 * 적용을 누르면 onApply 로 패턴을 넘긴다.
 */
export function PatternPopover({
  x,
  y,
  doc,
  sel,
  unit,
  onPreview,
  onApply,
  onClose,
}: {
  x: number
  y: number
  doc: WaveDoc
  sel: Selection
  /** 한 칸이 반주기 몇 칸인가(1T 는 2, ½T 는 1) */
  unit: number
  onPreview: (doc: WaveDoc | null) => void
  onApply: (spec: PatternSpec) => void
  onClose: () => void
}) {
  const t = useT()
  const rows = useMemo(() => selectedRows(doc, sel), [doc, sel])
  const busOnly = hasBusRow(doc, sel) && !hasBitRow(doc, sel)
  const radixOfRows = rows.find((r) => r.kind === 'bus' && r.radix)?.radix ?? 'hex'
  const [spec, setSpec] = useState<PatternSpec>(() => {
    const kind: PatternSpec['kind'] = busOnly ? 'counter' : 'repeat'
    const base = last[kind] ?? DEFAULT_PATTERN[kind]
    return base.kind === 'counter' ? { ...base, radix: radixOfRows } : base
  })

  const error = patternError(spec)
  const applies = error === null && patternApplies(doc, sel, spec)
  const count = rows.filter((r) => patternValues(spec, r, 1, 1) !== null).length

  useEffect(() => {
    onPreview(applies ? applyPattern(doc, sel, spec, unit) : null)
  }, [applies, doc, sel, spec, unit, onPreview])
  useEffect(() => () => onPreview(null), [onPreview])

  const change = (next: PatternSpec) => {
    last[next.kind] = next
    setSpec(next)
  }
  const pick = (kind: PatternSpec['kind']) => {
    const base = last[kind] ?? DEFAULT_PATTERN[kind]
    setSpec(base.kind === 'counter' ? { ...base, radix: last.counter?.kind === 'counter' ? base.radix : radixOfRows } : base)
  }
  const submit = () => {
    if (applies) onApply(spec)
  }

  const note =
    error ??
    (!applies
      ? spec.kind === 'counter'
        ? t('pattern.note.counterBusOnly')
        : t('pattern.note.noRows')
      : t('pattern.note.fills', { count, cells: sel.s1 - sel.s0 }))

  return (
    <Floating x={x} y={y} onClose={onClose} className="pop pe-pop">
      <div className="pop-title">{t('pattern.title')}</div>
      <div className="seg seg-wide" role="tablist" aria-label={t('pattern.kindLabel')}>
        {TABS.map(([kind, label]) => (
          <button key={kind} type="button" role="tab" aria-selected={spec.kind === kind} className={spec.kind === kind ? 'on' : ''} onClick={() => pick(kind)}>
            {t(label)}
          </button>
        ))}
      </div>

      <div className="pe-fields" onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), submit())}>
        {spec.kind === 'repeat' && (
          <label className="pe-field">
            <span>{t('pattern.pattern')}</span>
            <input
              className="pe-input pe-mono"
              value={spec.text}
              placeholder="0110"
              spellCheck={false}
              autoFocus
              onChange={(e) => change({ ...spec, text: e.target.value })}
            />
          </label>
        )}
        {spec.kind === 'toggle' && (
          <>
            <label className="pe-field">
              <span>{t('pattern.every')}</span>
              <NumberBox value={spec.every} unit={t('pattern.everyUnit')} label={t('pattern.toggleInterval')} onChange={(every) => change({ ...spec, every })} />
            </label>
            <div className="pe-field">
              <span>{t('pattern.start')}</span>
              <div className="seg" role="group" aria-label={t('pattern.startValue')}>
                <button type="button" className={spec.start === '0' ? 'on' : ''} aria-pressed={spec.start === '0'} onClick={() => change({ ...spec, start: '0' })}>
                  Low
                </button>
                <button type="button" className={spec.start === '1' ? 'on' : ''} aria-pressed={spec.start === '1'} onClick={() => change({ ...spec, start: '1' })}>
                  High
                </button>
              </div>
            </div>
          </>
        )}
        {spec.kind === 'pulse' && (
          <>
            <label className="pe-field">
              <span>{t('pattern.width')}</span>
              <NumberBox value={spec.width} unit={t('pattern.widthUnit')} label={t('pattern.pulseWidth')} onChange={(width) => change({ ...spec, width })} />
            </label>
            <div className="pe-field">
              <span>{t('pattern.level')}</span>
              <div className="seg" role="group" aria-label={t('pattern.pulseLevel')}>
                <button type="button" className={spec.level === '1' ? 'on' : ''} aria-pressed={spec.level === '1'} onClick={() => change({ ...spec, level: '1' })}>
                  High
                </button>
                <button type="button" className={spec.level === '0' ? 'on' : ''} aria-pressed={spec.level === '0'} onClick={() => change({ ...spec, level: '0' })}>
                  Low
                </button>
              </div>
            </div>
          </>
        )}
        {spec.kind === 'counter' && (
          <>
            <label className="pe-field">
              <span>{t('pattern.start')}</span>
              <input
                className="pe-input pe-mono"
                value={spec.start}
                spellCheck={false}
                autoFocus
                aria-label={t('pattern.startValue')}
                onChange={(e) => change({ ...spec, start: e.target.value })}
              />
            </label>
            <label className="pe-field">
              <span>{t('pattern.increase')}</span>
              <NumberBox value={spec.step} unit={t('pattern.increaseUnit')} label={t('pattern.increment')} min={-9999} onChange={(step) => change({ ...spec, step })} />
            </label>
            <label className="pe-field">
              <span>{t('pattern.every')}</span>
              <NumberBox value={spec.every} unit={t('pattern.everyUnit')} label={t('pattern.incrementInterval')} onChange={(every) => change({ ...spec, every })} />
            </label>
            <div className="pe-field">
              <span>{t('pattern.base')}</span>
              <div className="seg seg-radix" role="group" aria-label={t('pattern.base')}>
                {(['hex', 'dec', 'bin'] as Radix[]).map((r) => (
                  <button key={r} type="button" className={spec.radix === r ? 'on' : ''} aria-pressed={spec.radix === r} onClick={() => change({ ...spec, radix: r })}>
                    {RADIX_SHORT[r]}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
      </div>

      <div className={`pe-note${error || !applies ? ' pe-note-warn' : ''}`}>{note}</div>
      {spec.kind === 'repeat' && rows.some((r) => r.kind === 'bus') && <div className="pe-note">{t('pattern.busNote')}</div>}

      <div className="pe-actions">
        <button type="button" className="pe-btn" onClick={onClose}>
          {t('common.cancel')}
        </button>
        <button type="button" className="pe-btn pe-primary" disabled={!applies} title={t('pattern.applyTip')} onClick={submit}>
          {t('pattern.apply')}
        </button>
      </div>
    </Floating>
  )
}

function NumberBox({
  value,
  unit,
  label,
  min = 1,
  onChange,
}: {
  value: number
  unit: string
  label: string
  min?: number
  onChange: (n: number) => void
}) {
  const [draft, setDraft] = useState(String(value))
  useEffect(() => setDraft((d) => (Number(d) === value ? d : String(value))), [value])
  return (
    <span className="pe-num">
      <input
        className="pe-input pe-mono"
        value={draft}
        inputMode="numeric"
        aria-label={label}
        onChange={(e) => {
          setDraft(e.target.value)
          if (e.target.value.trim() !== '' && Number.isFinite(Number(e.target.value))) onChange(num(e.target.value, min))
        }}
        onBlur={() => setDraft(String(value))}
      />
      <span className="pe-unit">{unit}</span>
    </span>
  )
}
