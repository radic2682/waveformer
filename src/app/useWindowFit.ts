import { useEffect, useRef } from 'react'
import { setWindowInnerHeight, watchResized } from '../bridge/window'

const MIN_HEIGHT = 240
/** 우리가 바꾼 크기 때문에 생긴 resize 이벤트를 무시하는 시간 */
const SETTLE_MS = 700

/**
 * 창 높이를 내용물(행 수)에 맞춘다. 기본은 꼭 맞는 작은 창이다.
 *
 * 사용자가 창을 직접 끌어 크기를 바꾸면 그 높이를 기억하고, 그보다 작게는 줄이지 않는다
 * (행이 늘어 내용이 더 커지면 그만큼은 늘린다). 화면보다 커지지는 않는다.
 */
export function useWindowFit(contentHeight: number) {
  const userHeight = useRef<number | null>(null)
  const quietUntil = useRef(Date.now() + 1500) // 창이 처음 뜰 때의 resize 는 사용자 조작이 아니다

  useEffect(() => {
    let stop: (() => void) | undefined
    let alive = true
    void watchResized(() => {
      if (Date.now() < quietUntil.current) return
      userHeight.current = window.innerHeight
    }).then((s) => {
      if (alive) stop = s
      else s()
    })
    return () => {
      alive = false
      stop?.()
    }
  }, [])

  useEffect(() => {
    // 화면에 그려진 뒤에 잰다
    const raf = requestAnimationFrame(() => {
      const scroller = document.querySelector<HTMLElement>('.wave-scroll')
      const inner = document.querySelector<HTMLElement>('.wave-inner')
      if (!scroller || !inner) return
      const content = parseFloat(inner.style.height) || inner.offsetHeight
      const hbar = scroller.offsetHeight - scroller.clientHeight // 가로 스크롤 막대
      const chrome = window.innerHeight - scroller.offsetHeight // 상단바·도구 막대·상태 표시줄
      let target = Math.ceil(chrome + content + hbar)
      if (userHeight.current !== null) target = Math.max(target, userHeight.current)
      target = Math.max(MIN_HEIGHT, Math.min(target, window.screen.availHeight - 24))
      if (Math.abs(target - window.innerHeight) <= 1) return
      quietUntil.current = Date.now() + SETTLE_MS
      void setWindowInnerHeight(target)
    })
    return () => cancelAnimationFrame(raf)
  }, [contentHeight])
}
