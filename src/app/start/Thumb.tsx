import { screenRowColor } from '../../core/laneColor'
import { type WaveDoc, hasClock, rowValues, slotCount } from '../../core/model'

const W = 200
const H = 44
const MAX_ROWS = 6

interface Lane {
  kind: 'bit' | 'bus'
  values: string[]
  clock: boolean
  color: string | null
}

function lanes(doc: WaveDoc): Lane[] {
  const out: Lane[] = []
  for (const d of doc.domains) {
    const n = slotCount(doc, d)
    if (hasClock(d)) out.push({ kind: 'bit', values: Array.from({ length: n }, (_, i) => (i % 2 === 0 ? '1' : '0')), clock: true, color: null })
    for (const r of d.rows) out.push({ kind: r.kind === 'bit' || r.kind === 'clock' ? 'bit' : 'bus', values: rowValues(r, n), clock: r.kind === 'clock', color: r.color })
  }
  return out.slice(0, MAX_ROWS)
}

/** 문서를 아주 작게 그린 미리보기. 시작 화면의 예제 카드에서 쓴다. */
export function Thumb({ doc }: { doc: WaveDoc }) {
  const rows = lanes(doc)
  const rowH = H / Math.max(rows.length, 1)
  const pad = Math.min(3, rowH * 0.22)
  return (
    <svg className="thumb" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
      {rows.map((lane, ri) => {
        const n = lane.values.length
        const dx = W / n
        const top = ri * rowH + pad
        const bot = (ri + 1) * rowH - pad
        const mid = (top + bot) / 2
        const stroke = lane.clock ? 'var(--clock)' : (screenRowColor(lane.color) ?? 'var(--wave)')
        if (lane.kind === 'bit') {
          let d = ''
          let prev: string | null = null
          lane.values.forEach((v, i) => {
            const y = v === '1' ? top : v === '0' ? bot : mid
            const x = i * dx
            d += prev === null ? `M${x},${y}` : prev === y.toString() ? '' : `L${x},${prev}L${x},${y}`
            d += `L${x + dx},${y}`
            prev = y.toString()
          })
          return <path key={ri} d={d} fill="none" stroke={stroke} strokeWidth={1} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        }
        const runs: { v: string; a: number; b: number }[] = []
        lane.values.forEach((v, i) => {
          const last = runs[runs.length - 1]
          if (last && last.v === v) last.b = i + 1
          else runs.push({ v, a: i, b: i + 1 })
        })
        return (
          <g key={ri} fill="none" stroke={stroke} strokeWidth={1} vectorEffect="non-scaling-stroke" strokeLinejoin="round">
            {runs.map((r, k) => {
              const x0 = r.a * dx
              const x1 = r.b * dx
              if (r.v === 'x' || r.v === 'z') return <path key={k} d={`M${x0},${mid}L${x1},${mid}`} opacity={0.35} strokeDasharray="2 2" vectorEffect="non-scaling-stroke" />
              const s = Math.min(1.6, (x1 - x0) / 3)
              return <path key={k} d={`M${x0 + s},${mid}L${x0 + s * 2},${top}L${x1 - s * 2},${top}L${x1 - s},${mid}L${x1 - s * 2},${bot}L${x0 + s * 2},${bot}Z`} vectorEffect="non-scaling-stroke" />
            })}
          </g>
        )
      })}
    </svg>
  )
}
