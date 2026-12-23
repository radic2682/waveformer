/**
 * 행 그룹. 그룹은 한 도메인 안의 이웃한 행 묶음이고, 그룹 안에 그룹을 한 단계 더 둘 수 있다.
 *
 * 저장 방식: 행은 가장 안쪽 그룹의 id(row.group)만 가지고, 그룹은 도메인의 groups 에 들어 있다.
 * 행 순서(domain.rows)가 곧 화면 순서이고, 그룹에 속한 행(안쪽 그룹 포함)은 항상 이웃해 있다.
 * 모든 함수는 순수하고, 결과가 규칙을 어기면 문서를 그대로 돌려준다.
 */
import { t } from '../i18n'
import type { Domain, RowGroup, SignalRow, WaveDoc } from './model'

/** 그룹 안의 그룹까지 두 단계 */
export const MAX_GROUP_DEPTH = 2

let counter = 0
export function newGroupId(): string {
  counter += 1
  return `g${Date.now().toString(36).slice(-4)}${counter.toString(36)}${Math.random().toString(36).slice(2, 5)}`
}

export function groupsOf(domain: Domain): RowGroup[] {
  return domain.groups ?? []
}

function rowGroup(row: SignalRow): string | null {
  return row.group ?? null
}

/** 가장 안쪽 그룹에서 바깥으로 올라가는 그룹 id 목록 */
export function groupChain(domain: Domain, groupId: string | null): string[] {
  const groups = groupsOf(domain)
  const out: string[] = []
  let cur = groupId
  while (cur && out.length < 16) {
    const g = groups.find((x) => x.id === cur)
    if (!g || out.includes(cur)) break
    out.push(cur)
    cur = g.parent
  }
  return out
}

/** 바깥쪽 그룹부터 안쪽으로의 경로(루트 → 이 그룹) */
function pathOf(domain: Domain, groupId: string | null): string[] {
  return groupChain(domain, groupId).reverse()
}

/** 최상위 그룹이 1 */
export function groupDepth(domain: Domain, groupId: string | null): number {
  return groupChain(domain, groupId).length
}

/** 두 그룹이 함께 속한 가장 안쪽 그룹. 없으면 null. */
export function commonGroup(domain: Domain, a: string | null, b: string | null): string | null {
  const pa = pathOf(domain, a)
  const pb = pathOf(domain, b)
  let out: string | null = null
  for (let i = 0; i < Math.min(pa.length, pb.length); i += 1) {
    if (pa[i] !== pb[i]) break
    out = pa[i]!
  }
  return out
}

/** 그룹의 직접 하위 그룹 */
export function childGroups(domain: Domain, groupId: string | null): RowGroup[] {
  return groupsOf(domain).filter((g) => g.parent === groupId)
}

/** 안쪽 그룹까지 포함해 그룹이 차지하는 행 번호 범위. 행이 없으면 null. */
export function groupSpan(domain: Domain, groupId: string): { first: number; last: number } | null {
  let first = -1
  let last = -1
  domain.rows.forEach((r, i) => {
    if (groupChain(domain, rowGroup(r)).includes(groupId)) {
      if (first < 0) first = i
      last = i
    }
  })
  return first < 0 ? null : { first, last }
}

export function groupRowCount(domain: Domain, groupId: string): number {
  return domain.rows.filter((r) => groupChain(domain, rowGroup(r)).includes(groupId)).length
}

/** 그룹 아래로 몇 단계가 더 있는가. 하위 그룹이 없으면 1. */
function height(domain: Domain, groupId: string): number {
  let h = 1
  for (const c of childGroups(domain, groupId)) h = Math.max(h, 1 + height(domain, c.id))
  return h
}

export function findGroup(doc: WaveDoc, groupId: string): { domain: Domain; group: RowGroup } | null {
  for (const domain of doc.domains) {
    const group = groupsOf(domain).find((g) => g.id === groupId)
    if (group) return { domain, group }
  }
  return null
}

/* ── 검사와 정리 ────────────────────────────────────────────────────── */

