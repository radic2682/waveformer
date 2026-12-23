/**
 * WaveDrom(WaveJSON) 변환.
 *
 * 저장 파일은 그대로 WaveDrom 에서 열리는 WaveJSON 이고, WaveDrom 이 모르는 `waveformer`
 * 키에 우리 문서 원본을 함께 넣는다. 다시 열 때 WaveJSON 부분이 원본에서 만든 것과
 * 같으면 원본을 쓰고(색·정확한 클럭 주기까지 복원), 누가 WaveDrom 쪽에서 고쳤으면
 * WaveJSON 을 해석해 가져온다.
 */
import JSON5 from 'json5'
import {
  type Anchor,
  type Arrow,
  type ClockSpec,
  MAX_CLOCK_DIV,
  normalizeClock,
  type Dimension,
  type Domain,
  type Gap,
  type SignalRow,
  type Value,
  DOC_VERSION,
  type WaveDoc,
  clockRowId,
  coerceDoc,
  clockOf,
  hasClock,
  isClockRowId,
  MAX_CYCLES,
  newId,
  normalizeBreaks,
  newRow,
  normalizeShift,
  packDoc,
  type RowGroup,
  rowValues,
  slotCount,
  transitions,
  trimDoc,
} from './model'
import { t } from '../i18n'
import { MAX_GROUP_DEPTH, nestByGroups, repairGroups } from './groups'
import { dimText, dimsOf } from './annotations'
import { domainGapBoundaries, rowGapBoundaries } from './gaps'
import { compressRepeats, expandWaveData, hasRepeat } from './repeat'
import { repeatDataMessage } from './repeatMsg'

type WaveSignal = { name: string; wave: string; data?: string[]; node?: string; period?: number; phase?: number }
type WaveItem = WaveSignal | Record<string, never> | WaveGroup
type WaveGroup = [string, ...WaveItem[]]

export interface WaveJson {
  signal: WaveItem[]
  edge?: string[]
  config?: Record<string, unknown>
  waveformer?: { version: number; doc: WaveDoc }
}

/* ── 내보내기 ───────────────────────────────────────────────────────── */

const NODE_CHARS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'

function gcd(a: number, b: number): number {
  while (b) [a, b] = [b, a % b]
  return a
}

/**
 * 클럭 행을 WaveDrom 클럭 글자(p, n, l)로 쓸 수 있으면 그 글자와, 글자 하나가 몇 사이클인지(mult).
 * 분주만 있는 행은 p(또는 n) 하나 뒤에 점을 붙이고 period 를 div 배로 한다. div 1 이고 게이트가 사이클 단위면 게이트 사이클을 l 로 쓴다.
 * 그 밖(반 칸 위상, 분주+게이트 등)은 null — 값을 그대로 펼쳐 내보낸다.
 */
export function clockWave(r: SignalRow, cycles: number): { wave: string; mult: number } | null {
  const c = clockOf(r)
  const letter = c.phase === 0 ? 'p' : c.phase * 2 === c.div ? 'n' : null
  if (!letter) return null
  if (c.gates.length === 0) return { wave: letter + '.'.repeat(Math.max(0, Math.ceil(cycles / c.div) - 1)), mult: c.div }
  if (c.div !== 1 || c.gates.some(([a, b]) => a % 1 !== 0 || b % 1 !== 0)) return null
  const chars = new Array<string>(cycles).fill(letter)
  for (const [a, b] of c.gates) for (let i = a; i < Math.min(b, cycles); i += 1) chars[i] = 'l'
  return { wave: compress(chars), mult: 1 }
}

/** 반주기 전이가 하나라도 있으면 글자 하나 = 반주기로 내보낸다. 없으면 글자 하나 = 한 사이클. */
function needsHalf(doc: WaveDoc): boolean {
  for (const d of doc.domains) {
    const n = slotCount(doc, d)
    for (const r of d.rows) {
      if (r.kind === 'clock' && clockWave(r, Math.ceil(n / 2))) continue
      if (transitions(rowValues(r, n), r.breaks).some((b) => b % 2 === 1)) return true
    }
  }
  for (const a of [...doc.arrows, ...dimsOf(doc)]) {
    for (const end of [a.from, a.to]) if (!isClockRowId(end.rowId) && end.b % 2 === 1) return true
  }
  return false
}

