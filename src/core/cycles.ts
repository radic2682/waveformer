/**
 * 사이클 끼우기 / 지우기. 한 도메인의 모든 행(클럭 행 포함)을 같이 민다.
 *
 * - 기준 도메인(첫 도메인)이면 문서 길이(cycles)와 시간 표지도 함께 늘고 준다.
 *   다른 도메인은 문서 시간이 그대로라서, 끼우면 맨 끝 값이 밀려 나가고 지우면 끝 값이 이어진다.
 * - 끼운 사이클은 바로 앞 값을 이어 간다(새 전이가 생기지 않는다).
 * - 화살표 끝점은 같이 밀린다. 지운 사이클 안에 있던 끝점의 화살표는 함께 지운다.
 */
import { shiftGaps } from './gaps'
import {
  type Anchor,
  MAX_CYCLES,
  MIN_CYCLES,
  type WaveDoc,
  baseDomain,
  clockOf,
  clockRowId,
  mapDomain,
  rowValues,
  shiftBreaks,
  shiftClockGates,
  slotCount,
  valueAt,
  withRowValues,
} from './model'

function shiftArrows<T extends { from: Anchor; to: Anchor }>(arrows: T[], rowIds: Set<string>, at: number, by: number, dead?: [number, number]): T[] {
  const out: T[] = []
  for (const a of arrows) {
    let drop = false
    const move = (end: Anchor) => {
      if (!rowIds.has(end.rowId)) return end
      if (dead && end.b >= dead[0] && end.b < dead[1]) {
        drop = true
        return end
      }
      return end.b >= at ? { ...end, b: end.b + by } : end
    }
    const from = move(a.from)
    const to = move(a.to)
    if (!drop) out.push(from === a.from && to === a.to ? a : { ...a, from, to })
  }
  return out
}

/** 도메인에 사이클이 몇 개 있는가(반 사이클이 걸치면 올림) */
export function cycleCount(doc: WaveDoc, domainId: string): number {
  const d = doc.domains.find((x) => x.id === domainId)
  return d ? Math.ceil(slotCount(doc, d) / 2) : 0
}

/** cycle 번째 사이클 앞에 빈(이어 가는) 사이클 하나를 끼운다. cycle 은 0..개수. */
export function insertCycle(doc: WaveDoc, domainId: string, cycle: number): WaveDoc {
  const domain = doc.domains.find((d) => d.id === domainId)
  if (!domain) return doc
  const isBase = baseDomain(doc).id === domainId
  if (isBase && doc.cycles >= MAX_CYCLES) return doc
  const c = Math.max(0, Math.min(cycle, cycleCount(doc, domainId)))
  const s = c * 2
  const n = slotCount(doc, domain)
  let next = mapDomain(doc, domainId, (d) => ({
    ...d,
    rows: d.rows.map((row) => {
      if (row.kind === 'clock') return { ...row, clock: shiftClockGates(clockOf(row), c, 1) }
      const values = rowValues(row, Math.max(n, row.values.length))
      const at = Math.min(s, values.length)
      const hold = valueAt(row, Math.max(0, at - 1))
      values.splice(at, 0, hold, hold)
      return withRowValues(row, values, shiftBreaks(row.breaks, at, 2))
    }),
  }))
  const ids = new Set([clockRowId(domainId), ...domain.rows.map((r) => r.id)])
  next = mapDomain(next, domainId, (d) => shiftGaps(d, s, 2))
  next = { ...next, arrows: shiftArrows(next.arrows, ids, s, 2) }
  if (next.dims) next = { ...next, dims: shiftArrows(next.dims, ids, s, 2) }
  if (isBase) {
    const t0 = c * domain.period
    next = {
      ...next,
      cycles: doc.cycles + 1,
      markers: next.markers.map((m) => (m.t >= t0 - 1e-9 ? { ...m, t: m.t + domain.period } : m)),
    }
  }
  return next
}

/** cycle 번째 사이클을 지운다. 마지막 하나 남은 사이클은 지우지 않는다. */
export function deleteCycle(doc: WaveDoc, domainId: string, cycle: number): WaveDoc {
  const domain = doc.domains.find((d) => d.id === domainId)
  if (!domain) return doc
  const isBase = baseDomain(doc).id === domainId
  const count = cycleCount(doc, domainId)
  if (count <= MIN_CYCLES || cycle < 0 || cycle >= count) return doc
  const s = cycle * 2
  const n = slotCount(doc, domain)
  let next = mapDomain(doc, domainId, (d) => ({
    ...d,
    rows: d.rows.map((row) => {
      if (row.kind === 'clock') return { ...row, clock: shiftClockGates(clockOf(row), cycle, -1) }
      const values = rowValues(row, Math.max(n, row.values.length))
      values.splice(s, 2)
      return withRowValues(row, values, shiftBreaks(row.breaks, s, -2))
    }),
  }))
  const ids = new Set([clockRowId(domainId), ...domain.rows.map((r) => r.id)])
  next = mapDomain(next, domainId, (d) => shiftGaps(d, s + 2, -2, [s, s + 2]))
  next = { ...next, arrows: shiftArrows(next.arrows, ids, s + 2, -2, [s, s + 2]) }
  if (next.dims) next = { ...next, dims: shiftArrows(next.dims, ids, s + 2, -2, [s, s + 2]) }
  if (isBase) {
    const t0 = cycle * domain.period
    const t1 = t0 + domain.period
    next = {
      ...next,
      cycles: doc.cycles - 1,
      markers: next.markers.map((m) => (m.t <= t0 + 1e-9 ? m : m.t < t1 - 1e-9 ? { ...m, t: t0 } : { ...m, t: m.t - domain.period })),
    }
  }
  return next
}
