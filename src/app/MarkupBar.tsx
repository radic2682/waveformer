/**
 * 마크업 도구 줄. 마크업 모드에서 서식 줄(FormatBar 자리)에 들어가 같은 높이와 같은 접기 규칙을 쓴다.
 * 왼쪽부터 도구, 자석, 모두 지우기, 그 뒤에 스타일이 오고 완료는 오른쪽 끝에 붙는다. 스타일은 고른 항목을 따라간다:
 * 항목을 골랐으면 그 항목들을, 아니면 지금 도구로 새로 그릴 항목의 스타일을 바꾼다.
 * 상태는 WaveEditor 가 들고 있어서, 서식 줄 자리(host)로 포털을 열어 그린다.
 */
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLineDown, ArrowLineUp, Broom, Check, CopySimple, Cursor, Drop, Eraser, Highlighter, Magnet, PencilSimple, Trash } from '@phosphor-icons/react'
import { type MarkupItem, type MarkupKind, type WaveDoc, replaceMarkup, reorderMarkup, removeMarkup, addMarkup } from '../core/model'
import { MARKUP_COLORS, MARKUP_COLOR_NAMES, MARKUP_SIZES, MARKUP_WIDTHS, type MarkupStyle, duplicateMarkup } from '../core/markup'
import { screenRowColor } from '../core/laneColor'
import type { Layout } from '../core/geometry'
import { useT } from '../i18n/react'
import type { MessageKey } from '../i18n/ko'
import type { MarkupMode, MarkupTools } from './MarkupLayer'
import { type Item, Bar } from './edit/FormatBar'
import { getBinding as keysOf } from './shortcuts'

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

interface Props {
  /** 서식 줄 자리. 없으면 아직 그릴 곳이 없다. */
  host: HTMLElement | null
  tools: MarkupTools
  doc: WaveDoc
  layout: Layout
  apply: (fn: (doc: WaveDoc) => WaveDoc) => void
  begin: () => void
  end: () => void
  onDone: () => void
}

/** 묶음 단추: FormatBar 의 Seg 와 같은 모양. 아이콘만 있으면 icons 로 좁힌다. */
function Group({ label, icons, children }: { label: string; icons?: boolean; children: ReactNode }) {
  return (
    <div className={`seg fb-seg${icons ? ' ic' : ''}`} role="group" aria-label={label} title={label}>
      {children}
    </div>
  )
}

