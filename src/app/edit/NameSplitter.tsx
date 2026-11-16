import { useRef } from 'react'
import { NAME_WIDTH_DEFAULT, NAME_WIDTH_MAX, NAME_WIDTH_MIN, clampNameWidth } from '../../core/model'
import { useT } from '../../i18n/react'
import { t } from '../../i18n'

/** 글자 한 줄의 폭(px). 캔버스가 없으면 글자 수로 어림한다. */
function textWidth(text: string, font: string): number {
  try {
    const ctx = document.createElement('canvas').getContext('2d')
    if (ctx) {
      ctx.font = font
      return ctx.measureText(text).width
    }
  } catch {}
  return text.length * 7
}

/** 가장 긴 행 이름이 잘리지 않을 이름 열 너비. 행이 없으면 기본 너비. */
export function fitNameWidth(nameCol: HTMLElement | null, names: readonly string[]): number {
  const row = nameCol?.querySelector<HTMLElement>('.nm-row:not(.nm-clock):not(.nm-empty)')
  const name = row?.querySelector<HTMLElement>('.nm-name')
  if (!row || !name || names.length === 0) return NAME_WIDTH_DEFAULT
  const font = getComputedStyle(name).font
  let longest = 0
  for (const n of names) longest = Math.max(longest, textWidth(n || t('nameCol.fallback'), font))
  const fixed = row.clientWidth - name.clientWidth
  // 이름 칸의 좌우 안쪽 여백 8px 과 여유 6px
  return clampNameWidth(Math.ceil(fixed + longest + 14))
}

/**
 * 이름 열과 파형 사이의 손잡이. 끌면 너비가 바뀌고(한 번에 되돌리기 한 단계), 두 번 누르면 가장 긴 이름에 맞춘다.
 * width 는 지금 너비, onChange 는 새 너비를 받는다. begin/end 는 묶음 시작과 끝이다.
 */
export function NameSplitter({
  width,
  nameCol,
  names,
  begin,
  end,
  onChange,
}: {
  width: number
  nameCol: React.RefObject<HTMLDivElement | null>
  names: readonly string[]
  begin: () => void
  end: () => void
  onChange: (width: number) => void
}) {
  const t = useT()
  const start = useRef<{ x: number; w: number } | null>(null)
  return (
    <div
      className="name-split"
      role="separator"
      aria-orientation="vertical"
      aria-label={t('nameCol.label')}
      aria-valuemin={NAME_WIDTH_MIN}
      aria-valuemax={NAME_WIDTH_MAX}
      aria-valuenow={width}
      tabIndex={0}
      title={t('nameCol.tip')}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.preventDefault()
        e.stopPropagation()
        e.currentTarget.setPointerCapture(e.pointerId)
        start.current = { x: e.clientX, w: width }
        begin()
      }}
      onPointerMove={(e) => {
        const s = start.current
        if (s) onChange(s.w + e.clientX - s.x)
      }}
      onPointerUp={() => {
        if (!start.current) return
        start.current = null
        end()
      }}
      onPointerCancel={() => {
        if (!start.current) return
        start.current = null
        end()
      }}
      onDoubleClick={(e) => {
        e.stopPropagation()
        onChange(fitNameWidth(nameCol.current, names))
      }}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 40 : 8
        if (e.key === 'ArrowLeft') onChange(width - step)
        else if (e.key === 'ArrowRight') onChange(width + step)
        else return
        e.preventDefault()
        e.stopPropagation()
      }}
    />
  )
}