/** 도메인마다 글자 하나가 몇 기본 단위인지. 정확한 공약수가 너무 잘면 가장 짧은 단위로 근사한다. */
function unitFactors(doc: WaveDoc, half: boolean): number[] {
  const units = doc.domains.map((d) => Math.max(1, Math.round((half ? d.period / 2 : d.period) * 1000)))
  const g = units.reduce((a, b) => gcd(a, b))
  const exact = units.map((u) => u / g)
  if (Math.max(...exact) <= 16) return exact
  const min = Math.min(...units)
  return units.map((u) => Math.max(1, Math.round(u / min)))
}

function compress(chars: string[]): string {
  return chars.map((c, i) => (i > 0 && c === chars[i - 1] && c !== '=' ? '.' : c)).join('')
}

export interface ToWaveJsonOptions {
  /** Write long wave strings with `*N` repeats (the source pane). Files always get the plain WaveDrom form. */
  compact?: boolean
  /**
   * Filled with what the text can express: `rowId@b` of each arrow or dimension end written as a node, with the slot an
   * import reads it back as, and `g:rowId@b` for each gap written as '|'. What is missing cannot be seen in the text.
   */
  readBack?: Map<string, number>
}

const COMPACT_MIN = 96

export function toWaveJson(doc: WaveDoc, opts: ToWaveJsonOptions = {}): WaveJson {
  const shorten = (wave: string) => (opts.compact && wave.length > COMPACT_MIN ? compressRepeats(wave) : wave)
  const trimmed = trimDoc(doc)
  const half = needsHalf(trimmed)
  const factors = unitFactors(trimmed, half)

  // 연결점마다 노드 이름 하나
  const nodeNames = new Map<string, string>()
  const keyOf = (a: Anchor) => `${a.rowId}@${a.b}`
  let next = 0
  for (const a of [...trimmed.arrows, ...dimsOf(trimmed)]) {
    for (const end of [a.from, a.to]) {
      const k = keyOf(end)
      if (!nodeNames.has(k) && next < NODE_CHARS.length) nodeNames.set(k, NODE_CHARS[next++]!)
    }
  }
  const nodeString = (rowId: string, length: number, charOf: (b: number) => number, slotAt: (i: number) => number): string | undefined => {
    const chars = new Array<string>(length).fill('.')
    const written = new Map<number, string>()
    let any = false
    for (const [k, name] of nodeNames) {
      const at = k.lastIndexOf('@')
      if (k.slice(0, at) !== rowId) continue
      const i = charOf(Number(k.slice(at + 1)))
      if (i >= 0 && i < length) {
        chars[i] = name
        written.set(i, k)
        any = true
      }
    }
    for (const [i, k] of written) opts.readBack?.set(k, slotAt(i))
    return any ? chars.join('') : undefined
  }

  const signal: WaveItem[] = trimmed.domains.map((d, di) => {
    const factor = factors[di]!
    const slots = slotCount(trimmed, d)
    const cycles = Math.ceil(slots / 2)
    const clock: WaveSignal = { name: d.name, wave: `p${'.'.repeat(Math.max(0, cycles - 1))}` }
    const clockPeriod = half ? factor * 2 : factor
    if (clockPeriod !== 1) clock.period = clockPeriod
    // the slot an import reads character i of a line with this period back as
    const slotAt = (period: number) => (i: number) => (hasClock(d) ? Math.round((2 * i * period) / clockPeriod) : 2 * i * period)
    const clockNode = nodeString(clockRowId(d.id), cycles, (b) => Math.floor(b / 2), slotAt(clockPeriod))
    if (clockNode) clock.node = clockNode
    // 끊김은 WaveDrom 의 '|' 로 내보낸다. 이어 가는 글자('.') 자리에만 놓을 수 있다.
    const withGaps = (rowId: string, wave: string, bounds: number[], perCycle: boolean): string => {
      if (!bounds.length) return wave
      const chars = [...wave]
      for (const b of bounds) {
        const i = perCycle ? Math.floor(b / 2) : half ? b : Math.floor(b / 2)
        if (i >= 1 && i < chars.length && chars[i] === '.') {
          chars[i] = '|'
          opts.readBack?.set(`g:${rowId}@${b}`, b)
        }
      }
      return chars.join('')
    }
    if (hasClock(d)) clock.wave = shorten(withGaps(clockRowId(d.id), clock.wave, domainGapBoundaries(d), true))

    const rows = d.rows.map((r) => {
      // 칸막이는 WaveDrom 의 빈 줄 {} 로 쓴다(모양은 waveformer 블록에 남는다)
      if (r.kind === 'divider') return {} as WaveSignal
      const cw = r.kind === 'clock' ? clockWave(r, cycles) : null
      if (cw) {
        const sig: WaveSignal = { name: r.name, wave: cw.wave }
        const per = (half ? factor * 2 : factor) * cw.mult
        if (per !== 1) sig.period = per
        const node = nodeString(r.id, cw.wave.length, (b) => Math.floor(b / (2 * cw.mult)), slotAt(per))
        if (node) sig.node = node
        return sig
      }
      const all = rowValues(r, slots)
      const values = half ? all : all.filter((_, i) => i % 2 === 0)
      const sig: WaveSignal = { name: r.name, wave: '' }
      if (r.kind === 'bit' || r.kind === 'clock') {
        sig.wave = compress(values.map((v) => (v === '1' || v === '0' || v === 'x' || v === 'z' ? v : 'x')))
      } else {
        const chars: string[] = []
        const data: string[] = []
        const isText = r.kind === 'text'
        // 값이 같아도 새 구간이 시작되는 글자: WaveDrom 에서는 '=' 하나가 상자 하나다
        const split = new Set<number>()
        for (const b of r.breaks ?? []) if (half || b % 2 === 0) split.add(half ? b : b / 2)
        values.forEach((v, i) => {
          if (i > 0 && v === values[i - 1] && !split.has(i)) chars.push('.')
          else if (isText ? v === '' : v === 'x' || v === 'z') chars.push(isText ? 'z' : v)
          else {
            chars.push('=')
            data.push(v)
          }
        })
        sig.wave = chars.join('')
        if (data.length) sig.data = data
      }
      sig.wave = shorten(withGaps(r.id, sig.wave, rowGapBoundaries(d, r.id), false))
      if (factor !== 1) sig.period = factor
      // 행 밀기는 WaveDrom 의 phase 로 쓴다. phase 는 양수가 왼쪽이라 부호가 반대이고, 단위는 도메인 클럭의 period 다.
      if (r.shift) sig.phase = Math.round(-r.shift * clockPeriod * 1000) / 1000
      const node = nodeString(r.id, values.length, (b) => (half ? b : Math.floor(b / 2)), slotAt(factor))
      if (node) sig.node = node
      return sig
    })
    return (hasClock(d) ? [d.name, clock, ...nestByGroups(d, rows)] : [d.name, ...nestByGroups(d, rows)]) as WaveGroup
  })

  const edge = trimmed.arrows.flatMap((a) => {
    const p = nodeNames.get(keyOf(a.from))
    const q = nodeNames.get(keyOf(a.to))
    if (!p || !q) return []
    const op = a.shape === 'curve' ? '~>' : '->'
    return [`${p}${op}${q}${a.label ? ` ${a.label}` : ''}`]
  })
  // 시간 치수는 WaveDrom 의 양방향 화살표로 내보낸다
  for (const dim of dimsOf(trimmed)) {
    const p = nodeNames.get(keyOf(dim.from))
    const q = nodeNames.get(keyOf(dim.to))
    if (!p || !q) continue
    const text = dimText(trimmed, dim)
    edge.push(`${p}<->${q}${text ? ` ${text}` : ''}`)
  }

  const out: WaveJson = { signal }
  if (edge.length) out.edge = edge
  out.config = { hscale: 1 }
  out.waveformer = { version: DOC_VERSION, doc: packDoc(trimmed) }
  return out
}

