import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import type { WaveDoc } from '../../core/model'
import type { EdgeStyle } from '../../core/geometry'
import { useRowHeight } from '../shell/settings'
import { copyImageToClipboard, saveImageFile, showError } from '../../bridge/files'
import { Dialog } from '../shell/Dialog'
import {
  CYCLE_W_MAX,
  CYCLE_W_MIN,
  type EdgeChoice,
  type ExportOptions,
  type RulerMode,
  PAD_MAX,
  PAD_MIN,
  isFullRange,
  loadExportOptions,
  rasterSize,
  resolveRange,
  saveExportOptions,
  validPick,
} from './options'
import { STYLES, STYLE_ORDER } from './styles'
import { ThemeSwatch } from './ThemeSwatch'
import { buildExportSvgAsync, type BuiltSvg } from './svg'
import { rasterize } from './raster'
import { getExportPick, getExportView } from './selectionBridge'
import { estimateExportSize, isHugeImage } from './options'
import { nameWidthOf } from '../../core/model'
import { dumpPaths } from '../../vcd/dumpDoc'
import { useLang, useT } from '../../i18n/react'
import { formatTime, parseTimeNs, unitFor } from '../../core/timefmt'
import { tickNs } from '../../vcd/dumpDoc'
import type { DumpExportEnv } from './dumpEnv'
import { buildDumpSvg, dumpImageSize, ensureLoaded } from './dumpSvg'
import { IMG_W_MAX, IMG_W_MIN, dumpImageWidth, resolveDumpWindow } from './options'

const PREVIEW_CYCLES = 80

function Field({ label, children, tip }: { label: string; children: ReactNode; tip?: string }) {
  return (
    <div className="ex-field" title={tip}>
      <div className="ex-label">{label}</div>
      <div className="ex-ctl">{children}</div>
    </div>
  )
}

function Seg<T extends string | number>({
  value,
  items,
  onChange,
  label,
}: {
  value: T
  items: { v: T; text: string; tip?: string }[]
  onChange: (v: T) => void
  label: string
}) {
  return (
    <div className="seg seg-wide" role="radiogroup" aria-label={label}>
      {items.map((it) => (
        <button
          key={String(it.v)}
          type="button"
          role="radio"
          aria-checked={it.v === value}
          className={it.v === value ? 'on' : ''}
          title={it.tip}
          onClick={() => onChange(it.v)}
        >
          {it.text}
        </button>
      ))}
    </div>
  )
}

function Check({ checked, disabled, onChange, children, tip }: { checked: boolean; disabled?: boolean; onChange: (v: boolean) => void; children: ReactNode; tip?: string }) {
  return (
    <label className={`ex-check${disabled ? ' off' : ''}`} title={tip}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  )
}

/** 빈 칸이면 null, 숫자면 그 값. 입력 도중에는 글자 그대로 보여 준다. */
function NumInput({
  value,
  placeholder,
  min,
  max,
  label,
  onCommit,
}: {
  value: number | null
  placeholder?: string
  min: number
  max: number
  label: string
  onCommit: (n: number | null) => void
}) {
  const [draft, setDraft] = useState(value === null ? '' : String(value))
  useEffect(() => setDraft(value === null ? '' : String(value)), [value])
  const commit = () => {
    if (draft.trim() === '') return onCommit(null)
    const n = Number(draft)
    if (Number.isFinite(n)) onCommit(Math.min(max, Math.max(min, Math.round(n))))
    else setDraft(value === null ? '' : String(value))
  }
  return (
    <input
      className="ex-num"
      value={draft}
      placeholder={placeholder}
      aria-label={label}
      inputMode="numeric"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
      }}
    />
  )
}

/** A time typed with an optional unit (12.5 us). A bad text puts the old value back. */
function TimeInput({ value, unit, label, onCommit }: { value: number; unit: ReturnType<typeof unitFor>; label: string; onCommit: (ns: number) => void }) {
  const shown = formatTime(value, 1e-9, unit)
  const [draft, setDraft] = useState(shown)
  useEffect(() => setDraft(shown), [shown])
  const commit = () => {
    const ns = parseTimeNs(draft, unit)
    if (ns === null) setDraft(shown)
    else onCommit(ns)
  }
  return (
    <input
      className="ex-num ex-time"
      value={draft}
      aria-label={label}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
      }}
    />
  )
}

