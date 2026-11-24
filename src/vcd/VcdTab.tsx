/**
 * A VCD file as an editor tab. It lives in the editor's layout: the format bar row, the name column and wave area,
 * the overview strip and the status bar are the editor's own; only the waveform is the fast canvas viewer
 * (WaveViewer) because a dump of hundreds of MB cannot go through the document model. A VCD tab is always in
 * view mode. Tabs stay mounted while hidden, so switching back is instant and nothing is parsed twice.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Eye, Plus, SidebarSimple, Table, Tag, Waveform, X } from '@phosphor-icons/react'
import type { ValueMap, WaveDoc } from '../core/model'
import { ValueMapDialog } from '../app/ValueMapDialog'
import { Floating } from '../app/Floating'
import { Keyboard } from '@phosphor-icons/react'
import { DensityControl } from '../app/edit/FormatBar'
import { useRowHeight } from '../app/shell/settings'
import { registerViewControl, createViewStore as createEditorViewStore } from '../app/viewControl'
import { zoomPercent } from '../app/shell/viewPrefs'
import type { VcdTabInfo } from '../app/tabs/tabsState'
import { VcdFile, type LoadJob, type VcdSource } from './client'
import type { IndexResult, ParseProgress, TrackData, VcdHeader } from './types'
import { type WaveViewerHandle, WaveViewer, newVid } from './WaveViewer'
import { SignalPicker } from './SignalPicker'
import { RegionPanel } from './RegionPanel'
import { ImportDialog, importWindows } from './ImportDialog'
import { VcdOverview, createViewStore } from './VcdOverview'
import { RULER_H } from './render'
import { type ShownRow, type VcdMarker, type VcdRegion, defaultVars, deserializeSession, resolveRows, serializeSession, sessionFileName } from './session'
import { type VecRadix, formatTime } from './query'
import { pickSessionText, pickVcd, saveSessionText } from './files'
import { useVcdControl } from './useVcdControl'
import { registerVcdActions, setVcdUi } from './vcdUi'
import { useT } from '../i18n/react'
import '../ui/vcd.css'

export interface VcdTabProps {
  tabId: string
  /** the tab is the one on screen */
  active: boolean
  info: VcdTabInfo
  /** the file; null when it must be picked again (after a restart in the browser, or a moved file) */
  source: VcdSource | null
  /** the overview strip is on */
  overview: boolean
  onSession: (json: string) => void
  /** an imported range becomes a new editor tab */
  onImport: (doc: WaveDoc, name: string) => void
  onRelink: (s: VcdSource) => void
  onShortcuts: () => void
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

