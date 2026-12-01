/**
 * 보기 세션(열었던 파일, 보이는 신호, 구간, 표지, 확대 상태)을 작은 JSON 으로 저장하고 읽는다.
 * 순수 함수만 둔다. 파일 읽고 쓰기는 files.ts 가 맡는다.
 */
import type { VcdHeader, VcdVar } from './types'
type VecRadix = 'hex' | 'dec' | 'bin'
import { type AnalogSpec, type ValueMap, coerceAnalog, coerceValueMaps } from '../core/model'

export const SESSION_VERSION = 1

export const HIGHLIGHT_KEYS = ['yellow', 'green', 'blue', 'pink', 'orange', 'violet'] as const
export type HighlightKey = (typeof HIGHLIGHT_KEYS)[number]

export function isHighlightKey(v: unknown): v is HighlightKey {
  return typeof v === 'string' && (HIGHLIGHT_KEYS as readonly string[]).includes(v)
}

export interface VcdRegion {
  id: string
  t0: number
  t1: number
  color: HighlightKey
  label: string
}

export interface VcdMarker {
  id: string
  t: number
}

export interface ViewerSession {
  version: number
  file: { name: string; size: number; path: string | null }
  radix: VecRadix
  rows: { path: string; color: HighlightKey | null; radix: VecRadix | null; analog?: AnalogSpec; colorByValue?: boolean; map?: string }[]
  /** 값 이름표들 */
  valueMaps?: ValueMap[]
  regions: Omit<VcdRegion, 'id'>[]
  markers: number[]
  view: { t0: number; t1: number } | null
}

/** 신호의 계층 경로 `top.sub.name[7:0]` */
export function varPath(header: Pick<VcdHeader, 'scopes'>, v: Pick<VcdVar, 'scope' | 'name' | 'range'>): string {
  const parts: string[] = []
  for (let s = v.scope; s >= 0; s = header.scopes[s]!.parent) parts.push(header.scopes[s]!.name)
  parts.reverse()
  parts.push(v.name + (v.range ? ` ${v.range}` : ''))
  return parts.join('.')
}

const isRadix = (v: unknown): v is VecRadix => v === 'hex' || v === 'dec' || v === 'bin'
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** 글자를 세션으로 읽는다. 모양이 맞지 않으면 null. 빠진 값은 기본값으로 채운다. */
export function deserializeSession(text: string): ViewerSession | null {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return null
  }
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  if (typeof o.version !== 'number' || o.version > SESSION_VERSION) return null
  const f = (o.file ?? {}) as Record<string, unknown>
  const file = {
    name: typeof f.name === 'string' ? f.name : '',
    size: isNum(f.size) ? f.size : 0,
    path: typeof f.path === 'string' ? f.path : null,
  }
  const rows: ViewerSession['rows'] = []
  if (Array.isArray(o.rows)) {
    for (const r of o.rows) {
      const x = r as Record<string, unknown> | null
      if (!x || typeof x.path !== 'string') continue
      const analog = coerceAnalog(x.analog)
      rows.push({
        path: x.path,
        color: isHighlightKey(x.color) ? x.color : null,
        radix: isRadix(x.radix) ? x.radix : null,
        ...(analog ? { analog } : {}),
        ...(x.colorByValue === true ? { colorByValue: true } : {}),
        ...(typeof x.map === 'string' ? { map: x.map } : {}),
      })
    }
  }
  const regions: ViewerSession['regions'] = []
  if (Array.isArray(o.regions)) {
    for (const r of o.regions) {
      const x = r as Record<string, unknown> | null
      if (!x || !isNum(x.t0) || !isNum(x.t1)) continue
      regions.push({
        t0: Math.min(x.t0, x.t1),
        t1: Math.max(x.t0, x.t1),
        color: isHighlightKey(x.color) ? x.color : 'yellow',
        label: typeof x.label === 'string' ? x.label : '',
      })
    }
  }
  const markers = Array.isArray(o.markers) ? o.markers.filter(isNum) : []
  const v = o.view as Record<string, unknown> | null | undefined
  const view = v && isNum(v.t0) && isNum(v.t1) && v.t1 > v.t0 ? { t0: v.t0, t1: v.t1 } : null
  const valueMaps = coerceValueMaps(o.valueMaps)
  const known = new Set(valueMaps.map((m) => m.id))
  for (const r of rows) if (r.map && !known.has(r.map)) delete r.map
  return { version: SESSION_VERSION, file, radix: isRadix(o.radix) ? o.radix : 'hex', rows, ...(valueMaps.length ? { valueMaps } : {}), regions, markers, view }
}

/** 파일 이름에서 세션 파일 이름 */
export function sessionFileName(vcdName: string): string {
  return `${vcdName.replace(/\.vcd$/i, '')}.wfview.json`
}

const CLOCK_NAME = /(^|[_.])(clk|clock|ck)([_\d]|$)/i

/**
 * 파일을 처음 열 때 보여 줄 신호 번호. 클럭처럼 보이는 1비트 신호를 먼저, 이어서 가장 바깥 모듈의
 * 신호를 헤더 순서대로 채워 최대 `max` 개. 바깥 모듈에 신호가 없으면 첫 하위 모듈로 내려간다.
 */
export function defaultVars(header: Pick<VcdHeader, 'scopes' | 'vars'>, max = 8): number[] {
  const byScope = new Map<number, VcdVar[]>()
  for (const v of header.vars) {
    const list = byScope.get(v.scope)
    if (list) list.push(v)
    else byScope.set(v.scope, [v])
  }
  const pool: VcdVar[] = []
  // 신호가 있는 가장 바깥(번호가 앞선) 모듈부터, 모자라면 다음 모듈로
  const order = [-1, ...header.scopes.map((_, i) => i)]
  for (const s of order) {
    for (const v of byScope.get(s) ?? []) pool.push(v)
    if (pool.length >= max) break
  }
  const clocks = pool.filter((v) => v.kind === 'bit' && CLOCK_NAME.test(v.name))
  const rest = pool.filter((v) => !clocks.includes(v))
  return [...clocks, ...rest].slice(0, max).map((v) => v.index)
}
