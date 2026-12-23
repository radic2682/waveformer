/**
 * 시간 끊김 표시(물결표). 행 하나 또는 도메인 전체를 반주기 경계에서 가른다.
 * 모든 함수는 순수하다. 그리는 모양은 geometry.ts 의 gapGeom 이 만든다.
 */
import { type Domain, type Gap, type WaveDoc, mapDomain, newId, slotCount } from './model'

export function gapsOf(domain: Domain): Gap[] {
  return domain.gaps ?? []
}

/** 이 경계에 (행이 null 이면 도메인 전체의) 끊김이 있는가 */
export function findGap(domain: Domain, b: number, row: string | null): Gap | undefined {
  return gapsOf(domain).find((g) => g.b === b && g.row === row)
}

/** 행 하나에 보이는 끊김 경계들: 도메인 전체 것과 그 행 것. 오름차순. */
export function rowGapBoundaries(domain: Domain, rowId: string): number[] {
  const set = new Set<number>()
  for (const g of gapsOf(domain)) if (g.row === null || g.row === rowId) set.add(g.b)
  return [...set].sort((a, b) => a - b)
}

/** 클럭 행(과 눈금)에 보이는 끊김 경계들: 도메인 전체 끊김만 */
export function domainGapBoundaries(domain: Domain): number[] {
  return gapsOf(domain)
    .filter((g) => g.row === null)
    .map((g) => g.b)
    .sort((a, b) => a - b)
}

/** 끊김을 놓을 수 있는 경계인가: 문서 처음과 끝은 안 된다 */
export function validGapBoundary(doc: WaveDoc, domain: Domain, b: number): boolean {
  return Number.isInteger(b) && b >= 1 && b < slotCount(doc, domain)
}

/**
 * 끊김을 놓는다. row 가 null 이면 도메인 전체. 도메인 전체 끊김은 같은 경계의 행 끊김을 대신한다.
 * 이미 있으면 그대로다.
 */
export function addGap(doc: WaveDoc, domainId: string, b: number, row: string | null, id = newId('p')): WaveDoc {
  const domain = doc.domains.find((d) => d.id === domainId)
  if (!domain || !validGapBoundary(doc, domain, b)) return doc
  if (row !== null && !domain.rows.some((r) => r.id === row)) return doc
  if (findGap(domain, b, row)) return doc
  if (row !== null && findGap(domain, b, null)) return doc
  return mapDomain(doc, domainId, (d) => {
    const rest = row === null ? gapsOf(d).filter((g) => g.b !== b) : gapsOf(d)
    return { ...d, gaps: [...rest, { id, b, row }].sort((x, y) => x.b - y.b) }
  })
}

/** 끊김을 지운다. row 가 null 이면 도메인 전체 끊김만 지운다. */
export function removeGap(doc: WaveDoc, domainId: string, b: number, row: string | null): WaveDoc {
  return mapDomain(doc, domainId, (d) => {
    const gaps = gapsOf(d).filter((g) => !(g.b === b && g.row === row))
    if (gaps.length === gapsOf(d).length) return d
    if (gaps.length) return { ...d, gaps }
    const { gaps: _drop, ...rest } = d
    return rest
  })
}

/** 사이클을 끼우거나 지울 때 경계 at 이후의 끊김을 by 칸 민다. dead 구간 [lo, hi) 의 끊김은 지운다. */
export function shiftGaps(domain: Domain, at: number, by: number, dead?: [number, number]): Domain {
  if (!domain.gaps) return domain
  const moved = domain.gaps
    .filter((g) => !(dead && g.b > dead[0] && g.b < dead[1]))
    .map((g) => (g.b >= at ? { ...g, b: g.b + by } : g))
    .filter((g) => g.b >= 1)
  // 같은 경계에 모인 끊김은 하나만 남긴다. 도메인 전체 끊김은 행 끊김을 대신한다.
  const whole = new Set(moved.filter((g) => g.row === null).map((g) => g.b))
  const seen = new Set<string>()
  const gaps = moved.filter((g) => {
    const key = `${g.row ?? ''}@${g.b}`
    if ((g.row !== null && whole.has(g.b)) || seen.has(key)) return false
    seen.add(key)
    return true
  })
  if (gaps.length) return { ...domain, gaps }
  const { gaps: _drop, ...rest } = domain
  return rest
}

/** 클릭한 x(칸 단위 소수)에서 가장 가까운 경계. 1T 편집이면 사이클 경계만. */
export function nearestGapBoundary(slotPos: number, slots: number, grain: 'full' | 'half'): number {
  const step = grain === 'full' ? 2 : 1
  const b = Math.round(slotPos / step) * step
  const hi = Math.floor((slots - 1) / step) * step
  return Math.max(step, Math.min(hi, b))
}

/** 끊김 하나를 id 로 찾는다. */
export function gapById(domain: Domain, id: string): Gap | undefined {
  return gapsOf(domain).find((g) => g.id === id)
}

/**
 * 끊김을 다른 경계로 옮긴다. 놓을 수 없는 경계거나 같은 자리에 이미 끊김이 있으면 그대로다.
 * 도메인 전체 끊김이 도착한 경계의 행 끊김은 그 끊김이 대신한다.
 */
export function moveGap(doc: WaveDoc, domainId: string, id: string, toB: number): WaveDoc {
  const domain = doc.domains.find((d) => d.id === domainId)
  const gap = domain ? gapById(domain, id) : undefined
  if (!domain || !gap || gap.b === toB || !validGapBoundary(doc, domain, toB)) return doc
  if (findGap(domain, toB, gap.row)) return doc
  if (gap.row !== null && findGap(domain, toB, null)) return doc
  return mapDomain(doc, domainId, (d) => {
    const rest = gapsOf(d).filter((g) => g.id !== id && !(gap.row === null && g.b === toB))
    return { ...d, gaps: [...rest, { ...gap, b: toB }].sort((x, y) => x.b - y.b) }
  })
}

/** 끊김을 id 로 지운다. */
export function removeGapById(doc: WaveDoc, domainId: string, id: string): WaveDoc {
  const domain = doc.domains.find((d) => d.id === domainId)
  const gap = domain ? gapById(domain, id) : undefined
  return gap ? removeGap(doc, domainId, gap.b, gap.row) : doc
}