/** 모든 그룹이 존재하고, 순환이 없고, 그룹의 행이 이웃해 있고, 깊이가 한도 안인가 */
export function validateGroups(domain: Domain): boolean {
  const groups = groupsOf(domain)
  const ids = new Set(groups.map((g) => g.id))
  if (ids.size !== groups.length) return false
  for (const g of groups) {
    if (g.parent !== null && !ids.has(g.parent)) return false
    if (groupChain(domain, g.id).length > MAX_GROUP_DEPTH) return false
    // 순환: 사슬이 null 로 끝나야 한다
    const chain = groupChain(domain, g.id)
    const top = groups.find((x) => x.id === chain[chain.length - 1])
    if (!top || top.parent !== null) return false
  }
  for (const r of domain.rows) if (rowGroup(r) !== null && !ids.has(rowGroup(r)!)) return false
  for (const g of groups) {
    const span = groupSpan(domain, g.id)
    if (!span) continue
    for (let i = span.first; i <= span.last; i += 1) {
      if (!groupChain(domain, rowGroup(domain.rows[i]!)).includes(g.id)) return false
    }
  }
  return true
}

/** 행이 없는 그룹과 없는 그룹을 가리키는 값을 치운다. 바뀐 게 없으면 같은 객체. */
export function pruneGroups(domain: Domain): Domain {
  if (!domain.groups) return domain
  let groups = domain.groups
  let rows = domain.rows
  // 없는 그룹을 가리키는 행
  const ids = new Set(groups.map((g) => g.id))
  if (rows.some((r) => rowGroup(r) !== null && !ids.has(rowGroup(r)!))) {
    rows = rows.map((r) => (rowGroup(r) !== null && !ids.has(rowGroup(r)!) ? { ...r, group: null } : r))
  }
  // 행이 하나도 없는 그룹(하위 그룹의 행도 센다)
  for (;;) {
    const d: Domain = { ...domain, rows, groups }
    const keep = groups.filter((g) => groupRowCount(d, g.id) > 0)
    if (keep.length === groups.length) break
    groups = keep
  }
  // 부모가 사라진 그룹은 최상위로
  const live = new Set(groups.map((g) => g.id))
  if (groups.some((g) => g.parent !== null && !live.has(g.parent))) {
    groups = groups.map((g) => (g.parent !== null && !live.has(g.parent) ? { ...g, parent: null } : g))
  }
  if (groups.length === 0) {
    const { groups: _drop, ...rest } = domain
    void _drop
    return { ...rest, rows: rows.map((r) => (r.group == null ? r : { ...r, group: null })) }
  }
  return groups === domain.groups && rows === domain.rows ? domain : { ...domain, rows, groups }
}

/**
 * 읽어 들인 도메인을 규칙에 맞게 고친다: 깨진 참조를 치우고, 이웃하지 않은 그룹은 풀어 버린다.
 * 정상이면 같은 객체를 돌려준다.
 */
export function repairGroups(domain: Domain): Domain {
  let d = pruneGroups(domain)
  if (!d.groups) return d
  // 순환과 너무 깊은 그룹은 최상위로 끌어올린다
  const groups = d.groups.map((g) => {
    const chain = groupChain(d, g.id)
    const top = d.groups!.find((x) => x.id === chain[chain.length - 1])
    return !top || top.parent !== null || chain.length > MAX_GROUP_DEPTH ? { ...g, parent: null } : g
  })
  if (groups.some((g, i) => g !== d.groups![i])) d = { ...d, groups }
  // 이웃하지 않은 그룹은 풀어 버린다(안쪽부터)
  for (let guard = 0; guard < 64 && !validateGroups(d); guard += 1) {
    const bad = d.groups!.find((g) => {
      const span = groupSpan(d, g.id)
      if (!span) return true
      for (let i = span.first; i <= span.last; i += 1) if (!groupChain(d, rowGroup(d.rows[i]!)).includes(g.id)) return true
      return false
    })
    if (!bad) break
    d = dissolve(d, bad.id)
  }
  return d
}

function dissolve(domain: Domain, groupId: string): Domain {
  const g = groupsOf(domain).find((x) => x.id === groupId)
  if (!g) return domain
  const rows = domain.rows.map((r) => (rowGroup(r) === groupId ? { ...r, group: g.parent } : r))
  const groups = groupsOf(domain)
    .filter((x) => x.id !== groupId)
    .map((x) => (x.parent === groupId ? { ...x, parent: g.parent } : x))
  return pruneGroups({ ...domain, rows, groups })
}

/* ── 화면 순서 ──────────────────────────────────────────────────────── */

