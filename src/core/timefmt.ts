/** Time text for a dump: ticks with a unit that fits their size (12.5 ns, 3 µs). Pure. */

/** 1, 2, 5 × 10^k 중 raw 이상인 가장 작은 값 */
export function niceStep(raw: number): number {
  if (!(raw > 0)) return 1
  const exp = Math.floor(Math.log10(raw))
  const f = raw / Math.pow(10, exp)
  const m = f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10
  return m * Math.pow(10, exp)
}

const UNITS: { name: string; seconds: number }[] = [
  { name: 's', seconds: 1 },
  { name: 'ms', seconds: 1e-3 },
  { name: 'µs', seconds: 1e-6 },
  { name: 'ns', seconds: 1e-9 },
  { name: 'ps', seconds: 1e-12 },
  { name: 'fs', seconds: 1e-15 },
]

export interface UnitChoice {
  name: string
  seconds: number
}

/** 값 크기(초)에 어울리는 단위 */
export function unitFor(seconds: number): UnitChoice {
  const a = Math.abs(seconds)
  for (const u of UNITS) if (a >= u.seconds * 0.9999999) return u
  return UNITS[UNITS.length - 1]!
}

function trimNumber(x: number, maxDecimals: number): string {
  const s = x.toFixed(maxDecimals)
  return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s
}

/** 틱을 `12.5 ns` 꼴로. unit 을 주면 그 단위로 맞춘다(눈금 글자를 모두 같은 단위로 쓸 때). */
export function formatTime(ticks: number, secondsPerTick: number, unit?: UnitChoice, decimals = 3): string {
  const sec = ticks * secondsPerTick
  const u = unit ?? unitFor(sec === 0 ? secondsPerTick : sec)
  const x = sec / u.seconds
  const v = Math.abs(x) < 1e-9 ? 0 : x
  return `${trimNumber(v, decimals)} ${u.name}`
}

/**
 * Time typed by a person, in ns: `12.5 us`, `3ms`, `0.004 s`. A bare number uses `defaultUnit`.
 * Returns null for text that is not a time.
 */
export function parseTimeNs(text: string, defaultUnit: UnitChoice): number | null {
  const m = /^\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*([a-zµμ]*)\s*$/i.exec(text)
  if (!m) return null
  const value = Number(m[1])
  if (!Number.isFinite(value)) return null
  const name = (m[2] ?? '').toLowerCase().replace('μ', 'µ').replace(/^u(?=s$)/, 'µ')
  const unit = name === '' ? defaultUnit : UNITS.find((u) => u.name.toLowerCase() === name)
  if (!unit) return null
  return value * unit.seconds * 1e9
}
