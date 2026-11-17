/**
 * VCD 보기 화면. 편집 화면 위를 덮는 전체 창이고, 돌아가기를 누르면 편집 문서는 그대로 남아 있다.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  FolderOpen,
  FloppyDisk,
  FrameCorners,
  MagnifyingGlassMinus,
  MagnifyingGlassPlus,
  Selection as SelectionIcon,
  SidebarSimple,
  Table,
  X,
} from '@phosphor-icons/react'
import type { WaveDoc } from '../core/model'
import { WindowControls } from '../app/WindowControls'
import { VcdFile, type LoadJob, type VcdSource } from './client'
import type { IndexResult, ParseProgress, TrackData, VcdHeader } from './types'
import { type WaveViewerHandle, WaveViewer, newVid } from './WaveViewer'
import { SignalPicker } from './SignalPicker'
import { RegionPanel } from './RegionPanel'
import { ImportDialog, importWindows } from './ImportDialog'
import { type ShownRow, type VcdMarker, type VcdRegion, defaultVars, deserializeSession, resolveRows, serializeSession, sessionFileName } from './session'
import { type VecRadix, formatTime } from './query'
import { pickSessionText, saveSessionText } from './files'
import { useVcdControl } from './useVcdControl'
import { useT } from '../i18n/react'
import '../ui/vcd.css'

export interface VcdScreenProps {
  source: VcdSource
  onBack: () => void
  /** 가져온 문서를 편집기에 넘긴다 */
  onImport: (doc: WaveDoc, name: string) => void
}

function formatBytes(n: number): string {
  if (n >= 1 << 30) return `${(n / (1 << 30)).toFixed(1)} GB`
  if (n >= 1 << 20) return `${(n / (1 << 20)).toFixed(n >= 100 << 20 ? 0 : 1)} MB`
  return `${Math.max(1, Math.round(n / 1024))} KB`
}

