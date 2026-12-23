/**
 * 버스 행의 구간(segment) 편집. 구간은 같은 값이 이어진 칸 덩어리이고, X(비어 있음)인 칸은 구간이 아니다.
 * 모든 함수는 순수하다. 한 제스처(끌기)는 시작 문서에서 매번 새로 계산해 한 번에 적용하면 되돌리기 한 단계가 된다.
 *
 * 구간 경계는 값이 바뀌는 곳이거나, 행의 breaks 에 든 칸(값이 같아도 새 구간이 시작되는 곳)이다.
 *
 * 겹침 규칙: 옮기거나 늘린 구간은 덮은 칸만 덮어쓰고, 겹친 다른 구간은 덮이지 않은 나머지가 남는다.
 * 'insert' 로 놓으면 덮어쓰는 대신 그 자리에 칸을 끼워 넣고 뒤의 칸을 오른쪽으로 민다.
 */
import { type RowKind, type SignalRow, type Value, type WaveDoc, mapDomain, mapRow, rowValues, setRange, slotCount, withRowValues } from './model'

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

/** 값 배열의 구간들(X 가 아닌, 같은 값이 이어진 덩어리). slots 를 넘는 칸은 보지 않는다. breaks 에 든 칸에서는 값이 같아도 구간이 나뉜다. */
export function segmentRuns(values: readonly Value[], slots: number = values.length, empty: Value = EMPTY, breaks?: readonly number[]): SegmentRun[] {
  const out: SegmentRun[] = []
  const n = Math.min(slots, values.length)
  const br = breaks && breaks.length ? new Set(breaks) : null
  for (let i = 0; i < n; i += 1) {
    const v = values[i]!
    if (v === empty) continue
    const last = out[out.length - 1]
    if (last && last.end === i && last.value === v && !(br && br.has(i))) last.end = i + 1
    else out.push({ start: i, end: i + 1, value: v })
  }
  return out
}

/** slot 칸이 속한 구간. 비어 있는 칸이면 null. */
export function segmentAt(values: readonly Value[], slot: number, empty: Value = EMPTY, breaks?: readonly number[]): SegmentRun | null {
  return segmentAtBy((i) => values[i], values.length, slot, empty, breaks)
}

/** Same as segmentAt, but reads cells through get so a row of n cells never has to be expanded into an array (hover on a long dump). */
export function segmentAtBy(get: (i: number) => Value | undefined, n: number, slot: number, empty: Value = EMPTY, breaks?: readonly number[]): SegmentRun | null {
  const v = slot >= 0 && slot < n ? get(slot) : undefined
  if (v === undefined || v === empty || slot < 0) return null
  return runAtBy(get, n, slot, v, breaks)
}

/** The run of equal cells (breaks split it) around slot, empty cells included. Reads only the cells of that run. */
function runAtBy(get: (i: number) => Value | undefined, n: number, slot: number, v: Value, breaks?: readonly number[]): SegmentRun {
  const br = breaks && breaks.length ? new Set(breaks) : null
  let a = slot
  let b = slot + 1
  while (a > 0 && get(a - 1) === v && !(br && br.has(a))) a -= 1
  while (b < n && get(b) === v && !(br && br.has(b))) b += 1
  return { start: a, end: b, value: v }
}

/**
 * The run around slot (empty cells included, like geometry.segments) plus the run before and after it, or null when slot is
 * outside the row. Enough to draw one box's outline without walking the whole row.
 */
export function runsAroundBy(get: (i: number) => Value | undefined, n: number, slot: number, breaks?: readonly number[]): { prev: SegmentRun | null; cur: SegmentRun; next: SegmentRun | null } | null {
  const v = slot >= 0 && slot < n ? get(slot) : undefined
  if (v === undefined) return null
  const cur = runAtBy(get, n, slot, v, breaks)
  const prev = cur.start > 0 ? runAtBy(get, n, cur.start - 1, get(cur.start - 1)!, breaks) : null
  const next = cur.end < n ? runAtBy(get, n, cur.end, get(cur.end)!, breaks) : null
  return { prev, cur, next }
}

/** slot 경계에서 다음(−1 이면 이전) 구간 경계. 없으면 null. Ctrl+화살표가 쓴다. */
export function nextBoundary(values: readonly Value[], slot: number, dir: 1 | -1, breaks?: readonly number[]): number | null {
  return nextBoundaryBy((i) => values[i], values.length, slot, dir, breaks)
}

