/**
 * 보기 구간을 편집 문서(WaveDoc)로 바꾼다. 클럭 신호의 edge(또는 주기)마다 값을 뽑는다.
 * 순수 함수라 화면과 무관하게 테스트한다.
 *
 * 한 칸의 값 = 그 칸이 시작하는 시각 "이하"의 마지막 값. 시뮬레이터는 edge 와 같은 시각에
 * 새 값을 적으므로 edge 에서 바로 바뀐 값이 그 사이클의 값이 된다.
 */
import { type Domain, type Marker, type Radix, type SignalRow, type WaveDoc, DOC_VERSION, MAX_CYCLES, newId } from '../core/model'
import { formatBusValue } from '../core/busvalue'
import { t } from '../i18n'
import { formatReal, indexAt } from './query'
import type { TrackData, VcdHeader } from './types'

export type ImportClock = { kind: 'signal'; varIndex: number } | { kind: 'period'; ns: number }

export interface ImportSpec {
  /** 가져올 시간 창(틱) */
  t0: number
  t1: number
  rows: { varIndex: number }[]
  radix: Radix
  clock: ImportClock
  /** true 면 반 사이클마다 뽑는다(안 그러면 사이클마다 하나) */
  half: boolean
  markers?: number[]
}

export interface ImportResult {
  doc: WaveDoc | null
  cycles: number
  periodNs: number
  /** 사용자에게 보일 안내. 없으면 null */
  message: string | null
  truncated: boolean
  /** tick of the first sample (cycle 0) */
  origin: number
}

export const MAX_IMPORT_ROWS = 256

/** 한 칸의 시작 시각들(반 사이클 단위). 짝수 번호는 사이클 시작, 홀수는 그 사이클의 뒤 절반 시작. */
export function slotStarts(rises: number[], falls: number[], t1: number): number[] {
  const out: number[] = []
  let f = 0
  for (let k = 0; k < rises.length; k += 1) {
    const a = rises[k]!
    const next = k + 1 < rises.length ? rises[k + 1]! : Math.max(t1, a)
    while (f < falls.length && falls[f]! <= a) f += 1
    const mid = f < falls.length && falls[f]! < next ? falls[f]! : (a + next) / 2
    out.push(a, mid)
  }
  return out
}

/** 비트 트랙에서 [t0, t1] 안의 상승·하강 edge 시각 */
export function clockEdges(track: TrackData, t0: number, t1: number): { rises: number[]; falls: number[] } {
  const rises: number[] = []
  const falls: number[] = []
  const vals = track.vals
  if (track.kind !== 'bit' || !vals) return { rises, falls }
  for (let i = 1; i < track.n; i += 1) {
    const t = track.times[i]!
    if (t < t0) continue
    if (t > t1) break
    const prev = vals[i - 1]!
    const cur = vals[i]!
    if (cur === 1 && prev !== 1) rises.push(t)
    else if (cur === 0 && prev !== 0) falls.push(t)
  }
  return { rises, falls }
}

function median(a: number[]): number {
  const s = a.slice().sort((x, y) => x - y)
  return s.length ? s[Math.floor(s.length / 2)]! : 0
}

function wordsToBig(t: TrackData, i: number): bigint {
  let n = 0n
  for (let j = t.nw - 1; j >= 0; j -= 1) n = (n << 32n) | BigInt(t.words![i * t.nw + j]! >>> 0)
  return n
}

/** 트랙 i 번째 값을 편집 문서의 칸 값으로 */
function cellValue(track: TrackData, i: number, radix: Radix): string {
  if (i < 0) return 'x'
  if (track.kind === 'bit') return '01xz'[track.vals![i]!] ?? 'x'
  if (track.kind === 'real') return formatReal(track.reals![i]!)
  const base = i * track.nw
  let anyMask = false
  let allZ = true
  if (track.xz) {
    for (let j = 0; j < track.nw; j += 1) {
      const m = track.xz[base + j]!
      if (m !== 0) {
        anyMask = true
        if ((track.words![base + j]! & m) !== m) allZ = false
      }
    }
  }
  if (anyMask) return allZ ? 'z' : 'x'
  return formatBusValue(wordsToBig(track, i), radix, track.width)
}

