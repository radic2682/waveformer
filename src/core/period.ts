/**
 * Clock periods with units. The model keeps every period in ns; units are display and input only.
 * Parsing accepts a number with an optional unit ("2.5us", "500 ns", "1e3 ps") or a frequency ("100 MHz").
 */

export const TIME_UNITS = ['ps', 'ns', 'us', 'ms', 's'] as const
export type TimeUnit = (typeof TIME_UNITS)[number]
export const FREQ_UNITS = ['Hz', 'kHz', 'MHz', 'GHz'] as const
export type FreqUnit = (typeof FREQ_UNITS)[number]

/** ns in one of each unit */
const NS_PER: Record<TimeUnit, number> = { ps: 1e-3, ns: 1, us: 1e3, ms: 1e6, s: 1e9 }
/** Hz in one of each frequency unit */
const HZ_PER: Record<FreqUnit, number> = { Hz: 1, kHz: 1e3, MHz: 1e6, GHz: 1e9 }

export const isTimeUnit = (v: unknown): v is TimeUnit => typeof v === 'string' && (TIME_UNITS as readonly string[]).includes(v)

/** What the unit looks like on screen (µs rather than us) */
export function unitLabel(u: TimeUnit): string {
  return u === 'us' ? 'µs' : u
}

/** Keep at most 6 significant digits and drop trailing zeros: 2.50000 -> "2.5", 1e-7 -> "0.0000001". */
export function trimNumber(n: number): string {
  if (!Number.isFinite(n)) return String(n)
  const s = Number(n.toPrecision(6))
  const fixed = Math.abs(s) < 1e-6 || Math.abs(s) >= 1e21 ? s.toString() : s.toFixed(Math.min(20, Math.max(0, 6 - Math.ceil(Math.log10(Math.abs(s) || 1)) + 1)))
  return fixed.includes('.') && !fixed.includes('e') ? fixed.replace(/0+$/, '').replace(/\.$/, '') : fixed
}

/** The unit that shows a period as a number from 1 up to 999.999: 500 ns, 1 µs, 2.5 ms. */
export function bestUnit(ns: number): TimeUnit {
  if (!(ns > 0)) return 'ns'
  let best: TimeUnit = 'ps'
  for (const u of TIME_UNITS) if (ns / NS_PER[u] >= 1) best = u
  return best
}

/** A period shown in a unit. The preferred unit is used while the number stays readable; otherwise the best unit. */
export function periodParts(ns: number, preferred?: TimeUnit): { value: string; unit: TimeUnit } {
  let unit = preferred ?? bestUnit(ns)
  const v = ns / NS_PER[unit]
  if (preferred && (v < 1e-3 || v >= 1e6)) unit = bestUnit(ns)
  return { value: trimNumber(ns / NS_PER[unit]), unit }
}

/** "500 ns", "1 µs" */
export function formatPeriod(ns: number, preferred?: TimeUnit): string {
  const p = periodParts(ns, preferred)
  return `${p.value} ${unitLabel(p.unit)}`
}

/** Frequency of a period: "2 MHz", "33.333 MHz", "1 GHz", "500 Hz". Zeros after the point are trimmed. */
export function formatFrequency(ns: number): string {
  const hz = 1e9 / ns
  let unit: FreqUnit = 'Hz'
  for (const u of FREQ_UNITS) if (hz / HZ_PER[u] >= 1) unit = u
  const v = hz / HZ_PER[unit]
  return `${trimNumber(Math.round(v * 1000) / 1000)} ${unit}`
}

const NUM = String.raw`[+]?(?:\d+[.,]?\d*|[.,]\d+)(?:e[+-]?\d+)?`
const RE = new RegExp(String.raw`^\s*(${NUM})\s*([a-zµμ]*)\s*$`, 'i')

function timeUnitOf(word: string): TimeUnit | null {
  switch (word.toLowerCase().replace('µ', 'u').replace('μ', 'u')) {
    case 'ps':
      return 'ps'
    case 'ns':
      return 'ns'
    case 'us':
      return 'us'
    case 'ms':
      return 'ms'
    case 's':
      return 's'
    default:
      return null
  }
}

function freqUnitOf(word: string): FreqUnit | null {
  switch (word.toLowerCase()) {
    case 'hz':
      return 'Hz'
    case 'khz':
      return 'kHz'
    case 'mhz':
      return 'MHz'
    case 'ghz':
      return 'GHz'
    default:
      return null
  }
}

/**
 * Reads a period in ns from text: a time ("2.5us"), a frequency ("100 MHz") or a bare number in `bare`
 * ("500" with bare "ns" is 500 ns; with bare "MHz" it is 500 MHz). Returns null when it is not a positive number.
 */
export function parsePeriod(text: string, bare: TimeUnit | FreqUnit = 'ns'): number | null {
  const m = RE.exec(text)
  if (!m) return null
  const n = Number(m[1]!.replace(',', '.'))
  if (!Number.isFinite(n) || n <= 0) return null
  const word = m[2]!
  const tu = word ? timeUnitOf(word) : isTimeUnit(bare) ? bare : null
  if (tu) return n * NS_PER[tu]
  const fu = word ? freqUnitOf(word) : isTimeUnit(bare) ? null : bare
  if (fu) return 1e9 / (n * HZ_PER[fu])
  return null
}

/** Rounded the way the editor stores periods: to 1e-6 ns, so 1 ps survives */
export function roundNs(ns: number): number {
  return Math.round(ns * 1e6) / 1e6
}

/** An MCP argument: a number is ns, a string may carry a unit ("2.5us", "100 MHz"). */
export function periodArg(v: number | string): number | null {
  return typeof v === 'number' ? (v > 0 ? v : null) : parsePeriod(v, 'ns')
}

/** value in a unit -> ns */
export function toNs(value: number, unit: TimeUnit): number {
  return value * NS_PER[unit]
}

/** The time unit written in text ("2.5us" -> us), or null when the text has none or names a frequency. */
export function unitOfText(text: string): TimeUnit | null {
  const m = RE.exec(text)
  return m && m[2] ? timeUnitOf(m[2]) : null
}

/** Periods the editor accepts, in ns: from 1 ps to 1 s. */
export const PERIOD_MIN_NS = 0.001
export const PERIOD_MAX_NS = 1e9
