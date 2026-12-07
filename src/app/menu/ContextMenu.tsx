import { isValidElement, useEffect, useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { Check } from '@phosphor-icons/react'
import { fitMenuInViewport } from './fit'
import { isChoiceRow, isNote, isSeparator, type MenuChoice, type MenuEntry, type MenuIcon } from './model'

const ITEMS = '[role="menuitem"]:not(:disabled), [role="menuitemradio"]:not(:disabled)'

function Glyph({ icon }: { icon?: MenuIcon }) {
  if (!icon) return null
  if (isValidElement(icon)) return <span className="app-context-icon is-custom" aria-hidden="true">{icon}</span>
  const Cmp = icon
  return (
    <span className="app-context-icon" aria-hidden="true">
      <Cmp size={15} />
    </span>
  )
}

function Choice({ c, onPick }: { c: MenuChoice; onPick: (c: MenuChoice) => void }) {
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={c.current === undefined ? undefined : c.current}
      aria-label={c.title ?? c.label}
      title={c.title ?? c.label}
      className={`app-context-choice${c.swatch ? ' is-swatch' : ''}${c.current ? ' is-current' : ''}`}
      onClick={() => onPick(c)}
    >
      {c.swatch ? <span className="app-context-dot" style={{ background: c.swatch }} /> : c.label}
    </button>
  )
}

/**
 * 모든 오른쪽 클릭 메뉴가 쓰는 하나뿐인 메뉴. 규칙은 docs/design/context-menus.md.
 * 마우스로 열면 첫 항목을 칠하지 않고, ↓ 로 첫 항목부터 시작한다. 닫히면 연 곳으로 초점을 돌려준다.
 * `autoFocus` 는 단추에서 여는 메뉴용(열리면 첫 항목, 없으면 고른 항목에 초점).
 */
export function ContextMenu({
  x,
  y,
  label,
  entries,
  onClose,
  autoFocus = false,
}: {
  x: number
  y: number
  /** `menuLabel('칸')` → "칸 작업" */
  label: string
  entries: readonly MenuEntry[]
  onClose: () => void
  autoFocus?: boolean
}) {
  const ref = useRef<HTMLDivElement | null>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  // 애니메이션(transform) 과 상관없는 레이아웃 크기로 창 안에 들인다
  useLayoutEffect(() => {
    const el = ref.current
    if (el) fitMenuInViewport(el, x, y)
  }, [x, y, entries])

  useEffect(() => {
    const root = ref.current
    const active = document.activeElement
    const opener = active instanceof HTMLElement && active !== document.body ? active : null
    if (root) {
      if (autoFocus) {
        const items = [...root.querySelectorAll<HTMLElement>(ITEMS)]
        const first = items.find((i) => i.getAttribute('aria-checked') === 'true') ?? items[0]
        first?.focus({ preventScroll: true })
      } else root.focus({ preventScroll: true })
    }
    const close = () => closeRef.current()
    const onDown = (e: PointerEvent) => {
      if (e.target instanceof Node && ref.current?.contains(e.target)) return
      close()
    }
    const onKey = (e: KeyboardEvent) => {
      const box = ref.current
      if (!box) return
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        close()
        return
      }
      if (e.key === 'Tab') {
        close()
        return
      }
      const items = [...box.querySelectorAll<HTMLElement>(ITEMS)]
      if (!items.length) return
      const at = items.indexOf(document.activeElement as HTMLElement)
      let next: number | null = null
      if (e.key === 'ArrowDown') next = at < 0 ? 0 : (at + 1) % items.length
      else if (e.key === 'ArrowUp') next = at <= 0 ? items.length - 1 : at - 1
      else if (e.key === 'Home') next = 0
      else if (e.key === 'End') next = items.length - 1
      else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && at >= 0) {
        // 이름표 줄 안에서는 좌우로도 옮긴다
        const row = items[at]!.closest('.app-context-row')
        if (!row) return
        const mates = items.filter((i) => i.closest('.app-context-row') === row)
        const j = mates.indexOf(items[at]!)
        const k = e.key === 'ArrowRight' ? (j + 1) % mates.length : (j - 1 + mates.length) % mates.length
        e.preventDefault()
        e.stopPropagation()
        mates[k]?.focus({ preventScroll: true })
        return
      }
      if (next === null) return
      e.preventDefault()
      e.stopPropagation()
      items[next]?.focus({ preventScroll: true })
    }
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('blur', close)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('blur', close)
      window.removeEventListener('resize', close)
      // 고른 동작이 초점을 다른 곳으로 옮겼다면 그대로 두고, 아니면 연 곳으로 돌려준다
      const now = document.activeElement
      if (opener?.isConnected && (!now || now === document.body || now === document.documentElement || ref.current?.contains(now))) opener.focus({ preventScroll: true })
    }
  }, [autoFocus])

  const pick = (fn: () => void) => {
    closeRef.current()
    fn()
  }

  return createPortal(
    <div ref={ref} className="app-context-menu" role="menu" aria-label={label} tabIndex={-1} style={{ left: x, top: y }} onContextMenu={(e) => e.preventDefault()}>
      {entries.map((e, i) => {
        if (isSeparator(e)) return <hr key={`sep-${i}`} className="app-context-sep" />
        if (isNote(e)) return <p key={`note-${i}`} className="app-context-note">{e.note}</p>
        if (isChoiceRow(e)) {
          return (
            <div key={e.key} className={`app-context-row${e.dense ? ' is-dense' : ''}`} role="group" aria-label={e.heading}>
              <Glyph icon={e.icon} />
              <span className="app-context-label">{e.heading}</span>
              <span className="app-context-choices">
                {e.options.map((o) => (
                  <Choice key={o.key} c={o} onPick={(c) => pick(c.onSelect)} />
                ))}
              </span>
            </div>
          )
        }
        return (
          <button
            key={e.key}
            type="button"
            role={e.current === undefined ? 'menuitem' : 'menuitemradio'}
            disabled={e.disabled}
            className={`${e.danger ? 'app-context-danger' : ''}${e.current ? ' app-context-current' : ''}` || undefined}
            aria-checked={e.current === undefined ? undefined : e.current}
            onClick={() => pick(e.onSelect)}
          >
            <Glyph icon={e.icon} />
            <span className="app-context-label">{e.label}</span>
            {e.detail ? <span className="app-context-detail">{e.detail}</span> : null}
            {e.shortcut ? <kbd className="app-context-kbd">{e.shortcut}</kbd> : null}
            {e.current ? <Check size={14} weight="bold" className="app-context-check" aria-hidden="true" /> : null}
          </button>
        )
      })}
    </div>,
    document.body,
  )
}
