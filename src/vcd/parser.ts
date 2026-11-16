/**
 * 스트리밍 VCD 파서. 바이트 덩어리(chunk)를 차례로 먹이면 되고 전체 글을 메모리에 두지 않는다.
 * Worker 와 Node(벤치마크)에서 같은 코드를 쓴다. 그래서 이 파일은 다른 모듈을 값으로 가져오지 않는다.
 *
 * 두 가지 방식
 *  - index: 헤더를 읽고, 본문은 신호별 변화 수와 끝 시각만 센다(값은 저장하지 않는다).
 *  - load : 고른 저장소만 값까지 타입 배열에 모은다.
 */
import type { MessageKey } from '../i18n'
import type { IndexResult, ParseProgress, TimeUnit, TrackData, VarKind, VcdHeader, VcdScope, VcdTimescale, VcdVar } from './types'

const LUT_SIZE = 95 * 95 * 95
const UNIT_SECONDS: Record<TimeUnit, number> = { fs: 1e-15, ps: 1e-12, ns: 1e-9, us: 1e-6, ms: 1e-3, s: 1 }
const POW10 = [1, 1e1, 1e2, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10, 1e11, 1e12, 1e13, 1e14, 1e15, 1e16, 1e17, 1e18, 1e19, 1e20, 1e21, 1e22]

/** id 코드를 숫자 하나로. 문자는 33..126 이라 (c-32) 는 1..94 이고 95진 자리수로 쓰면 길이가 달라도 겹치지 않는다. */
export function idKey(id: string): number {
  let key = 0
  for (let i = 0; i < id.length; i += 1) key = key * 95 + (id.charCodeAt(i) - 32)
  return key
}

class Store {
  kind: 0 | 1 | 2
  width: number
  nw: number
  n = 0
  cap = 16
  times: Float64Array
  vals: Uint8Array | null = null
  words: Uint32Array | null = null
  xz: Uint32Array | null = null
  reals: Float64Array | null = null
  min = Infinity
  max = -Infinity

  constructor(kind: 0 | 1 | 2, width: number) {
    this.kind = kind
    this.width = width
    this.nw = kind === 1 ? Math.max(1, Math.ceil(width / 32)) : 1
    this.times = new Float64Array(this.cap)
    if (kind === 0) this.vals = new Uint8Array(this.cap)
    else if (kind === 1) this.words = new Uint32Array(this.cap * this.nw)
    else this.reals = new Float64Array(this.cap)
  }

  grow(): void {
    const cap = this.cap * 2
    const times = new Float64Array(cap)
    times.set(this.times)
    this.times = times
    if (this.vals) {
      const v = new Uint8Array(cap)
      v.set(this.vals)
      this.vals = v
    }
    if (this.words) {
      const w = new Uint32Array(cap * this.nw)
      w.set(this.words)
      this.words = w
    }
    if (this.xz) {
      const m = new Uint32Array(cap * this.nw)
      m.set(this.xz)
      this.xz = m
    }
    if (this.reals) {
      const r = new Float64Array(cap)
      r.set(this.reals)
      this.reals = r
    }
    this.cap = cap
  }

  /** 용량이 남아돌면 잘라 낸다(전송할 크기를 줄인다). 쓰던 배열 버퍼를 그대로 넘기면 복사가 없다. */
  toTrack(): TrackData {
    const n = this.n
    const trim = this.cap > n * 1.5 + 16
    const cut = <T extends Float64Array | Uint8Array | Uint32Array>(a: T, per: number): T => (trim ? (a.slice(0, n * per) as T) : a)
    const t: TrackData = {
      kind: (['bit', 'vec', 'real'] as const)[this.kind],
      width: this.width,
      n,
      times: cut(this.times, 1),
      nw: this.nw,
      min: this.min,
      max: this.max,
    }
    if (this.vals) t.vals = cut(this.vals, 1)
    if (this.words) t.words = cut(this.words, this.nw)
    if (this.xz) t.xz = cut(this.xz, this.nw)
    else if (this.kind === 1) t.xz = null
    if (this.reals) t.reals = cut(this.reals, 1)
    return t
  }
}

export interface ParserOptions {
  mode: 'index' | 'load'
  /** load: 값을 모을 변수 번호들. 비우면 전부. */
  select?: ArrayLike<number> | null
  /** 헤더를 다 읽은 순간 부른다 */
  onHeader?: (header: VcdHeader) => void
  /** 파일 전체 크기(진행률용). 모르면 0 */
  total?: number
}