/** 사람이 읽기 좋게: 신호 하나는 한 줄에 */
export function stringifyWaveJson(json: WaveJson): string {
  const lines: string[] = ['{', '  "signal": [']
  json.signal.forEach((item, i) => {
    const comma = i < json.signal.length - 1 ? ',' : ''
    if (Array.isArray(item)) {
      const [name, ...children] = item
      lines.push(`    [${JSON.stringify(name)},`)
      children.forEach((c, j) => lines.push(`      ${JSON.stringify(c)}${j < children.length - 1 ? ',' : ''}`))
      lines.push(`    ]${comma}`)
    } else {
      lines.push(`    ${JSON.stringify(item)}${comma}`)
    }
  })
  lines.push('  ],')
  if (json.edge) lines.push(`  "edge": ${JSON.stringify(json.edge)},`)
  if (json.config) lines.push(`  "config": ${JSON.stringify(json.config)},`)
  lines.push(`  "waveformer": ${JSON.stringify(json.waveformer)}`)
  lines.push('}')
  return `${lines.join('\n')}\n`
}

export function serializeDoc(doc: WaveDoc): string {
  return stringifyWaveJson(toWaveJson(doc))
}

/* ── 가져오기 ───────────────────────────────────────────────────────── */

/** WaveDrom 한 단위를 몇 ns 로 볼지. 클럭 period 가 없으면 한 사이클 = 10ns. */
const NS_PER_UNIT = 10

