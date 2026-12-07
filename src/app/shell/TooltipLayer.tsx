import { useEffect, useRef, useState } from 'react'

/** "Copy (Ctrl+Shift+C)" -> text "Copy" and keys "Ctrl+Shift+C". Only a trailing parenthesis that looks like keys is taken. */
const KEYS = /^(?:(?:Ctrl|Alt|Shift|Cmd)\+)*(?:[A-Za-z0-9=\-,.?/\;'[\]`]|F\d{1,2}|Esc|Del|Tab|Enter|Space|Home|End|PgUp|PgDn|Backspace|[←→↑↓])$/
export function splitTip(raw: string): { text: string; kbd?: string } {
  const m = /^(.*?)\s*\(([^()]+)\)\s*$/s.exec(raw)
  if (m && m[1] && KEYS.test(m[2]!.trim())) return { text: m[1], kbd: m[2]!.trim() }
  return { text: raw }
}

interface Tip {
  text: string
  kbd?: string
  x: number
  y: number
  below: boolean
}

/**
 * One tooltip layer for the whole app, in the Ratatosk style: inverted colours, 12px, a kbd for the shortcut.
 * Elements keep writing `title`; the first hover moves it to `data-tip` (and keeps an accessible name),
 * so the browser's own tooltip never shows.
 */
export function TooltipLayer() {
  const [tip, setTip] = useState<Tip | null>(null)
  const [shift, setShift] = useState(0)
  const timer = useRef<number | null>(null)
  const current = useRef<HTMLElement | null>(null)
  const boxRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const clear = () => {
      if (timer.current) clearTimeout(timer.current)
      timer.current = null
      current.current = null
      setTip(null)
    }
    const adopt = (el: HTMLElement) => {
      const title = el.getAttribute('title')
      if (title === null) return
      el.removeAttribute('title')
      if (!title) return
      el.dataset.tip = title
      if (!el.hasAttribute('aria-label') && !el.textContent?.trim() && !el.hasAttribute('aria-labelledby')) el.setAttribute('aria-label', splitTip(title).text)
    }
    const show = (el: HTMLElement, delay: number) => {
      if (current.current === el) return
      if (timer.current) clearTimeout(timer.current)
      current.current = el
      timer.current = window.setTimeout(() => {
        if (!el.isConnected || current.current !== el) return
        const raw = el.dataset.tip
        if (!raw) return
        const r = el.getBoundingClientRect()
        const below = r.top < 64
        setShift(0)
        setTip({ ...splitTip(raw), x: r.left + r.width / 2, y: below ? r.bottom + 6 : r.top - 6, below })
      }, delay)
    }
    const over = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null
      const el = target?.closest?.('[title], [data-tip]') as HTMLElement | null
      if (el) adopt(el)
      if (!el || !el.dataset.tip) {
        if (current.current) clear()
        return
      }
      show(el, current.current ? 60 : 500)
    }
    const focus = (e: FocusEvent) => {
      const el = e.target as HTMLElement
      if (el?.matches?.(':focus-visible')) {
        adopt(el)
        if (el.dataset?.tip) show(el, 200)
      }
    }
    window.addEventListener('mouseover', over)
    window.addEventListener('focusin', focus)
    window.addEventListener('focusout', clear)
    window.addEventListener('mousedown', clear, true)
    window.addEventListener('scroll', clear, true)
    window.addEventListener('keydown', clear)
    return () => {
      window.removeEventListener('mouseover', over)
      window.removeEventListener('focusin', focus)
      window.removeEventListener('focusout', clear)
      window.removeEventListener('mousedown', clear, true)
      window.removeEventListener('scroll', clear, true)
      window.removeEventListener('keydown', clear)
    }
  }, [])

  // keep the box inside the window
  useEffect(() => {
    if (!tip || !boxRef.current) return
    const r = boxRef.current.getBoundingClientRect()
    const pad = 8
    if (r.left < pad) setShift(pad - r.left)
    else if (r.right > innerWidth - pad) setShift(innerWidth - pad - r.right)
  }, [tip])

  if (!tip) return null
  return (
    <div ref={boxRef} className="tooltip" role="tooltip" style={{ left: tip.x + shift, top: tip.y, transform: `translate(-50%, ${tip.below ? '0' : '-100%'})` }}>
      <span>{tip.text}</span>
      {tip.kbd && <kbd>{tip.kbd}</kbd>}
    </div>
  )
}
