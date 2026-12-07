/**
 * bus 값의 진법 처리. 값은 글자로 저장하고, 진법이 정해진 행은 그 진법으로 읽고 쓴다.
 * 접두어(0x, 0b)가 있으면 행 진법과 상관없이 그 진법으로 읽는다.
 */
import { type Radix, type SignalRow, type Value, type WaveDoc, mapRow, withRowValues } from './model'


export const RADIX_SHORT: Record<Radix, string> = { hex: 'hex', dec: 'dec', bin: 'bin' }

const BASE: Record<Radix, number> = { hex: 16, dec: 10, bin: 2 }
const DIGITS: Record<Radix, RegExp> = { hex: /^[0-9a-f]+$/i, dec: /^[0-9]+$/, bin: /^[01]+$/ }

/** 글자를 정수로 읽는다. 읽을 수 없으면 null. radix 가 없으면 접두어 또는 10진수만 읽는다. */
export function parseBusValue(text: string, radix?: Radix): bigint | null {
  const t = text.trim().replace(/_/g, '')
  if (t === '') return null
  const lower = t.toLowerCase()
  let r: Radix | undefined = radix
  let digits = t
  if (lower.startsWith('0x')) {
    r = 'hex'
    digits = t.slice(2)
  } else if (lower.startsWith('0b') && radix !== 'hex') {
    r = 'bin'
    digits = t.slice(2)
  } else if (!r) {
    r = 'dec'
  }
  if (!DIGITS[r].test(digits)) return null
  let n = 0n
  const base = BigInt(BASE[r])
  for (const ch of digits.toLowerCase()) n = n * base + BigInt(parseInt(ch, 16))
  return n
}

/** 폭에 맞춰 자리를 채운 글자. hex 는 대문자. */
export function formatBusValue(n: bigint, radix: Radix, width: number): Value {
  if (n < 0n) n = 0n
  const w = Math.max(1, Math.round(width))
  const mask = (1n << BigInt(w)) - 1n
  const v = n & mask
  if (radix === 'dec') return v.toString(10)
  if (radix === 'hex') return v.toString(16).toUpperCase().padStart(Math.ceil(w / 4), '0')
  return v.toString(2).padStart(w, '0')
}

const DISPLAY_CACHE = new Map<string, Value>()
const DISPLAY_CACHE_MAX = 20000

/** 칸에 보일 글자. 읽을 수 없는 값(x, z, 문자열)은 그대로 둔다. */
export function displayBusValue(value: Value, radix: Radix | undefined, width: number): Value {
  if (!radix || value === 'x' || value === 'z') return value
  // the same few values come back on every redraw of a long row, so the bigint round trip is kept
  const key = `${radix}|${width}|${value}`
  const hit = DISPLAY_CACHE.get(key)
  if (hit !== undefined) return hit
  const n = parseBusValue(value, radix)
  const out = n === null ? value : formatBusValue(n, radix, width)
  if (DISPLAY_CACHE.size >= DISPLAY_CACHE_MAX) DISPLAY_CACHE.clear()
  DISPLAY_CACHE.set(key, out)
  return out
}

/** 행의 진법을 바꾸고 읽을 수 있는 값은 새 진법 글자로 바꾼다. radix 가 null 이면 입력한 그대로로 돌린다. */
export function setBusRadix(doc: WaveDoc, rowId: string, radix: Radix | null): WaveDoc {
  return mapRow(doc, rowId, (row) => {
    if (row.kind !== 'bus') return row
    const old = row.radix ?? null
    if (old === radix) return row
    const next: SignalRow = { ...row }
    if (radix) next.radix = radix
    else delete next.radix
    if (radix) return withRowValues(next, row.values.map((v) => convert(v, old, radix, row.width)))
    return next
  })
}

function convert(v: Value, from: Radix | null, to: Radix, width: number): Value {
  if (v === 'x' || v === 'z') return v
  const n = parseBusValue(v, from ?? undefined)
  return n === null ? v : formatBusValue(n, to, width)
}

/** 입력한 값을 행의 진법 글자로 정리한다(읽을 수 없으면 그대로). */
export function normalizeForRow(text: Value, row: Pick<SignalRow, 'radix' | 'width'>): Value {
  if (!row.radix || text === 'x' || text === 'z') return text
  const n = parseBusValue(text, row.radix)
  return n === null ? text : formatBusValue(n, row.radix, row.width)
}

/**
 * 값 하나를 step 만큼 올린다.
 * 숫자로 읽히면 진법 그대로 올리고(진법이 없으면 쓴 모양 그대로: 0x1F, 0b101, 007),
 * 아니면 끝의 10진수 덩어리를 올린다(A0 → A1). 올릴 수 없으면 null.
 */
export function incrementValue(text: Value, step: number, radix?: Radix, width = 8): Value | null {
  const t = text.trim()
  if (t === '' || t === 'x' || t === 'z') return null
  const big = BigInt(step)
  const n = parseBusValue(t, radix)
  if (n !== null) {
    const lower = t.toLowerCase()
    if (radix) return formatBusValue(n + big, radix, width)
    if (lower.startsWith('0x')) return `0x${(n + big < 0n ? 0n : n + big).toString(16).toUpperCase().padStart(t.length - 2, '0')}`
    if (lower.startsWith('0b')) return `0b${(n + big < 0n ? 0n : n + big).toString(2).padStart(t.length - 2, '0')}`
    return (n + big < 0n ? 0n : n + big).toString(10).padStart(t.length, '0')
  }
  const m = /^(.*?)(\d+)$/.exec(t)
  if (!m) return null
  const next = BigInt(m[2]!) + big
  return `${m[1]}${(next < 0n ? 0n : next).toString(10).padStart(m[2]!.length, '0')}`
}
