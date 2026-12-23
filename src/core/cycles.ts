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
  type MarkupItem,
  MAX_CYCLES,
  MIN_CYCLES,
  type WaveDoc,
  baseDomain,
  clockOf,
  clockRowId,
  duration,
  mapDomain,
  markupAnchors,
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

const round3 = (n: number) => Math.round(n * 1000) / 1000

/**
 * 마크업과 구간의 시각을 같이 옮긴다(시간 표지와 같은 규칙). 마크업의 점은 그 행의 도메인을 고칠 때만 움직이고,
 * 행이 없는 점과 구간은 기준 도메인을 따른다. 지운 사이클 안에 다 들어 있던 구간은 없어진다.
 */
function shiftTimes(before: WaveDoc, doc: WaveDoc, domainId: string, move: (t: number) => number): WaveDoc {
  const isBase = baseDomain(before).id === domainId
  let out = doc
  if (doc.markup?.length) {
    const domainOf = new Map(markupAnchors(before).map((a) => [a.id, a.domainId]))
    const moves = (row: string | null | undefined) => {
      const d = row ? domainOf.get(row) : undefined
      return d === undefined ? isBase : d === domainId
    }
    const at = (m: MarkupItem, i: number) => (i > 0 && m.kind !== 'pen' && m.kind !== 'highlighter' ? (m.row2 ?? m.row) : m.row)
    out = { ...out, markup: doc.markup.map((m) => ({ ...m, points: m.points.map((p, i): [number, number] => (moves(at(m, i)) ? [round3(move(p[0])), p[1]] : p)) })) }
  }
  if (isBase && doc.regions?.length) {
    const end = duration(doc)
    const regions = doc.regions.flatMap((r) => {
      const t0 = round3(Math.min(end, move(r.t0)))
      const t1 = round3(Math.min(end, move(r.t1)))
      return t1 > t0 ? [{ ...r, t0, t1 }] : []
    })
    if (regions.length) out = { ...out, regions }
    else {
      const { regions: _drop, ...rest } = out
      out = rest
    }
  }
  return out
}

/** 끝이 고정된 도메인(기준이 아닌)에서 밀려 나간 끊김과 화살표, 치수는 버린다. */
function dropPastEnd(doc: WaveDoc, domainId: string, ids: Set<string>): WaveDoc {
  const domain = doc.domains.find((d) => d.id === domainId)!
  const n = slotCount(doc, domain)
  const inside = (a: { from: Anchor; to: Anchor }) => [a.from, a.to].every((e) => !ids.has(e.rowId) || e.b < n)
  const next = mapDomain(doc, domainId, (d) => {
    if (!d.gaps || d.gaps.every((g) => g.b < n)) return d
    const { gaps, ...rest } = d
    const kept = gaps.filter((g) => g.b < n)
    return kept.length ? { ...rest, gaps: kept } : rest
  })
  return { ...next, arrows: next.arrows.filter(inside), ...(next.dims ? { dims: next.dims.filter(inside) } : {}) }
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
  const t0 = c * domain.period
  if (isBase) {
    next = {
      ...next,
      cycles: doc.cycles + 1,
      markers: next.markers.map((m) => (m.t >= t0 - 1e-9 ? { ...m, t: m.t + domain.period } : m)),
    }
  } else next = dropPastEnd(next, domainId, ids)
  return shiftTimes(doc, next, domainId, (t) => (t >= t0 - 1e-9 ? t + domain.period : t))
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
  const t0 = cycle * domain.period
  const t1 = t0 + domain.period
  const move = (t: number) => (t <= t0 + 1e-9 ? t : t < t1 - 1e-9 ? t0 : t - domain.period)
  if (isBase) {
    next = {
      ...next,
      cycles: doc.cycles - 1,
      markers: next.markers.map((m) => (m.t <= t0 + 1e-9 ? m : { ...m, t: move(m.t) })),
    }
  }
  return shiftTimes(doc, next, domainId, move)
}
