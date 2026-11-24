/**
 * 마크업 도구 모음. 오른쪽 위에 뜨고, 창이 좁으면 줄이 바뀌며 창 안에 머문다.
 * 윗줄은 도구(고르기, 펜, 도형, 글자, 지우개), 아랫줄은 스타일이다. 스타일 줄은 고른 항목을 따라간다:
 * 항목을 골랐으면 그 항목들을, 아니면 지금 도구로 새로 그릴 항목의 스타일을 바꾼다.
 */
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLineDown, ArrowLineUp, Broom, Check, CopySimple, Cursor, DotsSixVertical, Drop, Eraser, Highlighter, Magnet, PencilSimple, Trash } from '@phosphor-icons/react'
import { type MarkupItem, type MarkupKind, type WaveDoc, replaceMarkup, reorderMarkup, removeMarkup, addMarkup } from '../core/model'
import { MARKUP_COLORS, MARKUP_COLOR_NAMES, MARKUP_SIZES, MARKUP_WIDTHS, type MarkupStyle, duplicateMarkup } from '../core/markup'
import { screenRowColor } from '../core/laneColor'
import type { Layout } from '../core/geometry'
import { useT } from '../i18n/react'
import type { MessageKey } from '../i18n/ko'
import type { MarkupMode, MarkupTools } from './MarkupLayer'

const ico = (children: ReactNode) => (
  <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
)

const KIND_ICON: Partial<Record<MarkupMode, ReactNode>> = {
  select: <Cursor size={16} />,
  pen: <PencilSimple size={16} />,
  highlighter: <Highlighter size={16} />,
  eraser: <Eraser size={16} />,
  rect: ico(<rect x="2.5" y="4" width="11" height="8" />),
  round: ico(<rect x="2.5" y="4" width="11" height="8" rx="3" />),
  ellipse: ico(<ellipse cx="8" cy="8" rx="5.5" ry="4" />),
  line: ico(<path d="M3 12.5L13 3.5" />),
  arrow: ico(
    <>
      <path d="M3 12.5L12.5 4" />
      <path d="M7.5 3.8H12.7V9" />
    </>,
  ),
  text: ico(
    <>
      <rect x="2" y="3.5" width="12" height="9" rx="2" />
      <path d="M5.5 6.5H10.5M8 6.5V10.2" />
    </>,
  ),
  span: ico(
    <>
      <path d="M3 9H13M3 6V12M13 6V12" />
      <path d="M6 4H10" />
    </>,
  ),
}

const ROW1: MarkupMode[][] = [['select'], ['pen', 'highlighter', 'eraser'], ['rect', 'round', 'ellipse'], ['line', 'arrow'], ['text', 'span']]

/** 스타일 항목별로 어느 종류가 쓰는가 */
const CAN = {
  width: () => true,
  dash: (k: MarkupKind) => k !== 'text',
  fill: (k: MarkupKind) => k === 'rect' || k === 'round' || k === 'ellipse' || k === 'text',
  head: (k: MarkupKind) => k === 'line' || k === 'arrow' || k === 'text',
  size: (k: MarkupKind) => k === 'text' || k === 'span',
  opacity: (k: MarkupKind) => k !== 'highlighter',
}

const widthsFor = (kinds: readonly MarkupKind[]): readonly number[] => (kinds.every((k) => k === 'highlighter') ? [10, 16, 24] : MARKUP_WIDTHS)

/** 도구 모음을 끌어 옮긴 자리(스크롤 영역 안 px). 모드를 나갔다 들어와도 기억한다. */
let savedPos: { left: number; top: number } | null = null

interface Props {
  tools: MarkupTools
  doc: WaveDoc
  layout: Layout
  apply: (fn: (doc: WaveDoc) => WaveDoc) => void
  begin: () => void
  end: () => void
  onDone: () => void
}