export class VcdParser {
  header: VcdHeader | null = null
  bytes = 0
  private opts: ParserOptions
  private state: 0 | 1 = 0
  private buf = new Uint8Array(1 << 16)
  private bufLen = 0
  private lut = new Int32Array(0)
  private bigIds = new Map<number, number>()
  private stores: (Store | null)[] = []
  private counts = new Uint32Array(0)
  private time = 0
  private firstTime = -1
  private endTime = 0
  private changes = 0
  private skipComment = false
  private warnings: string[] = []
  private warnedTime = false
  // 헤더 읽는 동안 쓰는 작업 공간
  private scopes: VcdScope[] = []
  private vars: VcdVar[] = []
  private scopeStack: number[] = []
  private timescale: VcdTimescale = { magnitude: 1, unit: 'ns', seconds: 1e-9 }
  private date = ''
  private version = ''
  private idToStore = new Map<number, number>()
  private storeFirstVar: number[] = []
  private storeKinds: { kind: 0 | 1 | 2; width: number }[] = []
  // 벡터 한 값을 해석할 때 쓰는 임시 칸
  private tmpV = new Uint32Array(8)
  private tmpM = new Uint32Array(8)

  constructor(opts: ParserOptions) {
    this.opts = opts
  }

  /** 바이트 덩어리를 먹인다. chunk 는 호출 뒤에 다시 써도 된다(복사해 둔다). */
  feed(chunk: Uint8Array): void {
    this.bytes += chunk.length
    this.append(chunk)
    this.drain(false)
  }

  /** 끝. 남은 글을 마저 처리하고 결과를 돌려준다. */
  finish(): void {
    this.append(new Uint8Array([10]))
    this.drain(true)
  }

  progress(): ParseProgress {
    return { bytes: this.bytes, total: this.opts.total ?? 0, time: this.time, changes: this.changeTotal() }
  }

  /** 헤더를 못 읽고 끝났는가 */
  get headerDone(): boolean {
    return this.state === 1
  }

  indexResult(): IndexResult {
    return {
      counts: this.counts,
      endTime: this.endTime,
      firstTime: this.firstTime < 0 ? 0 : this.firstTime,
      changes: this.changeTotal(),
      warnings: this.warnings,
    }
  }

  /** load 방식 결과: 저장소 번호 → 트랙 */
  tracks(): Map<number, TrackData> {
    const out = new Map<number, TrackData>()
    this.stores.forEach((s, i) => {
      if (s) out.set(i, s.toTrack())
    })
    return out
  }

  private changeTotal(): number {
    if (this.opts.mode === 'index') {
      let sum = 0
      for (let i = 0; i < this.counts.length; i += 1) sum += this.counts[i]!
      return sum
    }
    let sum = 0
    for (const s of this.stores) if (s) sum += s.n
    return sum
  }

  private append(chunk: Uint8Array): void {
    const need = this.bufLen + chunk.length
    if (need > this.buf.length) {
      let cap = this.buf.length
      while (cap < need) cap *= 2
      const next = new Uint8Array(cap)
      next.set(this.buf.subarray(0, this.bufLen))
      this.buf = next
    }
    this.buf.set(chunk, this.bufLen)
    this.bufLen = need
  }

  private drain(final: boolean): void {
    let pos = 0
    const end = this.bufLen
    if (this.state === 0) pos = this.parseHeader(pos, end, final)
    if (this.state === 1) pos = this.parseBody(pos, end, final)
    if (pos > 0) {
      this.buf.copyWithin(0, pos, end)
      this.bufLen = end - pos
    }
  }

  /* ── 헤더 ───────────────────────────────────────────────────────── */

  private parseHeader(start: number, end: number, final: boolean): number {
    const buf = this.buf
    let pos = start
    for (;;) {
      while (pos < end && buf[pos]! <= 32) pos += 1
      if (pos >= end) return pos
      const cmdStart = pos
      const tokens: string[] = []
      let p = pos
      let complete = false
      while (p < end) {
        while (p < end && buf[p]! <= 32) p += 1
        if (p >= end) break
        let q = p
        let s = ''
        while (q < end && buf[q]! > 32) {
          s += String.fromCharCode(buf[q]!)
          q += 1
        }
        if (q >= end && !final) break
        tokens.push(s)
        p = q
        if (tokens.length === 1 && s.charCodeAt(0) !== 36) {
          // `$` 로 시작하지 않는 낱말은 건너뛴다
          tokens.length = 0
          complete = true
          break
        }
        if (s === '$end') {
          complete = true
          break
        }
      }
      if (!complete) return final ? end : cmdStart
      pos = p
      if (tokens.length === 0) continue
      this.headerCommand(tokens)
      if (this.state === 1) return pos
    }
  }