export function parseWaveFile(text: string): WaveDoc {
  let raw: unknown
  try {
    raw = JSON5.parse(text)
  } catch (cause) {
    throw new Error(t('wave.err.json', { detail: cause instanceof Error ? cause.message : String(cause) }))
  }
  if (!raw || typeof raw !== 'object') throw new Error(t('wave.err.notWave'))
  const obj = raw as Record<string, unknown>

  const ext = obj.waveformer as { doc?: unknown } | undefined
  const embedded = ext ? coerceDoc(ext.doc) : null
  if (embedded && !Array.isArray(obj.signal)) return embedded
  // WaveDrom 쪽에서 고치지 않았으면 원본을 쓴다
  if (embedded && matchesVisible(obj, embedded)) return embedded
  if (!Array.isArray(obj.signal)) {
    // 우리 예전 형식(문서 그대로)도 받아 준다
    const direct = coerceDoc(raw)
    if (direct) return direct
    throw new Error(t('wave.err.noSignalArray'))
  }
  const imported = importWaveJson(obj.signal as unknown[], Array.isArray(obj.edge) ? (obj.edge as unknown[]) : [])
  if (embedded) {
    carryColors(embedded, imported)
    imported.markers = embedded.markers
    if (embedded.markup?.length) imported.markup = embedded.markup
    if (embedded.regions?.length) imported.regions = embedded.regions
    if (embedded.valueMaps?.length) imported.valueMaps = embedded.valueMaps
    if (embedded.nameWidth !== undefined) imported.nameWidth = embedded.nameWidth
  }
  return imported
}

/** Are the `signal` and `edge` of a parsed file exactly what `doc` exports to? */
export function matchesVisible(obj: Record<string, unknown>, doc: WaveDoc): boolean {
  const own = toWaveJson(doc)
  return (
    Array.isArray(obj.signal) &&
    JSON.stringify(own.signal) === JSON.stringify(expandSignalTree(obj.signal)) &&
    JSON.stringify(own.edge ?? []) === JSON.stringify(obj.edge ?? [])
  )
}

/** `*N` 반복을 펼친 signal 배열(원본은 건드리지 않는다). 읽을 수 없는 글자는 그대로 둔다. */
function expandSignalTree(items: unknown[]): unknown[] {
  return items.map((it) => {
    if (Array.isArray(it)) return expandSignalTree(it)
    if (!it || typeof it !== 'object') return it
    const o = it as Record<string, unknown>
    if (typeof o.wave !== 'string' || !hasRepeat(o.wave)) return it
    const data = Array.isArray(o.data) ? o.data.map(String) : []
    const rep = expandWaveData(o.wave, data, (ch) => /[=2-9]/.test(ch), { maxLength: MAX_CYCLES * 2 })
    if (!rep.ok) return it
    return { ...o, wave: rep.wave, ...(Array.isArray(o.data) ? { data: rep.data } : {}) }
  })
}

