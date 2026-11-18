/**
 * 범위 선택 위에 규칙적인 값을 채우는 패턴: 반복 패턴, N칸마다 토글, 한 번 펄스, bus 카운터.
 * 편집 단위(unit)는 한 번에 몇 반주기 칸인가: 1T 모드는 2, ½T 모드는 1.
 * 모든 함수는 순수하다. 문서를 고치지 않고 새 문서를 돌려준다.
 */
import { formatBusValue, parseBusValue } from './busvalue'
import { t } from '../i18n'
import { type Radix, type SignalRow, type Value, type WaveDoc, mapDomain, rowValues, withRowValues } from './model'
import { type Selection, clampSelection } from './selection'
import { type RepeatError, expandRepeats, hasRepeat } from './repeat'
import { repeatErrorMessage } from './repeatMsg'

/** 펼친 패턴의 최대 길이 */
const PATTERN_MAX = 200_000

export type PatternSpec =
  | { kind: 'repeat'; text: string }
  | { kind: 'toggle'; every: number; start: '0' | '1' }
  | { kind: 'pulse'; width: number; level: '0' | '1' }
  | { kind: 'counter'; start: string; step: number; every: number; radix: Radix }

export const PATTERN_KINDS: PatternSpec['kind'][] = ['repeat', 'toggle', 'pulse', 'counter']

export const DEFAULT_PATTERN: Record<PatternSpec['kind'], PatternSpec> = {
  repeat: { kind: 'repeat', text: '0110' },
  toggle: { kind: 'toggle', every: 1, start: '0' },
  pulse: { kind: 'pulse', width: 1, level: '1' },
  counter: { kind: 'counter', start: '0', step: 1, every: 1, radix: 'hex' },
}

/** 패턴 글자 하나의 뜻. bit 행은 0 1 x z 만 받는다. */
const BIT_CHARS = /^[01xz]$/i

/** 반복 패턴 글자 안의 `*N` 반복(0*3 1, (A B)*2)을 펼친 토큰 목록. 문법이 틀리면 오류. */
function patternTokens(text: string, kind: SignalRow['kind']): { tokens: string[] } | { error: RepeatError } {
  if (kind === 'bit') {
    // 공백은 반복 횟수의 끝을 나타내므로 남겨 둔다(0*3 1 은 000 다음에 1)
    const r = expandRepeats(text.replace(/,/g, ' '), { maxLength: PATTERN_MAX })
    return r.ok ? { tokens: [...r.text.replace(/\s+/g, '')] } : { error: r.error }
  }
  // bus: 값 하나가 토큰 하나. 토큰마다 글자 하나를 대신 세워 펼친 뒤 되돌린다.
  const parts = text.match(/[()]|\*\s*\d*|[^\s,()*]+/g) ?? []
  const names: string[] = []
  let proxy = ''
  for (const p of parts) {
    if (p === '(' || p === ')' || p.startsWith('*')) proxy += p.replace(/\s+/g, '')
    else {
      proxy += String.fromCodePoint(0xe000 + names.length)
      names.push(p)
    }
  }
  const r = expandRepeats(proxy, { maxLength: PATTERN_MAX })
  if (!r.ok) return { error: r.error }
  return { tokens: [...r.text].map((c) => names[c.codePointAt(0)! - 0xe000]!) }
}

/**
 * 반복 패턴을 값 목록으로 읽는다. `*N` 으로 반복할 수 있다(0*3 1 → 0001).
 * bit 행: 공백과 쉼표를 빼고 글자 하나가 한 단위(0110).
 * bus 행: 공백이나 쉼표로 나눈 토큰 하나가 한 단위(A B x). 읽을 수 없으면 null.
 */
export function parseRepeat(text: string, kind: SignalRow['kind']): Value[] | null {
  const r = patternTokens(text, kind)
  if ('error' in r || r.tokens.length === 0) return null
  if (kind === 'bit') return r.tokens.every((c) => BIT_CHARS.test(c)) ? r.tokens.map((c) => c.toLowerCase()) : null
  return r.tokens.map((t) => (t.toLowerCase() === 'x' || t.toLowerCase() === 'z' ? t.toLowerCase() : t))
}

/** `*N` 문법이 틀렸으면 그 이유(없으면 null) */
export function patternRepeatError(text: string): string | null {
  if (!hasRepeat(text)) return null
  const r = patternTokens(text, 'bus')
  return 'error' in r ? repeatErrorMessage(r.error) : null
}