function uniqueRowName(taken: Set<string>, name: string): string {
  if (!taken.has(name)) return name
  for (let i = 2; ; i += 1) {
    const n = `${name}_${i}`
    if (!taken.has(n)) return n
  }
}

export function vcdToDoc(header: VcdHeader, trackOf: (store: number) => TrackData | undefined, spec: ImportSpec): ImportResult {
  const fail = (message: string): ImportResult => ({ doc: null, cycles: 0, periodNs: 0, message, truncated: false, origin: 0 })
  const secondsPerTick = header.timescale.seconds
  const t0 = Math.min(spec.t0, spec.t1)
  const t1 = Math.max(spec.t0, spec.t1)
  if (!spec.rows.length) return fail(t('vcd.import.err.noRows'))
  if (spec.rows.length > MAX_IMPORT_ROWS) return fail(t('vcd.import.err.tooMany', { max: MAX_IMPORT_ROWS }))

  let starts: number[] = []
  let periodNs = 0
  let domainName = 'clk'
  if (spec.clock.kind === 'signal') {
    const v = header.vars[spec.clock.varIndex]
    const track = v ? trackOf(v.store) : undefined
    if (!v || !track) return fail(t('vcd.import.err.clockLoad'))
    const { rises, falls } = clockEdges(track, t0, t1)
    if (rises.length < 1) return fail(t('vcd.import.err.noRise'))
    starts = slotStarts(rises, falls, t1)
    const gaps: number[] = []
    for (let k = 1; k < rises.length; k += 1) gaps.push(rises[k]! - rises[k - 1]!)
    const ticks = gaps.length ? median(gaps) : t1 - t0
    periodNs = ticks * secondsPerTick * 1e9
    domainName = v.name
  } else {
    periodNs = spec.clock.ns
    if (!(periodNs > 0)) return fail(t('vcd.import.err.period'))
    const periodTicks = periodNs / (secondsPerTick * 1e9)
    const n = Math.floor((t1 - t0) / periodTicks + 1e-9) + 1
    for (let k = 0; k < n; k += 1) starts.push(t0 + k * periodTicks, t0 + (k + 0.5) * periodTicks)
  }

  let cycles = starts.length / 2
  let truncated = false
  if (cycles > MAX_CYCLES) {
    cycles = MAX_CYCLES
    truncated = true
    starts = starts.slice(0, MAX_CYCLES * 2)
  }
  periodNs = Math.round(periodNs * 1000) / 1000
  if (!(periodNs > 0)) return fail(t('vcd.import.err.periodUnknown'))

  const taken = new Set<string>([domainName])
  const rows: SignalRow[] = []
  for (const r of spec.rows) {
    const v = header.vars[r.varIndex]
    const track = v ? trackOf(v.store) : undefined
    if (!v || !track) continue
    const kind = track.kind === 'bit' ? 'bit' : 'bus'
    const values: string[] = []
    for (let k = 0; k < cycles * 2; k += 1) {
      // 사이클 단위일 때는 뒤 절반도 사이클 시작 값으로 채운다
      const at = spec.half ? starts[k]! : starts[k - (k % 2)]!
      values.push(cellValue(track, indexAt(track.times, track.n, at), spec.radix))
    }
    const name = uniqueRowName(taken, v.name)
    taken.add(name)
    rows.push({
      id: newId('r'),
      name,
      kind,
      width: kind === 'bit' ? 1 : track.kind === 'real' ? 8 : track.width,
      color: null,
      values,
      ...(kind === 'bus' && track.kind === 'vec' ? { radix: spec.radix } : {}),
    })
  }
  if (!rows.length) return fail(t('vcd.import.err.noValues'))

  const domain: Domain = { id: newId('d'), name: domainName, period: periodNs, clock: true, rows }
  const origin = starts[0] ?? t0
  const markers: Marker[] = (spec.markers ?? [])
    .filter((t) => t >= origin && t <= t1)
    .map((t) => ({ id: newId('m'), t: Math.round((t - origin) * secondsPerTick * 1e9 * 1000) / 1000 }))
  const doc: WaveDoc = { version: DOC_VERSION, cycles, domains: [domain], arrows: [], markers }
  const message = truncated ? t('vcd.import.truncated', { max: MAX_CYCLES }) : null
  return { doc, cycles, periodNs, message, truncated, origin }
}
