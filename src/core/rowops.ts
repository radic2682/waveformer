/**
 * 행 복제와 여러 행 한꺼번에 편집. 모든 함수는 순수하다.
 * 여러 행은 id 목록으로 받는다. 도메인이 달라도 되고, 순서는 문서 안의 순서를 따른다.
 */
import {
  type RowKind,
  type SignalRow,
  type WaveDoc,
  findRow,
  newId,
  pruneMarkup,
  setRowKind,
  updateRow,
} from './model'
import { moveRowInGroups, repairGroups } from './groups'

function usedNames(doc: WaveDoc): Set<string> {
  const used = new Set<string>()
  for (const d of doc.domains) {
    used.add(d.name)
    for (const r of d.rows) used.add(r.name)
  }
  return used
}

/** 복제한 행의 이름: sig → sig_2, sig_2 → sig_3 */
export function copyName(name: string, used: Set<string>): string {
  const m = /^(.*?)_(\d+)$/.exec(name)
  const base = m ? m[1]! : name || 'sig'
  for (let n = m ? Number(m[2]) + 1 : 2; ; n += 1) {
    const candidate = `${base}_${n}`
    if (!used.has(candidate)) return candidate
  }
}

/** 문서 순서대로 정리한 행 id (없는 id 는 뺀다) */
export function orderedRowIds(doc: WaveDoc, ids: Iterable<string>): string[] {
  const want = new Set(ids)
  const out: string[] = []
  for (const d of doc.domains) for (const r of d.rows) if (want.has(r.id)) out.push(r.id)
  return out
}

/**
 * 고른 행을 복제한다. 복제본은 같은 도메인에서 고른 행들의 맨 아래 바로 뒤에 순서대로 들어간다.
 * newIds 는 복제본 id 로 문서 순서대로 쓴다(바깥에서 만들어 넘긴다 — StrictMode 가 갱신 함수를 두 번 부른다).
 * 화살표와 값은 복제하지 않는다. 값은 그대로 복사한다.
 * 복제본은 맨 아래 고른 행과 같은 그룹에 들어가 그룹이 끊기지 않는다.
 */
export function duplicateRows(doc: WaveDoc, ids: Iterable<string>, newIds: readonly string[]): { doc: WaveDoc; ids: string[] } {
  const ordered = orderedRowIds(doc, ids)
  if (ordered.length === 0) return { doc, ids: [] }
  const used = usedNames(doc)
  const made: string[] = []
  let k = 0
  const domains = doc.domains.map((domain) => {
    const picked = domain.rows.filter((r) => ordered.includes(r.id))
    if (picked.length === 0) return domain
    const copies: SignalRow[] = picked.map((r) => {
      const id = newIds[k] ?? newId('r')
      k += 1
      const name = copyName(r.name, used)
      used.add(name)
      made.push(id)
      return { ...r, id, name, values: r.values.slice(), group: picked[picked.length - 1]!.group ?? null }
    })
    const last = domain.rows.map((r) => r.id).lastIndexOf(picked[picked.length - 1]!.id)
    const rows = domain.rows.slice()
    rows.splice(last + 1, 0, ...copies)
    return repairGroups({ ...domain, rows })
  })
  return { doc: { ...doc, domains }, ids: made }
}

export function deleteRows(doc: WaveDoc, ids: Iterable<string>): WaveDoc {
  const gone = new Set(orderedRowIds(doc, ids))
  if (gone.size === 0) return doc
  const touches = (a: { from: { rowId: string }; to: { rowId: string } }) => gone.has(a.from.rowId) || gone.has(a.to.rowId)
  return pruneMarkup(doc, {
    ...doc,
    // 비어 버린 그룹은 repairGroups 가 치운다
    domains: doc.domains.map((d) => (d.rows.some((r) => gone.has(r.id)) ? repairGroups({ ...d, rows: d.rows.filter((r) => !gone.has(r.id)) }) : d)),
    arrows: doc.arrows.filter((a) => !touches(a)),
    ...(doc.dims ? { dims: doc.dims.filter((a) => !touches(a)) } : {}),
  })
}

export function setRowsColor(doc: WaveDoc, ids: Iterable<string>, color: string | null): WaveDoc {
  let next = doc
  for (const id of ids) next = updateRow(next, id, { color })
  return next
}

export function setRowsKind(doc: WaveDoc, ids: Iterable<string>, kind: RowKind): WaveDoc {
  let next = doc
  for (const id of ids) next = setRowKind(next, id, kind)
  return next
}

/**
 * 고른 행을 한 칸 위나 아래로 옮긴다. 도메인마다 따로 움직이고 서로의 순서는 그대로다.
 * 이미 맨 위(아래)에 닿은 행은 멈추고, 그 아래(위)의 고른 행도 같이 멈춘다.
 * 그룹 경계를 넘으면 그룹에서 나오거나 들어가며, 그룹은 언제나 이웃한 행으로 남는다.
 */
