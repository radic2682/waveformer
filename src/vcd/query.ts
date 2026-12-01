/**
 * 시간 창 찾기와 확대 수준(LOD) 묶기. 화면 그리기와 무관한 순수 함수라 테스트로 고정한다.
 * 모든 시각 배열은 오름차순이고 앞 `n` 개만 쓴다.
 */
import type { TrackData } from './types'

/** times[i] > t 인 첫 번호(없으면 n) */
export function upperBound(times: Float64Array, n: number, t: number, from = 0): number {
  let lo = from
  let hi = n
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (times[mid]! <= t) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** times[i] >= t 인 첫 번호(없으면 n) */
export function lowerBound(times: Float64Array, n: number, t: number, from = 0): number {
  let lo = from
  let hi = n
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (times[mid]! < t) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** `from` 부터 앞으로 건너뛰며 times[i] >= t 인 첫 번호를 찾는다. 가까운 답일수록 싸다. */
export function gallopLower(times: Float64Array, n: number, t: number, from: number): number {
  let lo = from
  let step = 1
  let hi = from
  while (hi < n && times[hi]! < t) {
    lo = hi + 1
    hi += step
    step *= 2
  }
  return lowerBound(times, Math.min(hi + 1, n), t, lo)
}

/** t 이하인 마지막 변화 번호. 첫 변화보다 이르면 -1 */
export function indexAt(times: Float64Array, n: number, t: number): number {
  return upperBound(times, n, t) - 1
}

export interface Groups {
  /** 그룹 g 는 변화 [start[g], end[g]) */
  start: Int32Array
  end: Int32Array
  count: number
}

export function makeGroups(capacity: number): Groups {
  return { start: new Int32Array(capacity), end: new Int32Array(capacity), count: 0 }
}

/**
 * 시간 창 (tL, tR] 안의 변화를 화면 픽셀 한 칸(열)에 하나씩 묶는다.
 * scale 은 틱당 픽셀. 한 열에 변화가 둘 이상이면 호출한 쪽이 "바쁜 칸"으로 칠한다.
 * 변화가 아주 많아도 비용은 열 수 × log(n) 이라 확대 수준과 상관없이 한 프레임 안에 끝난다.
 */
export function lodGroups(times: Float64Array, n: number, tL: number, tR: number, scale: number, out: Groups): void {
  out.count = 0
  const cap = out.start.length
  let j = upperBound(times, n, tL)
  let g = 0
  while (j < n && times[j]! <= tR && g < cap) {
    const col = Math.floor((times[j]! - tL) * scale)
    const colEnd = tL + (col + 1) / scale
    let k = j + 1
    if (k < n && times[k]! < colEnd) k = gallopLower(times, n, colEnd, k)
    out.start[g] = j
    out.end[g] = k
    g += 1
    j = k
  }
  out.count = g
}

/* ── 값 글자 ───────────────────────────────────────────────────────── */

export type VecRadix = 'hex' | 'dec' | 'bin'

const HEX = '0123456789abcdef'

/** 벡터 i 번째 값을 글자로. x/z 가 섞이면 그 자리만 x/z 로 쓴다. */
export function formatVector(t: Pick<TrackData, 'words' | 'xz' | 'nw' | 'width'>, i: number, radix: VecRadix): string {
  const { words, xz, nw, width } = t
  if (!words) return ''
  const base = i * nw
  const bitAt = (k: number): number => {
    const w = base + (k >>> 5)
    const b = 1 << (k & 31)
    const v = (words[w]! & b) !== 0 ? 1 : 0
    const m = xz && (xz[w]! & b) !== 0 ? 1 : 0
    return m ? (v ? 3 : 2) : v
  }
  if (radix === 'bin') {
    let s = ''
    for (let k = width - 1; k >= 0; k -= 1) s += '01xz'[bitAt(k)]
    return s
  }
  if (radix === 'hex') {
    let s = ''
    for (let hi = Math.ceil(width / 4) * 4 - 4; hi >= 0; hi -= 4) {
      let val = 0
      let masked = 0
      let zs = 0
      for (let k = 0; k < 4; k += 1) {
        if (hi + k >= width) continue
        const b = bitAt(hi + k)
        if (b === 1) val |= 1 << k
        else if (b === 2) masked += 1
        else if (b === 3) {
          masked += 1
          zs += 1
        }
      }
      s += masked === 0 ? HEX[val]! : zs === masked ? 'z' : 'x'
    }
    return s
  }
  // dec
  let anyX = false
  let allZ = true
  if (xz) {
    for (let j = 0; j < nw; j += 1) {
      const m = xz[base + j]!
      if (m !== 0) {
        anyX = true
        if ((words[base + j]! & m) !== m) allZ = false
      }
    }
  }
  if (anyX) return allZ && xz && isAllMasked(xz, base, nw, width) ? 'z' : 'x'
  if (nw === 1) return String(words[base]! >>> 0)
  let big = 0n
  for (let j = nw - 1; j >= 0; j -= 1) big = (big << 32n) | BigInt(words[base + j]! >>> 0)
  return big.toString()
}

function isAllMasked(xz: Uint32Array, base: number, nw: number, width: number): boolean {
  for (let j = 0; j < nw; j += 1) {
    const bits = Math.min(32, width - j * 32)
    const full = bits >= 32 ? 0xffffffff : (1 << bits) - 1
    if (((xz[base + j]! & full) >>> 0) !== full >>> 0) return false
  }
  return true
}

export function formatReal(v: number): string {
  if (!Number.isFinite(v)) return String(v)
  if (v === 0) return '0'
  const a = Math.abs(v)
  if (a >= 1e6 || a < 1e-3) return v.toExponential(3).replace(/\.?0+e/, 'e')
  return String(Number(v.toPrecision(6)))
}

/** 트랙 i 번째 값의 글자. bit 는 0 1 x z. */
export function valueText(t: TrackData, i: number, radix: VecRadix): string {
  if (i < 0) return ''
  if (t.kind === 'bit') return '01xz'[t.vals![i]!] ?? 'x'
  if (t.kind === 'real') return formatReal(t.reals![i]!)
  return formatVector(t, i, radix)
}

export { type UnitChoice, formatTime, niceStep, unitFor } from '../core/timefmt'
