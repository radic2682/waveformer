/**
 * 신호 고르는 계층 목록. 5만 개가 넘어도 보이는 줄만 만든다(고정 높이 가상 스크롤).
 * 검색은 경로 전체에서 낱말마다 부분 일치를 찾는다.
 */
import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { CaretDown, CaretRight, Check, MagnifyingGlass, Plus, X } from '@phosphor-icons/react'
import type { VcdHeader } from './types'
import { varPath } from './session'
import { ContextMenu } from '../app/menu/ContextMenu'
import { type MenuEntry, menuLabel } from '../app/menu/model'
import type { MessageKey } from '../i18n'
import { scopeMenuItems, varMenuItems } from './menus'
import { useT } from '../i18n/react'

const ITEM_H = 24
const MAX_FOLDER_ADD = 400
const MAX_SEARCH = 4000

type Item =
  | { k: 'scope'; scope: number; depth: number; open: boolean; count: number }
  | { k: 'var'; v: number; depth: number; path?: string }

interface Index {
  childScopes: number[][]
  rootScopes: number[]
  scopeVars: number[][]
  rootVars: number[]
  paths: string[]
  lower: string[]
  subtree: number[]
}

function buildIndex(h: VcdHeader): Index {
  const n = h.scopes.length
  const childScopes: number[][] = Array.from({ length: n }, () => [])
  const rootScopes: number[] = []
  h.scopes.forEach((s, i) => (s.parent >= 0 ? childScopes[s.parent]!.push(i) : rootScopes.push(i)))
  const scopeVars: number[][] = Array.from({ length: n }, () => [])
  const rootVars: number[] = []
  const paths: string[] = new Array(h.vars.length)
  const lower: string[] = new Array(h.vars.length)
  for (const v of h.vars) {
    if (v.scope >= 0) scopeVars[v.scope]!.push(v.index)
    else rootVars.push(v.index)
    paths[v.index] = varPath(h, v)
    lower[v.index] = paths[v.index]!.toLowerCase()
  }
  // 하위 신호 수
  const subtree = new Array<number>(n).fill(0)
  for (let i = n - 1; i >= 0; i -= 1) {
    subtree[i]! += scopeVars[i]!.length
    const p = h.scopes[i]!.parent
    if (p >= 0) subtree[p]! += subtree[i]!
  }
  return { childScopes, rootScopes, scopeVars, rootVars, paths, lower, subtree }
}

export interface SignalPickerProps {
  header: VcdHeader
  /** 저장소별 변화 수(색인이 끝나면) */
  counts: Uint32Array | null
  shownVars: Set<number>
  onAdd: (vars: number[]) => void
}

