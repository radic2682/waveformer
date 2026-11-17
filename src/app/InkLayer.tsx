/**
 * 피드백(잉크) 레이어. 파형 위에 같은 좌표(내용 좌표)로 얹힌다.
 * 잉크는 시간(ns)과 행에 묶여 저장되므로 확대·스크롤을 따라가고, 보이는 범위 근처의 것만 그린다.
 * 그리는 도구 상태는 useInkTools 가 들고, 팔레트(InkPalette)와 레이어(InkLayer)가 나눠 쓴다.
 */
import { type RefObject, useEffect, useMemo, useRef, useState } from 'react'
import { Check, Eraser, Highlighter, Note, PencilSimple, Trash } from '@phosphor-icons/react'
import { type InkItem, type WaveDoc, addInk, removeInk } from '../core/model'
import { screenRowColor } from '../core/laneColor'
import type { Layout } from '../core/geometry'
import {
  HIGHLIGHT_OPACITY,
  HIGHLIGHT_WIDTH,
  INK_COLORS,
  INK_COLOR_NAMES,
  INK_WIDTHS,
  NOTE_FONT,
  type InkPx,
  inkHits,
  inkToPx,
  makeNote,
  makeStroke,
  noteBox,
  pressureScale,
  smoothPath,
  thinPoints,
} from '../core/ink'
import { useT } from '../i18n/react'
import type { Pal } from './WaveLayers'

export type InkMode = 'pen' | 'highlighter' | 'eraser' | 'note'

export interface InkTools {
  mode: InkMode
  color: string
  width: number
  setMode: (m: InkMode) => void
  setColor: (c: string) => void
  setWidth: (w: number) => void
}

export function useInkTools(): InkTools {
  const [mode, setMode] = useState<InkMode>('pen')
  const [color, setColor] = useState<string>(INK_COLORS[0])
  const [width, setWidth] = useState<number>(INK_WIDTHS[0])
  return { mode, color, width, setMode, setColor, setWidth }
}

/** 스크롤 영역에서 보이는 가로 범위(내용 좌표)의 양옆을 넉넉히 잡은 창. 격자에 맞춰 바뀌어서 스크롤마다 다시 그리지 않는다. */
function useScrollWindow(ref: RefObject<HTMLElement | null>, nameW: number): { x0: number; x1: number } | null {
  const [win, setWin] = useState<{ x0: number; x1: number } | null>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let raf = 0
    const SNAP = 600
    const update = () => {
      raf = 0
      const left = el.scrollLeft - nameW
      const w = el.clientWidth
      const x0 = Math.floor((left - w * 0.6) / SNAP) * SNAP
      const x1 = Math.ceil((left + w * 1.6) / SNAP) * SNAP
      setWin((cur) => (cur && cur.x0 === x0 && cur.x1 === x1 ? cur : { x0, x1 }))
    }
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update)
    }
    update()
    el.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      el.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
      if (raf) cancelAnimationFrame(raf)
    }
  }, [ref, nameW])
  return win
}

interface Props {
  doc: WaveDoc
  layout: Layout
  pal: Pal
  /** true 면 그릴 수 있다. false 면 잉크를 보여 주기만 한다. */
  feedback: boolean
  tools: InkTools
  apply: (fn: (doc: WaveDoc) => WaveDoc) => void
  scrollRef: RefObject<HTMLElement | null>
  /** 이름 열 너비. 스크롤 위치를 내용 좌표로 바꿀 때 쓴다. */
  nameW: number
}

interface NoteDraft {
  x: number
  y: number
}

