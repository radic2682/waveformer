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