  private headerCommand(tokens: string[]): void {
    const kw = tokens[0]!
    const body = tokens.slice(1, tokens.length - 1)
    switch (kw) {
      case '$timescale': {
        const m = /^(\d+)\s*(fs|ps|ns|us|ms|s)$/i.exec(body.join(''))
        if (m) {
          const unit = m[2]!.toLowerCase() as TimeUnit
          const magnitude = Number(m[1])
          this.timescale = { magnitude, unit, seconds: magnitude * UNIT_SECONDS[unit] }
        }
        break
      }
      case '$date':
        this.date = body.join(' ')
        break
      case '$version':
        this.version = body.join(' ')
        break
      case '$scope': {
        const parent = this.scopeStack.length ? this.scopeStack[this.scopeStack.length - 1]! : -1
        this.scopes.push({ kind: body[0] ?? 'module', name: body[1] ?? '', parent })
        this.scopeStack.push(this.scopes.length - 1)
        break
      }
      case '$upscope':
        this.scopeStack.pop()
        break
      case '$var': {
        // $var <type> <size> <id> <ref> [<bit-select>] $end
        const type = body[0] ?? 'wire'
        const width = Math.max(1, Number(body[1]) || 1)
        const id = body[2] ?? ''
        if (!id) break
        const name = body[3] ?? ''
        const range = body.length > 4 ? body.slice(4).join(' ') : ''
        const key = idKey(id)
        const isReal = type === 'real' || type === 'realtime'
        const kind: VarKind = isReal ? 'real' : width > 1 ? 'vec' : 'bit'
        let store = this.idToStore.get(key)
        if (store === undefined) {
          store = this.storeKinds.length
          this.idToStore.set(key, store)
          this.storeKinds.push({ kind: isReal ? 2 : width > 1 ? 1 : 0, width })
          this.storeFirstVar.push(this.vars.length)
        }
        const scope = this.scopeStack.length ? this.scopeStack[this.scopeStack.length - 1]! : -1
        this.vars.push({ index: this.vars.length, type, width, store, kind, name, range, scope })
        break
      }
      case '$enddefinitions':
        this.finishHeader()
        break
      default:
        break
    }
  }

  private finishHeader(): void {
    const header: VcdHeader = {
      timescale: this.timescale,
      date: this.date,
      version: this.version,
      scopes: this.scopes,
      vars: this.vars,
      storeCount: this.storeKinds.length,
      storeFirstVar: this.storeFirstVar,
    }
    this.header = header
    // id 코드 → 저장소 번호 표(짧은 코드는 배열, 긴 코드는 Map)
    this.lut = new Int32Array(LUT_SIZE).fill(-1)
    for (const [key, store] of this.idToStore) {
      if (key < LUT_SIZE) this.lut[key] = store
      else this.bigIds.set(key, store)
    }
    const n = header.storeCount
    this.counts = new Uint32Array(n)
    this.stores = new Array<Store | null>(n).fill(null)
    if (this.opts.mode === 'load') {
      const wanted = new Uint8Array(n)
      const sel = this.opts.select
      if (sel) {
        for (let i = 0; i < sel.length; i += 1) {
          const v = header.vars[sel[i]!]
          if (v) wanted[v.store] = 1
        }
      } else wanted.fill(1)
      for (let i = 0; i < n; i += 1) {
        if (!wanted[i]) continue
        const k = this.storeKinds[i]!
        this.stores[i] = new Store(k.kind, k.width)
      }
    }
    this.state = 1
    this.opts.onHeader?.(header)
  }

  /* ── 본문 ───────────────────────────────────────────────────────── */

  private warn(msg: MessageKey): void {
    if (this.warnings.length < 20) this.warnings.push(msg)
  }

  private setTime(v: number): number {
    if (v < this.time) {
      if (!this.warnedTime) {
        this.warnedTime = true
        this.warn('vcd.warn.timeBackwards')
      }
      v = this.time
    }
    if (this.firstTime < 0) this.firstTime = v
    this.time = v
    if (v > this.endTime) this.endTime = v
    return v
  }

