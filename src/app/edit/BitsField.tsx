import { useEffect, useState } from 'react'
import { useT } from '../../i18n/react'
import { MAX_BITS, clampBits } from '../../core/rowbits'

/**
 * 비트 수 칸. 1 은 신호, 2 이상은 버스다. 글자를 치는 동안에는 바꾸지 않고(1 을 치고 6 을 치는 사이에
 * 신호로 바뀌어 값이 사라지지 않게) Enter 나 칸을 벗어날 때 확정한다. 화살표 단추는 바로 확정한다.
 */
export function BitsField({ value, onCommit }: { value: number; onCommit: (bits: number) => void }) {
  const tr = useT()
  const [draft, setDraft] = useState(String(value))
  useEffect(() => setDraft(String(value)), [value])
  const commit = (text: string) => {
    const n = clampBits(Number(text))
    setDraft(String(n))
    if (n !== value) onCommit(n)
  }
  return (
    <label className="pop-field">
      <span>{tr('rowType.bits')}</span>
      <input
        type="number"
        min={1}
        max={MAX_BITS}
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value)
          // 화살표 단추나 휠로 바꾼 값은 글자를 친 것이 아니므로 바로 확정한다
          const type = (e.nativeEvent as InputEvent).inputType
          if (!type || type === 'insertReplacementText') commit(e.target.value)
        }}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Enter') commit((e.target as HTMLInputElement).value)
          if (e.key === 'Escape') setDraft(String(value))
        }}
      />
    </label>
  )
}
