import { ArrowsInLineHorizontal, CaretLeft, CaretRight, DotsThree, Eye, Minus, Plus, SplitHorizontal } from '@phosphor-icons/react'
import { Fragment, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { autoIncrement, fillSelection, invertSelection } from '../../core/selection'
import { setBusRadix, normalizeForRow } from '../../core/busvalue'
import { canMergeSegments, mergeSegments, setSegmentValue } from '../../core/segments'
import { CLOCK_DIVS, type ClockSpec, type Grain, type Radix, type RowKind, type RowStyle, type SegAlign, type SegFill, type SegShape, type SignalRow, type WaveDoc, MAX_CYCLES, MIN_CYCLES, DIVIDER_HEIGHTS, DIVIDER_STYLES, type DividerHeight, type DividerStyle, setDivider, deleteArrow, rowShift, setRowShift, shiftRowsBy, setClockRow, setCycles, setRange, updateArrow, updateDomain, updateRow, valueAt } from '../../core/model'
import { deleteDim, updateDim } from '../../core/annotations'
import { groupRows, ungroup } from '../../core/groups'
import { RADIUS_MAX, rowStyleOf, setRowStyle } from '../../core/rowstyle'
import { setRowsColor, setRowsKind } from '../../core/rowops'
import { setRowAnalog, setRowColorByValue } from '../../core/analog'
import type { AnalogMode, AnalogScale } from '../../core/model'
import type { RowDensity } from '../../core/geometry'
import { saveRowDensity, useRowDensity } from '../shell/settings'
import { useT } from '../../i18n/react'
import type { MessageKey } from '../../i18n'
import { ColorPop } from './RowTools'
import { EditStrip, type EditMode } from './EditStrip'
import { Floating } from '../Floating'
import { ROW_COLORS } from '../WaveEditor'
import type { EditorCommands } from './editorCommands'
import { type FormatTarget, clockOf, formatGates, parseGates, resolveFormat } from './formatMode'
import type { SelectionInfo } from './selectionInfo'

type Apply = (fn: (doc: WaveDoc) => WaveDoc) => void

export interface FormatBarProps {
  doc: WaveDoc
  info: SelectionInfo
  grain: Grain
  apply: Apply
  commands: EditorCommands | null
  /** View mode: only the controls that do not change the document stay (the row height). */
  viewMode?: boolean
  /** Edit tool: the sub-mode strip that starts the row. */
  editStrip?: { mode: EditMode; onPick: (m: EditMode, sticky?: boolean) => void }
  /** A dump tab: add a region, show or hide the list of regions and markers. */
  dump?: { onAddRegion: () => void; onTogglePane: () => void; paneOpen: boolean }
}

export interface Item {
  key: string
  className?: string
  /** starts a new group: a thin separator goes before it */
  sep?: boolean
  node: ReactNode
}

/** Common value of a property over several rows: the value, or undefined when they differ. */
function common<T, K>(list: readonly T[], pick: (x: T) => K): K | undefined {
  if (!list.length) return undefined
  const first = pick(list[0]!)
  return list.every((x) => pick(x) === first) ? first : undefined
}

/** Region buttons of a dump tab. */
function dumpItems(p: FormatBarProps, t: Tr): Item[] {
  if (!p.dump) return []
  const { doc, dump } = p
  return [
    {
      key: 'regions',
      sep: true,
      node: (
        <>
          <Btn title={t('vcd.fmt.addRegionTip')} onClick={dump.onAddRegion}>
            <Plus size={14} weight="bold" /> {t('vcd.fmt.addRegion')}
          </Btn>
          <Btn on={dump.paneOpen} title={t('vcd.regionListTip')} onClick={dump.onTogglePane}>
            {t('vcd.fmt.counts', { r: doc.regions?.length ?? 0, m: doc.markers.length })}
          </Btn>
        </>
      ),
    },
  ]
}

export function FormatBar(props: FormatBarProps) {
  const t = useT()
  if (props.viewMode) {
    const target = resolveFormat(props.doc, props.info)
    // view actions on the chosen rows stay: colour, radix, chart view, value names
    if (target.mode === 'rows') {
      const rows = rowItems(target, props, t).filter((it) => !['name', 'kind', 'group'].includes(it.key))
      return <Bar items={[...rows, ...dumpItems(props, t)]} resetKey="view-rows" label={t('fb.bar')} />
    }
    const items: Item[] = [
      {
        key: 'view',
        node: (
          <span className="fb-viewnote">
            <Eye size={14} />
            {t('fb.viewModeNote')}
          </span>
        ),
      },
      ...dumpItems(props, t),
    ]
    return <Bar items={items} resetKey="view" label={t('fb.bar')} />
  }
  const target = resolveFormat(props.doc, props.info)
  let items = itemsFor(target, props, t)
  const strip = props.editStrip
  if (strip) {
    const lead = <EditStrip mode={strip.mode} onPick={strip.onPick} />
    // the strip is always there; after it comes a separator and the selection's controls, or the muted hint
    items = target.mode === 'none' ? [{ key: 'strip', node: lead }, ...items] : [{ key: 'strip', className: 'fb-lead', node: <>{lead}<Sep /></> }, ...items]
  }
  return <Bar items={items} resetKey={`${target.mode}|${strip?.mode ?? ''}`} label={t('fb.bar')} />
}

/* ── 막대: 넘치는 항목은 "…" 로 접는다 ─────────────────────────────── */

export function Bar({ items, resetKey, label, className = '', tail }: { items: Item[]; resetKey: string; label: string; className?: string; /** pinned to the right end, never folded */ tail?: ReactNode }) {
  const t = useT()
  const ref = useRef<HTMLDivElement>(null)
  const [cut, setCut] = useState(0)
  const [width, setWidth] = useState(0)
  const [more, setMore] = useState<{ x: number; y: number } | null>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(() => setWidth(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  useLayoutEffect(() => setCut(0), [resetKey, width, items.length])
  useLayoutEffect(() => {
    const el = ref.current
    if (el && cut < items.length && el.scrollWidth > el.clientWidth + 1) setCut(cut + 1)
  })

  const shown = items.slice(0, items.length - cut)
  const hidden = items.slice(items.length - cut)
  return (
    <div className={`fmtbar ${className}`.trim()} ref={ref} role="toolbar" aria-label={label}>
      {shown.map((it, i) => (
        <Fragment key={it.key}>
          {it.sep && i > 0 && <Sep />}
          <div className={`fb-item${it.className ? ` ${it.className}` : ''}`}>{it.node}</div>
        </Fragment>
      ))}
      <div className="fb-fill" />
      {hidden.length > 0 && (
        <button
          type="button"
          className="tb-btn sm fb-more-btn"
          title={t('tb.more')}
          aria-label={t('tb.more')}
          aria-haspopup="menu"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            setMore({ x: r.right - 260, y: r.bottom + 4 })
          }}
        >
          <DotsThree size={16} weight="bold" />
        </button>
      )}
      {tail}
      {more && hidden.length > 0 && (
        <Floating x={more.x} y={more.y} onClose={() => setMore(null)} className="fb-more">
          {hidden.map((it) => (
            <div className="fb-item" key={it.key}>
              {it.node}
            </div>
          ))}
        </Floating>
      )}
    </div>
  )
}

/* ── 작은 부품 ─────────────────────────────────────────────────────── */

function Label({ children }: { children: ReactNode }) {
  return <span className="fb-label">{children}</span>
}

function Btn({ children, on, disabled, title, danger, onClick }: { children: ReactNode; on?: boolean; disabled?: boolean; title?: string; danger?: boolean; onClick: (e: React.MouseEvent<HTMLButtonElement>) => void }) {
  return (
    <button type="button" className={`fb-btn${on ? ' on' : ''}${danger ? ' danger' : ''}`} aria-pressed={on} disabled={disabled} title={title} onClick={onClick}>
      {children}
    </button>
  )
}

function Seg<V extends string | number>({ value, options, onPick, label, title }: { value: V | undefined; options: { value: V; label: ReactNode; title?: string; disabled?: boolean }[]; onPick: (v: V) => void; label: string; title?: string }) {
  return (
    <div className="seg fb-seg" role="group" aria-label={label} title={title}>
      {options.map((o) => (
        <button key={String(o.value)} type="button" className={value === o.value ? 'on' : ''} aria-pressed={value === o.value} title={o.title} disabled={o.disabled} onClick={() => onPick(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** A text box that commits on Enter or blur and reverts on Escape. */
function Field({ value, onCommit, width = 72, placeholder, title, label, mono, align, suffix, className = '', inputMode }: { value: string; onCommit: (v: string) => void; width?: number; placeholder?: string; title?: string; label: string; mono?: boolean; align?: 'center'; suffix?: string; className?: string; inputMode?: 'numeric' | 'decimal' }) {
  const [draft, setDraft] = useState(value)
  useEffect(() => setDraft(value), [value])
  const commit = () => {
    if (draft !== value) onCommit(draft)
  }
  const input = (
    <input
      className={`fb-input${mono ? ' mono' : ''}${align === 'center' ? ' center' : ''} ${className}`}
      style={{ width }}
      value={draft}
      placeholder={placeholder}
      title={title}
      aria-label={label}
      inputMode={inputMode}
      spellCheck={false}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
        if (e.key === 'Escape') {
          setDraft(value)
          ;(e.target as HTMLInputElement).blur()
        }
      }}
    />
  )
  return suffix ? (
    <span className="fb-suffixed">
      {input}
      <span className="fb-suffix">{suffix}</span>
    </span>
  ) : (
    input
  )
}

/** A number box with a minus and a plus, in one 32 px frame. */
function Stepper({ value, onCommit, onStep, label, title, decTitle, incTitle, decIcon, incIcon, width = 36, inputMode = 'numeric', decDisabled, incDisabled }: { value: string; onCommit: (v: string) => void; onStep: (dir: -1 | 1) => void; label: string; title?: string; decTitle: string; incTitle: string; decIcon?: ReactNode; incIcon?: ReactNode; width?: number; inputMode?: 'numeric' | 'decimal'; decDisabled?: boolean; incDisabled?: boolean }) {
  return (
    <div className="seg fb-seg fb-step" role="group" aria-label={label}>
      <button type="button" className="ic" title={decTitle} aria-label={decTitle} disabled={decDisabled} onClick={() => onStep(-1)}>
        {decIcon ?? <Minus size={13} weight="bold" />}
      </button>
      <Field label={label} title={title} value={value} width={width} align="center" inputMode={inputMode} onCommit={onCommit} />
      <button type="button" className="ic" title={incTitle} aria-label={incTitle} disabled={incDisabled} onClick={() => onStep(1)}>
        {incIcon ?? <Plus size={13} weight="bold" />}
      </button>
    </div>
  )
}

function Sep() {
  return <span className="fb-sep" aria-hidden="true" />
}

/* ── 모드별 항목 ───────────────────────────────────────────────────── */

export type Tr = ReturnType<typeof useT>

function itemsFor(target: FormatTarget, p: FormatBarProps, t: Tr): Item[] {
  switch (target.mode) {
    case 'none':
      return noneItems(target, p, t)
    case 'cells':
      return cellItems(target, p, t)
    case 'bus':
    case 'text':
      return segmentItems(target, p, t)
    case 'rows':
      return rowItems(target, p, t)
    case 'arrow':
      return arrowItems(target, p, t)
    case 'dimension':
      return dimItems(target, p, t)
    case 'clock':
      return clockItems(target, p, t)
  }
}

/** 아무것도 고르지 않았을 때: 막대 높이를 그대로 두려고 안내 한 줄만 둔다(고를 때마다 화면이 아래로 밀리지 않게). 주기는 도메인 머리줄에서, 사이클 수와 행 높이는 상태 표시줄에서 바꾼다. */
function noneItems(_target: Extract<FormatTarget, { mode: 'none' }>, _p: FormatBarProps, t: Tr): Item[] {
  return [{ key: 'hint', node: <span className="fb-label fb-note">{t('fb.noneHint')}</span> }]
}

function selectionOf(domain: { id: string; rows: SignalRow[] }, rows: SignalRow[], s0: number, s1: number) {
  const idx = rows.map((r) => domain.rows.findIndex((x) => x.id === r.id)).filter((i) => i >= 0)
  return { domainId: domain.id, r0: Math.min(...idx), r1: Math.max(...idx), s0, s1 }
}

function cellItems(target: Extract<FormatTarget, { mode: 'cells' }>, { apply, commands }: FormatBarProps, t: Tr): Item[] {
  const { domain, rows, s0, s1 } = target
  const sel = selectionOf(domain, rows, s0, s1)
  const hasBit = rows.some((r) => r.kind === 'bit')
  const fill = (v: '0' | '1' | 'x' | 'z') => () => (commands?.setValueOnSelection ? commands.setValueOnSelection(v) : apply((d) => fillSelection(d, sel, v)))
  return [
    {
      key: 'fill',
      node: (
        <>
          <Label>{t('fb.value')}</Label>
          <div className="seg fb-seg" role="group" aria-label={t('fb.value')}>
          <button type="button" className="mono" disabled={!hasBit} title={t('fb.lowTip')} onClick={fill('0')}>0</button>
          <button type="button" className="mono" disabled={!hasBit} title={t('fb.highTip')} onClick={fill('1')}>1</button>
          <button type="button" className="mono" title={t('fb.xTip')} onClick={fill('x')}>X</button>
          <button type="button" className="mono" title={t('fb.zTip')} onClick={fill('z')}>Z</button>
          </div>
        </>
      ),
    },
    { key: 'invert', sep: true, node: <Btn disabled={!hasBit} title={t('fb.invertTip')} onClick={() => (commands?.invertSelection ? commands.invertSelection() : apply((d) => invertSelection(d, sel)))}>{t('fb.invert')}</Btn> },
    {
      key: 'pattern',
      node: (
        <Btn
          disabled={!commands?.openPattern}
          title={t('fb.patternTip')}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            commands?.openPattern?.({ x: r.left, y: r.bottom + 4 })
          }}
        >
          {t('fb.pattern')}
        </Btn>
      ),
    },
  ]
}

function segmentItems(target: Extract<FormatTarget, { mode: 'bus' | 'text' }>, p: FormatBarProps, t: Tr): Item[] {
  const { apply, grain, commands } = p
  const { domain, rows, items, mode } = target
  const rowOf = (id: string) => domain.rows.find((r) => r.id === id)!
  const values = items.map((it) => valueAt(rowOf(it.rowId), it.start))
  const value = common(values, (v) => v)
  const commitValue = (text: string) =>
    apply((d) => {
      let next = d
      for (const it of items) {
        const row = rowOf(it.rowId)
        next = setSegmentValue(next, it.rowId, it.start, it.end, mode === 'bus' ? normalizeForRow(text.trim() || 'x', row) : text.trim())
      }
      return next
    })
  const style = rows.map((r) => rowStyleOf(r))
  const shape = common(style, (s) => s.shape)
  const radius = common(style, (s) => s.radius)
  const fill = common(style, (s) => s.fill)
  const border = common(style, (s) => s.border)
  const align = common(style, (s) => s.align)
  const setStyle = (patch: Partial<RowStyle>) => apply((d) => rows.reduce((acc, r) => setRowStyle(acc, r.id, patch), d))
  // 구간 나누기는 커서 칸에서, 합치기는 고른 구간들(행마다 처음~끝)에서 구간 나눔을 없앤다
  const ranges = rows.map((r) => {
    const mine = items.filter((it) => it.rowId === r.id)
    return { id: r.id, row: r, a: Math.min(...mine.map((it) => it.start)), b: Math.max(...mine.map((it) => it.end)) }
  })
  const canMerge = ranges.some((x) => canMergeSegments(x.row, x.a, x.b))
  const splitMerge: Item[] = [
    {
      key: 'splitmerge',
      node: (
        <div className="seg fb-seg" role="group" aria-label={`${t('fb.split')} / ${t('fb.merge')}`}>
          <button type="button" disabled={!commands?.splitSegment} title={t('fb.splitTip')} onClick={() => commands?.splitSegment?.()}>
            <SplitHorizontal size={14} />
            {t('fb.split')}
          </button>
          <button type="button" disabled={!canMerge} title={t('fb.mergeTip')} onClick={() => apply((d) => ranges.reduce((acc, x) => mergeSegments(acc, x.id, x.a, x.b), d))}>
            <ArrowsInLineHorizontal size={14} />
            {t('fb.merge')}
          </button>
        </div>
      ),
    },
  ]

  const valueItem: Item = {
    key: 'value',
    node: (
      <>
        <Label>{mode === 'bus' ? t('fb.value') : t('fb.text')}</Label>
        <Field label={mode === 'bus' ? t('fb.value') : t('fb.text')} title={mode === 'bus' ? t('fb.valueTip') : t('fb.textTip')} value={value ?? ''} placeholder={value === undefined ? t('fb.mixed') : ''} width={mode === 'bus' ? 96 : 132} mono={mode === 'bus'} onCommit={commitValue} />
      </>
    ),
  }
  const shapeItem: Item = {
    key: 'shape',
    sep: true,
    node: (
      <>
        <Label>{t('fb.shape')}</Label>
        <Seg<SegShape> label={t('fb.shape')} value={shape} onPick={(s) => setStyle({ shape: s })} options={(['hex', 'rect', 'round'] as SegShape[]).map((s) => ({ value: s, label: t(`rowType.shape.${s}`) }))} />
      </>
    ),
  }
  // 둥글기 is its own group, shown only while the shape is round
  const radiusItems: Item[] =
    shape === 'round'
      ? [
          {
            key: 'radius',
            node: (
              <>
                <Label>{t('fb.radius')}</Label>
                <Stepper
                  label={t('fb.radius')}
                  title={t('fb.radiusTip')}
                  decTitle={t('fb.radiusDec')}
                  incTitle={t('fb.radiusInc')}
                  value={String(radius ?? '')}
                  width={30}
                  decDisabled={radius !== undefined && radius <= 0}
                  incDisabled={radius !== undefined && radius >= RADIUS_MAX}
                  onStep={(dir) => setStyle({ radius: Math.max(0, Math.min(RADIUS_MAX, (radius ?? 0) + dir)) })}
                  onCommit={(v) => {
                    const n = Math.round(Number(v))
                    if (Number.isFinite(n)) setStyle({ radius: Math.max(0, Math.min(RADIUS_MAX, n)) })
                  }}
                />
              </>
            ),
          },
        ]
      : []
  const alignItem: Item = {
    key: 'align',
    node: (
      <>
        <Label>{t('fb.align')}</Label>
        <Seg<SegAlign> label={t('fb.align')} value={align} onPick={(a) => setStyle({ align: a })} options={(['center', 'left'] as SegAlign[]).map((a) => ({ value: a, label: t(`rowType.align.${a}`) }))} />
      </>
    ),
  }
  if (mode === 'text') return [valueItem, ...splitMerge, shapeItem, ...radiusItems, alignItem]

  const radix = common(rows, (r) => r.radix ?? null)
  return [
    valueItem,
    ...splitMerge,
    {
      key: 'radix',
      sep: true,
      node: (
        <>
          <Label>{t('fb.radix')}</Label>
          <Seg<string> label={t('fb.radix')} value={radix === undefined ? undefined : (radix ?? 'raw')} onPick={(v) => apply((d) => rows.reduce((acc, r) => setBusRadix(acc, r.id, v === 'raw' ? null : (v as Radix)), d))} options={[{ value: 'raw', label: t('rowType.asTyped'), title: t('rowType.asTypedTip') }, { value: 'hex', label: 'hex' }, { value: 'dec', label: 'dec' }, { value: 'bin', label: 'bin' }]} />
        </>
      ),
    },
    {
      key: 'inc',
      node: (
        <Btn
          title={t('fb.incrementTip')}
          onClick={() =>
            apply((d) => {
              let next = d
              for (const it of items) {
                const idx = domain.rows.findIndex((r) => r.id === it.rowId)
                next = autoIncrement(next, { domainId: domain.id, r0: idx, r1: idx, s0: it.start, s1: it.end }, grain === 'full' ? 2 : 1)
              }
              return next
            })
          }
        >
          {t('fb.increment')}
        </Btn>
      ),
    },
    ...busViewItems(rows, p, t),
    shapeItem,
    ...radiusItems,
    {
      key: 'fill',
      node: (
        <>
          <Label>{t('fb.fill')}</Label>
          <Seg<SegFill> label={t('fb.fill')} value={fill} onPick={(f) => setStyle({ fill: f })} options={(['none', 'tint', 'solid'] as SegFill[]).map((f) => ({ value: f, label: t(`rowType.fill.${f}`) }))} />
        </>
      ),
    },
    { key: 'border', node: <Btn on={border === true} onClick={() => setStyle({ border: !border })}>{t('fb.border')}</Btn> },
  ]
}

/** 칸막이를 골랐을 때: 모양, 색, 높이, 제목 글자 */
function dividerItems(rows: SignalRow[], ids: string[], { apply }: FormatBarProps, t: Tr): Item[] {
  const style = common(rows, (r) => r.divider?.style ?? 'solid')
  const height = common(rows, (r) => r.divider?.height ?? 'normal')
  const color = common(rows, (r) => r.color)
  const all = (patch: Parameters<typeof setDivider>[2]) => apply((d) => ids.reduce((acc, id) => setDivider(acc, id, patch), d))
  return [
    {
      key: 'dstyle',
      node: (
        <>
          <Label>{t('fb.dividerStyle')}</Label>
          <Seg<DividerStyle> label={t('fb.dividerStyle')} value={style} onPick={(s) => all({ style: s })} options={DIVIDER_STYLES.map((s) => ({ value: s, label: t(`divider.${s}` as MessageKey) }))} />
        </>
      ),
    },
    { key: 'dcolor', node: <ColorButton t={t} color={color} onPick={(c) => all({ color: c })} /> },
    {
      key: 'dheight',
      sep: true,
      node: (
        <>
          <Label>{t('fb.dividerHeight')}</Label>
          <Seg<DividerHeight> label={t('fb.dividerHeight')} value={height} onPick={(h) => all({ height: h })} options={DIVIDER_HEIGHTS.map((h) => ({ value: h, label: t(`divider.${h}` as MessageKey) }))} />
        </>
      ),
    },
    ...(rows.length === 1
      ? [
          {
            key: 'dlabel',
            sep: true,
            node: (
              <>
                <Label>{t('fb.dividerLabel')}</Label>
                <Field label={t('fb.dividerLabel')} value={rows[0]!.name} width={160} onCommit={(v) => all({ label: v.trim() })} />
              </>
            ),
          },
        ]
      : []),
  ]
}

/** 밀기 값을 "+0.5T" 꼴로 보인다 */
function formatShift(v: number): string {
  return v === 0 ? '0T' : `${v > 0 ? '+' : '-'}${Math.abs(v)}T`
}

/** "0.25", "+0.5T", "-1 T" 같은 입력을 수로 읽는다. 못 읽으면 null. */
function parseShift(text: string): number | null {
  const m = /^\s*([+\-−]?)\s*(\d*\.?\d+)\s*t?\s*$/i.exec(text.replace(',', '.'))
  if (!m) return null
  const n = Number(m[2])
  return m[1] === '-' || m[1] === '−' ? -n : n
}

const kindOptions = (t: Tr): { value: RowKind; label: string }[] => [{ value: 'bit', label: t('bulk.signal') }, { value: 'bus', label: t('bulk.bus') }, { value: 'text', label: t('bulk.text') }, { value: 'clock', label: t('rowType.clock') }]

function rowItems(target: Extract<FormatTarget, { mode: 'rows' }>, p: FormatBarProps, t: Tr): Item[] {
  const { apply } = p
  const { domain, rows } = target
  const ids = rows.map((r) => r.id)
  if (rows.length > 0 && rows.every((r) => r.kind === 'divider')) return dividerItems(rows, ids, p, t)
  const kind = common(rows, (r) => r.kind)
  const color = common(rows, (r) => r.color)
  const groupId = common(rows, (r) => r.group ?? null)
  const textOnly = kind === 'text' || kind === 'clock'
  const bits = common(rows, (r) => (r.kind === 'bit' ? 1 : r.width))
  const idx = rows.map((r) => domain.rows.findIndex((x) => x.id === r.id))
  const canGroup = rows.length >= 2 && groupId === null
  const shiftValue = common(rows, (r) => rowShift(r))
  const list: Item[] = [
    {
      key: 'name',
      node:
        rows.length === 1 ? (
          <>
            <Label>{t('fb.name')}</Label>
            <Field label={t('fb.name')} title={t('fb.nameTip')} value={rows[0]!.name} width={132} onCommit={(v) => v.trim() && apply((d) => updateRow(d, rows[0]!.id, { name: v.trim() }))} />
          </>
        ) : (
          <Label>{t('fb.rowsCount', { n: rows.length })}</Label>
        ),
    },
    { key: 'color', node: <ColorButton t={t} color={color} onPick={(c) => apply((d) => setRowsColor(d, ids, c))} /> },
    {
      key: 'kind',
      sep: true,
      node: (
        <>
          <Label>{t('fb.kind')}</Label>
          <Seg<RowKind> label={t('fb.kind')} value={kind} onPick={(k) => apply((d) => setRowsKind(d, ids, k))} options={kindOptions(t)} />
          {!textOnly && (
            <>
            <Label>{t('fb.bits')}</Label>
            <Field label={t('fb.bits')} title={t('fb.bitsTip')} value={bits === undefined ? '' : String(bits)} width={40} align="center" inputMode="numeric" onCommit={(v) => {
              const n = Math.round(Number(v))
              if (!Number.isFinite(n) || n < 1) return
              const w = Math.min(n, 256)
              apply((d) => {
                let next = d
                for (const id of ids) {
                  next = setRowsKind(next, [id], w === 1 ? 'bit' : 'bus')
                  if (w > 1) next = updateRow(next, id, { width: w })
                }
                return next
              })
            }} />
            </>
          )}
        </>
      ),
    },
    ...(rows.every((r) => r.kind !== 'clock')
      ? [
          {
            key: 'shift',
            sep: true,
            node: (
              <>
                <Label>{t('fb.shift')}</Label>
                <Stepper
                  label={t('fb.shift')}
                  title={t('fb.shiftTip')}
                  decTitle={t('fb.shiftLeftTip')}
                  incTitle={t('fb.shiftRightTip')}
                  decIcon={<CaretLeft size={13} weight="bold" />}
                  incIcon={<CaretRight size={13} weight="bold" />}
                  value={shiftValue === undefined ? '' : formatShift(shiftValue)}
                  width={56}
                  inputMode="decimal"
                  onStep={(dir) => apply((d) => shiftRowsBy(d, ids, dir * 0.5))}
                  onCommit={(v) => {
                    const n = parseShift(v)
                    if (n !== null) apply((d) => setRowShift(d, ids, n))
                  }}
                />
              </>
            ),
          },
        ]
      : []),
    ...(rows.length && rows.every((r) => r.kind === 'bus')
      ? [
          {
            key: 'radix',
            sep: true,
            node: (
              <>
                <Label>{t('fb.radix')}</Label>
                <Seg<string> label={t('fb.radix')} value={common(rows, (r) => r.radix ?? 'raw')} onPick={(v) => apply((d) => rows.reduce((acc, r) => setBusRadix(acc, r.id, v === 'raw' ? null : (v as Radix)), d))} options={[{ value: 'raw', label: t('rowType.asTyped'), title: t('rowType.asTypedTip') }, { value: 'hex', label: 'hex' }, { value: 'dec', label: 'dec' }, { value: 'bin', label: 'bin' }]} />
              </>
            ),
          },
        ]
      : []),
    // the radix, when shown, already opened this group
    ...busViewItems(rows, p, t).map((it, i) => (i === 0 ? { ...it, sep: false } : it)),
    {
      key: 'group',
      sep: true,
      node: groupId ? (
        <Btn onClick={() => apply((d) => ungroup(d, groupId))}>{t('fb.ungroup')}</Btn>
      ) : (
        <Btn disabled={!canGroup} onClick={() => apply((d) => groupRows(d, domain.id, Math.min(...idx), Math.max(...idx)).doc)}>{t('fb.group')}</Btn>
      ),
    },
  ]
  return list
}

/** Chart, value names and color by value for bus rows. */
function busViewItems(rows: SignalRow[], { doc, apply, commands }: FormatBarProps, t: Tr): Item[] {
  if (!rows.length || rows.some((r) => r.kind !== 'bus')) return []
  const ids = rows.map((r) => r.id)
  const mode = common(rows, (r) => r.analog?.mode ?? 'off')
  const any = rows.some((r) => r.analog)
  const scale = common(rows, (r) => r.analog?.scale)
  const height = common(rows, (r) => r.analog?.height)
  const signed = common(rows, (r) => r.analog?.signed === true)
  const mapId = common(rows, (r) => r.valueMap ?? null)
  const cbv = common(rows, (r) => r.colorByValue === true)
  const setAnalog = (patch: Parameters<typeof setRowAnalog>[2]) => apply((d) => ids.reduce((acc, id) => setRowAnalog(acc, id, patch), d))
  const items: Item[] = [
    {
      key: 'analog',
      sep: true,
      node: (
        <>
          <Label>{t('an.label')}</Label>
          <Seg<string>
            label={t('an.label')}
            title={t('an.tip')}
            value={mode}
            onPick={(v) => setAnalog(v === 'off' ? null : { mode: v as AnalogMode })}
            options={[
              { value: 'off', label: t('an.off') },
              { value: 'step', label: t('an.step') },
              { value: 'interp', label: t('an.interp') },
            ]}
          />
        </>
      ),
    },
  ]
  if (any) {
    items.push(
      {
        key: 'analog-scale',
        node: (
          <>
            <Label>{t('an.scale')}</Label>
            <Seg<AnalogScale>
              label={t('an.scale')}
              title={t('an.scaleTip')}
              value={scale}
              onPick={(v) => setAnalog({ scale: v })}
              options={[
                { value: 'visible', label: t('an.scaleVisible') },
                { value: 'all', label: t('an.scaleAll') },
              ]}
            />
          </>
        ),
      },
      {
        key: 'analog-height',
        node: (
          <>
            <Label>{t('an.height')}</Label>
            <Seg<number> label={t('an.height')} value={height} onPick={(v) => setAnalog({ height: v as 1 | 2 | 3 | 4 })} options={[1, 2, 3, 4].map((v) => ({ value: v, label: `×${v}` }))} />
          </>
        ),
      },
      { key: 'analog-signed', node: <Btn on={signed === true} title={t('an.signedTip')} onClick={() => setAnalog({ signed: signed !== true })}>{t('an.signed')}</Btn> },
    )
  }
  const mapName = mapId ? (doc.valueMaps?.find((m) => m.id === mapId)?.name ?? t('vm.none')) : mapId === null ? t('vm.none') : t('fb.mixed')
  items.push(
    {
      key: 'names',
      node: (
        <Btn disabled={!commands?.openValueMaps} title={t('vm.tip')} onClick={() => commands?.openValueMaps?.(typeof mapId === 'string' ? mapId : null)}>
          {t('vm.label')}: {mapName}
        </Btn>
      ),
    },
    { key: 'color-by-value', node: <Btn on={cbv === true} title={t('cbv.tip')} onClick={() => apply((d) => ids.reduce((acc, id) => setRowColorByValue(acc, id, cbv !== true), d))}>{t('cbv.label')}</Btn> },
  )
  return items
}

function ColorButton({ t, color, onPick }: { t: Tr; color: string | null | undefined; onPick: (c: string | null) => void }) {
  const [pop, setPop] = useState<{ x: number; y: number } | null>(null)
  return (
    <>
      <Label>{t('fb.color')}</Label>
      <button
        type="button"
        className="fb-color"
        title={t('fb.colorTip')}
        aria-label={t('fb.color')}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          setPop({ x: r.left, y: r.bottom + 4 })
        }}
      >
        <span className="fb-dot" style={{ background: color ?? 'var(--wave)' }} />
      </button>
      {pop && (
        <ColorPop
          x={pop.x}
          y={pop.y}
          colors={ROW_COLORS}
          onPick={(c) => {
            onPick(c)
            setPop(null)
          }}
          onClose={() => setPop(null)}
        />
      )}
    </>
  )
}

function arrowItems(target: Extract<FormatTarget, { mode: 'arrow' }>, { apply }: FormatBarProps, t: Tr): Item[] {
  const a = target.arrow
  return [
    { key: 'label', node: (<><Label>{t('fb.label')}</Label><Field label={t('fb.label')} title={t('fb.labelTip')} value={a.label} width={132} onCommit={(v) => apply((d) => updateArrow(d, a.id, { label: v.trim() }))} /></>) },
    { key: 'shape', node: <><Label>{t('fb.shape')}</Label><Seg<string> label={t('fb.shape')} value={a.shape} onPick={(s) => apply((d) => updateArrow(d, a.id, { shape: s as 'straight' | 'curve' }))} options={[{ value: 'straight', label: t('fb.straight') }, { value: 'curve', label: t('fb.curve') }]} /></> },
    { key: 'delete', sep: true, node: <Btn danger onClick={() => apply((d) => deleteArrow(d, a.id))}>{t('arrow.delete')}</Btn> },
  ]
}

function dimItems(target: Extract<FormatTarget, { mode: 'dimension' }>, { apply }: FormatBarProps, t: Tr): Item[] {
  const dim = target.dim
  return [
    { key: 'label', node: (<><Label>{t('fb.label')}</Label><Field label={t('fb.label')} title={t('fb.labelTip')} value={dim.name} width={132} onCommit={(v) => apply((d) => updateDim(d, dim.id, { name: v.trim() }))} /></>) },
    { key: 'delete', sep: true, node: <Btn danger onClick={() => apply((d) => deleteDim(d, dim.id))}>{t('dim.delete')}</Btn> },
  ]
}

/** Clock row: the rule lives on the row as `clock: { div, phase, gates }`. */
function clockItems(target: Extract<FormatTarget, { mode: 'clock' }>, { apply }: FormatBarProps, t: Tr): Item[] {
  const row = target.row
  const c = clockOf(row)
  const patch = (p: Partial<ClockSpec>) => apply((d) => setClockRow(d, row.id, p))
  return [
    { key: 'kind', node: (<><Label>{t('fb.kind')}</Label><Seg<RowKind> label={t('fb.kind')} value="clock" onPick={(k) => apply((d) => setRowsKind(d, [row.id], k))} options={kindOptions(t)} /></>) },
    { key: 'div', sep: true, node: (<><Label>{t('fb.div')}</Label><Seg<number> label={t('fb.div')} value={c.div} onPick={(v) => patch({ div: v })} options={CLOCK_DIVS.map((v) => ({ value: v, label: `÷${v}` }))} /></>) },
    { key: 'phase', node: (<><Label>{t('fb.phase')}</Label><Seg<number> label={t('fb.phase')} value={c.phase} onPick={(v) => patch({ phase: v })} options={[{ value: 0, label: '0' }, { value: 0.5, label: '½T' }]} /></>) },
    { key: 'gates', sep: true, node: (<><Label>{t('fb.gates')}</Label><Field label={t('fb.gates')} title={t('fb.gatesTip')} value={formatGates(c.gates)} placeholder="2-4, 8-10" width={132} mono onCommit={(v) => { const g = parseGates(v); if (g) patch({ gates: g }) }} /></>) },
  ]
}