export function ExportDialog({
  doc,
  dump,
  zoom,
  edgeStyle,
  fileName,
  onClose,
  onNotify,
}: {
  doc: WaveDoc
  /** a dump tab: its data and what the screen shows (the dialog then works in time, not cycles) */
  dump?: DumpExportEnv | null
  zoom: number
  edgeStyle: EdgeStyle
  fileName: string
  onClose: () => void
  onNotify: (text: string) => void
}) {
  const t = useT()
  const lang = useLang()
  // a long diagram starts with what the editor shows, not with the whole thing
  const [o, setO] = useState<ExportOptions>(() => {
    const base = loadExportOptions()
    const v = getExportView()
    return !doc.dump && doc.cycles > 400 && v && base.from === null && base.to === null ? { ...base, from: v.from, to: v.to } : base
  })
  const rowH = useRowHeight()
  const pick = useMemo(() => validPick(doc, getExportPick()), [doc])
  const [built, setBuilt] = useState<BuiltSvg | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [fit, setFit] = useState(true)
  const [busy, setBusy] = useState<'copy' | 'save' | null>(null)
  const token = useRef(0)

  const set = (patch: Partial<ExportOptions>) =>
    setO((cur) => {
      const next = { ...cur, ...patch }
      saveExportOptions(next)
      return next
    })

  const range = resolveRange(doc, o.from, o.to)
  const rangeCycles = range.to - range.from + 1
  const info = doc.dump ?? null
  const isDump = info !== null
  const truncated = !isDump && rangeCycles > PREVIEW_CYCLES
  const viewW = dump?.viewW ?? 1200
  const dumpFeeds = dump?.source.feedFor
  // a dump tab: the signals load in the background; the picture redraws as they arrive
  const [ver, setVer] = useState(0)
  useEffect(() => {
    if (!dump) return
    dump.source.need(dumpPaths(doc))
    return dump.source.subscribe(() => setVer((v) => v + 1))
  }, [dump, doc])
  const win = info ? resolveDumpWindow(info, o, dump?.visible ?? null) : null
  const dumpSize = useMemo(() => (isDump ? dumpImageSize(doc, o, viewW, rowH, pick) : null), [isDump, doc, o, viewW, rowH, pick])
  const loading = !!dump && dump.source.pending.size > 0

  // 미리보기: 옵션이 바뀌면 잠깐 기다렸다가 다시 만든다
  useEffect(() => {
    const mine = (token.current += 1)
    const t = setTimeout(() => {
      if (isDump) {
        try {
          const b = buildDumpSvg(doc, o, { feeds: dumpFeeds ?? (() => null), visible: dump?.visible ?? null, viewW, edgeStyle, rowH, pick })
          setBuilt({ svg: b.svg, width: b.width, height: b.height, cycles: 0, rows: b.rows })
          setPreviewUrl((old) => {
            if (old) URL.revokeObjectURL(old)
            return URL.createObjectURL(new Blob([b.svg], { type: 'image/svg+xml;charset=utf-8' }))
          })
        } catch {
          setBuilt(null)
        }
        return
      }
      void buildExportSvgAsync(doc, o, { zoom, edgeStyle, pick, rowH, previewCycles: PREVIEW_CYCLES }, () => token.current !== mine).then((b) => {
        if (!b || token.current !== mine) return
        setBuilt(b)
        setPreviewUrl((old) => {
          if (old) URL.revokeObjectURL(old)
          return URL.createObjectURL(new Blob([b.svg], { type: 'image/svg+xml;charset=utf-8' }))
        })
      })
    }, 90)
    return () => clearTimeout(t)
  }, [doc, o, zoom, edgeStyle, pick, rowH, isDump, dumpFeeds, dump, viewW, ver])
  useEffect(() => () => setPreviewUrl((old) => (old && URL.revokeObjectURL(old), null)), [])

  async function makeFull(): Promise<BuiltSvg> {
    if (isDump && dump) {
      await ensureLoaded(dump.source, doc)
      const b = buildDumpSvg(doc, o, { feeds: dump.source.feedFor, visible: dump.visible, viewW, edgeStyle, rowH, pick })
      return { svg: b.svg, width: b.width, height: b.height, cycles: 0, rows: b.rows }
    }
    const b = await buildExportSvgAsync(doc, o, { zoom, edgeStyle, pick, rowH })
    if (!b) throw new Error(t('export.err.create'))
    return b
  }

  async function save() {
    setBusy('save')
    try {
      const b = await makeFull()
      let blob: Blob
      let note = ''
      if (o.format === 'svg') {
        blob = new Blob([`<?xml version="1.0" encoding="UTF-8"?>\n${b.svg}`], { type: 'image/svg+xml' })
      } else {
        const r = await rasterize(b.svg, b.width, b.height, o.scale)
        if (!r) return
        blob = r.blob
        if (r.clamped) note = t('export.scaledDown', { scale: Math.round(r.scale * 100) / 100 })
      }
      const where = await saveImageFile(blob, o.format, fileName)
      if (where) {
        onNotify(t('export.saved', { format: o.format.toUpperCase(), note }))
        onClose()
      }
    } catch (cause) {
      await showError(`${t('export.err.save')}\n${cause instanceof Error ? cause.message : String(cause)}`)
    } finally {
      setBusy(null)
    }
  }

  async function copy() {
    setBusy('copy')
    try {
      const b = await makeFull()
      const r = await rasterize(b.svg, b.width, b.height, o.scale)
      if (!r) return
      await copyImageToClipboard(r.blob)
      onNotify(t('export.copied'))
    } catch (cause) {
      await showError(`${t('export.err.copy')}\n${cause instanceof Error ? cause.message : String(cause)}`)
    } finally {
      setBusy(null)
    }
  }

  const bigNote = useMemo(() => {
    if (dumpSize) return isHugeImage(dumpSize.width, dumpSize.height, o.format === 'svg' ? 1 : o.scale) ? t('export.bigDump', { w: dumpSize.width, h: dumpSize.height }) : ''
    if (!built) return ''
    const est = estimateExportSize(rangeCycles, o.cycleW ?? zoom, o.names ? nameWidthOf(doc) : 0, o.padding, built.height)
    return isHugeImage(est.width, est.height, o.format === 'svg' ? 1 : o.scale) ? t('export.big', { w: est.width, h: est.height }) : ''
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [built, dumpSize, rangeCycles, o.cycleW, o.names, o.padding, o.scale, o.format, zoom, doc, lang])

  const sizeInfo = useMemo(() => {
    if (!built) return ''
    const w = built.width
    const h = built.height
    if (truncated) return t('export.previewTruncated')
    if (o.format === 'svg') return `SVG ${w} × ${h}`
    const r = rasterSize(w, h, o.scale)
    return `PNG ${r.width} × ${r.height}${r.clamped ? t('export.sizeClamped') : ''}`
  }, [built, truncated, o.format, o.scale, lang])

  const bgPreview = o.transparent ? 'ex-checker' : ''
  const full = isFullRange(doc, range)

  return (
    <Dialog
      title={t('export.title')}
      width={1200}
      onClose={onClose}
      footer={
        <>
          <span className={`ex-info${bigNote ? ' warn' : ''}`} aria-live="polite">
            {bigNote || sizeInfo}
          </span>
          <span className="dialog-spacer" />
          <button type="button" className="btn" title={t('export.copyTip')} disabled={busy !== null} onClick={() => void copy()}>
            {busy === 'copy' ? t('export.copying') : t('export.copy')}
          </button>
          <button type="button" className="btn primary" disabled={busy !== null} onClick={() => void save()}>
            {busy === 'save' ? t('export.saving') : t('export.saveEllipsis')}
          </button>
        </>
      }
    >
      <div className="ex-grid">
        <div className="ex-preview-wrap">
          <div className="ex-preview-bar">
            <span className="ex-preview-title">{t('export.preview')}</span>
            <div className="seg" role="radiogroup" aria-label={t('export.previewSize')}>
              <button type="button" role="radio" aria-checked={fit} className={fit ? 'on' : ''} title={t('export.fitTip')} onClick={() => setFit(true)}>
                {t('export.fit')}
              </button>
              <button type="button" role="radio" aria-checked={!fit} className={!fit ? 'on' : ''} title={t('export.actualTip')} onClick={() => setFit(false)}>
                100%
              </button>
            </div>
          </div>
          <div className={`ex-preview ${bgPreview}${fit ? '' : ' actual'}`}>
            {previewUrl && built ? (
              <img src={previewUrl} width={built.width} height={built.height} alt={t('export.previewAlt')} draggable={false} className={fit ? 'fit' : ''} />
            ) : (
              <div className="ex-empty">{t('export.rendering')}</div>
            )}
          </div>
        </div>

        <div className="ex-options-wrap">
          <div className="ex-options">
            <div className="ex-span">
              <Field label={t('export.style')} tip={t('export.styleTip')}>
                <div className="ex-themes" role="radiogroup" aria-label={t('export.style')}>
                  {STYLE_ORDER.map((id) => (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={o.style === id}
                      className={`ex-theme${o.style === id ? ' on' : ''}`}
                      title={t(STYLES[id].tipKey)}
                      onClick={() => set({ style: id })}
                    >
                      <ThemeSwatch id={id} />
                      <span>{t(STYLES[id].labelKey)}</span>
                    </button>
                  ))}
                </div>
              </Field>
            </div>
            <Field label={t('export.format')}>
              <Seg label={t('export.format')} value={o.format} onChange={(v) => set({ format: v })} items={[{ v: 'png', text: 'PNG', tip: t('export.format.pngTip') }, { v: 'svg', text: 'SVG', tip: t('export.format.svgTip') }]} />
            </Field>
            {o.format === 'png' ? (
              <Field label={t('export.scale')} tip={t('export.scaleTip')}>
                <Seg label={t('export.scale')} value={o.scale} onChange={(v) => set({ scale: v })} items={[1, 2, 3].map((n) => ({ v: n as 1 | 2 | 3, text: t('export.scaleN', { n }) }))} />
              </Field>
            ) : (
              <div />
            )}
            <Field label={t('export.background')}>
              <Seg
                label={t('export.background')}
                value={o.transparent ? 't' : 's'}
                onChange={(v) => set({ transparent: v === 't' })}
                items={[{ v: 's', text: t('export.bg.solid'), tip: t('export.bg.solidTip') }, { v: 't', text: t('export.bg.transparent'), tip: t('export.bg.transparentTip') }]}
              />
            </Field>
            {!isDump && (
            <Field label={t('export.ruler')} tip={t('export.rulerTip')}>
              <Seg
                label={t('export.ruler')}
                value={o.ruler}
                onChange={(v: RulerMode) => set({ ruler: v })}
                items={[{ v: 'off', text: t('export.ruler.off') }, { v: 'cycle', text: t('export.ruler.cycle') }, { v: 'time', text: t('export.ruler.time') }]}
              />
            </Field>
            )}
            <div className="ex-span">
            <Field label={t('export.transitions')} tip={t('export.transitionsTip')}>
              <Seg
                label={t('export.transitions')}
                value={o.edge}
                onChange={(v: EdgeChoice) => set({ edge: v })}
                items={[{ v: 'auto', text: t('export.edge.auto') }, { v: 'square', text: t('set.square') }, { v: 'slope', text: t('set.slanted') }]}
              />
            </Field>
            </div>
            <div className="ex-checks ex-span">
              <Check checked={o.grid} onChange={(v) => set({ grid: v })} tip={t(isDump ? 'export.gridTimeTip' : 'export.gridTip')}>
                {t(isDump ? 'export.gridTime' : 'export.grid')}
              </Check>
              <Check checked={o.names} onChange={(v) => set({ names: v })} tip={t('export.namesTip')}>
                {t('export.names')}
              </Check>
              {(doc.markup?.length ?? 0) > 0 && (
                <Check checked={o.markup} onChange={(v) => set({ markup: v })} tip={t('export.markupTip')}>
                  {t('export.markup')}
                </Check>
              )}
              <Check checked={o.selectedOnly && !!pick} disabled={!pick} onChange={(v) => set({ selectedOnly: v })} tip={pick ? t('export.selectedOnlyTip') : t('export.selectedOnlyOff')}>
                {t('export.selectedOnly')}
              </Check>
            </div>
            {isDump && info && win ? (
              <>
                <div className="ex-span">
                  <Field label={t('export.dumpRange')} tip={t('export.dumpRangeTip')}>
                    <div className="ex-pair">
                      <TimeInput
                        label={t('export.dumpFrom')}
                        unit={unitFor((win.t1 - win.t0) * info.tick)}
                        value={(win.t0 - info.start) * tickNs(info)}
                        onCommit={(ns) => set({ span: 'custom', tFrom: ns, tTo: (win.t1 - info.start) * tickNs(info) })}
                      />
                      <span className="ex-dash">~</span>
                      <TimeInput
                        label={t('export.dumpTo')}
                        unit={unitFor((win.t1 - win.t0) * info.tick)}
                        value={(win.t1 - info.start) * tickNs(info)}
                        onCommit={(ns) => set({ span: 'custom', tFrom: (win.t0 - info.start) * tickNs(info), tTo: ns })}
                      />
                      {dump?.visible && o.span !== 'visible' && (
                        <button type="button" className="ex-reset" title={t('export.dumpVisibleTip')} onClick={() => set({ span: 'visible', tFrom: null, tTo: null })}>
                          {t('export.visibleRange')}
                        </button>
                      )}
                      {o.span !== 'all' && (
                        <button type="button" className="ex-reset" title={t('export.dumpAllTip')} onClick={() => set({ span: 'all', tFrom: null, tTo: null })}>
                          {t('export.rangeAll')}
                        </button>
                      )}
                    </div>
                  </Field>
                </div>
                <div className="ex-three ex-span">
                  <Field label={t('export.imgW')} tip={t('export.imgWTip')}>
                    <label className="ex-unit">
                      <NumInput label={t('export.imgW')} value={o.imgW} placeholder={String(dumpImageWidth(o, viewW, nameWidthOf(doc)))} min={IMG_W_MIN} max={IMG_W_MAX} onCommit={(n) => set({ imgW: n })} />
                      <span>px</span>
                    </label>
                  </Field>
                  <Field label={t('export.padding')} tip={t('export.paddingTip')}>
                    <label className="ex-unit">
                      <NumInput label={t('export.padding')} value={o.padding} min={PAD_MIN} max={PAD_MAX} onCommit={(n) => set({ padding: n ?? 16 })} />
                      <span>px</span>
                    </label>
                  </Field>
                </div>
              </>
            ) : (
            <div className="ex-three ex-span">
              <Field label={t('export.range')} tip={t('export.rangeTip')}>
                <div className="ex-pair">
                  <NumInput label={t('export.from')} value={o.from} placeholder="0" min={0} max={Math.max(0, doc.cycles - 1)} onCommit={(n) => set({ from: n })} />
                  <span className="ex-dash">~</span>
                  <NumInput label={t('export.to')} value={o.to} placeholder={String(Math.max(0, doc.cycles - 1))} min={0} max={Math.max(0, doc.cycles - 1)} onCommit={(n) => set({ to: n })} />
                  {doc.cycles > 1 && getExportView() && (
                    <button type="button" className="ex-reset" title={t('export.visibleRangeTip')} onClick={() => set({ from: getExportView()!.from, to: getExportView()!.to })}>
                      {t('export.visibleRange')}
                    </button>
                  )}
                  {!full && (
                    <button type="button" className="ex-reset" title={t('export.rangeAllTip')} onClick={() => set({ from: null, to: null })}>
                      {t('export.rangeAll')}
                    </button>
                  )}
                </div>
              </Field>
              <Field label={t('export.cycleW')} tip={t('export.cycleWTip')}>
                <label className="ex-unit">
                  <NumInput label={t('export.cycleW')} value={o.cycleW} placeholder={String(Math.round(zoom))} min={CYCLE_W_MIN} max={CYCLE_W_MAX} onCommit={(n) => set({ cycleW: n })} />
                  <span>px</span>
                </label>
              </Field>
              <Field label={t('export.padding')} tip={t('export.paddingTip')}>
                <label className="ex-unit">
                  <NumInput label={t('export.padding')} value={o.padding} min={PAD_MIN} max={PAD_MAX} onCommit={(n) => set({ padding: n ?? 16 })} />
                  <span>px</span>
                </label>
              </Field>
            </div>
            )}
            <Field label={t('export.titleField')}>
              <input className="ex-text" value={o.title} maxLength={120} placeholder={t('export.titlePlaceholder')} aria-label={t('export.titleField')} onChange={(e) => set({ title: e.target.value })} />
            </Field>
            <Field label={t('export.caption')}>
              <input className="ex-text" value={o.caption} maxLength={200} placeholder={t('export.captionPlaceholder')} aria-label={t('export.caption')} onChange={(e) => set({ caption: e.target.value })} />
            </Field>
          </div>
        </div>
      </div>
    </Dialog>
  )
}
