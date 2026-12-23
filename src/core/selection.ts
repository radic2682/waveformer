/**
 * 파형 칸 범위 선택과 그 위의 편집(복사·붙여넣기·채우기·반전·자동 증가).
 * 선택은 한 도메인 안의 직사각형이다: 행 번호 r0..r1(둘 다 포함)과 반주기 칸 s0..s1(s1 은 포함 안 함).
 */
import { formatBusValue, incrementValue, parseBusValue } from './busvalue'
import { copyName } from './rowops'
import { commonGroup } from './groups'
import { type ClipMarkup, copyMarkupRange, copyMarkupRows, pasteMarkup } from './markup'
import {
  type Grain,
  type RowKind,
  type SignalRow,
  type Value,
  type WaveDoc,
  defaultValue,
  grainRange,
  mapDomain,
  newId,
  rowValues,
  shiftBreaks,
  withRowValues,
  slotCount,
} from './model'

export interface Selection {
  domainId: string
  r0: number
  r1: number
  s0: number
  s1: number
}

export interface Clip {
  /** 칸 수 */
  width: number
  rows: { kind: RowKind; values: Value[]; /** 값이 같아도 구간이 나뉜 칸(클립 안 번호) */ breaks?: number[] }[]
  /** 행 통째로 복사한 클립이면 그 행들(이름, 색, 폭 포함). 붙여넣기는 새 행이 된다. */
  whole?: SignalRow[]
  /** 범위 안(또는 복사한 행)에 있던 마크업. 붙일 때 같이 놓인다. */
  markup?: ClipMarkup
}

/** 붙여넣기 방식: 덮어쓰기, 또는 끼워 넣고 뒤의 칸을 오른쪽으로 밀기 */
export type PasteMode = 'overwrite' | 'insert'
/** 붙여넣기를 거절한 까닭. bus 값은 bit 행에 넣을 수 없다. */
export type PasteRefusal = 'busToBit'

/** 두 모서리 칸(행 번호, 칸 번호)에서 편집 단위에 맞춘 선택 범위를 만든다. */
export function makeSelection(
  domainId: string,
  a: { row: number; slot: number },
  b: { row: number; slot: number },
  grain: Grain,
  slots: number,
): Selection {
  const lo = grainRange(Math.min(a.slot, b.slot), grain)[0]
  const hi = grainRange(Math.max(a.slot, b.slot), grain)[1]
  return {
    domainId,
    r0: Math.min(a.row, b.row),
    r1: Math.max(a.row, b.row),
    s0: Math.max(0, lo),
    s1: Math.min(slots, hi),
  }
}

/** Shift+클릭: 선택과 새 칸을 모두 덮도록 넓힌다. 다른 도메인이면 새 칸만 고른다. */
export function extendSelection(
  sel: Selection | null,
  domainId: string,
  cell: { row: number; slot: number },
  grain: Grain,
  slots: number,
): Selection {
  const target = makeSelection(domainId, cell, cell, grain, slots)
  if (!sel || sel.domainId !== domainId) return target
  return {
    domainId,
    r0: Math.min(sel.r0, target.r0),
    r1: Math.max(sel.r1, target.r1),
    s0: Math.min(sel.s0, target.s0),
    s1: Math.max(sel.s1, target.s1),
  }
}

/** 문서가 바뀐 뒤에도 선택이 유효하도록 다듬는다. 남은 칸이 없으면 null. */
export function clampSelection(doc: WaveDoc, sel: Selection | null): Selection | null {
  if (!sel) return null
  const domain = doc.domains.find((d) => d.id === sel.domainId)
  if (!domain || domain.rows.length === 0) return null
  const slots = slotCount(doc, domain)
  const r0 = Math.max(0, sel.r0)
  const r1 = Math.min(domain.rows.length - 1, sel.r1)
  const s0 = Math.max(0, sel.s0)
  const s1 = Math.min(slots, sel.s1)
  if (r0 > r1 || s0 >= s1) return null
  return r0 === sel.r0 && r1 === sel.r1 && s0 === sel.s0 && s1 === sel.s1 ? sel : { domainId: sel.domainId, r0, r1, s0, s1 }
}