export function MarkupBar({ host, tools, doc, layout, apply, begin, end, onDone }: Props) {
  const tr = useT()
  const [confirm, setConfirm] = useState(false)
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
      <button key={m} type="button" className={tools.mode === m ? 'on' : ''} title={label} aria-label={label} aria-pressed={tools.mode === m} onClick={() => tools.setMode(m)}>
        {KIND_ICON[m]}
      </button>
    )
  }
  /** 한 값을 고르는 묶음의 단추 */
  const pick = (on: boolean, label: string, onClick: () => void, children: ReactNode, cls = '') => (
    <button key={label} type="button" className={`${on ? 'on' : ''} ${cls}`.trim()} title={label} aria-label={label} aria-pressed={on} onClick={onClick}>
      {children}
    </button>
  )
  const svg16 = (children: ReactNode, extra?: React.SVGProps<SVGSVGElement>) => (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" {...extra}>
      {children}
    </svg>
  )

  const list: Item[] = [
    {
      key: 'tools',
      node: (
        <>
          {ROW1.map((g, i) => (
            <Group key={i} label={tr('mk.palette')} icons>
              {g.map(toolBtn)}
            </Group>
          ))}
        </>
      ),
    },
    {
      key: 'snap',
      sep: true,
      node: (
        <Group label={tr('mk.snap')} icons>
          <button type="button" className={tools.snap ? 'on' : ''} title={tr('mk.snapTip')} aria-label={tr('mk.snap')} aria-pressed={tools.snap} onClick={() => tools.setSnap(!tools.snap)}>
            <Magnet size={16} />
          </button>
        </Group>
      ),
    },
    {
      key: 'clear',
      node: confirm ? (
        <>
          <span className="fb-label">{tr('mk.clearConfirm')}</span>
          <button
            type="button"
            className="fb-btn danger"
            onClick={() => {
              setConfirm(false)
              apply((d) => removeMarkup(d, d.markup?.map((m) => m.id) ?? []))
              tools.setSelected([])
            }}
          >
            {tr('mk.clearYes')}
          </button>
          <button type="button" className="fb-btn" onClick={() => setConfirm(false)}>
            {tr('common.cancel')}
          </button>
        </>
      ) : (
        <Group label={tr('mk.clearAll')} icons>
          <button type="button" title={tr('mk.clearAll')} aria-label={tr('mk.clearAll')} disabled={items.length === 0} onClick={() => setConfirm(true)}>
            <Broom size={16} />
          </button>
        </Group>
      ),
    },
  ]

  if (kinds.length > 0) {
    list.push({
      key: 'color',
      sep: true,
      node: (
          <div className="mk-colors" role="group" aria-label={tr('mk.color')}>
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
      ),
    })
    if (some(CAN.width))
      list.push({
        key: 'width',
        sep: true,
        node: (
          <Group label={tr('mk.width')} icons>
            {widthsFor(kinds).map((w) =>
              pick(cur('width') === w, tr('mk.widthTip', { n: w }), () => change({ width: w }), svg16(<path d="M2 8H14" stroke="currentColor" strokeWidth={Math.min(6, Math.max(1, w / (w > 8 ? 4 : 1)))} strokeLinecap="round" />)),
            )}
          </Group>
        ),
      })
    if (some(CAN.dash))
      list.push({
        key: 'dash',
        node: (
          <Group label={tr('mk.dash')} icons>
            {(['solid', 'dashed', 'dotted'] as const).map((d) =>
              pick(cur('dash') === d, tr(`mk.dash.${d}` as MessageKey), () => change({ dash: d }), svg16(<path d="M1.5 8H14.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap={d === 'dotted' ? 'round' : 'butt'} strokeDasharray={d === 'dashed' ? '3.5 2.5' : d === 'dotted' ? '0.01 3' : undefined} />)),
            )}
          </Group>
        ),
      })
    if (some(CAN.head))
      list.push({
        key: 'head',
        node: (
          <Group label={tr('mk.head')} icons>
            {(['none', 'end', 'both'] as const).map((h) =>
              pick(
                cur('head') === h,
                tr(`mk.head.${h}` as MessageKey),
                () => change({ head: h }),
                svg16(
                  <>
                    <path d="M3 8H13" />
                    {h !== 'none' && <path d="M10 5L13 8L10 11" />}
                    {h === 'both' && <path d="M6 5L3 8L6 11" />}
                  </>,
                  { fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round' },
                ),
              ),
            )}
          </Group>
        ),
      })
    if (some(CAN.fill))
      list.push({
        key: 'fill',
        sep: true,
        node: (
          <Group label={tr('mk.fill')} icons>
            {(['none', 'tint', 'solid'] as const).map((f) =>
              pick(cur('fill') === f, tr(`mk.fill.${f}` as MessageKey), () => change({ fill: f }), svg16(<rect x="3" y="3.5" width="10" height="9" rx="2" fill="currentColor" fillOpacity={f === 'none' ? 0 : f === 'tint' ? 0.28 : 1} stroke="currentColor" strokeWidth="1.3" />)),
            )}
          </Group>
        ),
      })
    if (some(CAN.size))
      list.push({
        key: 'size',
        sep: true,
        node: <Group label={tr('mk.size')}>{MARKUP_SIZES.map((s) => pick(cur('size') === s, `${tr('mk.size')} ${s}`, () => change({ size: s }), s, 'mono'))}</Group>,
      })
    if (some(CAN.opacity)) {
      const pct = Math.round((cur('opacity') ?? 1) * 100)
      list.push({
        key: 'opacity',
        sep: true,
        node: (
          <label className="mk-opacity" title={tr('mk.opacity')}>
            <Drop size={14} />
            <input
              type="range"
              min={10}
              max={100}
              step={5}
              value={pct}
              aria-label={tr('mk.opacity')}
              aria-valuetext={tr('mk.opacityTip', { n: pct })}
              onPointerDown={startTxn}
              onPointerUp={endTxn}
              onBlur={endTxn}
              onChange={(e) => change({ opacity: Number(e.target.value) / 100 })}
            />
            <span className="mk-val">{pct}%</span>
          </label>
        ),
      })
    }
    if (sel.length > 0)
      list.push({
        key: 'actions',
        sep: true,
        node: (
          <>
            <Group label={tr('mk.menu.duplicate')} icons>
              <button type="button" title={`${tr('mk.menu.duplicate')} (${keysOf('edit.duplicate')})`} aria-label={tr('mk.menu.duplicate')} onClick={act.duplicate}>
                <CopySimple size={16} />
              </button>
            </Group>
            <Group label={tr('mk.menu.front')} icons>
              <button type="button" title={tr('mk.menu.front')} aria-label={tr('mk.menu.front')} onClick={act.front}>
                <ArrowLineUp size={16} />
              </button>
              <button type="button" title={tr('mk.menu.back')} aria-label={tr('mk.menu.back')} onClick={act.back}>
                <ArrowLineDown size={16} />
              </button>
            </Group>
            <Group label={tr('mk.menu.delete')} icons>
              <button type="button" className="danger" title={`${tr('mk.menu.delete')} (Del)`} aria-label={tr('mk.menu.delete')} onClick={act.remove}>
                <Trash size={16} />
              </button>
            </Group>
          </>
        ),
      })
  }

  if (!host) return null
  // 항목이 바뀌면 접기를 처음부터 다시 잰다
  const resetKey = `${confirm}|${kinds.join(',')}|${sel.length > 0}`
  const done = (
    <button type="button" className="fb-btn fb-primary" title={tr('mk.doneTip')} onClick={onDone}>
      <Check size={14} weight="bold" /> {tr('mk.done')}
    </button>
  )
  return createPortal(<Bar items={list} resetKey={resetKey} label={tr('mk.palette')} className="fmtbar-markup" tail={done} />, host)
}

export type { MarkupItem }