function positive(n: number): number {
  return Number.isFinite(n) ? Math.max(1, Math.round(n)) : 1
}

/** 패턴이 이 값들로 올바른가(입력 칸 검사용). 올바르면 null, 아니면 이유. */
export function patternError(spec: PatternSpec): string | null {
  switch (spec.kind) {
    case 'repeat':
      return patternRepeatError(spec.text) ?? (parseRepeat(spec.text, 'bit') || parseRepeat(spec.text, 'bus') ? null : t('pattern.err.empty'))
    case 'toggle':
    case 'pulse':
      return null
    case 'counter':
      return parseBusValue(spec.start, spec.radix) === null ? t('pattern.err.start') : null
  }
}

/**
 * 행 하나가 받는 값 length 개. 이 행에 적용할 수 없으면 null(그 행은 그대로 둔다).
 * before 는 선택 범위의 원래 값이다(적용하지 않는 칸에 쓴다).
 */
export function patternValues(spec: PatternSpec, row: Pick<SignalRow, 'kind' | 'radix' | 'width'>, length: number, unit: number): Value[] | null {
  if (row.kind === 'clock') return null
  const u = positive(unit)
  const out: Value[] = []
  switch (spec.kind) {
    case 'repeat': {
      const seq = parseRepeat(spec.text, row.kind)
      if (!seq) return null
      for (let i = 0; i < length; i += 1) out.push(seq[Math.floor(i / u) % seq.length]!)
      return out
    }
    case 'toggle': {
      if (row.kind !== 'bit') return null
      const every = positive(spec.every)
      for (let i = 0; i < length; i += 1) {
        const flips = Math.floor(i / (every * u))
        out.push((flips % 2 === 0) === (spec.start === '1') ? '1' : '0')
      }
      return out
    }
    case 'pulse': {
      if (row.kind !== 'bit') return null
      const width = positive(spec.width) * u
      const base = spec.level === '1' ? '0' : '1'
      for (let i = 0; i < length; i += 1) out.push(i < width ? spec.level : base)
      return out
    }
    case 'counter': {
      if (row.kind !== 'bus') return null
      const first = parseBusValue(spec.start, spec.radix)
      if (first === null) return null
      const every = positive(spec.every)
      const step = BigInt(Math.round(Number.isFinite(spec.step) ? spec.step : 1))
      const width = Math.max(1, row.width)
      for (let i = 0; i < length; i += 1) {
        const n = first + step * BigInt(Math.floor(i / (every * u)))
        out.push(formatBusValue(n, spec.radix, width))
      }
      return out
    }
  }
}

/** 선택한 모든 행에 패턴을 채운다. 적용할 수 없는 행은 그대로 둔다. */
export function applyPattern(doc: WaveDoc, sel: Selection, spec: PatternSpec, unit: number): WaveDoc {
  const checked = clampSelection(doc, sel)
  if (!checked) return doc
  const length = checked.s1 - checked.s0
  return mapDomain(doc, checked.domainId, (domain) => {
    let changed = false
    const rows = domain.rows.map((row, i) => {
      if (i < checked.r0 || i > checked.r1 || row.kind === 'clock') return row
      const fill = patternValues(spec, row, length, unit)
      if (!fill) return row
      const all = rowValues(row, Math.max(checked.s1, row.values.length))
      let same = true
      for (let k = 0; k < length; k += 1) {
        if (all[checked.s0 + k] !== fill[k]) {
          same = false
          all[checked.s0 + k] = fill[k]!
        }
      }
      if (same) return row
      changed = true
      return withRowValues(row, all, row.breaks?.filter((b) => b <= checked.s0 || b >= checked.s1))
    })
    return changed ? { ...domain, rows } : domain
  })
}

/** 패턴을 적용할 수 있는 행이 하나라도 있는가 */
export function patternApplies(doc: WaveDoc, sel: Selection, spec: PatternSpec): boolean {
  const checked = clampSelection(doc, sel)
  if (!checked) return false
  const domain = doc.domains.find((d) => d.id === checked.domainId)
  return !!domain && domain.rows.slice(checked.r0, checked.r1 + 1).some((r) => patternValues(spec, r, 1, 1) !== null)
}