export function selectedRows(doc: WaveDoc, sel: Selection): SignalRow[] {
  const domain = doc.domains.find((d) => d.id === sel.domainId)
  return domain ? domain.rows.slice(sel.r0, sel.r1 + 1) : []
}

export function hasBusRow(doc: WaveDoc, sel: Selection): boolean {
  return selectedRows(doc, sel).some((r) => r.kind === 'bus')
}

export function hasBitRow(doc: WaveDoc, sel: Selection): boolean {
  return selectedRows(doc, sel).some((r) => r.kind === 'bit')
}

/** 선택한 행 안의 값을 바꾼다. fn 이 null 을 돌려주면 그 행은 그대로 둔다. */
function editSelection(doc: WaveDoc, sel: Selection, fn: (row: SignalRow, from: Value[]) => Value[] | null): WaveDoc {
  const checked = clampSelection(doc, sel)
  if (!checked) return doc
  return mapDomain(doc, checked.domainId, (domain) => {
    let changed = false
    const rows = domain.rows.map((row, i) => {
      if (i < checked.r0 || i > checked.r1 || row.kind === 'clock') return row
      const n = Math.max(checked.s1, row.values.length)
      const all = rowValues(row, n)
      const slice = all.slice(checked.s0, checked.s1)
      const out = fn(row, slice)
      if (!out || out.every((v, k) => v === slice[k])) return row
      changed = true
      for (let k = 0; k < out.length; k += 1) all[checked.s0 + k] = out[k]!
      // 새로 채운 범위 안의 구간 나눔은 없어진다
      return withRowValues(row, all, row.breaks?.filter((b) => b <= checked.s0 || b >= checked.s1))
    })
    return changed ? { ...domain, rows } : domain
  })
}

/** Delete: 행의 기본값(bit 는 Low, bus 는 X)으로 되돌린다. */
export function clearSelection(doc: WaveDoc, sel: Selection): WaveDoc {
  return editSelection(doc, sel, (row, from) => from.map(() => defaultValue(row.kind)))
}

/** High / Low / X / Z 로 채운다. bus 행에는 X 와 Z 만 들어간다. */
export function fillSelection(doc: WaveDoc, sel: Selection, value: '0' | '1' | 'x' | 'z'): WaveDoc {
  return editSelection(doc, sel, (row, from) => {
    if (row.kind === 'bit') return from.map(() => value)
    if (value === '0' || value === '1') return null
    // 글자 행의 X/Z 는 빈 칸이다
    return from.map(() => (row.kind === 'text' ? '' : value))
  })
}

/** bit 행의 High 와 Low 를 뒤집는다(X, Z, bus 는 그대로). */
export function invertSelection(doc: WaveDoc, sel: Selection): WaveDoc {
  return editSelection(doc, sel, (row, from) => (row.kind === 'bit' ? from.map((v) => (v === '1' ? '0' : v === '0' ? '1' : v)) : null))
}

/**
 * bus 행을 편집 단위(unit 칸)마다 step 씩 올리며 채운다.
 * 시작 값은 선택 첫 칸의 값이고, 숫자로 읽을 수 없으면 0 에서 시작한다.
 */
export function autoIncrement(doc: WaveDoc, sel: Selection, unit: number, step = 1): WaveDoc {
  const u = Math.max(1, unit)
  return editSelection(doc, sel, (row, from) => {
    if (row.kind !== 'bus') return null
    const first = from[0]!
    let current: Value
    if (incrementValue(first, 0, row.radix, row.width) !== null) current = first
    else current = row.radix ? formatBusValue(0n, row.radix, row.width) : '0'
    const out: Value[] = []
    for (let i = 0; i < from.length; i += u) {
      for (let k = 0; k < u && i + k < from.length; k += 1) out.push(current)
      current = incrementValue(current, step, row.radix, row.width) ?? current
    }
    return out
  })
}

