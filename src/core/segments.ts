/**
 * 버스 행의 구간(segment) 편집. 구간은 같은 값이 이어진 칸 덩어리이고, X(비어 있음)인 칸은 구간이 아니다.
 * 모든 함수는 순수하다. 한 제스처(끌기)는 시작 문서에서 매번 새로 계산해 한 번에 적용하면 되돌리기 한 단계가 된다.
 *
 * 겹침 규칙: 옮기거나 늘린 구간은 덮은 칸만 덮어쓰고, 겹친 다른 구간은 덮이지 않은 나머지가 남는다.
 * 'insert' 로 놓으면 덮어쓰는 대신 그 자리에 칸을 끼워 넣고 뒤의 칸을 오른쪽으로 민다.
 */
import { type RowKind, type SignalRow, type Value, type WaveDoc, mapDomain, rowValues, slotCount } from './model'

export type DropMode = 'overwrite' | 'insert'

/** 구간 하나. start 는 포함, end 는 포함하지 않는다(반주기 칸 번호). */
export interface SegSpan {
  start: number
  end: number
}

export interface SegRef extends SegSpan {
  rowId: string
}

export interface SegmentRun extends SegSpan {
  value: Value
}

/** 비어 있는(구간이 아닌) 칸 값. bus 는 X, text 는 빈 글자 */
export const EMPTY: Value = 'x'

export function emptyFor(kind: RowKind): Value {
  return kind === 'text' ? '' : EMPTY
}

/** 구간 개체를 가지는 행인가 */
export function isSegRow(kind: RowKind): kind is 'bus' | 'text' {
  return kind === 'bus' || kind === 'text'
}

/** 값 배열의 구간들(X 가 아닌, 같은 값이 이어진 덩어리). slots 를 넘는 칸은 보지 않는다. */
export function segmentRuns(values: readonly Value[], slots: number = values.length, empty: Value = EMPTY): SegmentRun[] {
  const out: SegmentRun[] = []
  const n = Math.min(slots, values.length)
  for (let i = 0; i < n; i += 1) {
    const v = values[i]!
    if (v === empty) continue
    const last = out[out.length - 1]
    if (last && last.end === i && last.value === v) last.end = i + 1
    else out.push({ start: i, end: i + 1, value: v })
  }
  return out
}

/** slot 칸이 속한 구간. 비어 있는 칸이면 null. */
export function segmentAt(values: readonly Value[], slot: number, empty: Value = EMPTY): SegmentRun | null {
  const v = values[slot]
  if (v === undefined || v === empty || slot < 0) return null
  let a = slot
  let b = slot + 1
  while (a > 0 && values[a - 1] === v) a -= 1
  while (b < values.length && values[b] === v) b += 1
  return { start: a, end: b, value: v }
}

/** slot 경계에서 다음(−1 이면 이전) 구간 경계. 없으면 null. Ctrl+화살표가 쓴다. */
export function nextBoundary(values: readonly Value[], slot: number, dir: 1 | -1): number | null {
  const n = values.length
  if (dir === 1) {
    for (let i = slot + 1; i < n; i += 1) if (values[i] !== values[i - 1]) return i
    return n > slot + 1 ? n - 1 : null
  }
  for (let i = slot - 1; i > 0; i -= 1) if (values[i] !== values[i - 1]) return i
  return slot > 0 ? 0 : null
}

/** 문서가 가진 구간 목록. 선택이 아직 유효한지 확인할 때 쓴다. */
export function segmentExists(doc: WaveDoc, ref: SegRef): boolean {
  for (const d of doc.domains) {
    const row = d.rows.find((r) => r.id === ref.rowId)
    if (!row) continue
    if (!isSegRow(row.kind) || ref.end <= ref.start) return false
    const first = row.values[ref.start]
    if (first === undefined || first === emptyFor(row.kind)) return false
    for (let i = ref.start; i < ref.end; i += 1) if (row.values[i] !== first) return false
    return true
  }
  return false
}

function fill(arr: Value[], a: number, b: number, v: Value): void {
  for (let i = Math.max(0, a); i < b && i < arr.length; i += 1) arr[i] = v
}

/** at 에 칸 count 개(값 v)를 끼워 넣고 뒤를 민다. 배열 길이는 그대로(밀려난 끝은 잘린다). */
function insertCells(arr: Value[], at: number, count: number, v: Value): void {
  const n = arr.length
  arr.splice(at, 0, ...new Array<Value>(count).fill(v))
  arr.length = n
}

function rowArray(row: SignalRow, slots: number): Value[] {
  return rowValues(row, Math.max(slots, row.values.length))
}

/**
 * 구간들을 옮긴다. dSlots 는 칸, dRows 는 같은 도메인 안의 행 번호 차이(대상이 bus 행일 때만 따라간다).
 * 모든 구간이 문서 안에 들도록 dSlots 를 잘라 준다. 옮긴 뒤의 구간 목록도 돌려준다.
 */
