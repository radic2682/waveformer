/**
 * 행 밀기를 그릴 때 쓰는 보조 함수.
 * 밀린 행은 앞뒤 끝을 문서 끝까지 이어 그린다: 오른쪽으로 밀면 처음 값을 0 까지 늘이고, 왼쪽으로 밀면 마지막 값을 끝까지 늘인다.
 * 값을 앞이나 뒤에 덧붙인 행(row)과, 그 행을 더 옮겨야 할 칸 수(dxSlots, 소수)를 돌려준다.
 * 그림은 [0, slots * slotW] 로 잘라야 한다.
 */
import { type SignalRow, type Value, rowValues } from './model'

export interface ShiftView {
  row: SignalRow
  slots: number
  /** 덧붙인 행을 가로로 더 옮길 칸 수(음수 가능, 소수 가능) */
  dxSlots: number
}

const cache = new WeakMap<SignalRow, { slots: number; view: ShiftView | null }>()

/** 밀기가 없거나 밀 수 없는 행(클럭, 덤프)이면 null */
export function shiftView(row: SignalRow, slots: number): ShiftView | null {
  if (!row.shift || row.kind === 'clock' || row.src || slots < 1) return null
  const hit = cache.get(row)
  if (hit && hit.slots === slots) return hit.view
  const view = build(row, slots)
  cache.set(row, { slots, view })
  return view
}

function build(row: SignalRow, slots: number): ShiftView {
  const s = (row.shift ?? 0) * 2
  const vals = rowValues(row, slots)
  if (Math.abs(s) >= slots) {
    // 통째로 밀려 나갔다: 남는 건 늘인 끝 값뿐이다
    const v: Value = s > 0 ? vals[0]! : vals[slots - 1]!
    return { row: { ...row, values: new Array<Value>(slots).fill(v), breaks: undefined }, slots, dxSlots: 0 }
  }
  if (s > 0) {
    const p = Math.ceil(s)
    const values = [...new Array<Value>(p).fill(vals[0]!), ...vals]
    return { row: { ...row, values, breaks: row.breaks?.map((b) => b + p) }, slots: slots + p, dxSlots: s - p }
  }
  const p = Math.ceil(-s)
  const values = [...vals, ...new Array<Value>(p).fill(vals[slots - 1]!)]
  return { row: { ...row, values }, slots: slots + p, dxSlots: s }
}

const roundedCache = new WeakMap<SignalRow, { slots: number; out: { values: Value[]; breaks: number[] | undefined } }>()

/** 개요용: 밀기를 가장 가까운 칸으로 바꿔 같은 길이의 값으로 만든다. 밀기가 없으면 null. */
export function shiftedValuesRounded(row: SignalRow, slots: number): { values: Value[]; breaks: number[] | undefined } | null {
  const sh = Math.round((row.shift ?? 0) * 2)
  if (!sh || row.kind === 'clock' || row.src) return null
  const hit = roundedCache.get(row)
  if (hit && hit.slots === slots) return hit.out
  const vals = rowValues(row, slots)
  const values = vals.map((_, i) => vals[Math.min(slots - 1, Math.max(0, i - sh))]!)
  const breaks = row.breaks?.map((b) => b + sh).filter((b) => b > 0 && b < slots)
  const out = { values, breaks: breaks && breaks.length ? breaks : undefined }
  roundedCache.set(row, { slots, out })
  return out
}
