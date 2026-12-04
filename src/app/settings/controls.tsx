import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { CaretDown, Check } from '@phosphor-icons/react'

/** One bordered box of rows under a title. */
export function Group({ title, children, note }: { title?: string; children: ReactNode; note?: ReactNode }) {
  return (
    <section className="st-group">
      {title && <h3>{title}</h3>}
      <div className="st-box">{children}</div>
      {note}
    </section>
  )
}

/** A row: label with a description on the left, the control on the right. `stack` puts a wide body under the label line. */
export function Row({ title, desc, children, stack, tone, status }: { title: ReactNode; desc?: ReactNode; children?: ReactNode; stack?: ReactNode; tone?: 'danger'; status?: boolean }) {
  return (
    <div className={'st-row' + (stack ? ' stack' : '') + (tone ? ' ' + tone : '')}>
      <div className="st-line">
        <div className="st-text">
          <strong>{title}</strong>
          {desc && (
            <small role={status ? 'status' : undefined}>{desc}</small>
          )}
        </div>
        {children !== undefined && <div className="st-ctl">{children}</div>}
      </div>
      {stack}
    </div>
  )
}

/** 36x20 switch. */
export function Toggle({ on, onChange, label, disabled }: { on: boolean; onChange: (on: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} className="st-switch" disabled={disabled} onClick={() => onChange(!on)}>
      <span />
    </button>
  )
}

export function Button({ children, onClick, disabled, title, tone, icon }: { children: ReactNode; onClick?: () => void; disabled?: boolean; title?: string; tone?: 'danger'; icon?: ReactNode }) {
  return (
    <button type="button" className={'st-btn' + (tone ? ' ' + tone : '')} onClick={onClick} disabled={disabled} title={title}>
      {icon}
      {children}
    </button>
  )
}

export interface Option<T extends string> {
  value: T
  label: string
  /** a small picture before the label */
  lead?: ReactNode
}

/** A 32px dropdown. The list opens under the button (or above it near the bottom) and takes the arrow keys. */
export function Select<T extends string>({ value, options, onChange, label, width = 168 }: { value: T; options: Option<T>[]; onChange: (v: T) => void; label: string; width?: number }) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const btn = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number; minWidth: number; maxHeight: number } | null>(null)
  const id = useId()
  const cur = options.find((o) => o.value === value) ?? options[0]

  const openList = () => {
    setActive(Math.max(0, options.findIndex((o) => o.value === value)))
    setOpen(true)
  }
  const close = (refocus: boolean) => {
    setOpen(false)
    if (refocus) btn.current?.focus()
  }
  const pick = (v: T) => {
    onChange(v)
    close(true)
  }

  useLayoutEffect(() => {
    if (!open || !btn.current) return
    const r = btn.current.getBoundingClientRect()
    const h = Math.min(options.length * 32 + 8, 280)
    const below = window.innerHeight - r.bottom - 12
    const up = below < h && r.top > below
    setPos({ left: r.left, top: up ? Math.max(8, r.top - h - 4) : r.bottom + 4, minWidth: r.width, maxHeight: Math.max(120, up ? r.top - 12 : below) })
  }, [open, options.length])

  useEffect(() => {
    if (!open) return
    const down = (e: PointerEvent) => {
      const n = e.target as Node
      if (!list.current?.contains(n) && !btn.current?.contains(n)) setOpen(false)
    }
    window.addEventListener('pointerdown', down, true)
    return () => window.removeEventListener('pointerdown', down, true)
  }, [open])
  useEffect(() => {
    if (open) list.current?.focus({ preventScroll: true })
  }, [open, pos])

  const onListKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') setActive((a) => Math.min(options.length - 1, a + 1))
    else if (e.key === 'ArrowUp') setActive((a) => Math.max(0, a - 1))
    else if (e.key === 'Home') setActive(0)
    else if (e.key === 'End') setActive(options.length - 1)
    else if (e.key === 'Enter' || e.key === ' ') pick(options[active]!.value)
    else if (e.key === 'Escape') close(true)
    else if (e.key === 'Tab') setOpen(false)
    else return
    e.preventDefault()
    e.stopPropagation()
  }

  return (
    <>
      <button
        ref={btn}
        type="button"
        className="st-select"
        style={{ width }}
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => (open ? close(false) : openList())}
        onKeyDown={(e) => {
          if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
            e.preventDefault()
            openList()
          }
        }}
      >
        {cur?.lead}
        <span className="st-select-text">{cur?.label}</span>
        <CaretDown size={12} weight="bold" aria-hidden="true" />
      </button>
      {open && (
        <ul
          ref={list}
          className="st-list"
          role="listbox"
          tabIndex={-1}
          aria-label={label}
          aria-activedescendant={`${id}-${active}`}
          style={pos ? { left: pos.left, top: pos.top, minWidth: pos.minWidth, maxHeight: pos.maxHeight } : { visibility: 'hidden' }}
          onKeyDown={onListKey}
        >
          {options.map((o, i) => (
            <li
              key={o.value}
              id={`${id}-${i}`}
              role="option"
              aria-selected={o.value === value}
              className={i === active ? 'active' : ''}
              onPointerEnter={() => setActive(i)}
              onClick={() => pick(o.value)}
            >
              {o.lead}
              <span className="st-select-text">{o.label}</span>
              {o.value === value && <Check size={13} weight="bold" aria-hidden="true" />}
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

/** A 32px number field with a unit. Commits on blur or Enter; a value out of range snaps back. */
export function NumberField({
  value,
  min,
  max,
  unit,
  label,
  parse = (n) => n,
  onCommit,
  width = 96,
}: {
  value: number
  min: number
  max: number
  unit?: string
  label: string
  parse?: (n: number) => number
  onCommit: (n: number) => void
  width?: number
}) {
  const [draft, setDraft] = useState(String(value))
  useEffect(() => setDraft(String(value)), [value])
  const commit = () => {
    const n = Number(draft)
    if (draft.trim() !== '' && Number.isFinite(n) && n >= min && n <= max) onCommit(parse(n))
    else setDraft(String(value))
  }
  return (
    <label className="st-num">
      <input
        value={draft}
        style={{ width }}
        aria-label={label}
        inputMode="decimal"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          if (e.key === 'Escape' && draft !== String(value)) {
            e.stopPropagation()
            setDraft(String(value))
          }
        }}
      />
      {unit && <span>{unit}</span>}
    </label>
  )
}