export function VcdTab(props: VcdTabProps) {
  const { active, info, source, overview } = props
  const t = useT()
  const rowH = useRowHeight()
  const rowHRef = useRef(rowH)
  rowHRef.current = rowH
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
  const [valueMaps, setValueMaps] = useState<ValueMap[]>([])
  const [mapDialog, setMapDialog] = useState<{ initial: string | null } | null>(null)
  const [panelOpen, setPanelOpen] = useState(false)
  const [picker, setPicker] = useState<{ x: number; y: number } | null>(null)
  const [importing, setImporting] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const [restored, setRestored] = useState(false)
  const rowsRef = useRef<ShownRow[]>([])
  rowsRef.current = rows
  const viewer = useRef<WaveViewerHandle>(null)
  const viewStore = useMemo(() => createViewStore(), [])
  const fileRef = useRef<VcdFile | null>(null)
  const queue = useRef<number[]>([])
  const running = useRef<LoadJob | null>(null)
  const tracksRef = useRef(tracks)
  tracksRef.current = tracks
  const headerRef = useRef<VcdHeader | null>(null)
  headerRef.current = header
  const initialSession = useRef(info.session)

  const flash = useCallback((msg: string) => {
    setToast(msg)
    window.setTimeout(() => setToast((x) => (x === msg ? null : x)), 2400)
  }, [])

  /* ── open the file: the header at once, the index in the background ── */
  const seeded = useRef(false)
  useEffect(() => {
    if (!source) return
    seeded.current = false
    setRows([])
    setValueMaps([])
    setHeader(null)
    setIndex(null)
    setError(null)
    setTracks(new Map())
    setRestored(false)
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
      running.current = null
      queue.current = []
    }
  }, [source])

  /* ── load signals: one job at a time; picks made meanwhile are queued ── */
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
        const add = vars.filter((v) => !have.has(v) && h.vars[v]).map((v) => ({ id: newVid('r'), varIndex: v, color: null, radix: null, analog: null, colorByValue: false, mapId: null }))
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

  /** Apply a saved view session to the screen. null when the text is not a session, else how many signals were missing. */
  const applySessionText = useCallback(
    (text: string): { missing: number } | null => {
      const h = headerRef.current
      if (!h) return null
      const s = deserializeSession(text)
      if (!s) return null
      const resolved = resolveRows(h, s.rows, () => newVid('r'))
      setRadix(s.radix)
      setValueMaps(s.valueMaps ?? [])
      setRegions(s.regions.map((r) => ({ ...r, id: newVid('g') })))
      setMarkers(s.markers.map((m) => ({ id: newVid('m'), t: m })))
      setSelectedRegion(null)
      setRows(resolved.rows)
      const need = resolved.rows.map((r) => r.varIndex).filter((v) => !tracksRef.current.has(h.vars[v]!.store))
      queue.current.push(...need)
      pump()
      if (s.view) viewer.current?.setView(s.view.t0, s.view.t1)
      return { missing: resolved.missing }
    },
    [pump],
  )

  /* ── first open: the saved session if the tab has one, otherwise the signals that stand out ── */
  useEffect(() => {
    if (!header || seeded.current) return
    seeded.current = true
    const saved = initialSession.current
    if (!(saved && applySessionText(saved))) addVars(defaultVars(header))
    setRestored(true)
  }, [header, addVars, applySessionText])

  /* ── time range ── */
  const range = useMemo(() => {
    let end = index?.endTime ?? 0
    if (!index) for (const tk of tracks.values()) if (tk.n) end = Math.max(end, tk.times[tk.n - 1]!)
    const start = index?.firstTime ?? 0
    return { start, end: Math.max(end, start + 1) }
  }, [index, tracks])

  const secondsPerTick = header?.timescale.seconds ?? 1e-9
  const shownVars = useMemo(() => new Set(rows.map((r) => r.varIndex)), [rows])
  const trackList = useMemo(() => rows.map((r) => header?.vars[r.varIndex]?.store ?? null), [rows, header])

  /* ── session ── */
  const makeSession = useCallback((): string | null => {
    const h = headerRef.current
    if (!h || !source) return null
    return serializeSession({
      header: h,
      file: { name: source.name, size: source.size, path: source.path },
      radix,
      rows,
      valueMaps,
      regions,
      markers,
      view: viewer.current?.getView() ?? null,
    })
  }, [source, radix, rows, valueMaps, regions, markers])
  const makeSessionRef = useRef(makeSession)
  makeSessionRef.current = makeSession

  const lastSent = useRef<string | null>(info.session)
  const emit = useCallback(() => {
    const text = makeSessionRef.current()
    if (text === null || text === lastSent.current) return
    lastSent.current = text
    props.onSession(text)
  }, [props])
  const emitRef = useRef(emit)
  emitRef.current = emit
  useEffect(() => {
    if (!restored) return
    const id = window.setTimeout(() => emitRef.current(), 500)
    return () => window.clearTimeout(id)
  }, [restored, rows, valueMaps, regions, markers, radix])
  // the visible range is part of the session too; coalesce moves
  useEffect(() => {
    if (!restored) return
    let id = 0
    const off = viewStore.subscribe(() => {
      window.clearTimeout(id)
      id = window.setTimeout(() => emitRef.current(), 700)
    })
    return () => {
      window.clearTimeout(id)
      off()
    }
  }, [restored, viewStore])

  const saveSessionFile = useCallback(async () => {
    const text = makeSessionRef.current()
    if (text === null || !source) return
    try {
      if (await saveSessionText(text, sessionFileName(source.name))) flash(t('vcd.session.saved'))
    } catch (e) {
      setError(t('vcd.session.saveFailed', { detail: e instanceof Error ? e.message : String(e) }))
    }
  }, [source, flash, t])

  const loadSessionFile = useCallback(async () => {
    if (!headerRef.current) return
    const text = await pickSessionText()
    if (text === null) return
    const r = applySessionText(text)
    if (!r) {
      setError(t('vcd.session.readFailed'))
      return
    }
    flash(r.missing ? t('vcd.session.missing', { n: r.missing }) : t('vcd.session.loaded'))
  }, [applySessionText, flash, t])

  /* ── zoom to the selected region, or between the last two markers ── */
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
  const selectionRef = useRef(selection)
  selectionRef.current = selection

  /* ── what the toolbar and the shortcuts reach while this tab is in front ── */
  const rangeRef = useRef(range)
  rangeRef.current = range
  const publishUi = useCallback(() => {
    const v = viewer.current?.getView()
    const r = rangeRef.current
    const spanAll = Math.max(1, r.end - r.start)
    const pct = v && v.t1 > v.t0 ? zoomPercent((spanAll / (v.t1 - v.t0)) * 48, 48) : '100%'
    setVcdUi({ pct, canZoomSelection: selectionRef.current !== null, contentH: RULER_H + rowsRef.current.length * rowHRef.current + 52 })
  }, [])
  const onViewChange = useCallback(() => {
    const v = viewer.current?.getView() ?? null
    viewStore.set(v)
    if (active) publishUi()
  }, [viewStore, active, publishUi])
  useEffect(() => {
    if (active) publishUi()
  }, [active, selection, range, rows.length, rowH, publishUi])

  useEffect(() => {
    if (!active) return
    const store = createEditorViewStore()
    registerViewControl({
      store,
      zoomBy: (f) => viewer.current?.zoomBy(f),
      fit: () => viewer.current?.fit(),
      actual: () => viewer.current?.fit(),
      zoomToCycles: () => undefined,
      zoomToSelection: () => {
        const s = selectionRef.current
        if (!s) return false
        viewer.current?.zoomTo(s.t0, s.t1)
        return true
      },
      panBy: () => undefined,
      home: () => undefined,
      end: () => undefined,
      back: () => undefined,
      forward: () => undefined,
      centerOn: () => undefined,
      setLeft: () => undefined,
      setView: () => undefined,
      noteView: () => undefined,
      getView: () => ({ zoom: 48, left: 0 }),
    })
    registerVcdActions({ saveSession: saveSessionFile, loadSession: loadSessionFile, ready: () => headerRef.current !== null })
    return () => {
      registerViewControl(null)
      registerVcdActions(null)
      setVcdUi(null)
    }
  }, [active, saveSessionFile, loadSessionFile])

  /* ── import a range as a new editor tab ── */
  const [importWindowsList, setImportWindows] = useState<ReturnType<typeof importWindows>>([])
  const openImport = () => {
    const v = viewer.current?.getView() ?? { t0: range.start, t1: range.end }
    setImportWindows(importWindows(regions, markers, v, selectedRegion))
    setImporting(true)
  }

  const errorRef = useRef(error)
  errorRef.current = error
  useVcdControl({
    source: source ?? { name: info.name, size: info.size, path: info.path },
    header,
    index,
    rows,
    valueMaps,
    setValueMaps: (fn) => setValueMaps(fn),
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
    active,
  })

  const addRegionAtView = () => {
    const v = viewer.current?.getView()
    if (!v) return
    const mid = (v.t0 + v.t1) / 2
    const half = (v.t1 - v.t0) * 0.05
    const used = new Set(regions.map((r) => r.color))
    const keys = ['yellow', 'green', 'blue', 'pink', 'orange', 'violet'] as const
    const color = keys.find((k) => !used.has(k)) ?? keys[regions.length % keys.length]!
    const region: VcdRegion = { id: newVid('g'), t0: Math.max(range.start, mid - half), t1: Math.min(range.end, mid + half), color, label: '' }
    setRegions((prev) => [...prev, region])
    setSelectedRegion(region.id)
  }
  const addMarkerAtView = () => {
    const v = viewer.current?.getView()
    if (!v) return
    setMarkers((prev) => [...prev, { id: newVid('m'), t: Math.round((v.t0 + v.t1) / 2) }])
  }

  const pct = progress && progress.total ? Math.min(100, Math.round((progress.bytes / progress.total) * 100)) : null
  const base = (source?.name ?? info.name).replace(/\.vcd$/i, '')
  const spanText = header ? formatTime(range.end - range.start, secondsPerTick) : ''

  const relink = async () => {
    const s = await pickVcd()
    if (s) props.onRelink(s)
  }

  return (
    <div className={`vcdtab${active ? ' on' : ''}`} style={{ display: active ? 'contents' : 'none' }}>
      <div className="fmtbar" role="toolbar" aria-label={t('fb.bar')}>
        <div className="fb-item">
          <span className="fb-label">{t('vcd.fmt.radix')}</span>
          <div className="seg fb-seg" role="group" aria-label={t('vcd.busBase')}>
            {(['hex', 'dec', 'bin'] as VecRadix[]).map((r) => (
              <button key={r} type="button" className={radix === r ? 'on' : ''} aria-pressed={radix === r} title={t(`vcd.radix.${r}Tip`)} disabled={!header} onClick={() => setRadix(r)}>
                {t(`vcd.radix.${r}`)}
              </button>
            ))}
          </div>
        </div>
        <span className="fb-sep" aria-hidden="true" />
        <div className="fb-item">
          <DensityControl t={t} />
        </div>
        <span className="fb-sep" aria-hidden="true" />
        <div className="fb-item">
          <button type="button" className="fb-btn" title={t('vm.tip')} disabled={!header} onClick={() => setMapDialog({ initial: null })}>
            <Tag size={14} /> {t('vm.label')}
          </button>
        </div>
        <span className="fb-sep" aria-hidden="true" />
        <div className="fb-item">
          <button type="button" className="fb-btn" title={t('vcd.fmt.addRegionTip')} disabled={!header} onClick={addRegionAtView}>
            <Plus size={12} weight="bold" /> {t('vcd.fmt.addRegion')}
          </button>
          <button type="button" className="fb-btn" title={t('vcd.fmt.addMarkerTip')} disabled={!header} onClick={addMarkerAtView}>
            <Plus size={12} weight="bold" /> {t('vcd.fmt.addMarker')}
          </button>
        </div>
        <div className="fb-fill" />
        <div className="fb-item">
          <button type="button" className="fb-btn" title={t('vcd.importTip')} disabled={!header || rows.length === 0} onClick={openImport}>
            <Table size={14} /> {t('vcd.importButton')}
          </button>
          <button type="button" className={`fb-btn${panelOpen ? ' on' : ''}`} title={t('vcd.regionListTip')} aria-pressed={panelOpen} onClick={() => setPanelOpen((v) => !v)}>
            <SidebarSimple size={14} mirrored /> {t('vcd.fmt.counts', { r: regions.length, m: markers.length })}
          </button>
        </div>
      </div>

      <main className={`editor${overview && header ? ' has-overview' : ''}${panelOpen ? ' has-rpane' : ''}`} style={panelOpen ? ({ '--src-w': '272px' } as React.CSSProperties) : undefined}>
        {!source ? (
          <div className="vcd-relink">
            <Waveform size={28} />
            <div className="vcd-relink-title">{t('vcd.relink.title')}</div>
            <div className="vcd-relink-body">{t('vcd.relink.body', { name: info.name })}</div>
            <button type="button" className="btn primary" onClick={() => void relink()}>
              {t('vcd.relink.pick')}
            </button>
          </div>
        ) : header ? (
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
            rowH={rowH}
            valueMaps={valueMaps}
            onOpenValueMaps={(id) => setMapDialog({ initial: id ?? null })}
            fileName={base}
            spanText={spanText}
            onPickSignals={setPicker}
            onRows={setRows}
            onRegions={setRegions}
            onMarkers={setMarkers}
            onSelectRegion={setSelectedRegion}
            onViewChange={onViewChange}
          />
        ) : (
          <div className="vcd-wait">{error ? '' : t('vcd.waitHeader')}</div>
        )}
        {overview && header ? (
          <VcdOverview
            store={viewStore}
            range={range}
            tracks={tracks}
            trackList={trackList}
            regions={regions}
            markers={markers}
            secondsPerTick={secondsPerTick}
            setView={(a, b) => viewer.current?.setView(a, b)}
          />
        ) : null}
        {panelOpen && header ? (
          <aside className="src-pane vcd-rpane">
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
      </main>

      <footer className="statusbar">
        <span className="status-tool status-tool-select">
          <Waveform size={12} weight="bold" />
          VCD
        </span>
        <span className="status-hint" title={t('hint.vcd')}>
          {t('hint.vcd')}
        </span>
        <button type="button" className="status-btn" title={t('status.shortcutsTip')} onClick={props.onShortcuts}>
          <Keyboard size={14} />
          {t('status.shortcuts')}
        </button>
        <span className="status-sep" />
        <span className="status-meta">
          {loadProgress !== null ? (
            <span className="status-chip static">
              {t('vcd.loadingSignals', { pct: Math.round(loadProgress * 100) })}
              <button type="button" className="icon-btn vcd-stop" title={t('vcd.stopLoading')} aria-label={t('vcd.stopLoading')} onClick={cancelLoad}>
                <X size={11} />
              </button>
            </span>
          ) : pct !== null ? (
            <span className="status-chip static">{t('vcd.reading', { pct })}</span>
          ) : index ? (
            <span className="status-chip static">{t('vcd.stats', { vars: header?.vars.length.toLocaleString() ?? '0', changes: compact(index.changes), time: formatTime(index.endTime, secondsPerTick) })}</span>
          ) : header ? (
            <span className="status-chip static">{t('vcd.readingPlain')}</span>
          ) : null}
          <span className="status-chip static">{formatBytes(source?.size ?? info.size)}</span>
          <span className="status-chip view-pill static" title={t('status.viewModeVcdTip')}>
            <Eye size={12} weight="bold" />
            {t('status.viewMode')}
          </span>
        </span>
      </footer>
      {progress && progress.total > 0 ? (
        <div className="vcd-bar" aria-hidden="true">
          <div style={{ width: `${(progress.bytes / progress.total) * 100}%` }} />
        </div>
      ) : null}

      {picker && header ? (
        <Floating x={picker.x} y={picker.y} onClose={() => setPicker(null)} className="vcd-picker">
          <div className="vcd-picker-title">{t('vcd.picker.title')}</div>
          <div className="vcd-picker-body">
            <SignalPicker header={header} counts={index?.counts ?? null} shownVars={shownVars} onAdd={addVars} />
          </div>
        </Floating>
      ) : null}
      {error && active ? (
        <div className="vcd-error" role="alert">
          <span>{error === t('vcd.err.header') ? t('vcd.errHeader') : error}</span>
          <button type="button" className="icon-btn" title={t('common.close')} aria-label={t('common.close')} onClick={() => setError(null)}>
            <X size={13} />
          </button>
        </div>
      ) : null}
      {importing && header && active ? (
        <ImportDialog
          header={header}
          tracks={tracks}
          rows={rows}
          markers={markers}
          windows={importWindowsList}
          fileName={source?.name ?? info.name}
          onClose={() => setImporting(false)}
          onImport={(doc) => {
            setImporting(false)
            props.onImport(doc, `${base}.json`)
          }}
        />
      ) : null}
      {mapDialog && header && active ? (
        <ValueMapDialog
          maps={valueMaps}
          rows={rows.filter((r) => header.vars[r.varIndex]?.kind === 'vec').map((r) => ({ id: r.id, name: header.vars[r.varIndex]!.name, mapId: r.mapId ?? null }))}
          initialId={mapDialog.initial}
          onClose={() => setMapDialog(null)}
          onApply={(maps, assign) => {
            setMapDialog(null)
            setValueMaps(maps)
            setRows((prev) => prev.map((r) => (r.id in assign ? { ...r, mapId: assign[r.id] ?? null } : r)))
          }}
        />
      ) : null}
      {toast && active ? <div className="toast">{toast}</div> : null}
    </div>
  )
}