export type FlatEntry =
  | {
      type: 'group'
      group: RowGroup
      depth: number
      first: number
      last: number
      count: number
      /** 접힌 그룹 안에 있어 그려지지 않으면 그 그룹의 id */
      hiddenBy: string | null
    }
  | { type: 'row'; row: SignalRow; index: number; depth: number; hiddenBy: string | null }

/**
 * 도메인을 화면 순서로 펼친다. 그룹 머리줄은 그 그룹의 첫 행 앞에 한 번 나온다.
 * 접힌 그룹 안의 항목에는 hiddenBy 로 가장 바깥의 접힌 그룹 id 를 붙인다.
 */
export function flattenDomain(domain: Domain): FlatEntry[] {
  const out: FlatEntry[] = []
  const open: string[] = []
  domain.rows.forEach((row, index) => {
    const path = pathOf(domain, rowGroup(row))
    let common = 0
    while (common < open.length && common < path.length && open[common] === path[common]) common += 1
    open.length = common
    for (let k = common; k < path.length; k += 1) {
      const gid = path[k]!
      const group = groupsOf(domain).find((g) => g.id === gid)!
      const span = groupSpan(domain, gid)!
      out.push({
        type: 'group',
        group,
        depth: k,
        first: span.first,
        last: span.last,
        count: groupRowCount(domain, gid),
        hiddenBy: hiddenByOf(domain, path.slice(0, k)),
      })
      open.push(gid)
    }
    out.push({ type: 'row', row, index, depth: path.length, hiddenBy: hiddenByOf(domain, path) })
  })
  return out
}

/** 경로(바깥 → 안쪽) 중 가장 바깥의 접힌 그룹 */
function hiddenByOf(domain: Domain, path: string[]): string | null {
  for (const gid of path) if (groupsOf(domain).find((g) => g.id === gid)?.collapsed) return gid
  return null
}

/* ── 고치기 ─────────────────────────────────────────────────────────── */

function replaceDomain(doc: WaveDoc, domainId: string, next: Domain): WaveDoc {
  const cur = doc.domains.find((d) => d.id === domainId)
  if (!cur || next === cur) return doc
  return { ...doc, domains: doc.domains.map((d) => (d.id === domainId ? next : d)) }
}

export function uniqueGroupName(doc: WaveDoc): string {
  const used = new Set<string>()
  for (const d of doc.domains) for (const g of groupsOf(d)) used.add(g.name)
  for (let i = 1; ; i += 1) {
    const name = t('group.defaultName', { n: i })
    if (!used.has(name)) return name
  }
}

/**
 * 행 r0..r1(둘 다 포함)을 새 그룹으로 묶는다. 이미 있는 그룹을 반쯤만 걸치면 그 그룹 전체까지 넓힌다.
 * 깊이 한도를 넘거나 행이 없으면 문서를 그대로 돌려주고 groupId 는 ''.
 */
export function groupRows(
  doc: WaveDoc,
  domainId: string,
  r0: number,
  r1: number,
  name?: string,
  id: string = newGroupId(),
): { doc: WaveDoc; groupId: string; r0: number; r1: number } {
  const none = { doc, groupId: '', r0, r1 }
  const domain = doc.domains.find((d) => d.id === domainId)
  if (!domain || domain.rows.length === 0) return none
  let lo = Math.max(0, Math.min(r0, r1))
  let hi = Math.min(domain.rows.length - 1, Math.max(r0, r1))
  if (lo > hi) return none

  // 범위 안 모든 행이 함께 속한 가장 안쪽 그룹
  let parent: string | null = null
  const first = rowGroup(domain.rows[lo]!)
  parent = first
  for (let i = lo + 1; i <= hi; i += 1) parent = commonGroup(domain, parent, rowGroup(domain.rows[i]!))
  // 끝점이 parent 의 직접 하위 그룹을 반쯤 걸치면 그 그룹 전체로 넓힌다
  const childOf = (rowIdx: number): string | null => {
    const path = pathOf(domain, rowGroup(domain.rows[rowIdx]!))
    const at = parent === null ? 0 : path.indexOf(parent) + 1
    return path[at] ?? null
  }
  const lowChild = childOf(lo)
  if (lowChild) lo = Math.min(lo, groupSpan(domain, lowChild)!.first)
  const highChild = childOf(hi)
  if (highChild) hi = Math.max(hi, groupSpan(domain, highChild)!.last)

  const inRange = domain.rows.slice(lo, hi + 1)
  const children = new Set<string>()
  for (const r of inRange) {
    const path = pathOf(domain, rowGroup(r))
    const at = parent === null ? 0 : path.indexOf(parent) + 1
    if (path[at]) children.add(path[at]!)
  }
  // 깊이: 새 그룹 자리 + 하위 그룹의 높이
  let below = 0
  for (const c of children) below = Math.max(below, height(domain, c))
  if (groupDepth(domain, parent) + 1 + below > MAX_GROUP_DEPTH) return none

  const group: RowGroup = { id, name: name?.trim() || uniqueGroupName(doc), collapsed: false, parent }
  const rows = domain.rows.map((r, i) => (i >= lo && i <= hi && rowGroup(r) === parent ? { ...r, group: id } : r))
  const groups = [...groupsOf(domain).map((g) => (children.has(g.id) ? { ...g, parent: id } : g)), group]
  const next: Domain = { ...domain, rows, groups }
  if (!validateGroups(next)) return none
  return { doc: replaceDomain(doc, domainId, next), groupId: id, r0: lo, r1: hi }
}