/** Same as nextBoundary but reads cells through get and stops at the first boundary, so a long row is never expanded. */
export function nextBoundaryBy(get: (i: number) => Value | undefined, n: number, slot: number, dir: 1 | -1, breaks?: readonly number[]): number | null {
  const br = breaks && breaks.length ? new Set(breaks) : null
  const edge = (i: number) => get(i) !== get(i - 1) || (br !== null && br.has(i))
  if (dir === 1) {
    for (let i = slot + 1; i < n; i += 1) if (edge(i)) return i
    return n > slot + 1 ? n - 1 : null
  }
  for (let i = slot - 1; i > 0; i -= 1) if (edge(i)) return i
  return slot > 0 ? 0 : null
}

/** 문서가 가진 구간 목록. 선택이 아직 유효한지 확인할 때 쓴다. 구간 안에 나눔이 있으면 한 구간이 아니다. */
export function segmentExists(doc: WaveDoc, ref: SegRef): boolean {
  for (const d of doc.domains) {
    const row = d.rows.find((r) => r.id === ref.rowId)
    if (!row) continue
    if (!isSegRow(row.kind) || ref.end <= ref.start) return false
    const first = row.values[ref.start]
    if (first === undefined || first === emptyFor(row.kind)) return false
    for (let i = ref.start; i < ref.end; i += 1) if (row.values[i] !== first) return false
    if (row.breaks?.some((b) => b > ref.start && b < ref.end)) return false
    return true
  }
  return false
}

/** 한 행의 값 배열과 구간 나눔. 편집 중에만 쓰고, 끝나면 commitCells 로 행에 돌려준다. */
interface Cells {
  v: Value[]
  br: Set<number>
}

function cellsOf(row: SignalRow, slots: number): Cells {
  return { v: rowValues(row, Math.max(slots, row.values.length)), br: new Set(row.breaks ?? []) }
}

function commitCells(row: SignalRow, c: Cells): SignalRow {
  return withRowValues(row, c.v, [...c.br])
}

/** [a, b) 칸을 v 로 채운다. 그 안의 구간 나눔은 없어진다. */
function fillCells(c: Cells, a: number, b: number, v: Value): void {
  for (let i = Math.max(0, a); i < b && i < c.v.length; i += 1) c.v[i] = v
  for (let k = a + 1; k < b; k += 1) c.br.delete(k)
}

/** [a, b) 칸의 구간을 치운다(빈 값으로). 양 끝 경계의 나눔도 함께 없어진다. */
function vacateCells(c: Cells, a: number, b: number, empty: Value): void {
  for (let i = Math.max(0, a); i < b && i < c.v.length; i += 1) c.v[i] = empty
  for (let k = a; k <= b; k += 1) c.br.delete(k)
}

/** at 에 칸 count 개(값 v)를 끼워 넣고 뒤를 민다. 배열 길이는 그대로(밀려난 끝은 잘린다). */
function insertCellsB(c: Cells, at: number, count: number, v: Value): void {
  const n = c.v.length
  c.v.splice(at, 0, ...new Array<Value>(count).fill(v))
  c.v.length = n
  const moved = [...c.br].map((k) => (k >= at ? k + count : k))
  c.br = new Set(moved.filter((k) => k < n))
}