/* ── 복사 / 붙여넣기 ─────────────────────────────────────────────────── */

export function copySelection(doc: WaveDoc, sel: Selection): Clip | null {
  const checked = clampSelection(doc, sel)
  if (!checked) return null
  const rows = selectedRows(doc, checked).map((row) => {
    const values = rowValues(row, checked.s1).slice(checked.s0, checked.s1)
    const breaks = (row.breaks ?? []).filter((b) => b > checked.s0 && b < checked.s1).map((b) => b - checked.s0)
    return { kind: row.kind, values, ...(breaks.length ? { breaks } : {}) }
  })
  const markup = copyMarkupRange(doc, checked.domainId, checked.r0, checked.r1, checked.s0, checked.s1)
  return { width: checked.s1 - checked.s0, rows, ...(markup ? { markup } : {}) }
}

function asKind(v: Value, from: RowKind, to: RowKind): Value {
  if (from === to) return v
  // 글자 행과 오가는 값: x/z 와 빈 칸은 서로 대응한다
  if (to === 'text') return v === 'x' || v === 'z' || from === 'bit' ? '' : v
  if (from === 'text') return to === 'bus' ? (v === '' ? 'x' : v) : v === '' ? '0' : '1'
  if (v === 'x' || v === 'z') return v
  if (to === 'bus') return v
  // bus → bit: 0 이면 Low, 아니면 High
  return parseBusValue(v) === 0n ? '0' : '1'
}

/**
 * 클립을 (rowIndex, slot) 에 붙인다. 문서 끝(칸)과 도메인의 마지막 행을 넘는 부분은 잘린다.
 * 칸은 도메인마다 반주기이므로 다른 도메인에 붙여도 사이클 기준으로 들어간다.
 * mode 'insert' 는 덮어쓰지 않고 그 자리에 끼워 넣어 뒤의 칸을 오른쪽으로 민다(밀려난 끝은 잘린다).
 * bus 값을 bit 행에 붙이는 것은 거절한다(refused). 붙인 영역을 선택으로 함께 돌려준다.
 * 붙일 곳이 없으면 doc 그대로, sel 은 null.
 */
export function pasteClip(
  doc: WaveDoc,
  domainId: string,
  rowIndex: number,
  slot: number,
  clip: Clip,
  mode: PasteMode = 'overwrite',
): { doc: WaveDoc; sel: Selection | null; refused?: PasteRefusal } {
  const domain = doc.domains.find((d) => d.id === domainId)
  if (!domain || clip.rows.length === 0 || clip.width === 0) return { doc, sel: null }
  const slots = slotCount(doc, domain)
  const s0 = Math.max(0, slot)
  const width = Math.min(clip.width, slots - s0)
  const rowCount = Math.min(clip.rows.length, domain.rows.length - rowIndex)
  if (width <= 0 || rowCount <= 0 || rowIndex < 0) return { doc, sel: null }
  for (let k = 0; k < rowCount; k += 1) {
    if (clip.rows[k]!.kind === 'bus' && domain.rows[rowIndex + k]!.kind === 'bit') return { doc, sel: null, refused: 'busToBit' }
  }
  const next = mapDomain(doc, domainId, (d) => ({
    ...d,
    rows: d.rows.map((row, i) => {
      const src = clip.rows[i - rowIndex]
      if (i < rowIndex || i >= rowIndex + rowCount || !src || row.kind === 'clock') return row
      const values = rowValues(row, Math.max(slots, row.values.length))
      const put = src.values.slice(0, width).map((v) => asKind(v, src.kind, row.kind))
      let breaks = row.breaks
      if (mode === 'insert') {
        const n = values.length
        values.splice(s0, 0, ...put)
        values.length = n
        breaks = shiftBreaks(breaks, s0, put.length)
      } else {
        for (let k = 0; k < width; k += 1) values[s0 + k] = put[k]!
        breaks = breaks?.filter((b) => b <= s0 || b >= s0 + width)
      }
      // 클립의 구간 나눔은 같은 종류의 행에만 따라간다
      if (src.breaks && src.kind === row.kind) breaks = [...(breaks ?? []), ...src.breaks.filter((b) => b < width).map((b) => b + s0)]
      const out = withRowValues(row, values, breaks)
      return out.values.length === row.values.length && out.values.every((v, k) => v === row.values[k]) && JSON.stringify(out.breaks) === JSON.stringify(row.breaks) ? row : out
    }),
  }))
  const withMarkup = clip.markup ? pasteMarkup(next, domainId, rowIndex, s0, clip.markup).doc : next
  return { doc: withMarkup, sel: { domainId, r0: rowIndex, r1: rowIndex + rowCount - 1, s0, s1: s0 + width } }
}