/** 그룹을 풀어 안쪽 행과 그룹을 바깥으로 꺼낸다. */
export function ungroup(doc: WaveDoc, groupId: string): WaveDoc {
  const found = findGroup(doc, groupId)
  if (!found) return doc
  const next = replaceDomain(doc, found.domain.id, dissolve(found.domain, groupId))
  // 머리줄에 붙은 마크업은 그 그룹의 첫 행으로 옮긴다(머리줄이 없어진다)
  const first = found.domain.rows[groupSpan(found.domain, groupId)?.first ?? -1]?.id
  const head = `grp:${groupId}`
  if (!first || !next.markup?.some((m) => m.row === head || m.row2 === head)) return next
  return { ...next, markup: next.markup.map((m) => (m.row !== head && m.row2 !== head ? m : { ...m, row: m.row === head ? first : m.row, ...(m.row2 === head ? { row2: first } : {}) })) }
}

export function renameGroup(doc: WaveDoc, groupId: string, name: string): WaveDoc {
  const found = findGroup(doc, groupId)
  const v = name.trim()
  if (!found || !v || found.group.name === v) return doc
  return replaceDomain(doc, found.domain.id, {
    ...found.domain,
    groups: groupsOf(found.domain).map((g) => (g.id === groupId ? { ...g, name: v } : g)),
  })
}

export function setGroupCollapsed(doc: WaveDoc, groupId: string, collapsed: boolean): WaveDoc {
  const found = findGroup(doc, groupId)
  if (!found || found.group.collapsed === collapsed) return doc
  return replaceDomain(doc, found.domain.id, {
    ...found.domain,
    groups: groupsOf(found.domain).map((g) => (g.id === groupId ? { ...g, collapsed } : g)),
  })
}

/** 모든 그룹을 접거나 편다. */
export function setAllGroupsCollapsed(doc: WaveDoc, collapsed: boolean): WaveDoc {
  let changed = false
  const domains = doc.domains.map((d) => {
    if (!d.groups || d.groups.every((g) => g.collapsed === collapsed)) return d
    changed = true
    return { ...d, groups: d.groups.map((g) => (g.collapsed === collapsed ? g : { ...g, collapsed })) }
  })
  return changed ? { ...doc, domains } : doc
}

/** 이웃한 두 행의 그룹으로 새 자리의 그룹을 정한다: 양쪽이 함께 속한 가장 안쪽 그룹 */
function groupBetween(domain: Domain, rows: SignalRow[], start: number, end: number): string | null {
  const prev = start > 0 ? rows[start - 1] : undefined
  const next = end < rows.length ? rows[end] : undefined
  if (!prev || !next) return null
  return commonGroup(domain, rowGroup(prev), rowGroup(next))
}

/**
 * 행 하나를 toIndex(뺴기 전 기준의 삽입 위치) 앞으로 옮긴다. group 을 주면 그 그룹으로,
 * 안 주면 새 자리 양옆 행이 함께 속한 그룹으로 정한다.
 */