  private parseBody(start: number, end: number, final: boolean): number {
    const buf = this.buf
    const lut = this.lut
    const stores = this.stores
    const counts = this.counts
    const collect = this.opts.mode === 'load'
    let time = this.time
    let pos = start

    outer: while (pos < end) {
      const c = buf[pos]!
      if (c <= 32) {
        pos += 1
        continue
      }
      if (this.skipComment) {
        // $end 낱말이 나올 때까지 건너뛴다
        let q = pos
        while (q < end && buf[q]! > 32) q += 1
        if (q >= end && !final) break
        if (q - pos === 4 && c === 36 && buf[pos + 1] === 101 && buf[pos + 2] === 110 && buf[pos + 3] === 100) this.skipComment = false
        pos = q
        continue
      }
      switch (c) {
        case 35: {
          // #시각
          let p = pos + 1
          let v = 0
          let d = 0
          while (p < end && (d = buf[p]! - 48) >= 0 && d <= 9) {
            v = v * 10 + d
            p += 1
          }
          while (p < end && buf[p]! > 32) p += 1
          if (p >= end && !final) break outer
          time = this.setTime(v)
          pos = p
          break
        }
        case 48:
        case 49:
        case 120:
        case 88:
        case 122:
        case 90: {
          // 한 비트 값 + id 코드
          const code = c === 48 ? 0 : c === 49 ? 1 : c === 120 || c === 88 ? 2 : 3
          let p = pos + 1
          let key = 0
          let d = 0
          while (p < end && (d = buf[p]!) > 32) {
            key = key * 95 + (d - 32)
            p += 1
          }
          if (p >= end && !final) break outer
          const idx = key < LUT_SIZE ? lut[key]! : (this.bigIds.get(key) ?? -1)
          if (idx >= 0) {
            if (collect) {
              const st = stores[idx]
              if (st) {
                if (st.kind === 0) {
                  const n = st.n
                  if (n === 0 || st.vals![n - 1] !== code) {
                    if (n === st.cap) st.grow()
                    st.times[n] = time
                    st.vals![n] = code
                    st.n = n + 1
                  }
                } else this.vectorChange(st, pos, pos + 1, time)
              }
            } else counts[idx]! += 1
          }
          pos = p
          break
        }
        case 98:
        case 66:
        case 114:
        case 82:
        case 115:
        case 83: {
          // b1010 id / r1.5 id / sText id
          const vs = pos + 1
          let ve = vs
          while (ve < end && buf[ve]! > 32) ve += 1
          if (ve >= end && !final) break outer
          let is = ve
          while (is < end && buf[is]! <= 32) is += 1
          if (is >= end && !final) break outer
          let ie = is
          let key = 0
          while (ie < end && buf[ie]! > 32) {
            key = key * 95 + (buf[ie]! - 32)
            ie += 1
          }
          if (ie >= end && !final) break outer
          const idx = key < LUT_SIZE ? lut[key]! : (this.bigIds.get(key) ?? -1)
          if (idx >= 0 && is < end) {
            if (collect) {
              const st = stores[idx]
              if (st && c !== 115 && c !== 83) {
                if (st.kind === 2) this.realChange(st, vs, ve, time)
                else if (st.kind === 1) this.vectorChange(st, vs, ve, time)
                else {
                  // 한 비트 신호에 b0 형태로 쓴 경우
                  const ch = buf[ve - 1]!
                  const code = ch === 48 ? 0 : ch === 49 ? 1 : ch === 122 || ch === 90 ? 3 : 2
                  const n = st.n
                  if (ve > vs && (n === 0 || st.vals![n - 1] !== code)) {
                    if (n === st.cap) st.grow()
                    st.times[n] = time
                    st.vals![n] = code
                    st.n = n + 1
                  }
                }
              }
            } else counts[idx]! += 1
          }
          pos = ie
          break
        }
        case 36: {
          // $dumpvars $end 같은 명령. $comment 만 $end 까지 건너뛴다.
          let q = pos + 1
          while (q < end && buf[q]! > 32) q += 1
          if (q >= end && !final) break outer
          if (q - pos === 8 && buf[pos + 1] === 99 && buf[pos + 2] === 111 && buf[pos + 3] === 109) this.skipComment = true
          pos = q
          break
        }
        default: {
          let q = pos + 1
          while (q < end && buf[q]! > 32) q += 1
          if (q >= end && !final) break outer
          pos = q
        }
      }
    }
    this.time = time
    return pos
  }