/** 행을 통째로 복사한다(이름, 색, 폭, 진법과 값). ids 는 문서 순서로 정리된다. */
export function copyRows(doc: WaveDoc, ids: readonly string[]): Clip | null {
  const want = new Set(ids)
  const rows: SignalRow[] = []
  for (const d of doc.domains) for (const r of d.rows) if (want.has(r.id)) rows.push({ ...r, values: r.values.slice() })
  if (rows.length === 0) return null
  const width = Math.max(...rows.map((r) => r.values.length))
  const markup = copyMarkupRows(doc, rows.map((r) => r.id))
  return { width, rows: rows.map((r) => ({ kind: r.kind, values: rowValues(r, width), ...(r.breaks?.length ? { breaks: r.breaks.slice() } : {}) })), whole: rows, ...(markup ? { markup } : {}) }
}

/**
 * 통째로 복사한 행을 domainId 의 index 자리에 새 행으로 붙인다. newIds 는 바깥에서 만들어 넘긴다.
 * 이름이 겹치면 _2, _3 을 붙이고, 값은 도메인 길이에 맞춰 늘이거나 자른다(사이클 기준).
 * 화살표는 따라가지 않는다. 붙은 행 id 를 함께 돌려준다.
 */
export function pasteRows(doc: WaveDoc, domainId: string, index: number, clip: Clip, newIds: readonly string[] = []): { doc: WaveDoc; ids: string[] } {
  const domain = doc.domains.find((d) => d.id === domainId)
  if (!domain || !clip.whole || clip.whole.length === 0) return { doc, ids: [] }
  const slots = slotCount(doc, domain)
  const used = new Set<string>()
  for (const d of doc.domains) {
    used.add(d.name)
    for (const r of d.rows) used.add(r.name)
  }
  const at = Math.max(0, Math.min(index, domain.rows.length))
  const before = domain.rows[at - 1]?.group ?? null
  const after = domain.rows[at]?.group ?? null
  // the innermost group both neighbours are in, so a paste at the edge of a nested group does not split the outer one
  const group = at > 0 && at < domain.rows.length ? commonGroup(domain, before, after) : null
  const ids: string[] = []
  const made: SignalRow[] = clip.whole.map((r, k) => {
    const id = newIds[k] ?? newId('r')
    ids.push(id)
    const name = used.has(r.name) ? copyName(r.name, used) : r.name
    used.add(name)
    return { ...withRowValues(r, rowValues(r, slots)), id, name, group }
  })
  const next = mapDomain(doc, domainId, (d) => {
    const rows = d.rows.slice()
    rows.splice(at, 0, ...made)
    return { ...d, rows }
  })
  const withMarkup = clip.markup ? pasteMarkup(next, domainId, 0, 0, clip.markup, ids).doc : next
  return { doc: withMarkup, ids }
}

/** 선택한 칸에 같은 값을 넣는다. bit 행은 0·1·x·z 만 받고, bus 행은 x·z 나 쓴 값을 그대로 받는다. */
export function setSelectionValue(doc: WaveDoc, sel: Selection, value: Value): WaveDoc {
  const v = value.trim()
  return editSelection(doc, sel, (row, from) => {
    if (row.kind === 'bit') return v === '0' || v === '1' || v === 'x' || v === 'z' ? from.map(() => v) : null
    return from.map(() => (v === '' ? 'z' : v))
  })
}
