/**
 * 클럭 행 설정: 분주(1/2/4/8/16), 위상(0 또는 ½), 게이트(Low 로 붙잡는 사이클 범위 목록).
 * 비트 칩 팝오버와 서식 막대가 같이 쓴다. 고친 값은 onChange 로 한 번에 하나씩 올린다.
 */
import { useState } from 'react'
import { Plus, Trash } from '@phosphor-icons/react'
import { CLOCK_DIVS, type ClockSpec } from '../../core/model'
import { useT } from '../../i18n/react'

/** 사이클 번호 입력. 입력 중에는 글자를 그대로 두고, Enter 나 포커스를 잃을 때 값을 올린다. */
function CycleInput({ value, label, onCommit }: { value: number; label: string; onCommit: (n: number) => void }) {
  const [text, setText] = useState(String(value))
  const [seen, setSeen] = useState(value)
  if (seen !== value) {
    setSeen(value)
    setText(String(value))
  }
  const commit = () => {
    const n = Number(text)
    if (Number.isFinite(n) && n >= 0 && n !== value) onCommit(Math.round(n * 2) / 2)
    else setText(String(value))
  }
  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={label}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
      }}
    />
  )
}

export function ClockSettings({ spec, cycles, onChange }: { spec: ClockSpec; cycles: number; onChange: (patch: Partial<ClockSpec>) => void }) {
  const tr = useT()
  const setGate = (i: number, g: [number, number]) => onChange({ gates: spec.gates.map((x, k) => (k === i ? g : x)) })
  const addGate = () => {
    const start = spec.gates.length ? Math.min(cycles - 1, spec.gates[spec.gates.length - 1]![1]) : 0
    onChange({ gates: [...spec.gates, [start, Math.min(cycles, start + 2)]] })
  }
  return (
    <div className="clk-set">
      <div className="pop-title pop-title-gap" title={tr('clock.divTip')}>
        {tr('clock.div')}
      </div>
      <div className="seg seg-wide">
        {CLOCK_DIVS.map((n) => (
          <button key={n} type="button" className={spec.div === n ? 'on' : ''} onClick={() => onChange({ div: n })}>
            {`÷${n}`}
          </button>
        ))}
      </div>
      <div className="pop-title pop-title-gap" title={tr('clock.phaseTip')}>
        {tr('clock.phase')}
      </div>
      <div className="seg seg-wide">
        <button type="button" className={spec.phase === 0 ? 'on' : ''} onClick={() => onChange({ phase: 0 })}>
          0
        </button>
        <button type="button" className={spec.phase === 0.5 ? 'on' : ''} onClick={() => onChange({ phase: 0.5 })}>
          ½T
        </button>
      </div>
      <div className="pop-title pop-title-gap" title={tr('clock.gatesTip')}>
        {tr('clock.gates')}
      </div>
      <div className="clk-gates">
        {spec.gates.length === 0 && <span className="clk-none">{tr('clock.gateNone')}</span>}
        {spec.gates.map((g, i) => (
          <div className="clk-gate" key={`${i}:${g[0]}:${g[1]}`}>
            <CycleInput value={g[0]} label={tr('clock.gateFrom')} onCommit={(n) => setGate(i, [n, Math.max(n + 0.5, g[1])])} />
            <span>~</span>
            <CycleInput value={g[1]} label={tr('clock.gateTo')} onCommit={(n) => setGate(i, [g[0], Math.max(g[0] + 0.5, n)])} />
            <button type="button" className="icon-btn" title={tr('clock.gateRemove')} onClick={() => onChange({ gates: spec.gates.filter((_, k) => k !== i) })}>
              <Trash size={13} />
            </button>
          </div>
        ))}
        <button type="button" className="clk-add" onClick={addGate}>
          <Plus size={10} weight="bold" /> {tr('clock.gateAdd')}
        </button>
      </div>
    </div>
  )
}
