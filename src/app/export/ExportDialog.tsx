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
import { buildExportSvgAsync, type BuiltSvg } from './svg'
import { rasterize } from './raster'
import { getExportPick } from './selectionBridge'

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

export function ExportDialog({
  doc,
  zoom,
  edgeStyle,
  fileName,
  onClose,
  onNotify,
}: {
  doc: WaveDoc
  zoom: number
  edgeStyle: EdgeStyle
  fileName: string
  onClose: () => void
  onNotify: (text: string) => void
}) {
  const [o, setO] = useState<ExportOptions>(loadExportOptions)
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
  const truncated = rangeCycles > PREVIEW_CYCLES

  // 미리보기: 옵션이 바뀌면 잠깐 기다렸다가 다시 만든다
  useEffect(() => {
    const mine = (token.current += 1)
    const t = setTimeout(() => {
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
  }, [doc, o, zoom, edgeStyle, pick, rowH])
  useEffect(() => () => setPreviewUrl((old) => (old && URL.revokeObjectURL(old), null)), [])

  async function makeFull(): Promise<BuiltSvg> {
    const b = await buildExportSvgAsync(doc, o, { zoom, edgeStyle, pick, rowH })
    if (!b) throw new Error('이미지를 만들지 못했습니다.')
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
        if (r.clamped) note = ` (${Math.round(r.scale * 100) / 100}배로 낮춤)`
      }
      const where = await saveImageFile(blob, o.format, fileName)
      if (where) {
        onNotify(`${o.format.toUpperCase()}로 저장했습니다${note}`)
        onClose()
      }
    } catch (cause) {
      await showError(`이미지를 저장하지 못했습니다.\n${cause instanceof Error ? cause.message : String(cause)}`)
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
      onNotify('이미지를 클립보드에 복사했습니다')
    } catch (cause) {
      await showError(`복사하지 못했습니다.\n${cause instanceof Error ? cause.message : String(cause)}`)
    } finally {
      setBusy(null)
    }
  }

  const sizeInfo = useMemo(() => {
    if (!built) return ''
    const w = built.width
    const h = built.height
    if (truncated) return '미리보기는 앞쪽 사이클만 보여 줍니다'
    if (o.format === 'svg') return `SVG ${w} × ${h}`
    const r = rasterSize(w, h, o.scale)
    return `PNG ${r.width} × ${r.height}${r.clamped ? ' 크기 한계로 배율이 낮아집니다' : ''}`
  }, [built, truncated, o.format, o.scale])

  const bgPreview = o.transparent ? 'ex-checker' : ''
  const full = isFullRange(doc, range)

  return (
    <Dialog
      title="이미지 내보내기"
      width={920}
      onClose={onClose}
      footer={
        <>
          <span className="ex-info" aria-live="polite">
            {sizeInfo}
          </span>
          <span className="dialog-spacer" />
          <button type="button" className="btn" title="PNG로 클립보드에 복사합니다" disabled={busy !== null} onClick={() => void copy()}>
            {busy === 'copy' ? '복사 중' : '복사'}
          </button>
          <button type="button" className="btn primary" disabled={busy !== null} onClick={() => void save()}>
            {busy === 'save' ? '저장 중' : '저장…'}
          </button>
        </>
      }
    >
      <div className="ex-grid">
        <div className="ex-preview-wrap">
          <div className="ex-preview-bar">
            <span className="ex-preview-title">미리보기</span>
            <div className="seg" role="radiogroup" aria-label="미리보기 크기">
              <button type="button" role="radio" aria-checked={fit} className={fit ? 'on' : ''} title="창에 맞춰 보여 줍니다" onClick={() => setFit(true)}>
                맞춤
              </button>
              <button type="button" role="radio" aria-checked={!fit} className={!fit ? 'on' : ''} title="그림 크기 그대로 보여 줍니다" onClick={() => setFit(false)}>
                100%
              </button>
            </div>
          </div>
          <div className={`ex-preview ${bgPreview}${fit ? '' : ' actual'}`}>
            {previewUrl && built ? (
              <img src={previewUrl} width={built.width} height={built.height} alt="내보낼 이미지 미리보기" draggable={false} className={fit ? 'fit' : ''} />
            ) : (
              <div className="ex-empty">만드는 중</div>
            )}
          </div>
        </div>

        <div className="ex-options">
          <Field label="스타일" tip="그림의 색과 선 모양을 고릅니다.">
            <Seg
              label="스타일"
              value={o.style}
              onChange={(v) => set({ style: v })}
              items={STYLE_ORDER.map((id) => ({
                v: id,
                text: STYLES[id].label,
                tip: id === 'paper' ? '흰 바탕에 검은 선으로 문서에 넣기 좋습니다.' : id === 'screen' ? '편집 화면과 같은 색입니다.' : '어두운 슬라이드에 맞춘 색입니다.',
              }))}
            />
          </Field>
          <Field label="형식">
            <Seg label="형식" value={o.format} onChange={(v) => set({ format: v })} items={[{ v: 'png', text: 'PNG', tip: '화면 캡처처럼 쓰는 이미지입니다.' }, { v: 'svg', text: 'SVG', tip: '크기를 키워도 선명한 벡터입니다.' }]} />
          </Field>
          {o.format === 'png' && (
            <Field label="배율" tip="PNG를 몇 배 크기로 만들지 정합니다.">
              <Seg label="배율" value={o.scale} onChange={(v) => set({ scale: v })} items={[1, 2, 3].map((n) => ({ v: n as 1 | 2 | 3, text: `${n}배` }))} />
            </Field>
          )}
          <Field label="배경">
            <Seg
              label="배경"
              value={o.transparent ? 't' : 's'}
              onChange={(v) => set({ transparent: v === 't' })}
              items={[{ v: 's', text: '단색', tip: '스타일의 바탕색을 칠합니다.' }, { v: 't', text: '투명', tip: '바탕을 비워 둡니다.' }]}
            />
          </Field>
          <Field label="눈금" tip="머리줄에 사이클 번호나 시간을 적습니다.">
            <Seg
              label="눈금"
              value={o.ruler}
              onChange={(v: RulerMode) => set({ ruler: v })}
              items={[{ v: 'off', text: '없음' }, { v: 'cycle', text: '사이클' }, { v: 'time', text: '시간' }]}
            />
          </Field>
          <Field label="전이" tip="전이를 그리는 모양을 고릅니다.">
            <Seg
              label="전이"
              value={o.edge}
              onChange={(v: EdgeChoice) => set({ edge: v })}
              items={[{ v: 'auto', text: '화면과 같게' }, { v: 'square', text: '직각' }, { v: 'slope', text: '사선' }]}
            />
          </Field>
          <div className="ex-checks">
            <Check checked={o.grid} onChange={(v) => set({ grid: v })} tip="사이클 경계에 옅은 세로선을 긋습니다.">
              사이클 격자
            </Check>
            <Check checked={o.names} onChange={(v) => set({ names: v })} tip="왼쪽에 이름 열을 넣습니다.">
              이름 열
            </Check>
            <Check checked={o.selectedOnly && !!pick} disabled={!pick} onChange={(v) => set({ selectedOnly: v })} tip={pick ? '선택한 행만 내보냅니다.' : '파형에서 칸을 선택하면 쓸 수 있습니다.'}>
              선택한 행만
            </Check>
          </div>
          <Field label="사이클 범위" tip="내보낼 사이클을 번호로 정합니다.">
            <div className="ex-pair">
              <NumInput label="시작 사이클" value={o.from} placeholder="0" min={0} max={Math.max(0, doc.cycles - 1)} onCommit={(n) => set({ from: n })} />
              <span className="ex-dash">~</span>
              <NumInput label="끝 사이클" value={o.to} placeholder={String(Math.max(0, doc.cycles - 1))} min={0} max={Math.max(0, doc.cycles - 1)} onCommit={(n) => set({ to: n })} />
              {!full && (
                <button type="button" className="ex-reset" title="전체 범위로 되돌립니다" onClick={() => set({ from: null, to: null })}>
                  전체
                </button>
              )}
            </div>
          </Field>
          <div className="ex-two">
            <Field label="사이클 폭" tip="한 사이클의 가로 길이입니다. 비우면 화면과 같습니다.">
              <label className="ex-unit">
                <NumInput label="사이클 폭" value={o.cycleW} placeholder={String(Math.round(zoom))} min={CYCLE_W_MIN} max={CYCLE_W_MAX} onCommit={(n) => set({ cycleW: n })} />
                <span>px</span>
              </label>
            </Field>
            <Field label="여백" tip="그림 둘레의 빈 공간입니다.">
              <label className="ex-unit">
                <NumInput label="여백" value={o.padding} min={PAD_MIN} max={PAD_MAX} onCommit={(n) => set({ padding: n ?? 16 })} />
                <span>px</span>
              </label>
            </Field>
          </div>
          <Field label="제목">
            <input className="ex-text" value={o.title} maxLength={120} aria-label="제목" onChange={(e) => set({ title: e.target.value })} />
          </Field>
          <Field label="설명">
            <input className="ex-text" value={o.caption} maxLength={200} aria-label="설명" onChange={(e) => set({ caption: e.target.value })} />
          </Field>
        </div>
      </div>
    </Dialog>
  )
}