export function moveSegments(
  doc: WaveDoc,
  domainId: string,
  items: readonly SegRef[],
  dSlots: number,
  dRows: number,
  mode: DropMode = 'overwrite',
): { doc: WaveDoc; items: SegRef[] } {
  const domain = doc.domains.find((d) => d.id === domainId)
  if (!domain || items.length === 0) return { doc, items: items.slice() }
  const slots = slotCount(doc, domain)
  const lo = Math.min(...items.map((i) => i.start))
  const hi = Math.max(...items.map((i) => i.end))
  const dx = Math.max(-lo, Math.min(slots - hi, Math.round(dSlots)))
  const rowIndex = (id: string) => domain.rows.findIndex((r) => r.id === id)
  const targets = items.map((it) => {
    const src = rowIndex(it.rowId)
    const dst = src >= 0 ? domain.rows[src + dRows] : undefined
    const rowId = dst && isSegRow(dst.kind) && dst.kind === domain.rows[src]?.kind ? dst.id : it.rowId
    return { from: it, rowId, start: it.start + dx, end: it.end + dx }
  })
  if (dx === 0 && targets.every((t) => t.rowId === t.from.rowId)) return { doc, items: items.slice() }

  const arrays = new Map<string, Value[]>()
  const arr = (id: string): Value[] | null => {
    let a = arrays.get(id)
    if (!a) {
      const row = domain.rows.find((r) => r.id === id)
      if (!row) return null
      a = rowArray(row, slots)
      arrays.set(id, a)
    }
    return a
  }
  // 값은 지우기 전에 읽는다
  const emptyOfRow = (id: string) => emptyFor(domain.rows.find((r) => r.id === id)?.kind ?? 'bus')
  const values = targets.map((t) => arr(t.from.rowId)?.[t.from.start] ?? emptyOfRow(t.from.rowId))
  targets.forEach((t) => {
    const a = arr(t.from.rowId)
    if (a) fill(a, t.from.start, t.from.end, emptyOfRow(t.from.rowId))
  })
  const order = targets.map((t, i) => i).sort((a, b) => targets[b]!.start - targets[a]!.start)
  for (const i of order) {
    const t = targets[i]!
    const a = arr(t.rowId)
    if (!a) continue
    if (mode === 'insert') {
      insertCells(a, t.start, t.end - t.start, values[i]!)
    } else fill(a, t.start, t.end, values[i]!)
  }
  const next = mapDomain(doc, domainId, (d) => ({
    ...d,
    rows: d.rows.map((r) => {
      const a = arrays.get(r.id)
      return a ? { ...r, values: a } : r
    }),
  }))
  return { doc: next, items: targets.map((t) => ({ rowId: t.rowId, start: t.start, end: t.end })) }
}

/**
 * 구간의 한쪽 끝을 to(칸 경계)로 옮긴다. 늘어난 칸은 덮어쓰고, 줄어서 비는 칸은 X 가 된다.
 * 'insert' 로 오른쪽 끝을 늘이면 덮어쓰는 대신 칸을 끼워 넣고 뒤를 민다.
 */
export function resizeSegment(
  doc: WaveDoc,
  ref: SegRef,
  edge: 'start' | 'end',
  to: number,
  mode: DropMode = 'overwrite',
): { doc: WaveDoc; item: SegRef } {
  const found = doc.domains.flatMap((d) => d.rows.map((r) => ({ d, r }))).find((x) => x.r.id === ref.rowId)
  if (!found) return { doc, item: ref }
  const slots = slotCount(doc, found.d)
  const a = rowArray(found.r, slots)
  const empty = emptyFor(found.r.kind)
  const v = a[ref.start]
  if (v === undefined || v === empty) return { doc, item: ref }
  const pos = edge === 'start' ? Math.max(0, Math.min(ref.end - 1, Math.round(to))) : Math.min(slots, Math.max(ref.start + 1, Math.round(to)))
  const item: SegRef = edge === 'start' ? { ...ref, start: pos } : { ...ref, end: pos }
  if (pos === (edge === 'start' ? ref.start : ref.end)) return { doc, item: ref }
  if (edge === 'start') {
    if (pos < ref.start) fill(a, pos, ref.start, v)
    else fill(a, ref.start, pos, empty)
  } else if (pos > ref.end) {
    if (mode === 'insert') insertCells(a, ref.end, pos - ref.end, v)
    else fill(a, ref.end, pos, v)
  } else fill(a, pos, ref.end, empty)
  const next = mapDomain(doc, found.d.id, (d) => ({ ...d, rows: d.rows.map((r) => (r.id === ref.rowId ? { ...r, values: a } : r)) }))
  return { doc: next, item }
}

/** [start, end) 칸에 새 구간을 만든다. 겹친 구간은 나머지만 남는다. 'insert' 면 칸을 끼워 넣고 뒤를 민다. */
export function createSegment(
  doc: WaveDoc,
  rowId: string,
  start: number,
  end: number,
  value: Value,
  mode: DropMode = 'overwrite',
): { doc: WaveDoc; item: SegRef | null } {
  const found = doc.domains.flatMap((d) => d.rows.map((r) => ({ d, r }))).find((x) => x.r.id === rowId)
  if (!found || !isSegRow(found.r.kind)) return { doc, item: null }
  const slots = slotCount(doc, found.d)
  const s = Math.max(0, Math.min(start, end))
  const e = Math.min(slots, Math.max(start, end))
  if (e <= s) return { doc, item: null }
  const a = rowArray(found.r, slots)
  if (mode === 'insert') insertCells(a, s, e - s, value)
  else fill(a, s, e, value)
  const next = mapDomain(doc, found.d.id, (d) => ({ ...d, rows: d.rows.map((r) => (r.id === rowId ? { ...r, values: a } : r)) }))
  return { doc: next, item: { rowId, start: s, end: e } }
}