/** WaveDrom 쪽에서 고친 파일이라도 같은 이름의 행 색과 폭은 살린다. */
function carryColors(from: WaveDoc, to: WaveDoc): void {
  const byName = new Map<string, SignalRow>()
  for (const d of from.domains) for (const r of d.rows) byName.set(r.name, r)
  for (const d of to.domains) {
    const old = from.domains.find((o) => o.name === d.name)
    if (old) d.period = old.period
    const oldGroups = old?.groups ?? []
    for (const g of d.groups ?? []) {
      const og = oldGroups.find((x) => x.name === g.name)
      if (og) g.collapsed = og.collapsed
    }
    for (const r of d.rows) {
      const o = byName.get(r.name)
      if (o) {
        r.color = o.color
        if (o.kind === 'text' && (r.kind === 'bus' || r.values.every((v) => v === 'x' || v === 'z'))) {
          // WaveJSON 에는 text 행이 없다. 같은 이름의 text 행이었으면 글자 행으로 되돌린다.
          r.kind = 'text'
          r.width = 1
          r.values = r.values.map((v) => (v === 'x' || v === 'z' ? '' : v))
          const kept = normalizeBreaks(r.values, r.breaks)?.filter((b) => r.values[b] !== '')
          if (kept?.length) r.breaks = kept
          else delete r.breaks
        } else if (r.kind === o.kind) r.width = o.width
        if (o.style && r.kind === o.kind) r.style = o.style
      }
    }
  }
}

interface RawSig {
  name: string
  wave: string
  data: string[]
  node: string
  period: number
  phase: number
  /** 속한 가장 안쪽 그룹의 id */
  group: string | null
  /** WaveDrom 의 빈 줄 {} — 칸막이로 읽는다 */
  divider?: boolean
}

function asSig(item: unknown, group: string | null = null): RawSig | null {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return null
  const o = item as Record<string, unknown>
  if (Object.keys(o).length === 0) return { name: '', wave: '', data: [], node: '', period: 1, phase: 0, group, divider: true }
  if (typeof o.wave !== 'string') return null
  const data = Array.isArray(o.data) ? o.data.map(String) : typeof o.data === 'string' ? o.data.split(/\s+/).filter(Boolean) : []
  const name = typeof o.name === 'string' ? o.name : ''
  // `*N` repeats (p*4156, (01)*8) are expanded here, so everything below sees plain WaveDrom characters
  const rep = expandWaveData(o.wave, data, (ch) => /[=2-9]/.test(ch), { maxLength: MAX_CYCLES * 2 })
  if (!rep.ok) throw new Error(t('wave.err.repeat', { name: name || '?', detail: repeatDataMessage(rep) }))
  if (rep.wave.length > MAX_CYCLES * 2) throw new Error(t('wave.err.repeat', { name: name || '?', detail: t('repeat.err.tooLong', { max: MAX_CYCLES }) }))
  return {
    name,
    wave: rep.wave,
    data: rep.data,
    node: typeof o.node === 'string' ? o.node : '',
    period: typeof o.period === 'number' && o.period > 0 ? o.period : 1,
    phase: typeof o.phase === 'number' ? o.phase : 0,
    group,
  }
}

interface RawGroup {
  name: string
  sigs: RawSig[]
  groups: RowGroup[]
}

/** 배열 안의 신호를 모은다. 안쪽 배열은 그룹이 된다(두 단계까지, 더 깊으면 바깥 그룹에 합친다). */
function flattenInto(items: unknown[], into: RawGroup, parent: string | null, depth: number): void {
  for (const it of items) {
    if (Array.isArray(it)) {
      let gid = parent
      if (depth < MAX_GROUP_DEPTH) {
        gid = newId('g')
        into.groups.push({ id: gid, name: typeof it[0] === 'string' ? it[0].trim() : '', collapsed: false, parent })
      }
      flattenInto(it.slice(1), into, gid, depth + 1)
    } else {
      const s = asSig(it, parent)
      if (s) into.sigs.push(s)
    }
  }
}