export const SignalPicker = memo(function SignalPicker({ header, counts, shownVars, onAdd }: SignalPickerProps) {
  const t = useT()
  const index = useMemo(() => buildIndex(header), [header])
  const [query, setQuery] = useState('')
  const deferred = useDeferredValue(query)
  const [open, setOpen] = useState<Set<number>>(() => new Set(index.rootScopes.slice(0, 1)))
  const [picked, setPicked] = useState<Set<number>>(new Set())
  const [anchor, setAnchor] = useState<number | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuEntry[]; target: MessageKey } | null>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const [scroll, setScroll] = useState(0)
  const [height, setHeight] = useState(400)

  useEffect(() => {
    const el = bodyRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setHeight(el.clientHeight))
    ro.observe(el)
    setHeight(el.clientHeight)
    return () => ro.disconnect()
  }, [])

  const terms = useMemo(() => deferred.toLowerCase().split(/\s+/).filter(Boolean), [deferred])
  const searching = terms.length > 0

  const { items, truncated, total } = useMemo(() => {
    const out: Item[] = []
    if (searching) {
      let total = 0
      for (let i = 0; i < header.vars.length; i += 1) {
        const lw = index.lower[i]!
        let ok = true
        for (const t of terms) {
          if (!lw.includes(t)) {
            ok = false
            break
          }
        }
        if (!ok) continue
        total += 1
        if (out.length < MAX_SEARCH) out.push({ k: 'var', v: i, depth: 0, path: index.paths[i] })
      }
      return { items: out, truncated: total > out.length, total }
    }
    const walkScope = (s: number, depth: number) => {
      const isOpen = open.has(s)
      out.push({ k: 'scope', scope: s, depth, open: isOpen, count: index.subtree[s]! })
      if (!isOpen) return
      for (const c of index.childScopes[s]!) walkScope(c, depth + 1)
      for (const v of index.scopeVars[s]!) out.push({ k: 'var', v, depth: depth + 1 })
    }
    for (const s of index.rootScopes) walkScope(s, 0)
    for (const v of index.rootVars) out.push({ k: 'var', v, depth: 0 })
    return { items: out, truncated: false, total: out.length }
  }, [header, index, terms, searching, open])

  const first = Math.max(0, Math.floor(scroll / ITEM_H) - 3)
  const last = Math.min(items.length - 1, Math.ceil((scroll + height) / ITEM_H) + 3)

  const varCount = (v: number): number | null => {
    if (!counts) return null
    return counts[header.vars[v]!.store] ?? 0
  }

  const toggleScope = (s: number) =>
    setOpen((prev) => {
      const next = new Set(prev)
      if (next.has(s)) next.delete(s)
      else next.add(s)
      return next
    })

  const collectVars = (s: number, out: number[]) => {
    for (const v of index.scopeVars[s]!) out.push(v)
    for (const c of index.childScopes[s]!) collectVars(c, out)
  }

  const clickVar = (e: React.MouseEvent, flatIndex: number, v: number) => {
    if (e.shiftKey && anchor != null) {
      const a = Math.min(anchor, flatIndex)
      const b = Math.max(anchor, flatIndex)
      const next = new Set(e.ctrlKey || e.metaKey ? picked : [])
      for (let i = a; i <= b; i += 1) {
        const it = items[i]
        if (it?.k === 'var') next.add(it.v)
      }
      setPicked(next)
      return
    }
    setAnchor(flatIndex)
    if (e.ctrlKey || e.metaKey) {
      const next = new Set(picked)
      if (next.has(v)) next.delete(v)
      else next.add(v)
      setPicked(next)
    } else setPicked(new Set([v]))
  }

  const addPicked = () => {
    const list = [...picked].filter((v) => !shownVars.has(v)).sort((a, b) => a - b)
    if (list.length) onAdd(list)
    setPicked(new Set())
  }

  const addAllVisible = () => {
    const list = items.filter((i): i is Extract<Item, { k: 'var' }> => i.k === 'var').map((i) => i.v)
    onAdd(list.filter((v) => !shownVars.has(v)).slice(0, MAX_FOLDER_ADD))
  }

  return (
    <div className="vp">
      {menu ? <ContextMenu x={menu.x} y={menu.y} label={menuLabel(t(menu.target))} entries={menu.items} onClose={() => setMenu(null)} /> : null}
      <div className="vp-search">
        <MagnifyingGlass size={14} />
        <input
          value={query}
          placeholder={t('vcd.pick.search')}
          aria-label={t('vcd.pick.search')}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setQuery('')
            else if (e.key === 'Enter') addPicked()
            e.stopPropagation()
          }}
        />
        {query ? (
          <button type="button" className="icon-btn" title={t('vcd.pick.clear')} aria-label={t('vcd.pick.clear')} onClick={() => setQuery('')}>
            <X size={12} />
          </button>
        ) : null}
      </div>
      <div className="vp-meta">
        <span>{searching ? (truncated ? t('vcd.pick.foundTruncated', { total: total.toLocaleString(), max: MAX_SEARCH.toLocaleString() }) : t('vcd.pick.found', { total: total.toLocaleString() })) : t('vcd.pick.total', { n: header.vars.length.toLocaleString() })}</span>
        {searching && items.length > 0 ? (
          <button type="button" className="vp-link" title={t('vcd.pick.addAllTip')} onClick={addAllVisible}>
            {t('vcd.pick.addAll')}
          </button>
        ) : null}
      </div>
      <div className="vp-body" ref={bodyRef} onScroll={(e) => setScroll(e.currentTarget.scrollTop)}>
        <div style={{ height: items.length * ITEM_H, position: 'relative' }}>
          {items.slice(first, last + 1).map((it, k) => {
            const flat = first + k
            // 신호 이름이 같은 깊이의 모듈 이름과 세로로 맞도록 화살표 자리만큼 들인다(검색 결과는 평평한 목록)
            const style = { top: flat * ITEM_H, height: ITEM_H, paddingLeft: 8 + it.depth * 14 + (it.k === 'var' && !searching ? 17 : 0) }
            if (it.k === 'scope') {
              const sc = header.scopes[it.scope]!
              return (
                <div
                  key={`s${it.scope}`}
                  className="vp-item vp-scope"
                  style={style}
                  role="treeitem"
                  aria-expanded={it.open}
                  onClick={() => toggleScope(it.scope)}
                  onContextMenu={(e) => {
                    e.preventDefault()
                    setMenu({ target: 'ctx.t.module',
                      x: e.clientX,
                      y: e.clientY,
                      items: scopeMenuItems({
                        open: it.open,
                        act: {
                          toggle: () => toggleScope(it.scope),
                          addAll: () => {
                            const list: number[] = []
                            collectVars(it.scope, list)
                            onAdd(list.filter((v) => !shownVars.has(v)).slice(0, MAX_FOLDER_ADD))
                          },
                        },
                      }),
                    })
                  }}
                  title={sc.name}
                >
                  {it.open ? <CaretDown size={11} /> : <CaretRight size={11} />}
                  <span className="vp-name">{sc.name}</span>
                  <span className="vp-n">{it.count}</span>
                  <button
                    type="button"
                    className="icon-btn vp-add"
                    title={t('vcd.pick.addModule')}
                    aria-label={t('vcd.pick.addModule')}
                    onClick={(e) => {
                      e.stopPropagation()
                      const list: number[] = []
                      collectVars(it.scope, list)
                      onAdd(list.filter((v) => !shownVars.has(v)).slice(0, MAX_FOLDER_ADD))
                    }}
                  >
                    <Plus size={12} />
                  </button>
                </div>
              )
            }
            const v = header.vars[it.v]!
            const shown = shownVars.has(it.v)
            const c = varCount(it.v)
            return (
              <div
                key={`v${it.v}`}
                className={`vp-item vp-var${picked.has(it.v) ? ' picked' : ''}${shown ? ' shown' : ''}`}
                style={style}
                role="treeitem"
                aria-selected={picked.has(it.v)}
                title={`${it.path ?? index.paths[it.v]}${c != null ? `\n${t('vcd.pick.changes', { n: c.toLocaleString() })}` : ''}`}
                onClick={(e) => clickVar(e, flat, it.v)}
                onContextMenu={(e) => {
                  e.preventDefault()
                  // 고른 줄 밖을 누르면 그 줄만 고른다
                  const group = picked.has(it.v) ? picked : new Set([it.v])
                  if (group !== picked) {
                    setPicked(group)
                    setAnchor(flat)
                  }
                  setMenu({ target: 'ctx.t.signal',
                    x: e.clientX,
                    y: e.clientY,
                    items: varMenuItems({
                      shown,
                      pickedCount: group.size,
                      act: {
                        add: () => onAdd([it.v]),
                        addPicked: () => {
                          const list = [...group].filter((x) => !shownVars.has(x)).sort((a, b) => a - b)
                          if (list.length) onAdd(list)
                          setPicked(new Set())
                        },
                        copyPath: () => void navigator.clipboard?.writeText(it.path ?? index.paths[it.v] ?? v.name).catch(() => undefined),
                      },
                    }),
                  })
                }}
                onDoubleClick={() => {
                  if (!shown) onAdd([it.v])
                  setPicked(new Set())
                }}
              >
                <span className="vp-name">{it.path ?? v.name}</span>
                {v.kind === 'bit' ? null : <span className="vp-kind">{v.kind === 'real' ? 'real' : `[${v.width - 1}:0]`}</span>}
                {shown ? (
                  <Check size={12} className="vp-check" />
                ) : (
                  <button
                    type="button"
                    className="icon-btn vp-add"
                    title={t('vcd.pick.addSignal')}
                    aria-label={t('vcd.pick.addSignal')}
                    onClick={(e) => {
                      e.stopPropagation()
                      onAdd([it.v])
                    }}
                  >
                    <Plus size={12} />
                  </button>
                )}
              </div>
            )
          })}
        </div>
        {items.length === 0 ? <div className="vp-none">{searching ? t('vcd.pick.noMatch') : t('vcd.pick.none')}</div> : null}
      </div>
      <div className="vp-foot">
        <button type="button" className="btn primary" disabled={picked.size === 0} onClick={addPicked}>
          {picked.size ? t('vcd.pick.addN', { n: picked.size }) : t('vcd.pick.add')}
        </button>
      </div>
    </div>
  )
})