  /** `b101x` 같은 벡터 값을 단어 두 벌로 풀어 저장소에 붙인다. 왼쪽이 모자라면 규칙대로 채운다. */
  private vectorChange(st: Store, vs: number, ve: number, time: number): void {
    const buf = this.buf
    const nw = st.nw
    const width = st.width
    if (this.tmpV.length < nw) {
      this.tmpV = new Uint32Array(nw)
      this.tmpM = new Uint32Array(nw)
    }
    const tv = this.tmpV
    const tm = this.tmpM
    for (let j = 0; j < nw; j += 1) {
      tv[j] = 0
      tm[j] = 0
    }
    let anyMask = false
    const len = ve - vs
    const lead = len > 0 ? buf[vs]! : 48
    const fill = lead === 122 || lead === 90 ? 3 : lead === 120 || lead === 88 || lead === 117 || lead === 85 || lead === 119 || lead === 87 || lead === 45 ? 2 : 0
    const bits = Math.min(width, Math.max(len, 0))
    for (let k = 0; k < bits; k += 1) {
      const ch = buf[ve - 1 - k]!
      const w = k >>> 5
      const b = 1 << (k & 31)
      if (ch === 49) tv[w] = tv[w]! | b
      else if (ch !== 48) {
        tm[w] = tm[w]! | b
        anyMask = true
        if (ch === 122 || ch === 90) tv[w] = tv[w]! | b
      }
    }
    if (fill !== 0) {
      for (let k = bits; k < width; k += 1) {
        const w = k >>> 5
        const b = 1 << (k & 31)
        tm[w] = tm[w]! | b
        if (fill === 3) tv[w] = tv[w]! | b
        anyMask = true
      }
    }
    // 같은 값이면 변화로 치지 않는다
    const n = st.n
    if (n > 0) {
      let same = true
      const base = (n - 1) * nw
      const words = st.words!
      const xz = st.xz
      for (let j = 0; j < nw; j += 1) {
        if (words[base + j] !== tv[j] || (xz ? xz[base + j] : 0) !== tm[j]) {
          same = false
          break
        }
      }
      if (same) return
    }
    if (n === st.cap) st.grow()
    if (anyMask && !st.xz) st.xz = new Uint32Array(st.cap * nw)
    const o = n * nw
    const words = st.words!
    for (let j = 0; j < nw; j += 1) words[o + j] = tv[j]!
    if (st.xz) for (let j = 0; j < nw; j += 1) st.xz[o + j] = tm[j]!
    st.times[n] = time
    st.n = n + 1
  }

  private realChange(st: Store, vs: number, ve: number, time: number): void {
    const v = parseReal(this.buf, vs, ve)
    const n = st.n
    if (n > 0 && st.reals![n - 1] === v) return
    if (n === st.cap) st.grow()
    st.times[n] = time
    st.reals![n] = v
    st.n = n + 1
    if (v < st.min) st.min = v
    if (v > st.max) st.max = v
  }
}

/** `-1.25e-3` 같은 실수 글자를 바이트에서 바로 읽는다. 어려운 모양은 parseFloat 로 넘긴다. */
export function parseReal(buf: Uint8Array, s: number, e: number): number {
  let p = s
  let neg = false
  if (buf[p] === 45) {
    neg = true
    p += 1
  } else if (buf[p] === 43) p += 1
  let mant = 0
  let digits = 0
  let scale = 0
  let seenDot = false
  for (; p < e; p += 1) {
    const d = buf[p]! - 48
    if (d >= 0 && d <= 9) {
      if (digits < 15) {
        mant = mant * 10 + d
        if (mant !== 0) digits += 1
        if (seenDot) scale += 1
      } else if (!seenDot) scale -= 1
    } else if (buf[p] === 46 && !seenDot) seenDot = true
    else break
  }
  let exp = 0
  if (p < e) {
    const ch = buf[p]!
    if (ch === 101 || ch === 69) {
      p += 1
      let eneg = false
      if (buf[p] === 45) {
        eneg = true
        p += 1
      } else if (buf[p] === 43) p += 1
      for (; p < e; p += 1) {
        const d = buf[p]! - 48
        if (d < 0 || d > 9) break
        exp = exp * 10 + d
      }
      if (eneg) exp = -exp
    }
    if (p < e) {
      let str = ''
      for (let i = s; i < e; i += 1) str += String.fromCharCode(buf[i]!)
      const f = parseFloat(str)
      return Number.isNaN(f) ? 0 : f
    }
  }
  const total = exp - scale
  let v = mant
  if (total < 0) v = -total < POW10.length ? mant / POW10[-total]! : mant * Math.pow(10, total)
  else if (total > 0) v = total < POW10.length ? mant * POW10[total]! : mant * Math.pow(10, total)
  return neg ? -v : v
}

/** 문자열 전체를 한 번에 파싱하는 도우미(테스트·작은 파일용) */
export function parseVcdBytes(bytes: Uint8Array, opts: ParserOptions, chunkSize = 1 << 22): VcdParser {
  const p = new VcdParser(opts)
  for (let i = 0; i < bytes.length; i += chunkSize) p.feed(bytes.subarray(i, Math.min(bytes.length, i + chunkSize)))
  p.finish()
  return p
}
