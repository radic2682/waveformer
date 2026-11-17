import { Check } from '@phosphor-icons/react'
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'

/** 화면 좌표(x, y)에 뜨는 상자. 바깥을 누르거나 Esc 로 닫힌다. 창 밖으로 넘치면 안쪽으로 민다. */
export function Floating({
  x,
  y,
  onClose,
  className = '',
  role,
  children,
}: {
  x: number
  y: number
  onClose: () => void
  className?: string
  role?: string
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ x, y })

  // 내용이 바뀌어 크기가 달라져도(예: 버스 설정 줄이 생길 때) 창 밖으로 나가지 않게 다시 민다
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const fit = () => {
      const r = el.getBoundingClientRect()
      const next = {
        x: Math.max(4, Math.min(x, window.innerWidth - r.width - 6)),
        y: Math.max(4, Math.min(y, window.innerHeight - r.height - 6)),
      }
      setPos((p) => (p.x === next.x && p.y === next.y ? p : next))
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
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
    <div ref={ref} className={`floating ${className}`} style={{ left: pos.x, top: pos.y }} role={role}>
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

export type MenuEntry = MenuItem | 'sep'

/** 키보드로 다닐 수 있는 메뉴. 화살표와 Home/End 로 옮기고 Enter 로 고르며 Esc 로 닫는다. 닫히면 열기 전 자리로 초점을 돌린다. */
export function Menu({ x, y, items, onClose }: { x: number; y: number; items: MenuEntry[]; onClose: () => void }) {
  const hasCheck = items.some((it) => it !== 'sep' && it.checked !== undefined)
  const boxRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const back = document.activeElement as HTMLElement | null
    boxRef.current?.focus({ preventScroll: true })
    return () => {
      // 고른 항목이 다른 칸으로 초점을 옮겼다면 그대로 둔다
      const now = document.activeElement
      if (back && back.isConnected && (!now || now === document.body || boxRef.current?.contains(now))) back.focus({ preventScroll: true })
    }
  }, [])

  const onKeyDown = (e: React.KeyboardEvent) => {
    const box = boxRef.current
    if (!box) return
    const btns = Array.from(box.querySelectorAll<HTMLButtonElement>('button.menu-item:not(:disabled)'))
    const at = btns.indexOf(document.activeElement as HTMLButtonElement)
    let next: HTMLButtonElement | undefined
    if (e.key === 'ArrowDown') next = btns[at < 0 ? 0 : (at + 1) % btns.length]
    else if (e.key === 'ArrowUp') next = btns[at < 0 ? btns.length - 1 : (at - 1 + btns.length) % btns.length]
    else if (e.key === 'Home') next = btns[0]
    else if (e.key === 'End') next = btns[btns.length - 1]
    else if (e.key === 'Tab') {
      e.preventDefault()
      onClose()
      return
    } else return
    e.preventDefault()
    e.stopPropagation()
    next?.focus()
  }

  return (
    <Floating x={x} y={y} onClose={onClose} className="menu" role="menu">
      <div ref={boxRef} className="menu-box" tabIndex={-1} onKeyDown={onKeyDown}>
        {items.map((it, i) =>
          it === 'sep' ? (
            <div key={i} className="menu-sep" role="separator" />
          ) : (
            <button
              key={i}
              type="button"
              role="menuitem"
              className={`menu-item${it.danger ? ' menu-danger' : ''}`}
              disabled={it.disabled}
              onMouseEnter={(e) => e.currentTarget.focus({ preventScroll: true })}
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
      </div>
    </Floating>
  )
}