export function MarkupPalette({ tools, doc, layout, apply, begin, end, onDone }: Props) {
  const tr = useT()
  const [confirm, setConfirm] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState(savedPos)
  /** 창 안에 머물도록 자리를 고친다(크기가 바뀌어도, 창이 줄어도) */
  const clamp = useCallback(() => {
    const el = root.current
    const host = el?.parentElement
    if (!el || !host || !savedPos) return
    const maxL = Math.max(4, host.clientWidth - el.offsetWidth - 4)
    const maxT = Math.max(4, (host.parentElement?.clientHeight ?? 400) - el.offsetHeight - 4)
    const next = { left: Math.min(maxL, Math.max(4, savedPos.left)), top: Math.min(maxT, Math.max(4, savedPos.top)) }
    if (next.left !== savedPos.left || next.top !== savedPos.top) {
      savedPos = next
      setPos(next)
    }
  }, [])
  useLayoutEffect(() => {
    clamp()
    const el = root.current
    if (!el) return
    const ro = new ResizeObserver(clamp)
    ro.observe(el)
    window.addEventListener('resize', clamp)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', clamp)
    }
  }, [clamp])
  const grip = useRef<{ x: number; y: number; left: number; top: number } | null>(null)
  const onGripDown = (e: React.PointerEvent<HTMLSpanElement>) => {
    const el = root.current
    if (!el) return
    const host = el.parentElement!.getBoundingClientRect()
    const box = el.getBoundingClientRect()
    grip.current = { x: e.clientX, y: e.clientY, left: box.left - host.left, top: box.top - host.top }
    e.currentTarget.setPointerCapture(e.pointerId)
    e.preventDefault()
  }
  const onGripMove = (e: React.PointerEvent<HTMLSpanElement>) => {
    const g = grip.current
    if (!g) return
    savedPos = { left: g.left + e.clientX - g.x, top: g.top + e.clientY - g.y }
    setPos(savedPos)
    clamp()
  }
  const onGripUp = (e: React.PointerEvent<HTMLSpanElement>) => {
    grip.current = null
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
  }
  const items = doc.markup ?? []
  useEffect(() => {
    if (!items.length) setConfirm(false)
  }, [items.length])

  const sel = items.filter((i) => tools.selected.includes(i.id))
  const drawKind: MarkupKind | null = tools.mode !== 'select' && tools.mode !== 'eraser' ? tools.mode : null
  const kinds: MarkupKind[] = sel.length ? [...new Set(sel.map((i) => i.kind))] : drawKind ? [drawKind] : []
  /** 값 표시: 모두 같으면 그 값, 다르면 null */
  const cur = <K extends keyof MarkupStyle>(key: K): MarkupStyle[K] | null => {
    const vals: MarkupStyle[K][] = sel.length ? sel.map((i) => i[key] as MarkupStyle[K]) : drawKind ? [tools.styles[drawKind][key]] : []
    return vals.length && vals.every((v) => v === vals[0]) ? vals[0]! : null
  }

  const change = (patch: Partial<MarkupStyle>) => {
    tools.patchStyles(kinds, patch)
    if (sel.length) {
      const ids = new Set(sel.map((i) => i.id))
      apply((d) => replaceMarkup(d, (d.markup ?? []).filter((m) => ids.has(m.id)).map((m) => ({ ...m, ...patch }))))
    }
  }

  const act = {
    duplicate: () => {
      const made = duplicateMarkup(layout, sel)
      apply((d) => addMarkup(d, ...made))
      tools.setSelected(made.map((i) => i.id))
    },
    front: () => apply((d) => reorderMarkup(d, sel.map((i) => i.id), 'front')),
    back: () => apply((d) => reorderMarkup(d, sel.map((i) => i.id), 'back')),
    remove: () => {
      const ids = sel.map((i) => i.id)
      apply((d) => removeMarkup(d, ids))
      tools.setSelected([])
    },
  }

  const some = (f: (k: MarkupKind) => boolean) => kinds.some(f)
  const color = cur('color')
  const rainbowRef = useRef<HTMLInputElement>(null)
  const customHex = color && /^#[0-9a-f]{6}$/i.test(color) && !MARKUP_COLORS.includes(color as (typeof MARKUP_COLORS)[number]) ? color : null
  const txn = useRef(false)
  const startTxn = () => {
    if (!txn.current && sel.length) {
      txn.current = true
      begin()
    }
  }
  const endTxn = () => {
    if (txn.current) {
      txn.current = false
      end()
    }
  }
  useEffect(() => () => endTxn(), []) // eslint-disable-line react-hooks/exhaustive-deps

  const toolBtn = (m: MarkupMode) => {
    const label = tr(`mk.${m}` as MessageKey)
    return (
      <button key={m} type="button" className={`mk-btn${tools.mode === m ? ' on' : ''}`} title={label} aria-label={label} aria-pressed={tools.mode === m} onClick={() => tools.setMode(m)}>
        {KIND_ICON[m]}
      </button>
    )
  }

  const seg = (label: string, children: ReactNode) => (
    <div className="mk-style-item" role="group" aria-label={label} title={label}>
      <div className="mk-seg">{children}</div>
    </div>
  )

  return (
    <div ref={root} className={`mk-palette${pos ? ' moved' : ''}`} style={pos ? { left: pos.left, top: pos.top } : undefined} role="toolbar" aria-label={tr('mk.palette')}>
      <div className="mk-row">
        <span className="mk-grip" title={tr('mk.move')} aria-label={tr('mk.move')} onPointerDown={onGripDown} onPointerMove={onGripMove} onPointerUp={onGripUp} onPointerCancel={onGripUp}>
          <DotsSixVertical size={16} weight="bold" />
        </span>
        {ROW1.map((g, i) => (
          <div key={i} className="mk-group">
            {g.map(toolBtn)}
          </div>
        ))}
        <div className="mk-group">
          <button type="button" className={`mk-btn${tools.snap ? ' on' : ''}`} title={tr('mk.snapTip')} aria-label={tr('mk.snap')} aria-pressed={tools.snap} onClick={() => tools.setSnap(!tools.snap)}>
            <Magnet size={16} />
          </button>
        </div>
        <div className="mk-group mk-end">
          {confirm ? (
            <>
              <span className="mk-confirm">{tr('mk.clearConfirm')}</span>
              <button
                type="button"
                className="mk-text-btn danger"
                onClick={() => {
                  setConfirm(false)
                  apply((d) => removeMarkup(d, d.markup?.map((m) => m.id) ?? []))
                  tools.setSelected([])
                }}
              >
                {tr('mk.clearYes')}
              </button>
              <button type="button" className="mk-text-btn" onClick={() => setConfirm(false)}>
                {tr('common.cancel')}
              </button>
            </>
          ) : (
            <button type="button" className="mk-btn" title={tr('mk.clearAll')} aria-label={tr('mk.clearAll')} disabled={items.length === 0} onClick={() => setConfirm(true)}>
              <Broom size={16} />
            </button>
          )}
          <button type="button" className="mk-text-btn primary" title={tr('mk.doneTip')} onClick={onDone}>
            <Check size={14} weight="bold" /> {tr('mk.done')}
          </button>
        </div>
      </div>
      {kinds.length > 0 && (
        <div className="mk-row mk-style" aria-label={tr('mk.styleRow')}>
          <div className="mk-group" role="group" aria-label={tr('mk.color')}>
            {MARKUP_COLORS.map((c, i) => {
              const name = tr(`mk.color.${MARKUP_COLOR_NAMES[i]}` as MessageKey)
              return (
                <button
                  key={c}
                  type="button"
                  className={`mk-swatch${color === c ? ' on' : ''}`}
                  title={name}
                  aria-label={name}
                  aria-pressed={color === c}
                  style={{ '--c': c === 'text' ? 'var(--text)' : screenRowColor(c) } as React.CSSProperties}
                  onClick={() => change({ color: c })}
                />
              )
            })}
            <button
              type="button"
              className={`mk-swatch mk-custom${customHex ? ' on' : ''}`}
              title={tr('mk.color.custom')}
              aria-label={tr('mk.color.custom')}
              style={customHex ? ({ '--c': customHex } as React.CSSProperties) : undefined}
              onClick={() => rainbowRef.current?.click()}
            />
            <input
              ref={rainbowRef}
              className="mk-color-input"
              type="color"
              tabIndex={-1}
              aria-hidden="true"
              value={customHex ?? '#cf4a3c'}
              onFocus={startTxn}
              onBlur={endTxn}
              onChange={(e) => change({ color: e.target.value })}
            />
          </div>
          {some(CAN.width) &&
            seg(
              tr('mk.width'),
              widthsFor(kinds).map((w) => (
                <button key={w} type="button" className={`mk-sb${cur('width') === w ? ' on' : ''}`} title={tr('mk.widthTip', { n: w })} aria-label={tr('mk.widthTip', { n: w })} aria-pressed={cur('width') === w} onClick={() => change({ width: w })}>
                  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                    <path d="M2 8H14" stroke="currentColor" strokeWidth={Math.min(6, Math.max(1, w / (w > 8 ? 4 : 1)))} strokeLinecap="round" />
                  </svg>
                </button>
              )),
            )}
          {some(CAN.dash) &&
            seg(
              tr('mk.dash'),
              (['solid', 'dashed', 'dotted'] as const).map((d) => (
                <button key={d} type="button" className={`mk-sb${cur('dash') === d ? ' on' : ''}`} title={tr(`mk.dash.${d}` as MessageKey)} aria-label={tr(`mk.dash.${d}` as MessageKey)} aria-pressed={cur('dash') === d} onClick={() => change({ dash: d })}>
                  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                    <path d="M1.5 8H14.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap={d === 'dotted' ? 'round' : 'butt'} strokeDasharray={d === 'dashed' ? '3.5 2.5' : d === 'dotted' ? '0.01 3' : undefined} />
                  </svg>
                </button>
              )),
            )}
          {some(CAN.fill) &&
            seg(
              tr('mk.fill'),
              (['none', 'tint', 'solid'] as const).map((f) => (
                <button key={f} type="button" className={`mk-sb${cur('fill') === f ? ' on' : ''}`} title={tr(`mk.fill.${f}` as MessageKey)} aria-label={tr(`mk.fill.${f}` as MessageKey)} aria-pressed={cur('fill') === f} onClick={() => change({ fill: f })}>
                  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
                    <rect x="3" y="3.5" width="10" height="9" rx="2" fill="currentColor" fillOpacity={f === 'none' ? 0 : f === 'tint' ? 0.28 : 1} stroke="currentColor" strokeWidth="1.3" />
                  </svg>
                </button>
              )),
            )}
          {some(CAN.head) &&
            seg(
              tr('mk.head'),
              (['none', 'end', 'both'] as const).map((h) => (
                <button key={h} type="button" className={`mk-sb${cur('head') === h ? ' on' : ''}`} title={tr(`mk.head.${h}` as MessageKey)} aria-label={tr(`mk.head.${h}` as MessageKey)} aria-pressed={cur('head') === h} onClick={() => change({ head: h })}>
                  <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M3 8H13" />
                    {h !== 'none' && <path d="M10 5L13 8L10 11" />}
                    {h === 'both' && <path d="M6 5L3 8L6 11" />}
                  </svg>
                </button>
              )),
            )}
          {some(CAN.size) &&
            seg(
              tr('mk.size'),
              MARKUP_SIZES.map((s) => (
                <button key={s} type="button" className={`mk-sb mk-num${cur('size') === s ? ' on' : ''}`} title={`${tr('mk.size')} ${s}`} aria-label={`${tr('mk.size')} ${s}`} aria-pressed={cur('size') === s} onClick={() => change({ size: s })}>
                  {s}
                </button>
              )),
            )}
          {some(CAN.opacity) && (
            <label className="mk-style-item mk-opacity" title={tr('mk.opacity')}>
              <Drop size={14} />
                            <input
                type="range"
                min={10}
                max={100}
                step={5}
                value={Math.round((cur('opacity') ?? 1) * 100)}
                aria-label={tr('mk.opacity')}
                aria-valuetext={tr('mk.opacityTip', { n: Math.round((cur('opacity') ?? 1) * 100) })}
                onPointerDown={startTxn}
                onPointerUp={endTxn}
                onBlur={endTxn}
                onChange={(e) => change({ opacity: Number(e.target.value) / 100 })}
              />
              <span className="mk-val">{Math.round((cur('opacity') ?? 1) * 100)}</span>
            </label>
          )}
          {sel.length > 0 && (
            <div className="mk-group mk-end">
              <button type="button" className="mk-btn" title={`${tr('mk.menu.duplicate')} (Ctrl+D)`} aria-label={tr('mk.menu.duplicate')} onClick={act.duplicate}>
                <CopySimple size={16} />
              </button>
              <button type="button" className="mk-btn" title={tr('mk.menu.front')} aria-label={tr('mk.menu.front')} onClick={act.front}>
                <ArrowLineUp size={16} />
              </button>
              <button type="button" className="mk-btn" title={tr('mk.menu.back')} aria-label={tr('mk.menu.back')} onClick={act.back}>
                <ArrowLineDown size={16} />
              </button>
              <button type="button" className="mk-btn danger" title={`${tr('mk.menu.delete')} (Del)`} aria-label={tr('mk.menu.delete')} onClick={act.remove}>
                <Trash size={16} />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export type { MarkupItem }