export function InkLayer({ doc, layout, pal, feedback, tools, apply, scrollRef, nameW }: Props) {
  const tr = useT()
  const ink = doc.ink ?? []
  const win = useScrollWindow(scrollRef, nameW)
  const [live, setLive] = useState<InkPx[] | null>(null)
  const [erasing, setErasing] = useState<Set<string>>(new Set())
  const [note, setNote] = useState<NoteDraft | null>(null)
  const drag = useRef<{ pts: InkPx[]; pressures: number[]; pointer: string } | null>(null)
  const erased = useRef<Set<string>>(new Set())

  // 보이는 범위 근처의 잉크만 점으로 바꿔 그린다
  const drawn = useMemo(() => {
    const out: { item: InkItem; pts: InkPx[]; d: string }[] = []
    for (const item of ink) {
      const pts = inkToPx(layout, item)
      if (win && item.tool !== 'note') {
        let lo = Infinity
        let hi = -Infinity
        for (const p of pts) {
          if (p.x < lo) lo = p.x
          if (p.x > hi) hi = p.x
        }
        if (hi + item.width < win.x0 || lo - item.width > win.x1) continue
      } else if (win && item.tool === 'note') {
        const b = noteBox(layout, item)
        if (b.x + b.w < win.x0 || b.x > win.x1) continue
      }
      out.push({ item, pts, d: item.tool === 'note' ? '' : smoothPath(thinPoints(pts)) })
    }
    return out
  }, [ink, layout, win])

  const local = (e: { clientX: number; clientY: number; currentTarget: Element }): InkPx => {
    const r = e.currentTarget.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  const color = (c: string) => screenRowColor(c) ?? c

  const onDown = (e: React.PointerEvent<SVGRectElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return
    e.stopPropagation()
    const p = local(e)
    if (tools.mode === 'note') {
      // 열려 있던 메모는 먼저 넣고 닫는다
      if (document.activeElement instanceof HTMLTextAreaElement) document.activeElement.blur()
      e.preventDefault()
      setNote({ x: p.x, y: p.y })
      return
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    if (tools.mode === 'eraser') {
      erased.current = new Set(inkHits(layout, ink, p.x, p.y))
      setErasing(new Set(erased.current))
      drag.current = { pts: [p], pressures: [], pointer: String(e.pointerId) }
      return
    }
    drag.current = { pts: [p], pressures: [e.pressure], pointer: String(e.pointerId) }
    setLive([p])
  }

  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const d = drag.current
    if (!d) return
    e.stopPropagation()
    const native = e.nativeEvent as PointerEvent
    const events = typeof native.getCoalescedEvents === 'function' && native.getCoalescedEvents().length ? native.getCoalescedEvents() : [native]
    if (tools.mode === 'eraser') {
      let grew = false
      for (const ev of events) {
        const p = local({ clientX: ev.clientX, clientY: ev.clientY, currentTarget: e.currentTarget })
        for (const id of inkHits(layout, ink, p.x, p.y)) {
          if (!erased.current.has(id)) {
            erased.current.add(id)
            grew = true
          }
        }
      }
      if (grew) setErasing(new Set(erased.current))
      return
    }
    for (const ev of events) {
      d.pts.push(local({ clientX: ev.clientX, clientY: ev.clientY, currentTarget: e.currentTarget }))
      d.pressures.push(ev.pressure)
    }
    setLive(d.pts.slice())
  }

  const onUp = (e: React.PointerEvent<SVGRectElement>) => {
    const d = drag.current
    if (!d) return
    e.stopPropagation()
    drag.current = null
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
    if (tools.mode === 'eraser') {
      const ids = [...erased.current]
      erased.current = new Set()
      setErasing(new Set())
      if (ids.length) apply((x) => removeInk(x, ids))
      return
    }
    setLive(null)
    const pen = tools.mode === 'highlighter' ? 'highlighter' : 'pen'
    const base = pen === 'highlighter' ? HIGHLIGHT_WIDTH : tools.width
    const meanP = d.pressures.length ? d.pressures.reduce((a, b) => a + b, 0) / d.pressures.length : 0.5
    const width = Math.round(base * pressureScale(meanP, e.pointerType) * 10) / 10
    const item = makeStroke(layout, pen, tools.color, width, d.pts)
    if (item) apply((x) => addInk(x, item))
  }

  const commitNote = (draft: NoteDraft, text: string) => {
    const item = makeNote(layout, tools.color, draft.x, draft.y, text)
    if (item) apply((x) => addInk(x, item))
  }

  const strokeAttrs = (item: InkItem) =>
    item.tool === 'highlighter'
      ? { strokeOpacity: HIGHLIGHT_OPACITY, strokeLinecap: 'round' as const }
      : { strokeLinecap: 'round' as const }

  return (
    <g className="ink-layer">
      <g pointerEvents="none">
        {drawn.map(({ item, pts, d }) => {
          const dim = erasing.has(item.id) ? 0.25 : 1
          if (item.tool === 'note') {
            const b = noteBox(layout, item)
            const lines = (item.text ?? '').split('\n')
            return (
              <g key={item.id} opacity={dim}>
                <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={5} fill={pal.labelBg} fillOpacity={0.92} stroke={color(item.color)} strokeWidth={1.2} />
                {lines.map((l, i) => (
                  <text key={i} x={b.x + 6} y={b.y + 4 + (i + 1) * (NOTE_FONT + 4) - 4} fontSize={NOTE_FONT} fill={pal.text}>
                    {l}
                  </text>
                ))}
              </g>
            )
          }
          return (
            <path
              key={item.id}
              d={d}
              fill="none"
              stroke={color(item.color)}
              strokeWidth={item.width}
              strokeLinejoin="round"
              opacity={dim}
              {...strokeAttrs(item)}
              data-points={pts.length}
            />
          )
        })}
        {live && (
          <path
            d={smoothPath(thinPoints(live))}
            fill="none"
            stroke={color(tools.color)}
            strokeWidth={tools.mode === 'highlighter' ? HIGHLIGHT_WIDTH : tools.width}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeOpacity={tools.mode === 'highlighter' ? HIGHLIGHT_OPACITY : 1}
          />
        )}
      </g>
      {feedback && (
        <rect
          className={`ink-capture m-${tools.mode}`}
          x={0}
          y={0}
          width={layout.width}
          height={layout.height}
          fill="transparent"
          onPointerDown={onDown}
          onMouseDown={(e) => tools.mode === 'note' && e.preventDefault()}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          onContextMenu={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
        />
      )}
      {feedback && note && (
        <foreignObject key={`${note.x}:${note.y}`} x={note.x} y={note.y} width={220} height={96}>
          <NoteInput
            color={color(tools.color)}
            placeholder={tr('ink.notePlaceholder')}
            onDone={(text) => {
              const mine = note
              if (text !== null) commitNote(mine, text)
              setNote((cur) => (cur === mine ? null : cur))
            }}
          />
        </foreignObject>
      )}
    </g>
  )
}

/** 메모 입력칸. Enter 로 넣고(Shift+Enter 는 줄바꿈), Esc 로 취소하고, 칸을 벗어나면 넣는다. 한 번만 끝난다. */
function NoteInput({ color, placeholder, onDone }: { color: string; placeholder: string; onDone: (text: string | null) => void }) {
  const done = useRef(false)
  const finish = (text: string | null) => {
    if (done.current) return
    done.current = true
    onDone(text)
  }
  return (
    <textarea
      className="ink-note-input"
      autoFocus
      rows={2}
      placeholder={placeholder}
      style={{ borderColor: color }}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Escape') finish(null)
        else if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault()
          finish(e.currentTarget.value)
        }
      }}
      onBlur={(e) => finish(e.currentTarget.value)}
    />
  )
}