const hasDirectClock = (items: unknown[]) => items.some((x) => !Array.isArray(x) && !!asSig(x) && isClockWave(asSig(x)!.wave))

/**
 * 맨 위 배열 하나 = 클럭 도메인 하나(클럭 신호가 직접 들어 있거나, 맨 위가 전부 배열일 때).
 * 그 밖의 배열은 묶이지 않은 신호가 있는 기본 도메인 안의 그룹이 된다. 안쪽 배열은 언제나 그룹이다.
 */
function collectGroups(signal: unknown[]): RawGroup[] {
  const loose: RawGroup = { name: '', sigs: [], groups: [] }
  const groups: RawGroup[] = []
  const allArrays = signal.length > 0 && signal.every((x) => Array.isArray(x))
  for (const it of signal) {
    if (Array.isArray(it)) {
      if (allArrays || hasDirectClock(it.slice(1))) {
        const g: RawGroup = { name: typeof it[0] === 'string' ? it[0] : '', sigs: [], groups: [] }
        flattenInto(it.slice(1), g, null, 0)
        if (g.sigs.length) groups.push(g)
      } else flattenInto([it], loose, null, 0)
    } else {
      const s = asSig(it)
      if (s) loose.sigs.push(s)
    }
  }
  if (loose.sigs.length) groups.unshift(loose)
  return groups
}

const isClockWave = (wave: string) => /^[pPnN]/.test(wave.trim())
const isBusWave = (wave: string) => /[=2-9]/.test(wave)

/**
 * 글자 하나를 시간 함수로 펼친다. 반환: 글자 i 의 앞/뒤 절반 값(클럭 글자는 둘이 다르다).
 * '.' 과 '|' 는 앞 글자를 이어간다.
 */
function expandWave(sig: RawSig): { first: Value; second: Value; fresh: boolean }[] {
  const out: { first: Value; second: Value; fresh: boolean }[] = []
  let prev = 'x'
  let dataIndex = 0
  let lastData: Value = 'x'
  for (const raw of sig.wave) {
    const c = raw === '.' || raw === '|' ? prev : raw
    let first: Value
    let second: Value
    // '=' 같은 데이터 글자는 앞과 값이 같아도 새 구간이다. '.' 과 '|' 는 앞 구간에 이어진다.
    const fresh = raw !== '.' && raw !== '|' && /[=2-9]/.test(raw)
    switch (c) {
      case 'p': case 'P': first = '1'; second = '0'; break
      case 'n': case 'N': first = '0'; second = '1'; break
      case '1': case 'h': case 'H': case 'u': first = second = '1'; break
      case '0': case 'l': case 'L': case 'd': first = second = '0'; break
      case 'z': first = second = 'z'; break
      case '=': case '2': case '3': case '4': case '5': case '6': case '7': case '8': case '9':
        if (raw === '.' || raw === '|') first = second = lastData
        else {
          lastData = sig.data[dataIndex++] ?? ''
          if (lastData === '' || lastData.toLowerCase() === 'x') lastData = ' '
          first = second = lastData
        }
        break
      default: first = second = 'x'
    }
    out.push({ first, second, fresh })
    if (raw !== '.' && raw !== '|') prev = c
  }
  return out
}

/**
 * 도메인 클럭이 아닌 p/n 행이 도메인 클럭의 정수배 period 이고 p(또는 n)와 점뿐이면 분주 클럭 행으로 읽는다.
 * period 가 같고 p/n 과 l 이 섞여 있으면 l 사이클은 게이트. 그 밖에는 null(그냥 신호 행으로 읽는다).
 */
