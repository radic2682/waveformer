import { Check } from '@phosphor-icons/react'
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'

/** 화면 좌표(x, y)에 뜨는 상자. 바깥을 누르거나 Esc 로 닫힌다. 창 밖으로 넘치면 안쪽으로 민다. */
export function Floating({
  x,
  y,
  onClose,
  className = '',
  children,
}: {
  x: number
  y: number
  onClose: () => void
  className?: string
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ x, y })

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const r = el.getBoundingClientRect()
    setPos({
      x: Math.max(4, Math.min(x, window.innerWidth - r.width - 6)),
      y: Math.max(4, Math.min(y, window.innerHeight - r.height - 6)),
    })
  }, [x, y])

  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('keydown', key)
    }
  }, [onClose])

  return (
    <div ref={ref} className={`floating ${className}`} style={{ left: pos.x, top: pos.y }} onContextMenu={(e) => e.preventDefault()}>
      {children}
    </div>
  )
}

export interface MenuItem {
  label: string
  hint?: string
  danger?: boolean
  /** 정해지면(true/false) 앞에 체크 자리를 둔다 */
  checked?: boolean
  disabled?: boolean
  onSelect: () => void
}

export function Menu({ x, y, items, onClose }: { x: number; y: number; items: (MenuItem | 'sep')[]; onClose: () => void }) {
  const hasCheck = items.some((it) => it !== 'sep' && it.checked !== undefined)
  return (
    <Floating x={x} y={y} onClose={onClose} className="menu">
      {items.map((it, i) =>
        it === 'sep' ? (
          <div key={i} className="menu-sep" />
        ) : (
          <button
            key={i}
            type="button"
            className={`menu-item${it.danger ? ' menu-danger' : ''}`}
            disabled={it.disabled}
            onClick={() => {
              onClose()
              it.onSelect()
            }}
          >
            <span className="menu-label">
              {hasCheck && <span className="menu-check">{it.checked ? <Check size={12} weight="bold" /> : null}</span>}
              <span className="menu-text">{it.label}</span>
            </span>
            {it.hint && <span className="menu-hint">{it.hint}</span>}
          </button>
        ),
      )}
    </Floating>
  )
}