/** 오른쪽 위에 뜨는 도구 모음. 창이 좁으면 줄이 바뀌고 창 안에 머문다. */
export function InkPalette({ tools, hasInk, onClear, onDone }: { tools: InkTools; hasInk: boolean; onClear: () => void; onDone: () => void }) {
  const tr = useT()
  const [confirm, setConfirm] = useState(false)
  useEffect(() => {
    if (!hasInk) setConfirm(false)
  }, [hasInk])
  const colorName = (i: number) => tr(`ink.color.${INK_COLOR_NAMES[i]}` as 'ink.color.red')
  return (
    <div className="ink-palette" role="toolbar" aria-label={tr('ink.palette')}>
      <div className="ink-group">
        {INK_COLORS.map((c, i) => (
          <button
            key={c}
            type="button"
            className={`ink-swatch${tools.color === c ? ' on' : ''}`}
            title={colorName(i)}
            aria-label={colorName(i)}
            aria-pressed={tools.color === c}
            style={{ '--ink': screenRowColor(c) } as React.CSSProperties}
            onClick={() => {
              tools.setColor(c)
              if (tools.mode === 'eraser') tools.setMode('pen')
            }}
          />
        ))}
      </div>
      <div className="ink-group">
        {INK_WIDTHS.map((w, i) => (
          <button
            key={w}
            type="button"
            className={`ink-btn ink-width${tools.mode === 'pen' && tools.width === w ? ' on' : ''}`}
            title={i === 0 ? tr('ink.thin') : tr('ink.thick')}
            aria-label={i === 0 ? tr('ink.thin') : tr('ink.thick')}
            aria-pressed={tools.width === w}
            onClick={() => {
              tools.setWidth(w)
              tools.setMode('pen')
            }}
          >
            <svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true">
              <path d="M3 13Q9 3 15 5" fill="none" stroke="currentColor" strokeWidth={w * 0.75} strokeLinecap="round" />
            </svg>
          </button>
        ))}
      </div>
      <div className="ink-group">
        <button type="button" className={`ink-btn${tools.mode === 'pen' ? ' on' : ''}`} title={tr('ink.pen')} aria-label={tr('ink.pen')} aria-pressed={tools.mode === 'pen'} onClick={() => tools.setMode('pen')}>
          <PencilSimple size={16} />
        </button>
        <button type="button" className={`ink-btn${tools.mode === 'highlighter' ? ' on' : ''}`} title={tr('ink.highlighter')} aria-label={tr('ink.highlighter')} aria-pressed={tools.mode === 'highlighter'} onClick={() => tools.setMode('highlighter')}>
          <Highlighter size={16} />
        </button>
        <button type="button" className={`ink-btn${tools.mode === 'eraser' ? ' on' : ''}`} title={tr('ink.eraser')} aria-label={tr('ink.eraser')} aria-pressed={tools.mode === 'eraser'} onClick={() => tools.setMode('eraser')}>
          <Eraser size={16} />
        </button>
        <button type="button" className={`ink-btn${tools.mode === 'note' ? ' on' : ''}`} title={tr('ink.note')} aria-label={tr('ink.note')} aria-pressed={tools.mode === 'note'} onClick={() => tools.setMode('note')}>
          <Note size={16} />
        </button>
      </div>
      <div className="ink-group">
        {confirm ? (
          <>
            <span className="ink-confirm">{tr('ink.clearConfirm')}</span>
            <button
              type="button"
              className="ink-text-btn danger"
              onClick={() => {
                setConfirm(false)
                onClear()
              }}
            >
              {tr('ink.clearYes')}
            </button>
            <button type="button" className="ink-text-btn" onClick={() => setConfirm(false)}>
              {tr('common.cancel')}
            </button>
          </>
        ) : (
          <button type="button" className="ink-btn" title={tr('ink.clearAll')} aria-label={tr('ink.clearAll')} disabled={!hasInk} onClick={() => setConfirm(true)}>
            <Trash size={16} />
          </button>
        )}
        <button type="button" className="ink-text-btn primary" title={tr('ink.doneTip')} onClick={onDone}>
          <Check size={14} weight="bold" /> {tr('ink.done')}
        </button>
      </div>
    </div>
  )
}
