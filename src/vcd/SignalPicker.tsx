/**
 * The signal picker of a dump tab: a dialog with a search box (words, `*` and `?` globs), the scope tree or the
 * search result on the left, the signals that are shown now on the right, filters for bits and buses and for
 * signals already shown, multi-select (checkbox, Ctrl, Shift, keyboard) and a footer that counts the selection.
 * The list is virtual (fixed row height), so a file with 50,000 signals costs the same as a small one.
 * The list rows come from pickerTree.ts and the matching from pickerFilter.ts; this file only draws and handles input.
 */
import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { CaretDown, CaretRight, Check, MagnifyingGlass, Plus, X } from '@phosphor-icons/react'
import type { VcdHeader } from './types'
import { ContextMenu } from '../app/menu/ContextMenu'
import { type MenuEntry, menuLabel } from '../app/menu/model'
import { Dialog } from '../app/shell/Dialog'
import type { MessageKey } from '../i18n'
import { scopeMenuItems, varMenuItems } from './menus'
import { type KindFilter, compactCount } from './pickerFilter'
import { MAX_ADD, MAX_SEARCH, type PickItem, buildIndex, collectVars, keptIndex, pickList, varFilter } from './pickerTree'
import { useT } from '../i18n/react'

const ROW_H = 28
const KINDS: { id: KindFilter; label: MessageKey }[] = [
  { id: 'all', label: 'vcd.pick.kindAll' },
  { id: 'bit', label: 'vcd.pick.kindBit' },
  { id: 'bus', label: 'vcd.pick.kindBus' },
]

export interface SignalPickerProps {
  header: VcdHeader
  /** changes per store (when the index is done) */
  counts: Uint32Array | null
  /** paths of the signals the tab shows now, in row order */
  shownPaths: readonly string[]
  onAdd: (vars: number[]) => void
  onRemove: (paths: string[]) => void
  onClose: () => void
}

/** Fixed-height virtual list: the rows to build and the scroll position. */
function useVirtual(count: number) {
  const ref = useRef<HTMLDivElement>(null)
  const [scroll, setScroll] = useState(0)
  const [height, setHeight] = useState(300)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(() => setHeight(el.clientHeight))
    ro.observe(el)
    setHeight(el.clientHeight)
    return () => ro.disconnect()
  }, [])
  const first = Math.max(0, Math.floor(scroll / ROW_H) - 4)
  const last = Math.min(count - 1, Math.ceil((scroll + height) / ROW_H) + 4)
  return { ref, first, last, onScroll: (e: React.UIEvent<HTMLDivElement>) => setScroll(e.currentTarget.scrollTop) }
}

/** "u0.cmd_en" -> name "cmd_en", scope "u0" (the scope text is dim next to the name). */
function splitPath(path: string): { name: string; scope: string } {
  const i = path.lastIndexOf('.')
  return i < 0 ? { name: path, scope: '' } : { name: path.slice(i + 1), scope: path.slice(0, i) }
}

