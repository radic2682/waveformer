import { CaretRight } from '@phosphor-icons/react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useT } from '../../i18n/react'

export interface AppMenuItem {
  readonly id: string
  readonly label: string
  /** Shortcut hint shown on the right. */
  readonly hint?: string
  readonly disabled?: boolean
  readonly onSelect?: () => void
  /** A submenu opens to the right of the item (Right arrow, Enter or hover). */
  readonly submenu?: readonly AppMenuItem[]
}

/** Groups are separated by hairlines; empty groups are skipped. */
export type AppMenuGroups = readonly (readonly AppMenuItem[])[]

/**
 * The title-bar logo is a button that opens the app-wide menu (files, image, help, theme, settings).
 * It stays in the title bar, so these actions are always in reach.
 */
export function AppMenu({ groups, children }: { readonly groups: AppMenuGroups; readonly children?: ReactNode }) {
  const t = useT()
  const buttonRef = useRef<HTMLButtonElement | null>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)
  const [open, setOpen] = useState<{ top: number; left: number } | null>(null)
  const [sub, setSub] = useState<string | null>(null)

  useEffect(() => {
    if (open === null) return
    const close = (event: PointerEvent) => {
      if (event.target instanceof Node && (buttonRef.current?.contains(event.target) || panelRef.current?.contains(event.target))) return
      setOpen(null)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setOpen(null)
      buttonRef.current?.focus()
    }
    window.addEventListener('pointerdown', close, true)
    window.addEventListener('keydown', escape)
    panelRef.current?.querySelector<HTMLButtonElement>('.app-menu-item:not(:disabled)')?.focus()
    return () => {
      window.removeEventListener('pointerdown', close, true)
      window.removeEventListener('keydown', escape)
    }
  }, [open])

  useEffect(() => {
    if (open === null) setSub(null)
  }, [open])

  const shown = groups.filter((group) => group.length > 0)

  const choose = (item: AppMenuItem) => {
    if (item.disabled) return
    if (item.submenu) {
      setSub(item.id)
      return
    }
    setOpen(null)
    item.onSelect?.()
  }

  const onKeyDown = (event: React.KeyboardEvent) => {
    const inSub = (event.target as HTMLElement).closest<HTMLElement>('.app-menu-sub')
    const scope = inSub ?? panelRef.current
    const items = Array.from(scope?.querySelectorAll<HTMLButtonElement>('.app-menu-item:not(:disabled)') ?? []).filter((b) => b.closest('.app-menu-sub') === inSub)
    if (items.length === 0) return
    const index = items.indexOf(document.activeElement as HTMLButtonElement)
    if (event.key === 'ArrowRight' && (document.activeElement as HTMLElement | null)?.getAttribute('aria-haspopup') === 'menu') {
      event.preventDefault()
      setSub((document.activeElement as HTMLElement).dataset.id ?? null)
      return
    }
    if (event.key === 'ArrowLeft' && scope?.classList.contains('app-menu-sub')) {
      event.preventDefault()
      const id = sub
      setSub(null)
      requestAnimationFrame(() => panelRef.current?.querySelector<HTMLButtonElement>(`[data-id="${id}"]`)?.focus())
      return
    }
    const next = event.key === 'ArrowDown' ? (index + 1) % items.length
      : event.key === 'ArrowUp' ? (index <= 0 ? items.length - 1 : index - 1)
        : event.key === 'Home' ? 0
          : event.key === 'End' ? items.length - 1
            : null
    if (next === null) return
    event.preventDefault()
    items[next]?.focus()
  }

  // A submenu focuses its first item when it opens.
  useEffect(() => {
    if (sub === null) return
    panelRef.current?.querySelector<HTMLButtonElement>('.app-menu-sub .app-menu-item:not(:disabled)')?.focus()
  }, [sub])

  const itemButton = (item: AppMenuItem) => (
    <button
      key={item.id}
      type="button"
      role="menuitem"
      data-id={item.id}
      className={`app-menu-item${sub === item.id ? ' open' : ''}`}
      disabled={item.disabled}
      aria-haspopup={item.submenu ? 'menu' : undefined}
      aria-expanded={item.submenu ? sub === item.id : undefined}
      onClick={() => choose(item)}
      onMouseEnter={() => setSub(item.submenu && !item.disabled ? item.id : null)}
    >
      <span className="app-menu-label">{item.label}</span>
      {item.submenu ? <CaretRight size={12} weight="bold" className="app-menu-caret" /> : item.hint ? <span className="app-menu-hint">{item.hint}</span> : null}
    </button>
  )

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={`topbar-app-menu${open !== null ? ' open' : ''}`}
        aria-label={t('app.menu')}
        title={t('app.menu')}
        aria-haspopup="menu"
        aria-expanded={open !== null}
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect()
          setOpen((current) => (current !== null ? null : { top: rect.bottom + 6, left: rect.left }))
        }}
      >
        <img src="/logo.svg" alt="" width={18} height={18} draggable={false} />
        {children}
      </button>
      {open === null
        ? null
        : createPortal(
            <div ref={panelRef} className="app-menu" role="menu" aria-label={t('app.menu')} style={{ top: open.top, left: open.left }} onKeyDown={onKeyDown}>
              {shown.map((group, index) => (
                <div key={group[0]?.id ?? index} className="app-menu-group" role="group">
                  {group.map((item) => (
                    <div key={item.id} className="app-menu-row">
                      {itemButton(item)}
                      {item.submenu && sub === item.id && (
                        <div className="app-menu-sub" role="menu" aria-label={item.label}>
                          <div className="app-menu-group" role="group">
                            {item.submenu.map((s) => itemButton(s))}
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ))}
            </div>,
            document.body,
          )}
    </>
  )
}
