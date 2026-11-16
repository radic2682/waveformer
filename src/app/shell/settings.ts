/** 앱 설정. 이 컴퓨터(localStorage)에 기억한다. 테마·전이 모양은 core/theme.ts 의 키를 그대로 쓴다. */
import { MAX_CYCLES, MIN_CYCLES, type WaveDoc, createDoc, setCycles, updateDomain } from '../../core/model'

export interface DocDefaults {
  cycles: number
  /** 기준 클럭 주기(ns) */
  period: number
}

const KEY = 'waveformer.defaults'
export const FALLBACK_DEFAULTS: DocDefaults = { cycles: 24, period: 10 }
export const PERIOD_MIN = 0.1
export const PERIOD_MAX = 100000

export function clampCycles(n: number): number {
  return Math.max(MIN_CYCLES, Math.min(MAX_CYCLES, Math.round(n)))
}

export function loadDefaults(): DocDefaults {
  try {
    const o = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<DocDefaults>
    const cycles = typeof o.cycles === 'number' && Number.isFinite(o.cycles) ? clampCycles(o.cycles) : FALLBACK_DEFAULTS.cycles
    const period =
      typeof o.period === 'number' && Number.isFinite(o.period) && o.period >= PERIOD_MIN && o.period <= PERIOD_MAX
        ? o.period
        : FALLBACK_DEFAULTS.period
    return { cycles, period }
  } catch {
    return { ...FALLBACK_DEFAULTS }
  }
}

export function saveDefaults(d: DocDefaults): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(d))
  } catch {}
}

/** 설정의 기본값을 적용한 새 문서 */
export function createDocWithDefaults(d: DocDefaults = loadDefaults()): WaveDoc {
  const doc = createDoc()
  const base = doc.domains[0]
  const withPeriod = base ? updateDomain(doc, base.id, { period: d.period }) : doc
  return setCycles(withPeriod, d.cycles)
}