/** [a, b) 구간이 값이 같은 이웃과 이어 붙지 않도록 양 끝에 나눔을 둔다. */
function separate(c: Cells, a: number, b: number): void {
  if (a > 0 && c.v[a] === c.v[a - 1]) c.br.add(a)
  if (b < c.v.length && c.v[b] === c.v[b - 1]) c.br.add(b)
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

  const arrays = new Map<string, Cells>()
  const arr = (id: string): Cells | null => {
    let a = arrays.get(id)
    if (!a) {
      const row = domain.rows.find((r) => r.id === id)
      if (!row) return null
      a = cellsOf(row, slots)
      arrays.set(id, a)
    }
    return a
  }
  // 값은 지우기 전에 읽는다
  const emptyOfRow = (id: string) => emptyFor(domain.rows.find((r) => r.id === id)?.kind ?? 'bus')
  const values = targets.map((t) => arr(t.from.rowId)?.v[t.from.start] ?? emptyOfRow(t.from.rowId))
  targets.forEach((t) => {
    const a = arr(t.from.rowId)
    if (a) vacateCells(a, t.from.start, t.from.end, emptyOfRow(t.from.rowId))
  })
  const order = targets.map((t, i) => i).sort((a, b) => targets[b]!.start - targets[a]!.start)
  for (const i of order) {
    const t = targets[i]!
    const a = arr(t.rowId)
    if (!a) continue
    if (mode === 'insert') {
      insertCellsB(a, t.start, t.end - t.start, values[i]!)
    } else fillCells(a, t.start, t.end, values[i]!)
    // 옮긴 구간은 값이 같은 이웃과 합쳐지지 않는다
    separate(a, t.start, t.end)
  }
  const next = mapDomain(doc, domainId, (d) => ({
    ...d,
    rows: d.rows.map((r) => {
      const a = arrays.get(r.id)
      return a ? commitCells(r, a) : r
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
  const a = cellsOf(found.r, slots)
  const empty = emptyFor(found.r.kind)
  const v = a.v[ref.start]
  if (v === undefined || v === empty) return { doc, item: ref }
  const pos = edge === 'start' ? Math.max(0, Math.min(ref.end - 1, Math.round(to))) : Math.min(slots, Math.max(ref.start + 1, Math.round(to)))
  const item: SegRef = edge === 'start' ? { ...ref, start: pos } : { ...ref, end: pos }
  if (pos === (edge === 'start' ? ref.start : ref.end)) return { doc, item: ref }
  if (edge === 'start') {
    if (pos < ref.start) fillCells(a, pos, ref.end, v)
    else vacateCells(a, ref.start, pos, empty)
  } else if (pos > ref.end) {
    if (mode === 'insert') insertCellsB(a, ref.end, pos - ref.end, v)
    // 늘어난 구간 전체를 채운다: 옛 끝에 있던 나눔도 없어져야 하나로 이어진다
    else fillCells(a, ref.start, pos, v)
  } else vacateCells(a, pos, ref.end, empty)
  // 늘어난 구간은 덮어쓴 자리 옆의 같은 값과 합쳐지지 않는다
  if (edge === 'start' ? pos < ref.start : pos > ref.end) separate(a, item.start, item.end)
  const next = mapDomain(doc, found.d.id, (d) => ({ ...d, rows: d.rows.map((r) => (r.id === ref.rowId ? commitCells(r, a) : r)) }))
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
  const a = cellsOf(found.r, slots)
  if (mode === 'insert') insertCellsB(a, s, e - s, value)
  else fillCells(a, s, e, value)
  // 같은 값의 이웃 옆에 만들어도 합쳐지지 않는다
  separate(a, s, e)
  const next = mapDomain(doc, found.d.id, (d) => ({ ...d, rows: d.rows.map((r) => (r.id === rowId ? commitCells(r, a) : r)) }))
  return { doc: next, item: { rowId, start: s, end: e } }
}

/**
 * [start, end) 칸의 값을 바꾼다(bus·text 행). 값이 같은 이웃과 합쳐지지 않도록 양 끝에 나눔을 두고,
 * 비우면 구간의 나눔도 함께 없앤다. 그 밖의 행은 setRange 와 같다.
 */
export function setSegmentValue(doc: WaveDoc, rowId: string, start: number, end: number, value: Value): WaveDoc {
  const found = doc.domains.flatMap((d) => d.rows.map((r) => ({ d, r }))).find((x) => x.r.id === rowId)
  if (!found || !isSegRow(found.r.kind)) return setRange(doc, rowId, start, end, value)
  if (end <= start) return doc
  const a = cellsOf(found.r, slotCount(doc, found.d))
  if (value === emptyFor(found.r.kind)) vacateCells(a, start, end, value)
  else {
    fillCells(a, start, end, value)
    separate(a, start, end)
  }
  return mapRow(doc, rowId, (row) => commitCells(row, a))
}

/** slot 칸에서 구간을 둘로 나눈다(그 칸이 새 구간의 처음). 이미 경계이거나 구간이 아니면 그대로. */
export function splitSegment(doc: WaveDoc, rowId: string, slot: number): WaveDoc {
  return mapRow(doc, rowId, (row, domain) => {
    if (!isSegRow(row.kind)) return row
    const a = cellsOf(row, slotCount(doc, domain))
    const seg = segmentAt(a.v, slot, emptyFor(row.kind), [...a.br])
    if (!seg || seg.start === slot) return row
    a.br.add(slot)
    return commitCells(row, a)
  })
}

/** [start, end) 안의 구간 나눔이 있는가(합칠 수 있는가) */
export function canMergeSegments(row: SignalRow, start: number, end: number): boolean {
  return isSegRow(row.kind) && !!row.breaks?.some((b) => b > start && b < end && row.values[b] === row.values[b - 1] && row.values[b] !== emptyFor(row.kind))
}

/** [start, end) 칸에 걸친 값이 같은 구간들을 하나로 합친다. 값이 다른 구간 사이의 경계는 그대로다. */
export function mergeSegments(doc: WaveDoc, rowId: string, start: number, end: number): WaveDoc {
  return mapRow(doc, rowId, (row) => {
    if (!canMergeSegments(row, start, end)) return row
    return withRowValues(row, row.values, row.breaks!.filter((b) => b <= start || b >= end))
  })
}