export function moveRowsBy(doc: WaveDoc, ids: Iterable<string>, dir: -1 | 1): WaveDoc {
  const picked = new Set(ids)
  let changed = false
  const domains = doc.domains.map((domain) => {
    if (!domain.rows.some((r) => picked.has(r.id))) return domain
    let d = domain
    const order = domain.rows.map((_, i) => (dir === -1 ? i : domain.rows.length - 1 - i))
    // 막힌 곳(경계)에서부터 쌓이는 행은 움직이지 않는다
    let blocked = true
    for (const i of order) {
      const r = d.rows[i]!
      if (!picked.has(r.id)) {
        blocked = false
        continue
      }
      if (blocked) continue
      // 같은 그룹의 이웃과 자리를 바꾸는 것이면 그룹을 지킨다. 그룹 밖 이웃과 바꾸면 양옆 행을 따른다.
      const over = d.rows[i + dir]
      const stay = over && (over.group ?? null) === (r.group ?? null) ? (r.group ?? null) : undefined
      const next = moveRowInGroups(d, i, dir === -1 ? i - 1 : i + 2, stay)
      if (next !== d) {
        d = next
        changed = true
      }
    }
    return d
  })
  return changed ? { ...doc, domains } : doc
}

/** 고른 행 가운데 위로(아래로) 더 갈 수 있는 행이 있는가 */
export function canMoveRows(doc: WaveDoc, ids: Iterable<string>, dir: -1 | 1): boolean {
  return moveRowsBy(doc, ids, dir) !== doc
}

/** 행 id 두 개 사이(같은 도메인)의 모든 행 id. 도메인이 다르면 둘만. */
export function rowRange(doc: WaveDoc, a: string, b: string): string[] {
  const fa = findRow(doc, a)
  const fb = findRow(doc, b)
  if (!fa || !fb) return [b]
  if (fa.domain.id !== fb.domain.id) return [b]
  const lo = Math.min(fa.index, fb.index)
  const hi = Math.max(fa.index, fb.index)
  return fa.domain.rows.slice(lo, hi + 1).map((r) => r.id)
}

export interface RowPick {
  ids: string[]
  /** Shift+클릭의 기준이 되는 행 */
  anchor: string | null
}

/**
 * 이름 열에서 행을 눌렀을 때의 새 선택.
 * Ctrl: 그 행만 넣고 뺀다. Shift: 기준 행부터 그 행까지(같은 도메인). 그냥 누르면 그 행 하나.
 */
export function pickRow(doc: WaveDoc, cur: RowPick, id: string, mods: { ctrl: boolean; shift: boolean }): RowPick {
  if (mods.shift && cur.anchor && cur.anchor !== id) {
    const range = rowRange(doc, cur.anchor, id)
    if (range.length > 1) return { ids: mods.ctrl ? orderedRowIds(doc, [...cur.ids, ...range]) : range, anchor: cur.anchor }
  }
  if (mods.ctrl) {
    const has = cur.ids.includes(id)
    return { ids: has ? cur.ids.filter((x) => x !== id) : orderedRowIds(doc, [...cur.ids, id]), anchor: id }
  }
  return { ids: [id], anchor: id }
}

/** 문서에서 사라진 행을 선택에서 뺀다. 바뀐 게 없으면 같은 객체. */
export function pruneRowPick(doc: WaveDoc, cur: RowPick): RowPick {
  const keep = orderedRowIds(doc, cur.ids)
  const anchor = cur.anchor && findRow(doc, cur.anchor) ? cur.anchor : null
  return keep.length === cur.ids.length && anchor === cur.anchor ? cur : { ids: keep, anchor }
}

/**
 * 고른 행(고른 순서와 상관없이 문서 안의 맨 위·맨 아래 행)의 위나 아래에 새 행을 넣을 자리.
 * 맨 아래 행의 아래는 그 도메인 끝이고, 그룹은 기준이 된 행의 그룹을 따른다.
 */
export function slotAroundRows(doc: WaveDoc, ids: readonly string[], where: 'above' | 'below'): { domainId: string; index: number; group: string | null } | null {
  const found = orderedRowIds(doc, ids)
    .map((id) => findRow(doc, id))
    .filter((f): f is NonNullable<ReturnType<typeof findRow>> => !!f)
  const first = found[0]
  if (!first) return null
  const same = found.filter((f) => f.domain.id === first.domain.id)
  const edge = where === 'above' ? same[0]! : same[same.length - 1]!
  return { domainId: edge.domain.id, index: where === 'above' ? edge.index : edge.index + 1, group: edge.row.group ?? null }
}

/**
 * 이름 열 아래의 "+ 신호 / 버스 / 칸막이" 칩이 새 행을 넣을 자리: 고른 행이 있으면 그 맨 아래 행의 바로 아래,
 * 범위를 골랐으면 그 범위의 맨 아래 행의 아래, 아무것도 없으면 마지막 도메인의 맨 끝.
 */
export function chipInsertSlot(
  doc: WaveDoc,
  pickedIds: readonly string[],
  sel: { domainId: string; r0: number; r1: number } | null,
): { domainId: string; index: number; group?: undefined } | null {
  const last = doc.domains[doc.domains.length - 1]
  if (!last) return null
  const below = slotAroundRows(doc, pickedIds, 'below')
  if (below) return { domainId: below.domainId, index: below.index }
  const selDomain = sel ? doc.domains.find((d) => d.id === sel.domainId) : undefined
  if (selDomain && sel) return { domainId: selDomain.id, index: Math.min(Math.max(sel.r0, sel.r1) + 1, selDomain.rows.length) }
  return { domainId: last.id, index: last.rows.length }
}