export const SignalPicker = memo(function SignalPicker({ header, counts, shownPaths, onAdd, onRemove, onClose }: SignalPickerProps) {
  const t = useT()
  const index = useMemo(() => buildIndex(header), [header])
  const [query, setQuery] = useState('')
  const deferred = useDeferredValue(query)
  const [kind, setKind] = useState<KindFilter>('all')
  const [hideShown, setHideShown] = useState(false)
  const [open, setOpen] = useState<Set<number>>(() => new Set(header.scopes.length <= 16 ? header.scopes.map((_, i) => i) : index.rootScopes.slice(0, 1)))
  const [picked, setPicked] = useState<Set<number>>(new Set())
  const [anchor, setAnchor] = useState(-1)
  const [cur, setCur] = useState(-1)
  const [flash, setFlash] = useState<string | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuEntry[]; target: MessageKey } | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const shownVars = useMemo(() => {
    const s = new Set<number>()
    for (const p of shownPaths) {
      const v = index.byPath.get(p)
      if (v !== undefined) s.add(v)
    }
    return s
  }, [shownPaths, index])

  const filters = useMemo(() => ({ query: deferred, kind, hideShown }), [deferred, kind, hideShown])
  const list = useMemo(() => pickList(header, index, filters, shownVars, open), [header, index, filters, shownVars, open])
  const items = list.items
  // the cursor and the Shift anchor are positions in the list: keep them on their item when the list changes
  const [indexed, setIndexed] = useState(items)
  if (indexed !== items) {
    setIndexed(items)
    setCur(keptIndex(indexed, items, cur))
    setAnchor(keptIndex(indexed, items, anchor))
  }
  const pass = useMemo(() => varFilter(header, index, filters, shownVars), [header, index, filters, shownVars])
  const left = useVirtual(items.length)
  const right = useVirtual(shownPaths.length)

  useEffect(() => {
    if (!flash) return
    const id = window.setTimeout(() => setFlash(null), 2600)
    return () => window.clearTimeout(id)
  }, [flash])

  // keep the cursor row on screen
  useEffect(() => {
    const el = left.ref.current
    if (!el || cur < 0) return
    const top = cur * ROW_H
    if (top < el.scrollTop) el.scrollTop = top
    else if (top + ROW_H > el.scrollTop + el.clientHeight) el.scrollTop = top + ROW_H - el.clientHeight
  }, [cur, left.ref])

  const countOf = (v: number): number | null => (counts ? (counts[header.vars[v]!.store] ?? 0) : null)

  const pickedNew = useMemo(() => [...picked].filter((v) => !shownVars.has(v)), [picked, shownVars])
  const listed = useMemo(() => items.filter((i): i is Extract<PickItem, { k: 'var' }> => i.k === 'var' && !shownVars.has(i.v)), [items, shownVars])

  const add = (vars: number[]) => {
    const list = [...new Set(vars)].filter((v) => !shownVars.has(v)).sort((a, b) => a - b)
    if (list.length === 0) return
    onAdd(list.slice(0, MAX_ADD))
    setFlash(t('vcd.pick.added', { n: Math.min(list.length, MAX_ADD) }))
  }
  const addPicked = () => {
    add(pickedNew)
    setPicked(new Set())
  }
  const addListed = () => add(listed.map((i) => i.v))
  const addScope = (s: number) => add(collectVars(index, s, pass))

  const toggleScope = (s: number) =>
    setOpen((prev) => {
      const next = new Set(prev)
      if (next.has(s)) next.delete(s)
      else next.add(s)
      return next
    })

  const togglePick = (v: number) =>
    setPicked((prev) => {
      const next = new Set(prev)
      if (next.has(v)) next.delete(v)
      else next.add(v)
      return next
    })

  const rangePick = (a: number, b: number, keep: boolean) => {
    const next = new Set(keep ? picked : [])
    for (let i = Math.min(a, b); i <= Math.max(a, b); i += 1) {
      const it = items[i]
      if (it?.k === 'var' && !shownVars.has(it.v)) next.add(it.v)
    }
    setPicked(next)
  }

  const clickVar = (e: React.MouseEvent, flat: number, v: number) => {
    setCur(flat)
    if (shownVars.has(v)) return
    if (e.shiftKey && anchor >= 0) {
      rangePick(anchor, flat, e.ctrlKey || e.metaKey)
      return
    }
    setAnchor(flat)
    if (e.ctrlKey || e.metaKey) togglePick(v)
    else setPicked(new Set([v]))
  }

  /** Keys of the list: arrows, Home/End, Page, Space, Enter, Ctrl+A, and ←/→ to close and open a scope. */
  const onListKey = (e: React.KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey) {
      if (e.key.toLowerCase() === 'a') {
        e.preventDefault()
        setPicked(new Set(listed.map((i) => i.v)))
      } else if (!e.key.startsWith('Arrow')) e.stopPropagation()
    }
    if (items.length === 0) return
    const page = Math.max(1, Math.floor((left.ref.current?.clientHeight ?? 280) / ROW_H) - 1)
    const move = (to: number) => {
      const n = Math.max(0, Math.min(items.length - 1, to))
      e.preventDefault()
      setCur(n)
      const it = items[n]
      if (e.shiftKey) rangePick(anchor >= 0 ? anchor : Math.max(0, cur), n, e.ctrlKey || e.metaKey)
      else if (!(e.ctrlKey || e.metaKey)) {
        setAnchor(n)
        if (it?.k === 'var') setPicked(new Set([it.v]))
      }
    }
    const c = cur < 0 ? 0 : cur
    const it = items[c]
    switch (e.key) {
      case 'ArrowDown':
        return move(cur < 0 ? 0 : c + 1)
      case 'ArrowUp':
        return move(c - 1)
      case 'PageDown':
        return move(c + page)
      case 'PageUp':
        return move(c - page)
      case 'Home':
        return move(0)
      case 'End':
        return move(items.length - 1)
      case 'ArrowRight':
        if (it?.k === 'scope' && !it.open) {
          e.preventDefault()
          toggleScope(it.scope)
        } else if (it?.k === 'scope') move(c + 1)
        return
      case 'ArrowLeft':
        if (it?.k === 'scope' && it.open) {
          e.preventDefault()
          toggleScope(it.scope)
        } else if (it && !list.flat) {
          // from a signal or a closed scope to the scope that holds it
          for (let i = c - 1; i >= 0; i -= 1) {
            const p = items[i]!
            if (p.k === 'scope' && p.depth < it.depth) return move(i)
          }
        }
        return
      case ' ':
        e.preventDefault()
        if (it?.k === 'var') {
          setAnchor(c)
          if (!shownVars.has(it.v)) togglePick(it.v)
        } else if (it?.k === 'scope') toggleScope(it.scope)
        return
      case 'Enter':
        e.preventDefault()
        if (it?.k === 'scope') toggleScope(it.scope)
        else if (pickedNew.length) addPicked()
        else if (it?.k === 'var') add([it.v])
        return
      default:
        // typing in the list goes to the search box
        if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) inputRef.current?.focus()
    }
  }

  const foot = pickedNew.length ? t('vcd.pick.picked', { n: pickedNew.length.toLocaleString() }) : t('vcd.pick.pickedNone')
  const capped = listed.length > MAX_ADD
  const metaText = list.flat
    ? list.truncated
      ? t('vcd.pick.foundTruncated', { total: list.total.toLocaleString(), max: MAX_SEARCH.toLocaleString() })
      : t('vcd.pick.found', { total: list.total.toLocaleString() })
    : t('vcd.pick.total', { n: list.total.toLocaleString() })

  return (
    <Dialog
      title={t('vcd.picker.title')}
      width={780}
      className="pk-dialog"
      onClose={onClose}
      footer={
        <>
          <span className={`pk-foot${flash ? ' flash' : ''}`} aria-live="polite">
            {flash ?? foot}
          </span>
          <span className="dialog-spacer" />
          <button type="button" className="btn" onClick={onClose}>
            {t('common.close')}
          </button>
          <button type="button" className="btn" disabled={listed.length === 0} title={capped ? t('vcd.pick.cap', { max: MAX_ADD.toLocaleString() }) : t('vcd.pick.addAllTip')} onClick={addListed}>
            {t('vcd.pick.addAll')}
          </button>
          <button type="button" className="btn primary" disabled={pickedNew.length === 0} onClick={addPicked}>
            {t('vcd.pick.addBtn')}
          </button>
        </>
      }
    >
      {menu ? <ContextMenu x={menu.x} y={menu.y} label={menuLabel(t(menu.target))} entries={menu.items} onClose={() => setMenu(null)} /> : null}
      <div className="pk">
        <div className="pk-tools">
          <div className="pk-search">
            <MagnifyingGlass size={14} />
            <input
              ref={inputRef}
              data-autofocus
              data-esc-own
              value={query}
              placeholder={t('vcd.pick.searchHint')}
              aria-label={t('vcd.pick.search')}
              spellCheck={false}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault()
                  if (query) setQuery('')
                  else onClose()
                } else if (e.key === 'ArrowDown') {
                  e.preventDefault()
                  left.ref.current?.focus()
                  if (cur < 0 && items.length) setCur(0)
                } else if (e.key === 'Enter') {
                  e.preventDefault()
                  if (pickedNew.length) addPicked()
                  else if (items.length) {
                    left.ref.current?.focus()
                    if (cur < 0) setCur(0)
                  }
                }
              }}
            />
            {query ? (
              <button type="button" className="icon-btn" title={t('vcd.pick.clear')} aria-label={t('vcd.pick.clear')} onClick={() => { setQuery(''); inputRef.current?.focus() }}>
                <X size={12} />
              </button>
            ) : null}
          </div>
          <div className="pk-seg" role="radiogroup" aria-label={t('vcd.pick.kindLabel')}>
            {KINDS.map((k) => (
              <button key={k.id} type="button" role="radio" aria-checked={kind === k.id} className={kind === k.id ? 'on' : ''} onClick={() => setKind(k.id)}>
                {t(k.label)}
              </button>
            ))}
          </div>
          <label className="pk-check">
            <input type="checkbox" checked={hideShown} onChange={(e) => setHideShown(e.target.checked)} />
            <span>{t('vcd.pick.hideShown')}</span>
          </label>
        </div>
        <div className="pk-cols">
          <section className="pk-pane pk-avail" aria-label={t('vcd.picker.title')}>
            <div className="pk-meta">
              <span>{metaText}</span>
            </div>
            <div
              className="pk-list"
              ref={left.ref}
              tabIndex={0}
              role="listbox"
              aria-multiselectable="true"
              data-keys-own
              onScroll={left.onScroll}
              onKeyDown={onListKey}
              onFocus={() => {
                if (cur < 0 && items.length) setCur(0)
              }}
            >
              <div style={{ height: items.length * ROW_H, position: 'relative' }}>
                {items.slice(left.first, left.last + 1).map((it, k) => {
                  const flat = left.first + k
                  const style = { top: flat * ROW_H, height: ROW_H, paddingLeft: 8 + it.depth * 14 }
                  if (it.k === 'scope') {
                    const sc = header.scopes[it.scope]!
                    return (
                      <div
                        key={`s${it.scope}`}
                        className={`pk-row pk-scope${cur === flat ? ' cur' : ''}`}
                        style={style}
                        role="option"
                        aria-selected={false}
                        aria-expanded={it.open}
                        title={sc.name}
                        onClick={() => {
                          setCur(flat)
                          toggleScope(it.scope)
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault()
                          setMenu({
                            target: 'ctx.t.module',
                            x: e.clientX,
                            y: e.clientY,
                            items: scopeMenuItems({ open: it.open, act: { toggle: () => toggleScope(it.scope), addAll: () => addScope(it.scope) } }),
                          })
                        }}
                      >
                        {it.open ? <CaretDown size={11} /> : <CaretRight size={11} />}
                        <span className="pk-nm">{sc.name}</span>
                        <span className="pk-n">{it.count.toLocaleString()}</span>
                        <button
                          type="button"
                          tabIndex={-1}
                          className="icon-btn pk-add"
                          title={t('vcd.pick.addModule')}
                          aria-label={t('vcd.pick.addModule')}
                          onClick={(e) => {
                            e.stopPropagation()
                            addScope(it.scope)
                          }}
                        >
                          <Plus size={12} />
                        </button>
                      </div>
                    )
                  }
                  const v = header.vars[it.v]!
                  const shown = shownVars.has(it.v)
                  const isPicked = picked.has(it.v)
                  const c = countOf(it.v)
                  const path = it.path ?? index.paths[it.v]!
                  const sp = { name: v.name, scope: it.path ? splitPath(it.path).scope : '' }
                  return (
                    <div
                      key={`v${it.v}`}
                      className={`pk-row pk-var${isPicked ? ' picked' : ''}${shown ? ' shown' : ''}${cur === flat ? ' cur' : ''}`}
                      style={style}
                      role="option"
                      aria-selected={isPicked}
                      title={`${path}${c != null ? `\n${t('vcd.pick.changes', { n: c.toLocaleString() })}` : ''}`}
                      onClick={(e) => clickVar(e, flat, it.v)}
                      onDoubleClick={() => add([it.v])}
                      onContextMenu={(e) => {
                        e.preventDefault()
                        // a row outside the selection selects only itself
                        const group = picked.has(it.v) ? picked : new Set([it.v])
                        if (group !== picked) {
                          setPicked(group)
                          setAnchor(flat)
                          setCur(flat)
                        }
                        setMenu({
                          target: 'ctx.t.signal',
                          x: e.clientX,
                          y: e.clientY,
                          items: varMenuItems({
                            shown,
                            pickedCount: group.size,
                            act: {
                              add: () => add([it.v]),
                              addPicked: () => {
                                add([...group])
                                setPicked(new Set())
                              },
                              copyPath: () => void navigator.clipboard?.writeText(path).catch(() => undefined),
                            },
                          }),
                        })
                      }}
                    >
                      <input
                        type="checkbox"
                        className="pk-box"
                        tabIndex={-1}
                        checked={isPicked && !shown}
                        disabled={shown}
                        aria-label={sp.name}
                        onClick={(e) => e.stopPropagation()}
                        onChange={() => {
                          setCur(flat)
                          setAnchor(flat)
                          togglePick(it.v)
                        }}
                      />
                      <span className="pk-nm">{sp.name}</span>
                      {sp.scope ? <span className="pk-scopepath">{sp.scope}</span> : null}
                      <span className="pk-fill" />
                      {v.kind === 'bit' ? null : <span className="pk-kind">{v.kind === 'real' ? 'real' : `[${v.width - 1}:0]`}</span>}
                      {c != null ? <span className="pk-n">{compactCount(c)}</span> : null}
                      {shown ? (
                        <Check size={12} className="pk-check-ic" />
                      ) : (
                        <button
                          type="button"
                          tabIndex={-1}
                          className="icon-btn pk-add"
                          title={t('vcd.pick.addSignal')}
                          aria-label={t('vcd.pick.addSignal')}
                          onClick={(e) => {
                            e.stopPropagation()
                            add([it.v])
                          }}
                        >
                          <Plus size={12} />
                        </button>
                      )}
                    </div>
                  )
                })}
              </div>
              {items.length === 0 ? <div className="pk-none">{deferred.trim() ? t('vcd.pick.noMatch') : t('vcd.pick.none')}</div> : null}
            </div>
          </section>
          <section className="pk-pane pk-shown" aria-label={t('vcd.pick.shownHead', { n: shownPaths.length })}>
            <div className="pk-meta">
              <span>{t('vcd.pick.shownHead', { n: shownPaths.length.toLocaleString() })}</span>
              {shownPaths.length > 0 ? (
                <button type="button" className="pk-link" title={t('vcd.pick.removeAllTip')} onClick={() => onRemove([...shownPaths])}>
                  {t('vcd.pick.removeAll')}
                </button>
              ) : null}
            </div>
            <div className="pk-list" ref={right.ref} onScroll={right.onScroll}>
              <div style={{ height: shownPaths.length * ROW_H, position: 'relative' }}>
                {shownPaths.slice(right.first, right.last + 1).map((p, k) => {
                  const i = right.first + k
                  const sp0 = splitPath(p)
                  const sv = index.byPath.get(p)
                  const sk = sv === undefined ? null : header.vars[sv]!
                  const sp = { name: sk ? sk.name : sp0.name, scope: sp0.scope }
                  return (
                    <div key={`${i}:${p}`} className="pk-row pk-shownrow" style={{ top: i * ROW_H, height: ROW_H }} title={p}>
                      <span className="pk-nm">{sp.name}</span>
                      {sp.scope ? <span className="pk-scopepath">{sp.scope}</span> : null}
                      <span className="pk-fill" />
                      {sk && sk.kind !== 'bit' ? <span className="pk-kind">{sk.kind === 'real' ? 'real' : `[${sk.width - 1}:0]`}</span> : null}
                      <button type="button" className="icon-btn pk-del" title={t('vcd.pick.removeShown')} aria-label={`${t('vcd.pick.removeShown')}: ${sp.name}`} onClick={() => onRemove([p])}>
                        <X size={12} />
                      </button>
                    </div>
                  )
                })}
              </div>
              {shownPaths.length === 0 ? <div className="pk-none">{t('vcd.pick.shownNone')}</div> : null}
            </div>
          </section>
        </div>
      </div>
    </Dialog>
  )
})
