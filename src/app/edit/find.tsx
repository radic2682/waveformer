import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CaretDown, CaretUp, Funnel, X } from '@phosphor-icons/react'
import type { WaveDoc } from '../../core/model'
import { useT } from '../../i18n/react'

/** 이름에 query 가 들어 있는(대소문자 무시) 신호 행 id, 문서 순서 */
export function findRows(doc: WaveDoc, query: string): string[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const out: string[] = []
  for (const d of doc.domains) for (const r of d.rows) if (r.name.toLowerCase().includes(q)) out.push(r.id)
  return out
}

/** index 에서 한 칸 가거나 돌아온다(맨 끝에서 처음으로). */
export function stepIndex(index: number, count: number, dir: 1 | -1): number {
  if (count <= 0) return 0
  return (index + dir + count) % count
}

export interface FindState {
  open: boolean
  query: string
  /** 이름이 맞는 행 id */
  matches: string[]
  /** 지금 가리키는 맞는 행 번호 */
  index: number
  /** 지금 가리키는 행 id */
  current: string | null
  /** 맞지 않는 행을 흐리게 */
  filter: boolean
  setQuery: (q: string) => void
  setFilter: (on: boolean) => void
  next: () => void
  prev: () => void
  close: () => void
  /** 포커스를 가져가지 않고 열어 검색어를 넣는다(외부 AI 연결이 쓴다). */
  show: (query: string, filter?: boolean) => void
  /** 열고 입력 칸에 포커스. Ctrl+F 가 부른다. */
  focusToken: number
}

/** 찾기 상태와 Ctrl+F. 찾은 행으로 가는 일(스크롤)은 쓰는 쪽이 current 를 보고 한다. */
export function useFind(doc: WaveDoc): FindState {
  const [open, setOpen] = useState(false)
  const [query, setQueryState] = useState('')
  const [index, setIndex] = useState(0)
  const [filter, setFilter] = useState(false)
  const [focusToken, setFocusToken] = useState(0)
  const matches = useMemo(() => (open ? findRows(doc, query) : []), [doc, query, open])
  const safeIndex = matches.length ? Math.min(index, matches.length - 1) : 0

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'f') return
      e.preventDefault()
      setOpen(true)
      setFocusToken((n) => n + 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const setQuery = useCallback((q: string) => {
    setQueryState(q)
    setIndex(0)
  }, [])

  return {
    open,
    query,
    matches,
    index: safeIndex,
    current: matches[safeIndex] ?? null,
    filter,
    setQuery,
    setFilter,
    next: () => setIndex(stepIndex(safeIndex, matches.length, 1)),
    prev: () => setIndex(stepIndex(safeIndex, matches.length, -1)),
    close: () => setOpen(false),
    show: (q: string, flt?: boolean) => {
      setOpen(true)
      setQueryState(q)
      setIndex(0)
      if (flt !== undefined) setFilter(flt)
    },
    focusToken,
  }
}

/** 이름 열 위에 뜨는 작은 찾기 줄 */
export function FindBar({ find, width }: { find: FindState; width: number }) {
  const t = useT()
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!find.open) return
    input.current?.focus()
    input.current?.select()
  }, [find.open, find.focusToken])
  if (!find.open) return null
  const count = find.matches.length
  const none = find.query.trim() !== '' && count === 0
  return (
    <div className="find-bar" style={{ width: Math.max(176, width - 16) }} role="search" onPointerDown={(e) => e.stopPropagation()}>
      <input
        ref={input}
        className={`find-input${none ? ' find-none' : ''}`}
        value={find.query}
        placeholder={t('find.placeholder')}
        aria-label={t('find.placeholder')}
        spellCheck={false}
        onChange={(e) => find.setQuery(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Enter') {
            e.preventDefault()
            if (e.shiftKey) find.prev()
            else find.next()
          } else if (e.key === 'Escape') {
            e.preventDefault()
            find.close()
          }
        }}
      />
      <span className={`find-count${none ? ' find-none' : ''}`} aria-live="polite">
        {find.query.trim() === '' ? '' : count === 0 ? t('find.none') : `${find.index + 1}/${count}`}
      </span>
      <button type="button" className="find-btn" title={t('find.prevTip')} aria-label={t('find.prev')} disabled={count < 2} onClick={find.prev}>
        <CaretUp size={13} weight="bold" />
      </button>
      <button type="button" className="find-btn" title={t('find.nextTip')} aria-label={t('find.next')} disabled={count < 2} onClick={find.next}>
        <CaretDown size={13} weight="bold" />
      </button>
      <button
        type="button"
        className={`find-btn${find.filter ? ' on' : ''}`}
        title={t('find.dimTip')}
        aria-label={t('find.dimLabel')}
        aria-pressed={find.filter}
        onClick={() => find.setFilter(!find.filter)}
      >
        <Funnel size={13} />
      </button>
      <button type="button" className="find-btn" title={t('common.closeEsc')} aria-label={t('common.close')} onClick={find.close}>
        <X size={13} weight="bold" />
      </button>
    </div>
  )
}

/** 행 하나가 스크롤 영역 안에 들어오게 스크롤한다. 이미 보이면 그대로 둔다. */
export function revealRow(scroller: HTMLElement, y: number, h: number, topInset = 56, bottomInset = 24): void {
  const top = scroller.scrollTop
  const bottom = top + scroller.clientHeight
  if (y < top + topInset) scroller.scrollTop = Math.max(0, y - topInset)
  else if (y + h > bottom - bottomInset) scroller.scrollTop = y + h - scroller.clientHeight + bottomInset
}