function compact(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}k`
  return String(n)
}

export function VcdScreen({ source, onBack, onImport }: VcdScreenProps) {
  const t = useT()
  const [header, setHeader] = useState<VcdHeader | null>(null)
  const [index, setIndex] = useState<IndexResult | null>(null)
  const [progress, setProgress] = useState<ParseProgress | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tracks, setTracks] = useState<Map<number, TrackData>>(() => new Map())
  const [pending, setPending] = useState<Set<number>>(() => new Set())
  const [loadProgress, setLoadProgress] = useState<number | null>(null)
  const [rows, setRows] = useState<ShownRow[]>([])
  const [regions, setRegions] = useState<VcdRegion[]>([])
  const [markers, setMarkers] = useState<VcdMarker[]>([])
  const [selectedRegion, setSelectedRegion] = useState<string | null>(null)
  const [radix, setRadix] = useState<VecRadix>('hex')
  const [showPicker, setShowPicker] = useState(true)
  // 좁은 창에서는 구간 목록을 접어 두고 파형에 폭을 준다
  const [showRegions, setShowRegions] = useState(() => window.innerWidth >= 1180)
  const [importing, setImporting] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const viewer = useRef<WaveViewerHandle>(null)
  const fileRef = useRef<VcdFile | null>(null)
  const queue = useRef<number[]>([])
  const running = useRef<LoadJob | null>(null)
  const tracksRef = useRef(tracks)
  tracksRef.current = tracks
  const headerRef = useRef<VcdHeader | null>(null)
  headerRef.current = header

  const flash = useCallback((msg: string) => {
    setToast(msg)
    window.setTimeout(() => setToast((t) => (t === msg ? null : t)), 2400)
  }, [])

  /* ── 파일 열기: 헤더는 바로, 색인은 뒤에서 ── */
  const seeded = useRef(false)
  useEffect(() => {
    seeded.current = false
    setRows([])
    const f = new VcdFile(source, {
      onHeader: (h) => setHeader(h),
      onProgress: (p) => setProgress(p),
      onIndex: (r) => {
        setIndex(r)
        setProgress(null)
      },
      onError: (m) => setError(m),
    })
    fileRef.current = f
    return () => {
      f.dispose()
      fileRef.current = null
      running.current?.cancel()
    }
  }, [source])

  /* ── 신호 불러오기: 한 번에 한 작업. 그동안 고른 신호는 모아 두었다가 이어서 읽는다. ── */
  const pump = useCallback(() => {
    const f = fileRef.current
    const h = headerRef.current
    if (!f || !h || running.current || queue.current.length === 0) return
    const vars = [...new Set(queue.current)]
    queue.current = []
    const stores = new Set(vars.map((v) => h.vars[v]!.store))
    setPending((prev) => new Set([...prev, ...stores]))
    setLoadProgress(0)
    const job = f.load(vars, (p) => setLoadProgress(p.total ? p.bytes / p.total : 0))
    running.current = job
    job.promise.then(
      (got) => {
        running.current = null
        setTracks((prev) => new Map([...prev, ...got]))
        setPending((prev) => {
          const next = new Set(prev)
          stores.forEach((s) => next.delete(s))
          return next
        })
        setLoadProgress(null)
        pump()
      },
      (err: Error) => {
        running.current = null
        setPending((prev) => {
          const next = new Set(prev)
          stores.forEach((s) => next.delete(s))
          return next
        })
        setLoadProgress(null)
        if (err.message !== 'cancelled') setError(err.message)
      },
    )
  }, [])

  const addVars = useCallback(
    (vars: number[]) => {
      const h = headerRef.current
      if (!h || vars.length === 0) return
      setRows((prev) => {
        const have = new Set(prev.map((r) => r.varIndex))
        const add = vars.filter((v) => !have.has(v) && h.vars[v]).map((v) => ({ id: newVid('r'), varIndex: v, color: null, radix: null }))
        return [...prev, ...add]
      })
      const need = vars.filter((v) => h.vars[v] && !tracksRef.current.has(h.vars[v]!.store))
      if (need.length) {
        queue.current.push(...need)
        pump()
      }
    },
    [pump],
  )

  const cancelLoad = () => {
    running.current?.cancel()
    running.current = null
    queue.current = []
    setLoadProgress(null)
    setRows((prev) => prev.filter((r) => !pending.has(headerRef.current?.vars[r.varIndex]?.store ?? -1)))
    setPending(new Set())
  }

  /* ── 처음 열면 눈에 띄는 신호부터 보여 준다. 다 지우면 안내 문구가 나온다. ── */
  useEffect(() => {
    if (!header || seeded.current) return
    seeded.current = true
    addVars(defaultVars(header))
  }, [header, addVars])

  /* ── 구간 길이 ── */
  const range = useMemo(() => {
    let end = index?.endTime ?? 0
    if (!index) for (const t of tracks.values()) if (t.n) end = Math.max(end, t.times[t.n - 1]!)
    const start = index?.firstTime ?? 0
    return { start, end: Math.max(end, start + 1) }
  }, [index, tracks])

  const shownVars = useMemo(() => new Set(rows.map((r) => r.varIndex)), [rows])
  const secondsPerTick = header?.timescale.seconds ?? 1e-9

  /* ── 세션 ── */
  const saveSession = async () => {
    if (!header) return
    const v = viewer.current?.getView() ?? null
    const text = serializeSession({
      header,
      file: { name: source.name, size: source.size, path: source.path },
      radix,
      rows,
      regions,
      markers,
      view: v,
    })
    try {
      if (await saveSessionText(text, sessionFileName(source.name))) flash(t('vcd.session.saved'))
    } catch (e) {
      setError(t('vcd.session.saveFailed', { detail: e instanceof Error ? e.message : String(e) }))
    }
  }

  /** 세션 글을 화면에 적용한다. 읽을 수 없으면 null, 아니면 못 찾은 신호 수 */
  const applySessionText = (text: string): { missing: number } | null => {
    const h = headerRef.current
    if (!h) return null
    const s = deserializeSession(text)
    if (!s) return null
    const resolved = resolveRows(h, s.rows, () => newVid('r'))
    setRadix(s.radix)
    setRegions(s.regions.map((r) => ({ ...r, id: newVid('g') })))
    setMarkers(s.markers.map((t) => ({ id: newVid('m'), t })))
    setSelectedRegion(null)
    setRows(resolved.rows)
    const need = resolved.rows.map((r) => r.varIndex).filter((v) => !tracksRef.current.has(h.vars[v]!.store))
    queue.current.push(...need)
    pump()
    if (s.view) viewer.current?.setView(s.view.t0, s.view.t1)
    return { missing: resolved.missing }
  }

  const openSession = async () => {
    if (!headerRef.current) return
    const text = await pickSessionText()
    if (text === null) return
    const r = applySessionText(text)
    if (!r) {
      setError(t('vcd.session.readFailed'))
      return
    }
    flash(r.missing ? t('vcd.session.missing', { n: r.missing }) : t('vcd.session.loaded'))
  }

  /* ── 구간으로 확대: 고른 구간, 없으면 마지막 표지 둘 사이 ── */
  const selection = useMemo(() => {
    const r = regions.find((x) => x.id === selectedRegion)
    if (r) return { t0: r.t0, t1: r.t1 }
    if (markers.length >= 2) {
      const a = markers[markers.length - 2]!.t
      const b = markers[markers.length - 1]!.t
      return { t0: Math.min(a, b), t1: Math.max(a, b) }
    }
    return null
  }, [regions, selectedRegion, markers])

  const [importWindowsList, setImportWindows] = useState<ReturnType<typeof importWindows>>([])
  const openImport = () => {
    const v = viewer.current?.getView() ?? { t0: range.start, t1: range.end }
    setImportWindows(importWindows(regions, markers, v, selectedRegion))
    setImporting(true)
  }

  const rowsRef = useRef(rows)
  rowsRef.current = rows
  const errorRef = useRef(error)
  errorRef.current = error
  useVcdControl({
    source,
    header,
    index,
    rows,
    regions,
    markers,
    radix,
    tracks,
    range,
    viewer,
    addVars,
    setRows: (fn) => setRows(fn),
    setRegions,
    setMarkers,
    setRadix,
    applySession: applySessionText,
    error: () => errorRef.current,
  })

  const pct = progress && progress.total ? Math.min(100, Math.round((progress.bytes / progress.total) * 100)) : null
  const base = source.name.replace(/\.vcd$/i, '')

  return (
    <div className="vcd-screen">
      <header className="topbar" data-tauri-drag-region>
        <div className="brand" data-tauri-drag-region>
          <img src="/logo.svg" alt="" width={18} height={18} draggable={false} data-tauri-drag-region />
          <span data-tauri-drag-region>Waveformer</span>
        </div>
        <div className="doc-title" data-tauri-drag-region title={source.path ?? source.name}>
          <span className="doc-name" data-tauri-drag-region>
            {source.name}
          </span>
        </div>
        <div className="drag-fill" data-tauri-drag-region />
        <WindowControls />
      </header>

      <div className="toolbar">
        <button type="button" className="tb-text" title={t('vcd.backTip')} onClick={onBack}>
          <ArrowLeft size={16} /> {t('vcd.back')}
        </button>
        <div className="tb-sep" />
        <button
          type="button"
          className={`tb-btn${showPicker ? ' on' : ''}`}
          title={t('vcd.signalListTip')}
          aria-label={t('vcd.signalList')}
          aria-pressed={showPicker}
          onClick={() => setShowPicker((v) => !v)}
        >
          <SidebarSimple size={17} />
        </button>
        <div className="tb-group">
          <button type="button" className="tb-btn" title={t('vcd.fitTip')} aria-label={t('vcd.fit')} onClick={() => viewer.current?.fit()}>
            <FrameCorners size={17} />
          </button>
          <button
            type="button"
            className="tb-btn"
            title={t('vcd.zoomRegionTip')}
            aria-label={t('vcd.zoomRegion')}
            disabled={!selection}
            onClick={() => selection && viewer.current?.zoomTo(selection.t0, selection.t1)}
          >
            <SelectionIcon size={17} />
          </button>
          <button type="button" className="tb-btn" title={t('vcd.zoomOutTip')} aria-label={t('vcd.zoomOut')} onClick={() => viewer.current?.zoomBy(1 / 2)}>
            <MagnifyingGlassMinus size={17} />
          </button>
          <button type="button" className="tb-btn" title={t('vcd.zoomInTip')} aria-label={t('vcd.zoomIn')} onClick={() => viewer.current?.zoomBy(2)}>
            <MagnifyingGlassPlus size={17} />
          </button>
        </div>
        <div className="tb-sep" />
        <div className="seg" role="group" aria-label={t('vcd.busBase')}>
          {(['hex', 'dec', 'bin'] as VecRadix[]).map((r) => (
            <button
              key={r}
              type="button"
              className={radix === r ? 'on' : ''}
              aria-pressed={radix === r}
              title={t(`vcd.radix.${r}Tip`)}
              onClick={() => setRadix(r)}
            >
              {t(`vcd.radix.${r}`)}
            </button>
          ))}
        </div>
        <div className="tb-sep" />
        <div className="tb-group">
          <button type="button" className="tb-btn" title={t('vcd.saveViewTip')} aria-label={t('vcd.saveView')} disabled={!header} onClick={() => void saveSession()}>
            <FloppyDisk size={17} />
          </button>
          <button type="button" className="tb-btn" title={t('vcd.loadViewTip')} aria-label={t('vcd.loadView')} disabled={!header} onClick={() => void openSession()}>
            <FolderOpen size={17} />
          </button>
        </div>
        <div className="tb-fill" />
        <div className="vcd-status">
          {loadProgress !== null ? (
            <>
              <span>{t('vcd.loadingSignals', { pct: Math.round(loadProgress * 100) })}</span>
              <button type="button" className="icon-btn" title={t('vcd.stopLoading')} aria-label={t('vcd.stopLoading')} onClick={cancelLoad}>
                <X size={13} />
              </button>
            </>
          ) : pct !== null ? (
            <span>{t('vcd.reading', { pct })}</span>
          ) : index ? (
            <span className="vcd-stats">
              {t('vcd.stats', { vars: header?.vars.length.toLocaleString() ?? '0', changes: compact(index.changes), time: formatTime(index.endTime, secondsPerTick) })}
            </span>
          ) : header ? (
            <span>{t('vcd.readingPlain')}</span>
          ) : null}
          <span className="vcd-size">{formatBytes(source.size)}</span>
        </div>
        <button
          type="button"
          className="tb-text"
          title={t('vcd.importTip')}
          disabled={!header || rows.length === 0}
          onClick={openImport}
        >
          <Table size={16} /> {t('vcd.importButton')}
        </button>
        <button
          type="button"
          className={`tb-btn${showRegions ? ' on' : ''}`}
          title={t('vcd.regionListTip')}
          aria-label={t('vcd.regionList')}
          aria-pressed={showRegions}
          onClick={() => setShowRegions((v) => !v)}
        >
          <SidebarSimple size={17} mirrored />
        </button>
      </div>
      {progress && progress.total > 0 ? (
        <div className="vcd-bar" aria-hidden="true">
          <div style={{ width: `${(progress.bytes / progress.total) * 100}%` }} />
        </div>
      ) : null}

      <div className="vcd-body">
        {showPicker && header ? (
          <aside className="vcd-side">
            <SignalPicker header={header} counts={index?.counts ?? null} shownVars={shownVars} onAdd={addVars} />
          </aside>
        ) : null}
        <main className="vcd-main">
          {header ? (
            <WaveViewer
              ref={viewer}
              header={header}
              tracks={tracks}
              pending={pending}
              range={range}
              rows={rows}
              radix={radix}
              regions={regions}
              markers={markers}
              selectedRegion={selectedRegion}
              onRows={setRows}
              onRegions={setRegions}
              onMarkers={setMarkers}
              onSelectRegion={setSelectedRegion}
            />
          ) : (
            <div className="vcd-wait">{error ? '' : t('vcd.waitHeader')}</div>
          )}
        </main>
        {showRegions && header ? (
          <aside className="vcd-side right">
            <RegionPanel
              regions={regions}
              markers={markers}
              selected={selectedRegion}
              secondsPerTick={secondsPerTick}
              onRegions={setRegions}
              onMarkers={setMarkers}
              onSelect={setSelectedRegion}
              onJump={(a, b) => viewer.current?.zoomTo(a, b)}
            />
          </aside>
        ) : null}
      </div>

      {error ? (
        <div className="vcd-error" role="alert">
          <span>{error === t('vcd.err.header') ? t('vcd.errHeader') : error}</span>
          <button type="button" className="icon-btn" title={t('common.close')} aria-label={t('common.close')} onClick={() => setError(null)}>
            <X size={13} />
          </button>
        </div>
      ) : null}
      {importing && header ? (
        <ImportDialog
          header={header}
          tracks={tracks}
          rows={rows}
          markers={markers}
          windows={importWindowsList}
          fileName={source.name}
          onClose={() => setImporting(false)}
          onImport={(doc) => {
            setImporting(false)
            onImport(doc, `${base}.json`)
          }}
        />
      ) : null}
      {toast ? <div className="toast">{toast}</div> : null}
    </div>
  )
}