function importClockRow(s: RawSig, domainClock: RawSig): ClockSpec | null {
  if (s.phase !== 0 || !/^[pPnN]/.test(s.wave)) return null
  const ratio = s.period / domainClock.period
  if (!Number.isInteger(ratio) || ratio < 1 || ratio > MAX_CLOCK_DIV) return null
  const letter = /^[pP]/.test(s.wave) ? 'p' : 'n'
  const phase = letter === 'p' ? 0 : ratio / 2
  if (/^[pPnN]\.*$/.test(s.wave)) return normalizeClock({ div: ratio, phase, gates: [] })
  if (ratio !== 1 || !/^[pPnNlL.]+$/.test(s.wave)) return null
  const gates: [number, number][] = []
  let prev = ''
  let open = -1
  for (let i = 0; i <= s.wave.length; i += 1) {
    const raw = i < s.wave.length ? s.wave[i]! : 'p'
    const ch = raw === '.' ? prev : raw
    const low = ch === 'l' || ch === 'L'
    if (i < s.wave.length && !low && ch.toLowerCase() !== letter) return null
    if (low && open < 0) open = i
    if (!low && open >= 0) {
      gates.push([open, i])
      open = -1
    }
    if (i < s.wave.length) prev = ch
  }
  return normalizeClock({ div: 1, phase, gates })
}

