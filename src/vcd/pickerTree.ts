/**
 * The list behind the signal picker: an index of the scopes and signals of a dump file, and the flat, ordered rows
 * (scope rows and signal rows) for the current search, filters and open scopes. Pure; the dialog only draws it.
 */
import type { VcdHeader } from './types'
import { varPath } from './session'
import { type KindFilter, compileQuery, kindPasses } from './pickerFilter'

/** Rows of a search result that are built at most (the rest is counted). */
export const MAX_SEARCH = 4000
/** Signals one "add" or "add all" takes at most. */
export const MAX_ADD = 1000

export type PickItem =
  | { k: 'scope'; scope: number; depth: number; open: boolean; count: number }
  | { k: 'var'; v: number; depth: number; path?: string }

/** Where the item that was at `i` is in a new list (the same signal or scope), or -1 when it is not listed any more. */
export function keptIndex(before: readonly PickItem[], after: readonly PickItem[], i: number): number {
  const it = before[i]
  if (!it) return -1
  return after.findIndex((x) => (x.k === 'var' ? it.k === 'var' && x.v === it.v : it.k === 'scope' && x.scope === it.scope))
}

export interface PickIndex {
  childScopes: number[][]
  rootScopes: number[]
  scopeVars: number[][]
  rootVars: number[]
  paths: string[]
  lower: string[]
  /** signals below each scope, counting nothing filtered */
  subtree: number[]
  /** path to the first variable of that path (the same lookup the dump source uses) */
  byPath: Map<string, number>
}

export function buildIndex(h: VcdHeader): PickIndex {
  const n = h.scopes.length
  const childScopes: number[][] = Array.from({ length: n }, () => [])
  const rootScopes: number[] = []
  h.scopes.forEach((s, i) => (s.parent >= 0 ? childScopes[s.parent]!.push(i) : rootScopes.push(i)))
  const scopeVars: number[][] = Array.from({ length: n }, () => [])
  const rootVars: number[] = []
  const paths: string[] = new Array(h.vars.length)
  const lower: string[] = new Array(h.vars.length)
  const byPath = new Map<string, number>()
  for (const v of h.vars) {
    if (v.scope >= 0) scopeVars[v.scope]!.push(v.index)
    else rootVars.push(v.index)
    paths[v.index] = varPath(h, v)
    lower[v.index] = paths[v.index]!.toLowerCase()
    if (!byPath.has(paths[v.index]!)) byPath.set(paths[v.index]!, v.index)
  }
  const subtree = new Array<number>(n).fill(0)
  for (let i = n - 1; i >= 0; i -= 1) {
    subtree[i]! += scopeVars[i]!.length
    const p = h.scopes[i]!.parent
    if (p >= 0) subtree[p]! += subtree[i]!
  }
  return { childScopes, rootScopes, scopeVars, rootVars, paths, lower, subtree, byPath }
}

export interface PickFilters {
  query: string
  kind: KindFilter
  hideShown: boolean
}

/** The test every listed signal must pass. */
export function varFilter(h: VcdHeader, idx: PickIndex, f: PickFilters, shown: ReadonlySet<number>): (v: number) => boolean {
  const q = compileQuery(f.query)
  return (v) => kindPasses(h.vars[v]!.kind, f.kind) && !(f.hideShown && shown.has(v)) && (q === null || q(idx.lower[v]!))
}

export const filtersActive = (f: PickFilters) => f.kind !== 'all' || f.hideShown

/** Signals below a scope that pass the filter, in list order (nested scopes after the scope's own signals). */
export function collectVars(idx: PickIndex, scope: number, pass: (v: number) => boolean, out: number[] = []): number[] {
  for (const v of idx.scopeVars[scope]!) if (pass(v)) out.push(v)
  for (const c of idx.childScopes[scope]!) collectVars(idx, c, pass, out)
  return out
}

export interface PickList {
  items: PickItem[]
  /** signals that pass the filter (all of them, even past the search cap) */
  total: number
  truncated: boolean
  /** true while the text searches: a flat list of paths */
  flat: boolean
}

export function pickList(h: VcdHeader, idx: PickIndex, f: PickFilters, shown: ReadonlySet<number>, open: ReadonlySet<number>): PickList {
  const pass = varFilter(h, idx, f, shown)
  const out: PickItem[] = []
  if (compileQuery(f.query) !== null) {
    let total = 0
    for (let i = 0; i < h.vars.length; i += 1) {
      if (!pass(i)) continue
      total += 1
      if (out.length < MAX_SEARCH) out.push({ k: 'var', v: i, depth: 0, path: idx.paths[i] })
    }
    return { items: out, total, truncated: total > out.length, flat: true }
  }
  // a filtered tree counts only what passes, and a scope with nothing left disappears
  const counts = filtersActive(f) ? filteredSubtree(h, idx, pass) : idx.subtree
  let total = 0
  const walk = (s: number, depth: number) => {
    if (counts[s]! === 0) return
    const isOpen = open.has(s)
    out.push({ k: 'scope', scope: s, depth, open: isOpen, count: counts[s]! })
    if (!isOpen) return
    for (const c of idx.childScopes[s]!) walk(c, depth + 1)
    for (const v of idx.scopeVars[s]!) if (pass(v)) out.push({ k: 'var', v, depth: depth + 1 })
  }
  for (const s of idx.rootScopes) {
    total += counts[s]!
    walk(s, 0)
  }
  for (const v of idx.rootVars) {
    if (!pass(v)) continue
    total += 1
    out.push({ k: 'var', v, depth: 0 })
  }
  return { items: out, total, truncated: false, flat: false }
}

function filteredSubtree(h: VcdHeader, idx: PickIndex, pass: (v: number) => boolean): number[] {
  const n = h.scopes.length
  const c = new Array<number>(n).fill(0)
  for (let s = 0; s < n; s += 1) for (const v of idx.scopeVars[s]!) if (pass(v)) c[s]! += 1
  for (let i = n - 1; i >= 0; i -= 1) {
    const p = h.scopes[i]!.parent
    if (p >= 0) c[p]! += c[i]!
  }
  return c
}