export function moveRowInGroups(domain: Domain, rowIndex: number, toIndex: number, group?: string | null): Domain {
  const row = domain.rows[rowIndex]
  if (!row) return domain
  let target = toIndex > rowIndex ? toIndex - 1 : toIndex
  target = Math.max(0, Math.min(target, domain.rows.length - 1))
  const rows = domain.rows.slice()
  rows.splice(rowIndex, 1)
  const moved = { ...row }
  rows.splice(target, 0, moved)
  // 양옆 행은 옮긴 행을 뺀 줄에서 본다
  const without = domain.rows.filter((_, i) => i !== rowIndex)
  const g = group === undefined ? groupBetween(domain, without, target, target) : group
  moved.group = g
  if (target === rowIndex && (g ?? null) === (row.group ?? null)) return domain
  const next = pruneGroups({ ...domain, rows })
  return validateGroups(next) ? next : domain
}

/** 그룹 통째로 toIndex(빼기 전 기준) 앞으로 옮긴다. parent 를 주면 그 그룹 안으로, 안 주면 양옆 행이 함께 속한 그룹으로. */
export function moveGroup(doc: WaveDoc, groupId: string, toIndex: number, parent?: string | null): WaveDoc {
  const found = findGroup(doc, groupId)
  if (!found) return doc
  const { domain } = found
  const span = groupSpan(domain, groupId)
  if (!span) return doc
  const count = span.last - span.first + 1
  // 자기 자리 안으로는 옮기지 않는다
  if (toIndex >= span.first && toIndex <= span.last + 1 && parent === undefined) return doc
  const block = domain.rows.slice(span.first, span.last + 1)
  const rest = domain.rows.filter((_, i) => i < span.first || i > span.last)
  const at = toIndex > span.last ? toIndex - count : toIndex
  const dest = Math.max(0, Math.min(at, rest.length))
  const rows = [...rest.slice(0, dest), ...block, ...rest.slice(dest)]
  const newParent = parent === undefined ? groupBetween(domain, rest, dest, dest) : parent
  if (newParent === groupId || groupChain(domain, newParent).includes(groupId)) return doc
  if (groupDepth(domain, newParent) + height(domain, groupId) > MAX_GROUP_DEPTH) return doc
  const same = newParent === found.group.parent && rows.every((r, i) => r === domain.rows[i])
  if (same) return doc
  const groups = groupsOf(domain).map((g) => (g.id === groupId ? { ...g, parent: newParent } : g))
  const next = pruneGroups({ ...domain, rows, groups })
  if (!validateGroups(next)) return doc
  return replaceDomain(doc, domain.id, next)
}

/** 접힌 그룹이 있어 그려지지 않는 행인가 */
export function isRowHidden(domain: Domain, row: SignalRow): boolean {
  return groupChain(domain, rowGroup(row)).some((id) => groupsOf(domain).find((g) => g.id === id)?.collapsed)
}

/** 선택한 행 범위가 이미 하나의 그룹과 정확히 같은가(그룹으로 묶을 필요가 없다) */
export function rangeIsWholeGroup(domain: Domain, r0: number, r1: number): string | null {
  for (const g of groupsOf(domain)) {
    const span = groupSpan(domain, g.id)
    if (span && span.first === r0 && span.last === r1) return g.id
  }
  return null
}

/**
 * 행마다 하나씩 대응하는 항목 목록(items[i] 가 domain.rows[i] 의 것)을 그룹 모양으로 중첩한다.
 * WaveDrom 의 ["그룹 이름", 항목, 항목 …] 배열이 된다.
 */
export function nestByGroups<T>(domain: Domain, items: readonly T[]): (T | [string, ...unknown[]])[] {
  const root: unknown[] = []
  const stack: { id: string; list: unknown[] }[] = []
  domain.rows.forEach((row, i) => {
    const path = pathOf(domain, rowGroup(row))
    let common = 0
    while (common < stack.length && common < path.length && stack[common]!.id === path[common]) common += 1
    stack.length = common
    for (let k = common; k < path.length; k += 1) {
      const g = groupsOf(domain).find((x) => x.id === path[k])!
      const list: unknown[] = [g.name]
      ;(stack.length ? stack[stack.length - 1]!.list : root).push(list)
      stack.push({ id: g.id, list })
    }
    ;(stack.length ? stack[stack.length - 1]!.list : root).push(items[i])
  })
  return root as (T | [string, ...unknown[]])[]
}