function importWaveJson(signal: unknown[], edges: unknown[]): WaveDoc {
  const groups = collectGroups(signal)
  if (groups.length === 0) throw new Error(t('wave.err.noSignals'))

  const domains: Domain[] = []
  const nodeAt = new Map<string, Anchor>()
  let maxTime = 0
  let unnamed = 0

  groups.forEach((g, gi) => {
    const clockIdx = g.sigs.findIndex((s) => isClockWave(s.wave))
    const clock = clockIdx >= 0 ? g.sigs[clockIdx]! : null
    const periodNs = (clock ? clock.period : 1) * NS_PER_UNIT
    const domain: Domain = {
      id: newId('d'),
      name: g.name || clock?.name || (gi === 0 ? 'clk' : `clk_${gi}`),
      period: periodNs,
      // 클럭 신호가 없는 묶음은 async 로 본다
      clock: clock !== null,
      rows: [],
      ...(g.groups.length ? { groups: g.groups.map((x) => ({ ...x, name: x.name || t('group.defaultName', { n: ++unnamed }) })) } : {}),
    }
    const slotNs = periodNs / 2

    const domainGaps = new Set<number>()
    const rowGaps: { b: number; row: string }[] = []
    g.sigs.forEach((s, si) => {
      if (s.divider) {
        domain.rows.push({ ...newRow('divider', '', 0), id: newId('r'), divider: { style: 'blank', height: 'normal' }, ...(s.group ? { group: s.group } : {}) })
        return
      }
      const charNs = s.period * NS_PER_UNIT
      // phase 는 파형을 옮기지 않고 행 밀기로 읽는다(밀기는 사이클 단위, 부호 반대)
      const offset = 0
      const shiftCycles = si === clockIdx ? 0 : normalizeShift(-s.phase / (clock ? clock.period : 1))
      maxTime = Math.max(maxTime, s.wave.length * charNs + offset)
      const rowId = si === clockIdx ? clockRowId(domain.id) : newId('r')
      // '|' 는 끊김: 클럭의 것은 도메인 전체, 그 밖의 신호는 그 행
      ;[...s.wave].forEach((ch, i) => {
        if (ch !== '|') return
        const b = Math.max(1, Math.round((i * charNs + offset) / slotNs))
        if (si === clockIdx) domainGaps.add(b)
        else rowGaps.push({ b, row: rowId })
      })
      ;[...s.node].forEach((ch, i) => {
        if (ch !== '.' && ch !== ' ') nodeAt.set(ch, { rowId, b: Math.max(0, Math.round((i * charNs + offset) / slotNs)) })
      })
      if (si === clockIdx) return

      const cr = clock ? importClockRow(s, clock) : null
      if (cr) {
        domain.rows.push({ id: rowId, name: s.name, kind: 'clock', width: 1, color: null, values: [], clock: cr, ...(s.group ? { group: s.group } : {}) })
        return
      }

      const cells = expandWave(s)
      const slots = Math.max(1, Math.ceil((s.wave.length * charNs + offset) / slotNs))
      const values: Value[] = []
      for (let j = 0; j < slots; j += 1) {
        const t = (j + 0.5) * slotNs - offset
        const ci = Math.floor(t / charNs)
        const cell = cells[Math.min(Math.max(ci, 0), cells.length - 1)]
        const frac = t / charNs - ci
        values.push(cell ? (frac < 0.5 ? cell.first : cell.second) : 'x')
      }
      const bus = isBusWave(s.wave)
      // 데이터 글자가 시작하는 칸은 값이 같아도 구간이 나뉜다
      const breaks: number[] = []
      if (bus) {
        cells.forEach((cell, ci) => {
          if (!cell.fresh) return
          const b = Math.round((ci * charNs + offset) / slotNs)
          if (b >= 1 && b < slots) breaks.push(b)
        })
      }
      const rowValuesOut = bus ? values.map((v) => (v === ' ' ? 'x' : v)) : values.map((v) => (v === '0' || v === '1' || v === 'z' ? v : 'x'))
      const brk = bus ? normalizeBreaks(rowValuesOut, breaks) : undefined
      domain.rows.push({
        id: rowId,
        name: s.name,
        kind: bus ? 'bus' : 'bit',
        width: bus ? 8 : 1,
        color: null,
        values: rowValuesOut,
        ...(brk ? { breaks: brk.filter((b) => rowValuesOut[b] !== 'x') } : {}),
        ...(shiftCycles !== 0 ? { shift: shiftCycles } : {}),
        ...(s.group ? { group: s.group } : {}),
      })
    })
    // 클럭이 없는 도메인에서 모든 행이 같은 곳에 '|' 를 가졌으면 도메인 전체 끊김으로 읽는다
    if (domain.rows.length >= 2) {
      const count = new Map<number, number>()
      for (const x of rowGaps) count.set(x.b, (count.get(x.b) ?? 0) + 1)
      for (const [b, c] of count) if (c === domain.rows.length) domainGaps.add(b)
    }
    const gaps: Gap[] = [...domainGaps].map((b) => ({ id: newId('p'), b, row: null }))
    const seen = new Set<string>()
    for (const x of rowGaps) {
      const key = `${x.row}@${x.b}`
      if (domainGaps.has(x.b) || seen.has(key)) continue
      seen.add(key)
      gaps.push({ id: newId('p'), b: x.b, row: x.row })
    }
    if (gaps.length) domain.gaps = gaps.sort((p, q) => p.b - q.b)
    domains.push(repairGroups(domain))
  })

  const arrows: Arrow[] = []
  const dims: Dimension[] = []
  for (const e of edges) {
    if (typeof e !== 'string') continue
    const m = /^\s*([^\s~\-<>|+])\s*([~\-<>|+]+)\s*([^\s~\-<>|+])\s*(.*)$/.exec(e)
    if (!m) continue
    const from = nodeAt.get(m[1]!)
    const to = nodeAt.get(m[3]!)
    if (!from || !to) continue
    // <-> 는 두 전이 사이의 시간 치수로 읽는다. 글자는 쓰인 그대로 둔다.
    if (m[2] === '<->') {
      const text = m[4]!.trim()
      dims.push({ id: newId('n'), from, to, name: '', override: text || null, side: 'above' })
      continue
    }
    arrows.push({ id: newId('a'), from, to, label: m[4]!.trim(), shape: m[2]!.includes('~') ? 'curve' : 'straight' })
  }

  const base = domains[0]!
  if (Math.ceil(maxTime / base.period - 1e-9) > MAX_CYCLES) throw new Error(t('repeat.err.tooLong', { max: MAX_CYCLES }))
  const out: WaveDoc = { version: DOC_VERSION, cycles: Math.max(1, Math.min(MAX_CYCLES, Math.ceil(maxTime / base.period - 1e-9))), domains, arrows, markers: [], ...(dims.length ? { dims } : {}) }
  // 문서 끝을 넘는 끊김은 버린다
  out.domains = out.domains.map((d) => {
    if (!d.gaps) return d
    const n = slotCount(out, d)
    const gaps = d.gaps.filter((x) => x.b < n)
    if (gaps.length === d.gaps.length) return d
    const { gaps: _drop, ...rest } = d
    return gaps.length ? { ...rest, gaps } : rest
  })
  return out
}
