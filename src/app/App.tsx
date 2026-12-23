import { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react'
import { FitTracker } from './shell/fitState'
import { flushSync } from 'react-dom'
import { Eye, Waveform } from '@phosphor-icons/react'
import { TOOL_EDIT, TOOL_MARKUP, TOOL_SELECT } from './toolDefs'
import { ToolButton } from './ToolButton'
import { CyclesField, FitButton } from './shell/ToolbarView'
import { type VcdSource, isVcdFileName, pickVcd, vcdSourceOf } from '../vcd/entry'
import { placeholderDumpDoc, useDumpTabs } from './useDumpTabs'
import { addDumpRows, dumpPaths, dumpRowFor, removeDumpRows } from '../vcd/dumpDoc'
import { sourceFromPath } from '../vcd/files'
import {
  ArrowClockwise,
  ArrowCounterClockwise,
  CaretDown,
  Copy,
  DotsThree,
  FilePlus,
  FloppyDisk,
  FolderOpen,
  Gear,
  BracketsCurly,
  ImageSquare,
  Palette,
  LineSegment,
  PictureInPicture,
} from '@phosphor-icons/react'
import { type Grain, type WaveDoc, createDoc, docWeight, nameWidthOf, addDomain, deleteArrow, setCycles, MIN_CYCLES, MAX_CYCLES } from '../core/model'
import { parseWaveFile, serializeDoc } from '../core/wavedrom'
import { markerSummary } from '../core/markers'
import { type ThemePreference, loadEdgeStyle, loadThemePreference, saveEdgeStyle, saveThemePreference } from '../core/theme'
import {
  type FileRef,
  baseName,
  copyImageToClipboard,
  openWaveFile,
  readDroppedFile,
  readWaveFile,
  saveImageFile,
  saveWaveFile,
  showError,
} from '../bridge/files'
import { interceptWindowClose, isDesktop, setWindowTitle, watchFileDrop } from '../bridge/window'
import { resolveDiscard } from './tabs/closeFlow'
import { Dialog, UnsavedDialog, UnsavedManyDialog, type UnsavedChoice } from './shell/Dialog'
import type { SectionId } from './settings/SettingsModal'
import { matches, useShortcutVersion } from './shortcuts'
import { StatusBar, hintFor, hoverKindOf, type HoverKind } from './shell/StatusBar'
import { type DocDefaults, createDocWithDefaults, loadDefaults, loadSaveFolder, saveDefaults, saveImageTheme, resetStoredSettings, useImageTheme, useRowHeight, saveRowHeightPx, ROW_PX_MIN, ROW_PX_MAX } from './shell/settings'
import { type RecentFile, clearRecent, forgetRecent, isWaveFileName, loadRecent, rememberRecent } from './shell/recent'
import { useViewportWidth } from './shell/useViewportWidth'
import { useHistory } from './useHistory'
import { useWindowFit } from './useWindowFit'
import { loadSession, saveSession } from '../core/draft'
import { TabBar, type TabItem } from './tabs/TabBar'
import { type TabState, type TabsAction, type TabsState, cycleTabId, dirtyTabs, findByPath, isDirty, isPristine, needsDumpPlaceholder, newTabId, sessionInput, tabsReducer } from './tabs/tabsState'
import { StartView } from './start/StartView'
import { type Example, loadExample } from '../examples'
import type { UpdateCheckState } from './shell/UpdateSettings'
import { STARTUP_DELAY_MS, loadUpdatePrefs, saveUpdatePrefs, shouldAutoCheck } from './shell/updateCheck'
import { type AvailableUpdate, checkForUpdate, restartApp } from '../bridge/updater'
import { openManual, takeLaunchFiles, watchOpenFiles } from '../bridge/opener'
import { FormatBar } from './edit/FormatBar'
import type { EditMode } from './edit/EditStrip'
import { type EditorCommands, type EditorTool, type SelectionInfo, useEditorTool } from './edit/selectionInfo'
import { VIEW_MODE_SHORTCUT, canStepInViewMode, effectiveTool, guardValueEdit, toggledViewMode, toolAllowed, viewModeOf } from './edit/viewMode'
import '../ui/vcd.css'
import { RIGHT_PAD, WaveEditor, ZOOM_MAX, ZOOM_MIN } from './WaveEditor'
import { getViewControl } from './viewControl'
import { formatTime } from '../core/timefmt'
import { loadOverviewPref, overviewShown, saveOverviewPref, zoomPercent } from './shell/viewPrefs'
import { WindowControls } from './WindowControls'
import { AppMenu } from './shell/AppMenu'
import { TooltipLayer } from './shell/TooltipLayer'
import { getLang } from '../i18n'
import { appMenuGroups } from './shell/appMenus'
import { ContextMenu } from './menu/ContextMenu'
import { joinMenu, menuLabel } from './menu/model'
import { exportMenuItems, moreMenuItems, newMenuItems, recentFilesMenuItems, saveMenuItems, vcdSaveMenuItems } from './shell/appMenus'
import { DumpStatus } from './DumpStatus'
import { ZoomBoxIcon } from './ZoomBoxIcon'
import { dumpSpanText, shownSignals, statusChipIds } from './shell/statusItems'
import { RegionPane } from './RegionPane'
import { useDumpActions, visibleTicks } from './useDumpActions'
import { createDumpControl } from '../vcd/dumpControl'
import { registerVcdControl, unregisterVcdControl } from '../vcd/control'
import { buildDumpPng, buildDumpSvgText, buildPng, buildSvg } from './exportImage'
import type { DumpExportEnv } from './export/dumpEnv'
import { ImageThemeMenu } from './export/ImageThemeMenu'
import { STYLES } from './export/styles'
import { loadExportOptions } from './export/options'
import { type EdgeStyle, END_PAD, ROW_HEIGHTS, SCREEN_GAPS, fitZoomFor, layoutDoc } from '../core/geometry'
import { useLang, useT } from '../i18n/react'
import { displayName, untitledFile } from '../core/untitled'
import { routeSave } from '../core/saveTarget'
import { type AppApi, useMcpBridge } from './mcp/useMcpBridge'
const AiActivityPill = lazy(() => import('./mcp/AiActivityPill').then((m) => ({ default: m.AiActivityPill })))


const DEFAULT_ZOOM = 48


/** 예제나 가져온 문서를 처음 열 때의 zoom. 창 폭에 맞추되 너무 작거나 커지지 않게 한다. */
function autoFitZoom(doc: WaveDoc): number {
  const z = fitZoomFor(doc, window.innerWidth, nameWidthOf(doc) + RIGHT_PAD)
  return Math.max(28, Math.min(160, Math.floor(z)))
}

// Rarely opened screens load on first use, so they stay out of the startup bundle.
const SettingsModal = lazy(() => import('./settings/SettingsModal').then((m) => ({ default: m.SettingsModal })))
const AboutDialog = lazy(() => import('./shell/AboutDialog').then((m) => ({ default: m.AboutDialog })))
const ShortcutSheet = lazy(() => import('./shell/ShortcutSheet').then((m) => ({ default: m.ShortcutSheet })))
const SourcePane = lazy(() => import('./edit/SourcePane').then((m) => ({ default: m.SourcePane })))
const SignalPicker = lazy(() => import('../vcd/SignalPicker').then((m) => ({ default: m.SignalPicker })))
const ExportDialog = lazy(() => import('./export/ExportDialog').then((m) => ({ default: m.ExportDialog })))
const UpdateDialog = lazy(() => import('./shell/UpdateDialog').then((m) => ({ default: m.UpdateDialog })))

type Dlg = { k: 'unsaved'; resolve: (c: UnsavedChoice) => void } | { k: 'unsavedMany'; names: string[]; resolve: (c: UnsavedChoice) => void } | { k: 'settings'; section?: SectionId } | { k: 'about' } | { k: 'shortcuts' } | { k: 'export' } | { k: 'update' } | null

export function App() {
  const t = useT()
  useShortcutVersion()
  // 임시 저장본이 있으면 그 상태로 시작한다(앱 재시작·화면 새로 고침 뒤에도 작업 유지)
  // 지난번에 열어 둔 탭을 되살린다(앱 재시작·화면 새로 고침 뒤에도 작업 유지). 저장 안 한 변경이 있던 탭은
  // "저장한 문서"를 다른 객체로 두어 ● 표시가 남게 한다.
  const [initial] = useState(() => {
    const session = loadSession()
    const tabs: TabState[] = (session?.tabs ?? []).map((t) => ({
      id: t.id,
      doc: needsDumpPlaceholder(t) ? placeholderDumpDoc(t.vcd!.name) : t.doc,
      saved: t.dirty ? createDocWithDefaults() : t.doc,
      past: [],
      future: [],
      file: t.file,
      zoom: t.zoom !== null ? Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, t.zoom)) : DEFAULT_ZOOM,
      scroll: { left: 0, top: 0 },
      ...(t.kind === 'vcd' && t.vcd ? { kind: 'vcd' as const, vcd: t.vcd } : {}),
      ...(t.viewMode ? { viewMode: true } : {}),
    }))
    const active = tabs.find((t) => t.id === session?.activeId) ?? tabs[0] ?? null
    return {
      tabs: { tabs, activeId: active ? active.id : null } as TabsState,
      active,
      blank: createDocWithDefaults(),
      restored: tabs.some((t) => isDirty(t)),
    }
  })
  const history = useHistory<WaveDoc>(initial.active?.doc ?? initial.blank, docWeight)
  const historyRef = useRef(history)
  historyRef.current = history
  const doc = history.present
  const [saved, setSaved] = useState<WaveDoc>(initial.active?.saved ?? initial.blank)
  const [file, setFile] = useState<FileRef>(initial.active?.file ?? untitledFile())
  const [tabsState, setTabsState] = useState<TabsState>(initial.tabs)
  const tabsRef = useRef(tabsState)
  const [startOpen, setStartOpen] = useState(false)
  const [draftAt, setDraftAt] = useState<number | null>(null)
  const { tool, painterSticky, setTool } = useEditorTool('draw')
  const commandsRef = useRef<EditorCommands | null>(null)
  const [selInfo, setSelInfo] = useState<SelectionInfo>({ kind: 'none', domainId: null })
  const [pinNone, setPinNone] = useState(false)
  const [gapPlaceOn, setGapPlaceOn] = useState(false)
  const onSelectionInfo = useCallback((info: SelectionInfo) => {
    setPinNone(false)
    setSelInfo(info)
  }, [])
  /** 편집은 늘 한 사이클 단위다. 반 사이클 칸이 있는 예전 문서는 그대로 열린다. */
  const grain: Grain = 'full'
  const [edgeStyle, setEdgeStyleState] = useState<EdgeStyle>(loadEdgeStyle)
  const setEdgeStyle = (s: EdgeStyle) => {
    setEdgeStyleState(s)
    saveEdgeStyle(s)
  }
  const [zoom, setZoom] = useState(initial.active?.zoom ?? DEFAULT_ZOOM)
  /** 맞춤 상태(탭마다). 켜져 있으면 창 크기가 바뀔 때 다시 맞춘다. */
  const fitRef = useRef(new FitTracker())
  const [, bumpFit] = useReducer((n: number) => n + 1, 0)
  const [selectedArrow, setSelectedArrow] = useState<string | null>(null)
  const [themePref, setThemePref] = useState<ThemePreference>(loadThemePreference)
  const [defaults, setDefaultsState] = useState<DocDefaults>(loadDefaults)
  const [newMenu, setNewMenu] = useState<{ x: number; y: number } | null>(null)
  const [exportMenu, setExportMenu] = useState<{ x: number; y: number } | null>(null)
  const [recentMenu, setRecentMenu] = useState<{ x: number; y: number } | null>(null)
  const [moreMenu, setMoreMenu] = useState<{ x: number; y: number } | null>(null)
  const [saveMenu, setSaveMenu] = useState<{ x: number; y: number } | null>(null)
  const [recent, setRecent] = useState<RecentFile[]>(loadRecent)
  const [dlg, setDlg] = useState<Dlg>(null)
  // a dump tab: what the screen shows when the export window opens (its default time window)
  const [exportEnv, setExportEnv] = useState<DumpExportEnv | null>(null)
  const dlgRef = useRef<Dlg>(null)
  dlgRef.current = dlg
  const [dropOver, setDropOver] = useState(false)
  // VCD 탭이 읽을 파일. 탭 아이디로 찾는다. 없으면 그 탭은 파일을 다시 고르게 한다.
  const [picker, setPicker] = useState(false)
  const [regionPane, setRegionPane] = useState(false)
  const [selRegion, setSelRegionState] = useState<string | null>(null)
  const [selMarker, setSelMarkerState] = useState<string | null>(null)
  // a region and a marker are never selected together
  const setSelRegion = useCallback((id: string | null) => {
    setSelRegionState(id)
    if (id) setSelMarkerState(null)
  }, [])
  const setSelMarker = useCallback((id: string | null) => {
    setSelMarkerState(id)
    if (id) setSelRegionState(null)
  }, [])
  const [zoomBox, setZoomBox] = useState(false)
  const zoomBoxRef = useRef(false)
  zoomBoxRef.current = zoomBox
  const [hover, setHover] = useState<HoverKind>(null)
  const [mods, setMods] = useState({ shift: false, alt: false })
  const [toast, setToast] = useState<string | null>(null)
  const activeTab = tabsState.tabs.find((x) => x.id === tabsState.activeId)
  // a dump document is read only (its tab converts to a diagram to edit); a diagram follows its tab's switch
  const isVcd = doc.dump !== undefined
  const viewMode = viewModeOf(activeTab, doc)
  const viewModeRef = useRef(viewMode)
  const stepRef = useRef({ undo: () => {}, redo: () => {} })
  const convertDumpRef = useRef<() => void>(() => {})
  const saveViewSessionRef = useRef<() => Promise<void>>(async () => {})
  const exportDocRef = useRef<() => { doc: WaveDoc; zoom: number } | null>(() => null)
  const dumpEnvRef = useRef<() => DumpExportEnv | null>(() => null)
  viewModeRef.current = viewMode
  const isVcdRef = useRef(isVcd)
  isVcdRef.current = isVcd
  const dirty = !isVcd && doc !== saved
  const lang = useLang()
  const vw = useViewportWidth()

  // Toolbar overflow is measured, not guessed from the window width: the label lengths differ per language.
  // Level 0 shows everything; each step hides the next group (1: Copy, 2: transition shape, 3: tool labels, 4: zoom group).
  const toolbarRef = useRef<HTMLDivElement>(null)
  const [level, setLevel] = useState(0)
  const compact = level >= 1
  const narrow = level >= 2
  const tiny = level >= 3
  const huge = level >= 4
  const rowH = useRowHeight()
  const imageTheme = useImageTheme()
  const [themeMenu, setThemeMenu] = useState<{ x: number; y: number } | null>(null)
  const [sourceOpen, setSourceOpen] = useState(false)
  const [mkHost, setMkHost] = useState<HTMLElement | null>(null)
  const [ovPref, setOvPref] = useState(loadOverviewPref)
  const showStartNow = tabsState.tabs.length === 0 || startOpen
  useLayoutEffect(() => setLevel(0), [vw, lang, showStartNow, sourceOpen])
  useLayoutEffect(() => {
    const el = toolbarRef.current
    if (el && level < 4 && el.scrollWidth > el.clientWidth + 1) setLevel(level + 1)
  })

  // 창 높이를 내용물에 맞춘다 — 행·도메인 수가 바뀔 때만 다시 잰다
  const contentHeight = useMemo(() => layoutDoc(doc, zoom, 'square', rowH, SCREEN_GAPS).height + END_PAD, [doc, zoom, rowH])
  useWindowFit(contentHeight, null, true)

  /* ── 테마: 시스템이면 data-theme 을 비워 tokens.css 의 prefers-color-scheme 을 따른다 ── */
  useEffect(() => {
    const root = document.documentElement
    if (themePref === 'system') delete root.dataset.theme
    else root.dataset.theme = themePref
  }, [themePref])

  const showStart = tabsState.tabs.length === 0 || startOpen
  useEffect(() => {
    setWindowTitle(tabsState.tabs.length === 0 ? 'Waveformer' : `${dirty ? '• ' : ''}${displayName(file)} - Waveformer`)
  }, [file, dirty, tabsState.tabs.length, lang])

  /* ── 탭과 임시 저장 ── 지금 편집 중인 탭의 살아 있는 상태는 여기(history·saved·file·zoom)에 있고,
     다른 탭은 tabsState 에 통째로 맡겨 둔다. 탭을 바꿀 때 서로 맞바꾼다. */
  const liveRef = useRef({ saved, file, zoom, dirty })
  liveRef.current = { saved, file, zoom, dirty }
  const pendingScroll = useRef<{ left: number; top: number } | null>(null)

  const commitTabs = useCallback((action: TabsAction): TabsState => {
    const next = tabsReducer(tabsRef.current, action)
    tabsRef.current = next
    setTabsState(next)
    return next
  }, [])

  // the dump sources of the dump tabs (the file, apart from the document and its history)
  const dumpTabs = useDumpTabs({
    patchLive: (fn) => historyRef.current.patch(fn),
    liveDoc: () => historyRef.current.getState().present,
    tabs: () => tabsRef.current,
    commitTabs,
  })
  const activeDump = dumpTabs.sourceOf(tabsState.activeId)
  const shownDumpPaths = useMemo(() => dumpPaths(doc), [doc])

  /** 지금 탭의 살아 있는 상태를 탭 목록에 적어 둔다 */
  const stashActive = useCallback(() => {
    const id = tabsRef.current.activeId
    if (!id) return
    const h = historyRef.current.getState()
    const l = liveRef.current
    const sc = document.querySelector<HTMLElement>('.wave-scroll')
    commitTabs({
      type: 'update',
      id,
      patch: { doc: h.present, past: h.past, future: h.future, saved: l.saved, file: l.file, zoom: l.zoom, scroll: { left: sc?.scrollLeft ?? 0, top: sc?.scrollTop ?? 0 } },
    })
  }, [commitTabs])

  // 창을 닫는 중에는 버린 탭을 되살리는 자동 저장을 막는다
  const sessionFrozen = useRef(false)
  const saveSessionNow = useCallback((): number | null => {
    if (sessionFrozen.current) return null
    const h = historyRef.current.getState()
    const l = liveRef.current
    const { tabs, activeId } = tabsRef.current
    return saveSession({
      tabs: tabs.map((t) => {
        const live = t.id === activeId
        const d = live ? h.present : t.doc
        const sv = live ? l.saved : t.saved
        return {
          id: t.id,
          doc: d,
          file: live ? l.file : t.file,
          dirty: d.dump === undefined && d !== sv,
          zoom: live ? l.zoom : t.zoom,
          ...(t.kind === 'vcd' ? { kind: 'vcd' as const, vcd: t.vcd } : {}),
          ...(t.viewMode ? { viewMode: true } : {}),
        }
      }),
      activeId,
    })
  }, [])

  useEffect(() => {
    const t = window.setTimeout(() => {
      const at = saveSessionNow()
      if (at) setDraftAt(at)
    }, 400)
    return () => window.clearTimeout(t)
  }, [doc, file, dirty, zoom, tabsState, saveSessionNow])

  // 화면을 새로 고치거나 닫을 때 아직 안 적힌 고침이 사라지지 않게 마지막으로 한 번 적는다
  useEffect(() => {
    const flush = () => void saveSessionNow()
    window.addEventListener('pagehide', flush)
    return () => window.removeEventListener('pagehide', flush)
  }, [saveSessionNow])

  // 탭을 바꾼 뒤 그 탭의 스크롤 위치를 되돌린다
  useLayoutEffect(() => {
    const p = pendingScroll.current
    if (!p) return
    pendingScroll.current = null
    const el = document.querySelector<HTMLElement>('.wave-scroll')
    if (el) {
      el.scrollLeft = p.left
      el.scrollTop = p.top
    }
  }, [tabsState.activeId, showStart])

  const flash = useCallback((msg: string) => {
    setToast(msg)
    window.setTimeout(() => setToast((t) => (t === msg ? null : t)), 2200)
  }, [])

  // 임시 저장본에서 저장 안 한 작업을 되살렸으면 한 번 알린다
  useEffect(() => {
    if (initial.restored) flash(t('app.restored'))
  }, [initial.restored, flash])

  /* ── 파일 ── */
  const dirtyRef = useRef(dirty)
  dirtyRef.current = dirty
  const saveRef = useRef<(as: boolean) => Promise<boolean>>(async () => false)

  const askUnsaved = useCallback(
    () =>
      new Promise<UnsavedChoice>((resolve) => {
        if (dlgRef.current?.k === 'unsaved') return resolve('cancel')
        setDlg({
          k: 'unsaved',
          resolve: (c) => {
            setDlg(null)
            resolve(c)
          },
        })
      }),
    [],
  )

  const askUnsavedMany = useCallback(
    (names: string[]) =>
      new Promise<UnsavedChoice>((resolve) => {
        if (dlgRef.current?.k === 'unsaved' || dlgRef.current?.k === 'unsavedMany') return resolve('cancel')
        setDlg({
          k: 'unsavedMany',
          names,
          resolve: (c) => {
            setDlg(null)
            resolve(c)
          },
        })
      }),
    [],
  )

  /** 저장 안 한 변경을 버려도 되는가. 앱 스타일 대화상자로 저장 / 저장 안 함 / 취소를 묻는다. */
  const okToDiscard = useCallback(async () => {
    if (!dirtyRef.current) return true
    const choice = await askUnsaved()
    if (choice === 'cancel') return false
    if (choice === 'discard') return true
    return saveRef.current(false)
  }, [askUnsaved])

  /** 탭의 상태를 화면(살아 있는 상태)으로 올린다 */
  const loadLive = useCallback((tab: TabState) => {
    historyRef.current.restore({ past: tab.past, present: tab.doc, future: tab.future })
    setSaved(tab.saved)
    setFile(tab.file)
    // 탭을 바꿀 때의 확대 변화는 사용자가 한 것이 아니다
    fitRef.current.guard(performance.now())
    setZoom(tab.zoom)
    setSelectedArrow(null)
    setStartOpen(false)
    pendingScroll.current = tab.scroll
  }, [])

  const resetLive = useCallback(() => {
    const blank = createDocWithDefaults()
    historyRef.current.restore({ past: [], present: blank, future: [] })
    setSaved(blank)
    setFile(untitledFile())
    setSelectedArrow(null)
    pendingScroll.current = null
  }, [])

  /** sync 면 화면까지 바로 그려서, 이어지는 저장 확인이 새 탭의 상태를 본다 */
  const switchTo = useCallback(
    (id: string, sync = false) => {
      if (id === tabsRef.current.activeId) {
        setStartOpen(false)
        return
      }
      const target = tabsRef.current.tabs.find((t) => t.id === id)
      if (!target) return
      const run = () => {
        stashActive()
        commitTabs({ type: 'focus', id })
        loadLive(target)
      }
      if (sync) flushSync(run)
      else run()
    },
    [stashActive, commitTabs, loadLive],
  )

  /** 문서를 새 탭에 연다. 같은 파일이 이미 열려 있으면 그 탭으로 간다. */
  const openInTab = useCallback(
    (next: WaveDoc, ref: FileRef, opts: { replacePristine?: boolean; fit?: boolean } = {}) => {
      stashActive()
      const existing = ref.path ? findByPath(tabsRef.current.tabs, ref.path) : undefined
      if (existing) {
        switchTo(existing.id)
        return
      }
      const active = tabsRef.current.tabs.find((t) => t.id === tabsRef.current.activeId)
      const tab: TabState = { id: newTabId(), doc: next, saved: next, past: [], future: [], file: ref, zoom: opts.fit ? autoFitZoom(next) : DEFAULT_ZOOM, scroll: { left: 0, top: 0 } }
      // 열 때 맞춰서 여는 문서는 맞춤 상태로 시작한다
      if (opts.fit) {
        fitRef.current.set(tab.id, true)
        fitRef.current.guard(performance.now())
      }
      // 손대지 않은 빈 새 탭은 쌓지 않고 바꿔 쓴다
      commitTabs({ type: 'open', tab, replaceId: opts.replacePristine && active && isPristine(active) ? active.id : undefined })
      loadLive(tab)
    },
    [stashActive, switchTo, commitTabs, loadLive],
  )

  /** VCD 파일을 새 탭에 연다. 같은 파일이 이미 열려 있으면 그 탭으로 간다. 열린 탭의 id 를 돌려준다. */
  const openVcdTab = useCallback(
    (source: VcdSource): string => {
      stashActive()
      const existing = source.path ? findByPath(tabsRef.current.tabs, source.path) : undefined
      if (existing && existing.kind === 'vcd') {
        if (!dumpTabs.sourceOf(existing.id)) dumpTabs.attach(existing.id, source)
        switchTo(existing.id)
        return existing.id
      }
      const active = tabsRef.current.tabs.find((x) => x.id === tabsRef.current.activeId)
      // 덤프 탭의 문서는 신호 목록과 보기 상태만 가진다. 파일 내용은 DumpSource 가 읽는다.
      const blank = placeholderDumpDoc(source.name)
      const tab: TabState = {
        id: newTabId(),
        kind: 'vcd',
        vcd: { name: source.name, size: source.size, path: source.path, session: null },
        doc: blank,
        saved: blank,
        past: [],
        future: [],
        file: { path: source.path, name: source.name },
        zoom: DEFAULT_ZOOM,
        scroll: { left: 0, top: 0 },
      }
      commitTabs({ type: 'open', tab, replaceId: active && isPristine(active) ? active.id : undefined })
      loadLive(tab)
      dumpTabs.attach(tab.id, source)
      return tab.id
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [stashActive, switchTo, commitTabs, loadLive],
  )

  // 다시 시작했을 때 되살린 VCD 탭: 경로를 알면(데스크톱) 파일을 다시 연다. 아니면 탭이 파일을 다시 고르게 한다.
  useEffect(() => {
    if (!isDesktop()) return
    for (const tab of tabsRef.current.tabs) {
      if (tab.kind !== 'vcd' || !tab.vcd?.path) continue
      const id = tab.id
      void sourceFromPath(tab.vcd.path).then(
        (src) => {
          if (!dumpTabs.sourceOf(id)) dumpTabs.attach(id, src)
        },
        () => undefined,
      )
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const newDoc = useCallback(async () => {
    openInTab(createDocWithDefaults(), untitledFile(tabsRef.current.tabs.map((x) => x.file)))
  }, [openInTab])

  const openExample = useCallback(
    (ex: Example) => {
      try {
        openInTab(loadExample(ex), { path: null, name: t(ex.titleKey) }, { replacePristine: true, fit: true })
      } catch (cause) {
        void showError(`${t('app.err.openExample')}\n${cause instanceof Error ? cause.message : String(cause)}`)
      }
    },
    [openInTab],
  )

  /** 지금 세션을 바로(디바운스 없이) 적는다. 탭 목록에 적힌 값 그대로이므로 먼저 stashActive 를 부른 뒤에 쓴다. */
  const writeSessionNow = useCallback((exclude: readonly string[] = []) => {
    saveSession(sessionInput(tabsRef.current, exclude))
  }, [])

  /**
   * 닫을 탭들의 저장 여부를 묻는다. 저장 안 한 탭이 하나면 그 탭으로 가서 기존 대화상자, 둘 이상이면 한 번에 묻는다.
   * 취소하거나 저장이 취소되면 false.
   */
  const confirmDiscard = useCallback(
    async (ids: readonly string[]): Promise<boolean> => {
      stashActive()
      const goTo = (id: string) => {
        if (id !== tabsRef.current.activeId) switchTo(id, true)
      }
      const ok = await resolveDiscard(dirtyTabs(tabsRef.current, ids), {
        nameOf: (x) => displayName(x.file),
        askOne: async (x) => {
          goTo(x.id)
          return okToDiscard()
        },
        askMany: askUnsavedMany,
        saveTab: async (x) => {
          goTo(x.id)
          const done = await saveRef.current(false)
          stashActive()
          return done
        },
      })
      stashActive()
      return ok
    },
    [stashActive, switchTo, okToDiscard, askUnsavedMany],
  )

  /** 탭 여러 개를 닫는다. 저장 여부는 한 번에 묻고, 끝나면 세션도 바로 적는다. */
  const closeTabs = useCallback(
    async (ids: string[], force = false) => {
      stashActive()
      const existing = ids.filter((id) => tabsRef.current.tabs.some((t) => t.id === id))
      if (existing.length === 0) return
      if (!force && !(await confirmDiscard(existing))) return
      stashActive()
      const before = tabsRef.current.activeId
      const next = commitTabs({ type: 'closeMany', ids: existing })
      // 닫은 탭이 세션에 남아 되살아나지 않게, 화면이 바뀌기를 기다리지 않고 지금 적는다
      writeSessionNow()
      if (next.activeId === before) return
      const to = next.tabs.find((t) => t.id === next.activeId)
      if (to) loadLive(to)
      else resetLive()
    },
    [stashActive, confirmDiscard, commitTabs, writeSessionNow, loadLive, resetLive],
  )

  /** 탭 하나를 닫는다. 저장 안 한 변경이 있으면 그 탭으로 가서 저장 여부를 묻는다. */
  const closeTab = useCallback((id: string, force = false) => closeTabs([id], force), [closeTabs])

  /** 탭 여러 개를 닫는다(다른 탭 닫기, 오른쪽 탭 닫기) */
  const closeMany = closeTabs

  const closeAll = useCallback(() => closeTabs(tabsRef.current.tabs.map((x) => x.id)), [closeTabs])

  /**
   * 창을 닫기 전에 저장 안 한 탭을 한 번에 확인한다. 취소하면 false.
   * 저장 안 함으로 버린 탭은 세션에서 빼고, 저장했거나 원래 깨끗한 탭은 그대로 남겨 다음에 되살린다.
   * 창은 이 함수가 돌아오는 즉시 닫히므로 세션은 여기서 동기로 적는다.
   */
  const okToQuit = useCallback(async () => {
    stashActive()
    if (!(await confirmDiscard(tabsRef.current.tabs.map((x) => x.id)))) return false
    stashActive()
    writeSessionNow(dirtyTabs(tabsRef.current).map((x) => x.id))
    sessionFrozen.current = true
    window.setTimeout(() => (sessionFrozen.current = false), 3000)
    return true
  }, [stashActive, confirmDiscard, writeSessionNow])

  const openOpened = useCallback(
    async (opened: { path: string | null; name: string; text: string }) => {
      let next: WaveDoc
      try {
        next = parseWaveFile(opened.text)
      } catch (cause) {
        await showError(`${t('app.err.open')}\n${cause instanceof Error ? cause.message : String(cause)}`)
        return
      }
      openInTab(next, { path: opened.path, name: opened.name }, { replacePristine: true, fit: true })
      setRecent(rememberRecent({ path: opened.path, name: opened.name }, opened.text))
    },
    [openInTab],
  )

  const showVcd = useCallback(
    (x: { file?: File; path?: string }) =>
      void vcdSourceOf(x).then(openVcdTab, (cause) => showError(`${t('app.err.openVcd')}\n${cause instanceof Error ? cause.message : String(cause)}`)),
    [],
  )

  /** 경로로 파일을 연다(시작 인자, 두 번째 실행, 끌어다 놓기) */
  const openPath = useCallback(
    async (path: string) => {
      if (/\.vcd$/i.test(path)) {
        showVcd({ path })
        return
      }
      if (!isWaveFileName(baseName(path))) {
        await showError(t('app.err.onlyExt'))
        return
      }
      try {
        await openOpened(await readWaveFile(path))
      } catch (cause) {
        await showError(`${t('app.err.open')}\n${cause instanceof Error ? cause.message : String(cause)}`)
      }
    },
    [openOpened, showVcd],
  )
  const openPathRef = useRef(openPath)
  openPathRef.current = openPath

  // 파일 연결: 파일을 눌러 앱을 켰을 때와, 떠 있는 앱에 다른 파일을 열었을 때
  useEffect(() => {
    const openAll = async (paths: string[]) => {
      for (const p of paths) await openPathRef.current(p)
    }
    // 시작 인자는 한 번만 가져갈 수 있어 StrictMode 의 두 번째 실행에서는 비어 있다
    void takeLaunchFiles().then(openAll, () => undefined)
    let stop: (() => void) | undefined
    let alive = true
    void watchOpenFiles((paths) => void openAll(paths)).then((s) => {
      if (alive) stop = s
      else s()
    })
    return () => {
      alive = false
      stop?.()
    }
  }, [])

  const openDoc = useCallback(async () => {
    let opened: Awaited<ReturnType<typeof openWaveFile>>
    try {
      opened = await openWaveFile(loadSaveFolder())
    } catch (cause) {
      await showError(`${t('app.err.open')}\n${cause instanceof Error ? cause.message : String(cause)}`)
      return
    }
    if (opened?.vcd) showVcd(opened.vcd)
    else if (opened) await openOpened(opened)
  }, [openOpened, showVcd])

  const openRecent = useCallback(
    async (r: RecentFile) => {
      let opened: { path: string | null; name: string; text: string }
      try {
        if (r.path) opened = await readWaveFile(r.path)
        else if (r.text !== undefined) opened = { path: null, name: r.name, text: r.text }
        else throw new Error(t('app.err.reopen'))
      } catch (cause) {
        setRecent(forgetRecent(r))
        await showError(`${t('app.err.open')}\n${cause instanceof Error ? cause.message : String(cause)}`)
        return
      }
      await openOpened(opened)
    },
    [openOpened],
  )

  const saveDoc = useCallback(
    async (as: boolean): Promise<boolean> => {
      if (isVcdRef.current) {
        // 파일 내용은 바뀌지 않는다. 저장은 보기 상태(신호, 구간, 표지)를 파일로 남기는 것이다.
        await saveViewSessionRef.current()
        return true
      }
      const current = history.present
      try {
        const text = serializeDoc(current)
        const folder = loadSaveFolder()
        const toFolder = isDesktop() && routeSave({ path: file.path, saveAs: as, folder }) === 'folder'
        const ref = await saveWaveFile(text, as ? { path: null, name: displayName(file) } : { ...file, name: displayName(file) }, { saveAs: as, folder })
        if (!ref) return false
        // Drawn now: the close and quit flows stash the live tab right after this returns.
        flushSync(() => {
          setFile(ref)
          setSaved(current)
        })
        setRecent(rememberRecent(ref, text))
        flash(toFolder && ref.path ? t('app.savedAt', { path: ref.path }) : t('app.saved'))
        return true
      } catch (cause) {
        await showError(`${t('app.err.save')}\n${cause instanceof Error ? cause.message : String(cause)}`)
        return false
      }
    },
    [history.present, file, flash],
  )
  saveRef.current = saveDoc

  const exportImage = useCallback(
    async (kind: 'png' | 'svg') => {
      try {
        const env = isVcdRef.current ? dumpEnvRef.current() : null
        const shown = env ? null : exportDocRef.current()
        if (!env && !shown) return
        const present = historyRef.current.getState().present
        const blob = env
          ? kind === 'svg'
            ? new Blob([await buildDumpSvgText(present, env, edgeStyle, { rowH })], { type: 'image/svg+xml' })
            : await buildDumpPng(present, env, edgeStyle, { rowH })
          : kind === 'svg'
            ? new Blob([buildSvg(shown!.doc, shown!.zoom, edgeStyle, { rowH })], { type: 'image/svg+xml' })
            : await buildPng(shown!.doc, shown!.zoom, edgeStyle, undefined, { rowH })
        const where = await saveImageFile(blob, kind, displayName(file), loadSaveFolder())
        if (where) flash(t('export.saved', { format: kind.toUpperCase(), note: '' }))
      } catch (cause) {
        await showError(`${t('export.err.save')}\n${cause instanceof Error ? cause.message : String(cause)}`)
      }
    },
    [doc, zoom, edgeStyle, rowH, file.name, flash],
  )

  const copyImage = useCallback(async () => {
    try {
      const env = isVcdRef.current ? dumpEnvRef.current() : null
      const shown = env ? null : exportDocRef.current()
      if (!env && !shown) return
      const blob = env
        ? await buildDumpPng(historyRef.current.getState().present, env, edgeStyle, { rowH, options: { style: imageTheme } })
        : await buildPng(shown!.doc, shown!.zoom, edgeStyle, undefined, { rowH, options: { style: imageTheme } })
      await copyImageToClipboard(blob)
      flash(t('export.copied'))
    } catch (cause) {
      await showError(`${t('export.err.copy')}\n${cause instanceof Error ? cause.message : String(cause)}`)
    }
  }, [doc, zoom, edgeStyle, rowH, imageTheme, flash])

  /* 창을 닫을 때 저장 안 한 변경 확인 */
  useEffect(() => {
    let stop: (() => void) | undefined
    let alive = true
    void interceptWindowClose(
      async () => {
        if (!(await okToQuit())) throw new Error('cancelled')
      },
      () => undefined,
    ).then((s) => {
      if (alive) stop = s
      else s()
    })
    return () => {
      alive = false
      stop?.()
    }
  }, [okToQuit])

  /* 파일을 창에 끌어다 놓아 열기 */
  const openDroppedRef = useRef<(f: File | string) => void>(() => undefined)
  openDroppedRef.current = (f) => {
    if (typeof f === 'string') {
      void openPathRef.current(f)
      return
    }
    if (isVcdFileName(f.name)) {
      showVcd({ file: f })
      return
    }
    if (!isWaveFileName(f.name)) {
      void showError(t('app.err.onlyExtJson'))
      return
    }
    void readDroppedFile(f).then(openOpened, (cause) =>
      showError(`${t('app.err.open')}\n${cause instanceof Error ? cause.message : String(cause)}`),
    )
  }
  useEffect(() => {
    const hasFiles = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files')
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      setDropOver(true)
    }
    const leave = (e: DragEvent) => {
      if (e.relatedTarget === null) setDropOver(false)
    }
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      setDropOver(false)
      const f = e.dataTransfer?.files[0]
      if (f) openDroppedRef.current(f)
    }
    window.addEventListener('dragover', over)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    let stop: (() => void) | undefined
    let alive = true
    void watchFileDrop(setDropOver, (paths) => paths[0] && openDroppedRef.current(paths[0])).then((s) => {
      if (alive) stop = s
      else s()
    })
    return () => {
      alive = false
      stop?.()
      window.removeEventListener('dragover', over)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
    }
  }, [])

  /* ── 업데이트 확인 ── 데스크톱에서만, 시작하고 잠시 뒤 하루에 한 번 ── */
  const [updatePrefs, setUpdatePrefs] = useState(loadUpdatePrefs)
  const updatePrefsRef = useRef(updatePrefs)
  updatePrefsRef.current = updatePrefs
  const [update, setUpdate] = useState<AvailableUpdate | null>(null)
  const [updateState, setUpdateState] = useState<UpdateCheckState>('idle')

  const runUpdateCheck = useCallback(async (manual: boolean) => {
    if (manual) setUpdateState('checking')
    try {
      const found = await checkForUpdate()
      const prefs = { ...updatePrefsRef.current, lastCheck: Date.now() }
      saveUpdatePrefs(prefs)
      setUpdatePrefs(prefs)
      if (found) {
        setUpdate(found)
        setUpdateState('available')
      } else if (manual) setUpdateState('latest')
    } catch {
      // 자동 확인이 실패하면 조용히 넘어가고 다음 실행에서 다시 본다
      if (manual) setUpdateState('error')
    }
  }, [])

  const setAutoUpdate = useCallback((auto: boolean) => {
    const prefs = { ...updatePrefsRef.current, auto }
    saveUpdatePrefs(prefs)
    setUpdatePrefs(prefs)
  }, [])

  useEffect(() => {
    const p = updatePrefsRef.current
    if (!shouldAutoCheck({ desktop: isDesktop(), auto: p.auto, lastCheck: p.lastCheck, now: Date.now() })) return
    const t = window.setTimeout(() => void runUpdateCheck(false), STARTUP_DELAY_MS)
    return () => window.clearTimeout(t)
  }, [runUpdateCheck])

  /* ── 덤프 탭: 보기 상태 파일, 편집 문서로 바꾸기, 이미지 내보내기 ── */
  const dumpActions = useDumpActions({
    history,
    doc,
    activeId: tabsState.activeId,
    source: activeDump,
    flash,
    showError: (m) => void showError(m),
    rightPad: RIGHT_PAD,
    onConverted: (name, z) => {
      setFile({ path: null, name })
      setSaved(createDocWithDefaults())
      setZoom(z)
      // the new diagram starts at its first cycle, not where the dump was scrolled to
      window.setTimeout(() => getViewControl()?.setLeft(0), 60)
    },
  })
  saveViewSessionRef.current = dumpActions.saveViewSession
  convertDumpRef.current = dumpActions.convert
  exportDocRef.current = () => (isVcdRef.current ? null : { doc: historyRef.current.getState().present, zoom: liveRef.current.zoom })
  dumpEnvRef.current = dumpActions.exportEnv
  const loadViewSession = dumpActions.loadViewSession
  // whatever rows the document shows get loaded (a row added, an undo, a session)
  useEffect(() => {
    if (isVcd && tabsState.activeId) dumpTabs.sync(tabsState.activeId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, activeDump, tabsState.activeId])
  // the MCP server drives the dump tab that is in front
  useEffect(() => {
    if (!isVcd || !activeDump) return
    const control = createDumpControl({
      doc: () => historyRef.current.getState().present,
      source: () => dumpTabs.sourceOf(tabsRef.current.activeId),
      apply: (fn) => historyRef.current.apply(fn),
      visible: () => visibleTicks(historyRef.current.getState().present),
      setView: (a, b) => {
        const info = historyRef.current.getState().present.dump
        const ctl = getViewControl()
        if (!ctl || !info) return
        if (a === undefined || b === undefined) ctl.fit()
        else ctl.zoomToCycles((a - info.start) / 2, (b - info.start) / 2)
      },
    })
    registerVcdControl(control)
    return () => unregisterVcdControl(control)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isVcd, activeDump])
  // a converted tab is "name.json", the dump view is "name.vcd" again after an undo
  useEffect(() => {
    const v = activeTab?.kind === 'vcd' ? activeTab.vcd : undefined
    if (!v) return
    if (isVcd && file.name !== v.name) setFile({ path: v.path, name: v.name })
    else if (!isVcd && file.name === v.name) setFile({ path: null, name: v.name.replace(/\.vcd$/i, '') + '.json' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isVcd, file.name, tabsState.activeId])

  /* ── 단축키 ── */
  /** 문서 전체가 가로로 꼭 들어오는 zoom. 이름 열과 오른쪽 여백을 뺀 폭 기준. */
  const fitZoomNow = useCallback(() => {
    fitRef.current.guard(performance.now())
    const ctl = getViewControl()
    if (ctl) {
      ctl.fit()
      return
    }
    const sc = document.querySelector<HTMLElement>('.wave-scroll')
    const w = sc ? sc.clientWidth : window.innerWidth
    const z = fitZoomFor(historyRef.current.present, w, nameWidthOf(historyRef.current.present) + RIGHT_PAD)
    setZoom(Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Math.floor(z))))
    requestAnimationFrame(() => sc?.scrollTo({ left: 0 }))
  }, [])
  /** 맞춤 단추와 Ctrl+0: 맞추고, 그 탭을 맞춤 상태로 둔다 */
  const fitZoom = useCallback(() => {
    const id = tabsRef.current.activeId
    if (id) fitRef.current.set(id, true)
    fitZoomNow()
    bumpFit()
  }, [fitZoomNow])
  // 확대가 바뀌면(사용자가 한 것이면) 맞춤 상태가 풀리고, 보이는 폭이나 사이클 수가 바뀌면 맞춤 상태에서는 다시 맞춘다
  useEffect(() => {
    const ctl = getViewControl()
    if (!ctl) return
    let last = ctl.store.get()
    let raf = 0
    const off = ctl.store.subscribe(() => {
      const s = ctl.store.get()
      const id = tabsRef.current.activeId
      const zoomed = Math.abs(s.zoom / last.zoom - 1) > 1e-6
      const resized = s.viewW !== last.viewW || s.cycles !== last.cycles
      last = s
      if (!id) return
      if (zoomed && fitRef.current.userZoomed(id, performance.now())) bumpFit()
      else if (resized && fitRef.current.isOn(id)) {
        cancelAnimationFrame(raf)
        raf = requestAnimationFrame(() => {
          if (fitRef.current.isOn(tabsRef.current.activeId)) fitZoomNow()
        })
      }
    })
    return () => {
      off()
      cancelAnimationFrame(raf)
    }
  }, [tabsState.activeId, isVcd, fitZoomNow])
  const changeZoom = useCallback((z: number) => setZoom(Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, z))), [])
  /** Zoom by a factor. The editor animates it and keeps the middle of the screen in place. */
  const zoomBy = useCallback((factor: number) => {
    const ctl = getViewControl()
    if (ctl) ctl.zoomBy(factor)
    else setZoom((z) => Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, z * factor)))
  }, [])
  const zoomActual = useCallback(() => {
    const ctl = getViewControl()
    if (ctl) ctl.actual()
    else setZoom(DEFAULT_ZOOM)
  }, [])
  const zoomSelection = useCallback(() => {
    getViewControl()?.zoomToSelection()
  }, [])
  const toggleOverview = useCallback(() => {
    setOvPref((p) => {
      const shown = overviewShown(p, historyRef.current.present.cycles)
      const next = shown ? 'off' : 'on'
      saveOverviewPref(next)
      return next
    })
  }, [])
  /** One toggle for every tab. A diagram switches view / edit at once; a dump converts the tab into an editable diagram. */
  const toggleViewMode = useCallback(() => {
    const tab = tabsRef.current.tabs.find((x) => x.id === tabsRef.current.activeId)
    if (!tab) return
    if (historyRef.current.getState().present.dump) {
      convertDumpRef.current()
      return
    }
    const next = toggledViewMode(tab)
    commitTabs({ type: 'update', id: tab.id, patch: { viewMode: next } })
    flash(next ? t('tb.viewModeOn') : t('tb.viewModeOff'))
  }, [commitTabs, flash])
  // 도구를 바꾸면 확대 상자는 꺼진다
  useEffect(() => setZoomBox(false), [tool])
  const toggleZoomBox = useCallback(() => {
    const next = !zoomBoxRef.current
    setZoomBox(next)
    if (next) flash(t('zb.on'))
  }, [flash, t])
  const openExport = () => {
    setExportEnv(isVcdRef.current ? dumpEnvRef.current() : null)
    setDlg({ k: 'export' })
  }
  const actions = {
    toggleViewMode,
    toggleZoomBox,
    newDoc,
    openDoc,
    saveDoc,
    copyImage,
    openExport,
    closeAll: () => void closeAll(),
    closeTab: () => {
      const id = tabsRef.current.activeId
      if (id) void closeTab(id)
    },
    fitZoom,
    zoomBy,
    zoomActual,
    zoomSelection,
    toggleOverview,
    cycleTab: (delta: number) => {
      const id = cycleTabId(tabsRef.current, delta)
      if (id) switchTo(id)
    },
  }
  const actionsRef = useRef(actions)
  actionsRef.current = actions

  const showStartRef = useRef(showStart)
  showStartRef.current = showStart

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      if (dlgRef.current) return
      const k = e.key.toLowerCase()
      const a = actionsRef.current
      const is = (id: string) => matches(id, e)
      // The start screen shows no document: only what needs none works, and nothing touches the hidden one.
      if (showStartRef.current && !(k === 'f1' || ['file.open', 'file.new', 'file.newTab', 'file.settings', 'file.nextTab', 'file.prevTab', 'view.shortcuts'].some(is))) {
        // the web view's own "save page" stays off
        if (is('file.save') || is('file.saveAs')) e.preventDefault()
        return
      }
      if (e.ctrlKey || e.metaKey) {
        if (k === 'h' && e.shiftKey) a.toggleViewMode()
        else if (is('edit.undo')) stepRef.current.undo()
        else if (is('edit.redo') || (k === 'z' && e.shiftKey)) stepRef.current.redo()
        else if (is('file.saveAs')) void a.saveDoc(true)
        else if (is('file.save')) void a.saveDoc(false)
        else if (is('file.open')) void a.openDoc()
        else if (is('file.new') || is('file.newTab')) void a.newDoc()
        else if (is('file.closeAll')) a.closeAll()
        else if (is('file.closeTab')) a.closeTab()
        else if (is('file.nextTab')) a.cycleTab(1)
        else if (is('file.prevTab')) a.cycleTab(-1)
        else if (is('file.copyImage')) void a.copyImage()
        else if (is('file.export')) a.openExport()
        else if (is('edit.source')) viewModeRef.current || setSourceOpen((v) => !v)
        else if (is('file.settings')) setDlg({ k: 'settings' })
        else if (is('view.overview')) a.toggleOverview()
        else if (is('view.zoomSelection')) a.zoomSelection()
        else if (is('view.zoomIn')) a.zoomBy(1.2)
        else if (is('view.zoomOut')) a.zoomBy(1 / 1.2)
        else if (is('view.fit')) a.fitZoom()
        else if (is('view.actual')) a.zoomActual()
        else return
        e.preventDefault()
        return
      }
      // 보기 모드에서는 선택 도구만 쓴다. VCD 탭에서는 도구 키가 아무 일도 하지 않는다.
      const locked = viewModeRef.current
      const toolKey = is('tool.edit') || is('tool.painter') || is('tool.arrow')
      if (is('tool.select')) setTool('select')
      else if (is('tool.edit')) locked || setTool('draw')
      else if (is('tool.arrow')) locked || setTool('link')
      else if (is('tool.painter')) locked || setTool('painter', { sticky: tool === 'painter' })
      else if (is('tool.markup')) setTool('markup')
      else if (is('tool.zoomBox')) a.toggleZoomBox()
      else if (is('view.shortcuts') || k === 'f1') setDlg({ k: 'shortcuts' })
      else if ((k === 'delete' || k === 'backspace') && selectedArrow && !locked) {
        const id = selectedArrow
        history.apply((d) => deleteArrow(d, id))
        setSelectedArrow(null)
      } else if (k === 'escape') {
        setSelectedArrow(null)
        setZoomBox(false)
      }
      else return
      // 도구 키를 눌러도 보기 모드에서는 아무 일도 없으므로 키는 그대로 다른 곳으로 간다
      if (locked && toolKey) return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [history, selectedArrow, setTool, tool])

  // Shift·Alt 를 누르고 있는지 — 상태 표시줄 도움말이 따라 바뀐다
  useEffect(() => {
    const sync = (e: KeyboardEvent) => setMods((m) => (m.shift === e.shiftKey && m.alt === e.altKey ? m : { shift: e.shiftKey, alt: e.altKey }))
    const clear = () => setMods({ shift: false, alt: false })
    window.addEventListener('keydown', sync)
    window.addEventListener('keyup', sync)
    window.addEventListener('blur', clear)
    return () => {
      window.removeEventListener('keydown', sync)
      window.removeEventListener('keyup', sync)
      window.removeEventListener('blur', clear)
    }
  }, [])

  const setTheme = (t: ThemePreference) => {
    setThemePref(t)
    saveThemePreference(t)
  }
  const resetAllSettings = () => {
    resetStoredSettings()
    setThemePref(loadThemePreference())
    setEdgeStyleState(loadEdgeStyle())
    setDefaultsState(loadDefaults())
    setOvPref(loadOverviewPref())
    setUpdatePrefs(loadUpdatePrefs())
    flash(t('st.data.resetDone'))
  }
  const setDefaults = (d: DocDefaults) => {
    setDefaultsState(d)
    saveDefaults(d)
  }
  const openRecentMenu = (e: { currentTarget: HTMLElement }) => {
    const r = e.currentTarget.getBoundingClientRect()
    setRecentMenu({ x: r.left, y: r.bottom + 4 })
  }
  /* ── 외부 AI 연결(MCP): 살아 있는 탭 상태를 도구가 다루게 손잡이를 내준다 ── */
  const apiRef = useRef<AppApi>(null as unknown as AppApi)
  apiRef.current = {
    history: () => historyRef.current,
    tabs: () => tabsRef.current,
    live: () => liveRef.current,
    commitTabs,
    stashActive,
    switchTo,
    openInTab,
    closeTab,
    setSaved,
    setFile,
    setZoom: changeZoom,
    fitZoom,
    remember: (f, text) => setRecent(rememberRecent(f, text)),
    startOpen: () => startOpen,
    vcdOpen: () => isVcdRef.current,
    showVcd: async (path) => {
      openVcdTab(await vcdSourceOf({ path }))
    },
    closeVcd: () => {
      const tab = tabsRef.current.tabs.find((x) => x.id === tabsRef.current.activeId)
      if (tab?.kind === 'vcd') void closeTab(tab.id, true)
    },
    setViewMode: (id, on) => {
      const tab = tabsRef.current.tabs.find((x) => x.id === id)
      if (!tab) return false
      const doc = tab.id === tabsRef.current.activeId ? historyRef.current.getState().present : tab.doc
      if (doc.dump) {
        // a dump is view only: turning view mode off converts the tab to an editable diagram
        if (on || tab.id !== tabsRef.current.activeId) return on
        convertDumpRef.current()
        return true
      }
      commitTabs({ type: 'update', id, patch: { viewMode: on } })
      return true
    },
    dialog: (name) => {
      if (name === 'start') setStartOpen(true)
      else if (name === 'close') setDlg(null)
      else setDlg({ k: name })
    },
    theme: () => themePref,
    setTheme,
    edgeStyle: () => edgeStyle,
    setEdgeStyle,
    defaults: () => defaults,
    setDefaults,
    rowH: () => rowH,
    dumpEnv: (id) => {
      const ds = dumpTabs.sourceOf(id)
      if (!ds) return null
      return id === tabsRef.current.activeId ? dumpActions.exportEnv() : { source: ds, visible: null, viewW: 1200 }
    },
  }
  const getMcpApi = useCallback(() => apiRef.current, [])
  const mcpHost = useMcpBridge(getMcpApi)
  const tabItems: TabItem[] = tabsState.tabs.map((t) =>
    t.id === tabsState.activeId
      ? { id: t.id, name: file.name, path: file.path, dirty, kind: t.kind ?? 'diagram' }
      : { id: t.id, name: t.file.name, path: t.file.path, dirty: isDirty(t), kind: t.kind ?? 'diagram' },
  )
  // A dump zooms over many decades, so a percentage means little there: show the time span on screen instead.
  const vcdSnap = isVcd ? getViewControl()?.store.get() : undefined
  const zoomPct = vcdSnap?.time && vcdSnap.viewW > 0 && zoom > 0 ? formatTime(vcdSnap.viewW / zoom, vcdSnap.time.tick, undefined, 1) : zoomPercent(zoom, DEFAULT_ZOOM)
  const ovShown = overviewShown(ovPref, doc.cycles)
  // 보기 모드에서는 쓰기 입구(apply, begin, end)가 아무 일도 하지 않는다. 도구도 선택 하나뿐이다.
  // 보기 모드에서는 값을 고치는 일만 막는다. 보기 동작(이름 열 너비, 행 순서, 색, 진법, 표지, 마크업 …)은 그대로 된다.
  const editApply = useMemo(() => guardValueEdit(history.apply, viewMode), [history.apply, viewMode])
  const hs = history.getState()
  const canUndoNow = history.canUndo && (!viewMode || canStepInViewMode(hs.past[hs.past.length - 1], hs.present))
  const canRedoNow = history.canRedo && (!viewMode || canStepInViewMode(hs.future[0], hs.present))
  stepRef.current = {
    undo: () => {
      const h = historyRef.current.getState()
      if (!viewModeRef.current || canStepInViewMode(h.past[h.past.length - 1], h.present)) historyRef.current.undo()
    },
    redo: () => {
      const h = historyRef.current.getState()
      if (!viewModeRef.current || canStepInViewMode(h.future[0], h.present)) historyRef.current.redo()
    },
  }
  const shownTool = effectiveTool(tool, viewMode)
  const hint = viewMode ? t('hint.viewMode') : hintFor({ tool, hover, shift: mods.shift, alt: mods.alt, arrowSelected: !!selectedArrow })
  const painterOn = shownTool === 'painter'
  const editActive = shownTool === 'draw' || shownTool === 'link' || painterOn
  const pickEditMode = (m: EditMode, sticky?: boolean) => {
    if (m === 'gap') {
      setTool('draw')
      commandsRef.current?.placeGap?.()
      return
    }
    commandsRef.current?.cancelGap?.()
    if (m === 'arrow') setTool('link')
    else if (m === 'painter') setTool('painter', sticky ? { sticky: true } : undefined)
    else setTool('draw')
  }
  const viewModeTip = isVcd ? t('tb.viewModeVcdTip') : t('tb.viewModeTip')

  return (
    <div className="app">
      <TooltipLayer />
      <header className="topbar" data-tauri-drag-region>
        <div className="brand" data-tauri-drag-region>
          <AppMenu
            groups={appMenuGroups({
              recent: recent.map((r) => ({ key: `${r.path ?? ''}|${r.name}|${r.at}`, name: r.name, onOpen: () => void openRecent(r) })),
              dark: themePref === 'dark' || (themePref === 'system' && window.matchMedia?.('(prefers-color-scheme: dark)').matches),
              onNew: () => void newDoc(),
              onOpen: () => void openDoc(),
              noDocument: showStart,
              onExport: openExport,
              onCopyImage: () => void copyImage(),
              onShortcuts: () => setDlg({ k: 'shortcuts' }),
              onManual: () => void openManual(getLang()),
              onToggleTheme: () => setTheme(themePref === 'dark' || (themePref === 'system' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) ? 'light' : 'dark'),
              onUpdates: () => setDlg({ k: 'settings', section: 'updates' }),
              onSettings: () => setDlg({ k: 'settings' }),
              onAbout: () => setDlg({ k: 'about' }),
            })}
          >
            <span>Waveformer</span>
            <CaretDown size={12} weight="bold" aria-hidden="true" />
          </AppMenu>
        </div>
        <TabBar
          tabs={tabItems}
          activeId={tabsState.activeId}
          onFocus={(id) => {
            switchTo(id)
          }}
          onClose={(id) => void closeTab(id)}
          onCloseAll={() => void closeAll()}
          onCloseOthers={(id) => void closeMany(tabsRef.current.tabs.filter((x) => x.id !== id).map((x) => x.id))}
          onCloseRight={(id) => {
            const at = tabsRef.current.tabs.findIndex((x) => x.id === id)
            void closeMany(tabsRef.current.tabs.slice(at + 1).map((x) => x.id))
          }}
          onNew={() => void newDoc()}
          onOpenSource={(id) => {
            const ds = dumpTabs.sourceOf(id)
            if (ds) openVcdTab(ds.source)
          }}
          onReorder={(from, to) => commitTabs({ type: 'reorder', from, to })}
        />
        <div className="drag-fill" data-tauri-drag-region />
        <button type="button" className="winbtn winbtn-gear" title={t('tb.settingsTip')} aria-label={t('tb.settings')} onClick={() => setDlg({ k: 'settings' })}>
          <Gear size={16} />
        </button>
        <WindowControls />
      </header>

      {showStart ? (
        <StartView
          recent={recent}
          onNew={() => void newDoc()}
          onOpen={() => void openDoc()}
          onOpenVcd={() => void pickVcd().then((x) => x && openVcdTab(x))}
          onOpenRecent={(r) => void openRecent(r)}
          onClearRecent={() => setRecent(clearRecent())}
          onRemoveRecent={(r) => setRecent(forgetRecent(r))}
          onExample={openExample}
        />
      ) : (
        <>
      <div className="toolbar" ref={toolbarRef}>
        <div className="tb-group">
          <button type="button" className="tb-btn" title={t('tb.newTip')} aria-label={t('tb.new')} onClick={() => void newDoc()}>
            <FilePlus size={16} />
          </button>
          <span className="tb-split">
            <button type="button" className="tb-btn" title={t('tb.openTip')} aria-label={t('tb.open')} onClick={() => void openDoc()}>
              <FolderOpen size={16} />
            </button>
            <button type="button" className="tb-btn caret" title={t('tb.openMore')} aria-label={t('tb.openMore')} aria-haspopup="menu" onClick={openRecentMenu}>
              <CaretDown size={12} weight="bold" />
            </button>
          </span>
          <span className="tb-split">
            <button type="button" className="tb-btn" title={t('tb.saveTip')} aria-label={t('tb.save')} onClick={() => void saveDoc(false)}>
              <FloppyDisk size={16} />
            </button>
            <button
              type="button"
              className="tb-btn caret"
              title={t('tb.saveMore')}
              aria-label={t('tb.saveMore')}
              aria-haspopup="menu"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect()
                setSaveMenu({ x: r.left, y: r.bottom + 4 })
              }}
            >
              <CaretDown size={12} weight="bold" />
            </button>
          </span>
        </div>
        <div className="tb-sep" />
        <div className="tb-group">
          <button type="button" className="tb-btn" title={t('tb.undoTip')} aria-label={t('tb.undo')} disabled={!canUndoNow} onClick={() => stepRef.current.undo()}>
            <ArrowCounterClockwise size={16} />
          </button>
          <button type="button" className="tb-btn" title={t('tb.redoTip')} aria-label={t('tb.redo')} disabled={!canRedoNow} onClick={() => stepRef.current.redo()}>
            <ArrowClockwise size={16} />
          </button>
        </div>
        <div className="tb-sep" />
        <div className={`seg tools${tiny ? ' icons' : ''}`} role="group" aria-label={t('tb.tools')}>
          <ToolButton def={TOOL_SELECT} on={shownTool === 'select'} tiny={tiny} title={t('tb.selectTip')} onClick={() => setTool('select')} />
          <ToolButton def={TOOL_EDIT} on={editActive} tiny={tiny} title={t('tb.editTip')} disabled={!toolAllowed('draw', viewMode)} onClick={() => setTool(painterOn ? 'painter' : tool === 'link' ? 'link' : 'draw')} />
          <ToolButton def={TOOL_MARKUP} on={shownTool === 'markup'} tiny={tiny} title={t('tb.markupTip')} onClick={() => setTool('markup')} />
        </div>
        {!narrow && (
          <>
          <div className="tb-sep" />
          <div className="seg" role="group" aria-label={t('tb.edge')}>
            <button
              type="button"
              className={edgeStyle === 'square' ? 'on' : ''}
              aria-pressed={edgeStyle === 'square'}
              title={t('tb.squareTip')}
              disabled={isVcd}
              onClick={() => setEdgeStyle('square')}
            >
              {t('set.square')}
            </button>
            <button
              type="button"
              className={edgeStyle === 'slope' ? 'on' : ''}
              aria-pressed={edgeStyle === 'slope'}
              title={t('tb.slantedTip')}
              disabled={isVcd}
              onClick={() => setEdgeStyle('slope')}
            >
              {t('set.slanted')}
            </button>
          </div>
          </>
        )}
        {!huge && (
          <>
            {statusChipIds(doc).includes('cycles') && (
              <>
                <div className="tb-sep" />
                <CyclesField cycles={doc.cycles} min={MIN_CYCLES} max={MAX_CYCLES} onChange={(n) => editApply((d) => setCycles(d, n))} />
              </>
            )}
            <div className="tb-sep" />
            <div className="seg tb-view" role="group" aria-label={t('tb.viewGroup')}>
              <FitButton on={fitRef.current.isOn(tabsState.activeId)} onClick={fitZoom} />
              <button type="button" className={`tb-icon-only${zoomBox ? ' on' : ''}`} title={t('tb.zoomBoxTip')} aria-label={t('tb.zoomBox')} aria-pressed={zoomBox} onClick={toggleZoomBox}>
                <ZoomBoxIcon />
              </button>
              <button type="button" className={`tb-icon-only${ovShown ? ' on' : ''}`} title={t('tb.overviewTip')} aria-label={t('tb.overview')} aria-pressed={ovShown} onClick={toggleOverview}>
                <PictureInPicture size={16} />
              </button>
            </div>
            <div className="tb-sep" />
            <div className="tb-group">
              <button
                type="button"
                className={`tb-btn${viewMode ? ' on' : ''}`}
                title={viewModeTip}
                aria-label={t('tb.viewMode')}
                aria-pressed={viewMode}
                onClick={toggleViewMode}
              >
                <Eye size={16} />
              </button>
            </div>
          </>
        )}
        <div className="tb-fill" />
        {compact && (
          <button
            type="button"
            className="tb-btn"
            title={t('tb.more')}
            aria-label={t('tb.more')}
            aria-haspopup="menu"
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect()
              setMoreMenu({ x: r.right - 200, y: r.bottom + 4 })
            }}
          >
            <DotsThree size={20} weight="bold" />
          </button>
        )}
        <div className="tb-group">
        <button
          type="button"
          className="tb-text"
          title={t('tb.exportTip')}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            setExportMenu({ x: r.left, y: r.bottom + 4 })
          }}
        >
          <ImageSquare size={16} /> {t('tb.export')} <CaretDown size={12} />
        </button>
        {!compact && (
          <>
            <button
              type="button"
              className="tb-text tb-theme"
              title={t('tb.imageThemeTip', { name: t(STYLES[imageTheme].labelKey) })}
              aria-label={t('tb.imageThemeTip', { name: t(STYLES[imageTheme].labelKey) })}
              aria-haspopup="menu"
              aria-expanded={themeMenu !== null}
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect()
                setThemeMenu({ x: r.left, y: r.bottom + 4 })
              }}
            >
              <Palette size={16} />
              <CaretDown size={12} />
            </button>
            <button type="button" className="tb-text" title={t('tb.copyTip')} onClick={() => void copyImage()}>
              <Copy size={16} /> {t('tb.copy')}
            </button>
          </>
        )}
        <button
          type="button"
          className={`tb-text${sourceOpen ? ' on' : ''}`}
          title={t('tb.sourceTip')}
          aria-pressed={sourceOpen}
          disabled={viewMode}
          onClick={() => setSourceOpen((v) => !v)}
        >
          <BracketsCurly size={16} /> {t('tb.source')}
        </button>
        </div>
      </div>

      {tool !== 'markup' ? (
        <FormatBar doc={doc} info={pinNone ? { kind: 'none', domainId: null } : selInfo} grain={grain} apply={editApply} commands={commandsRef.current} viewMode={viewMode} editStrip={editActive && !viewMode && !isVcd ? { mode: gapPlaceOn ? 'gap' : painterOn ? 'painter' : shownTool === 'link' ? 'arrow' : 'values', onPick: pickEditMode } : undefined} dump={isVcd ? { onAddRegion: () => setSelRegion(dumpActions.addRegionAtView()), onTogglePane: () => setRegionPane((v) => !v), paneOpen: regionPane } : undefined} />
      ) : (
        // 마크업 도구 줄이 WaveEditor 에서 이 자리로 들어온다(높이는 서식 줄과 같다)
        <div className="fmtbar-slot" ref={setMkHost} />
      )}

      <main className={`editor${ovShown ? ' has-overview' : ''}${isVcd && regionPane ? ' has-rpane' : ''}`} style={isVcd && regionPane ? ({ '--src-w': '272px' } as React.CSSProperties) : undefined} onPointerOver={(e) => setHover(hoverKindOf(e.target))} onPointerLeave={() => setHover(null)}>
        {isVcd && !activeDump ? (
          <div className="vcd-relink">
            <Waveform size={28} />
            <div className="vcd-relink-title">{t('vcd.relink.title')}</div>
            <div className="vcd-relink-body">{t('vcd.relink.body', { name: activeTab?.vcd?.name ?? '' })}</div>
            <button
              type="button"
              className="btn primary"
              onClick={() =>
                void pickVcd().then((x) => {
                  if (x && tabsState.activeId) dumpTabs.attach(tabsState.activeId, x)
                })
              }
            >
              {t('vcd.relink.pick')}
            </button>
          </div>
        ) : (
        <WaveEditor
          key={tabsState.activeId ?? 'none'}
          doc={doc}
          tool={shownTool}
          viewMode={viewMode}
          grain={grain}
          edgeStyle={edgeStyle}
          zoom={zoom}
          onZoom={changeZoom}
          onFitZoom={fitZoom}
          onActualZoom={() => setZoom(DEFAULT_ZOOM)}
          apply={editApply}
          begin={history.begin}
          end={history.end}
          selectedArrow={selectedArrow}
          onSelectArrow={setSelectedArrow}
          overview={ovShown}
          onToggleOverview={toggleOverview}
          onSelectionInfo={onSelectionInfo}
          onGapPlace={setGapPlaceOn}
          commandsRef={commandsRef}
          onTool={setTool}
          markup={shownTool === 'markup'}
          markupHost={mkHost}
          onMarkupDone={() => setTool('select')}
          painterSticky={painterSticky}
          onNotice={flash}
          source={activeDump ?? undefined}
          viewApply={history.apply}
          viewBegin={history.begin}
          viewEnd={history.end}
          onPickSignals={() => setPicker(true)}
          selectedRegion={selRegion}
          onSelectRegion={setSelRegion}
          selectedMarker={selMarker}
          onSelectMarker={setSelMarker}
          zoomBox={zoomBox}
          onZoomBoxChange={setZoomBox}
        />
        )}
        {isVcd && regionPane && (
          <aside className="src-pane vcd-rpane">
            <RegionPane doc={doc} apply={history.apply} selected={selRegion} onSelect={setSelRegion} selectedMarker={selMarker} onSelectMarker={setSelMarker} />
          </aside>
        )}
        {sourceOpen && !viewMode && <Suspense fallback={null}><SourcePane doc={doc} apply={history.apply} begin={history.begin} end={history.end} onClose={() => setSourceOpen(false)} /></Suspense>}
      </main>

      <StatusBar
        tool={shownTool}
        viewMode={viewMode}
        onToggleTool={() => setTool(tool === 'select' ? 'draw' : 'select')}
        hint={hint}
        onShortcuts={() => setDlg({ k: 'shortcuts' })}
        draftAt={draftAt}
        zoomCtl={{
          zoom,
          min: vcdSnap?.bounds.min ?? getViewControl()?.store.get().bounds.min ?? ZOOM_MIN,
          max: vcdSnap?.bounds.max ?? getViewControl()?.store.get().bounds.max ?? ZOOM_MAX,
          percent: zoomPct,
          slider: !isVcd,
          onTo: (z) => zoomBy(z / zoom),
          onBy: zoomBy,
          onActual: zoomActual,
        }}
        rowHeight={{ px: rowH, min: ROW_PX_MIN, max: ROW_PX_MAX, presets: Object.values(ROW_HEIGHTS), onChange: saveRowHeightPx }}
        domains={doc.domains.length}
        arrows={doc.arrows.length}
        onArrows={() => setTool('draw')}
        markers={markerSummary(doc)}
        update={update?.version ?? null}
        onUpdate={() => setDlg({ k: 'update' })}
        extra={activeDump ? <DumpStatus source={activeDump} /> : null}
        chips={statusChipIds(doc)}
        span={dumpSpanText(doc)}
        shown={shownSignals(doc)}
      />
        </>
      )}

      {picker && activeDump?.header && (
        <Suspense fallback={null}><SignalPicker
          header={activeDump.header}
          counts={activeDump.index?.counts ?? null}
          shownPaths={shownDumpPaths}
          onAdd={(vars) => history.apply((d) => addDumpRows(d, vars.map((i) => dumpRowFor(activeDump.header!, activeDump.header!.vars[i]!)).filter(Boolean)))}
          onRemove={(paths) => history.apply((d) => removeDumpRows(d, paths))}
          onClose={() => setPicker(false)}
        /></Suspense>
      )}

      {newMenu && (
        <ContextMenu
          x={newMenu.x}
          y={newMenu.y}
          label={menuLabel(t('ctx.t.new'))}
          autoFocus
          onClose={() => setNewMenu(null)}
          entries={newMenuItems({ onNew: () => void newDoc(), onStartScreen: () => setStartOpen(true) })}
        />
      )}
      {exportMenu && (
        <ContextMenu
          x={exportMenu.x}
          y={exportMenu.y}
          label={menuLabel(t('ctx.t.export'))}
          autoFocus
          onClose={() => setExportMenu(null)}
          entries={exportMenuItems({
            onOptions: openExport,
            onPng: () => void exportImage('png'),
            onSvg: () => void exportImage('svg'),
            onCopy: () => void copyImage(),
            onImageTheme: () => setThemeMenu({ x: exportMenu.x, y: exportMenu.y }),
          })}
        />
      )}
      {themeMenu && <ImageThemeMenu x={themeMenu.x} y={themeMenu.y} current={imageTheme} onPick={saveImageTheme} onClose={() => setThemeMenu(null)} />}
      {recentMenu && (
        <ContextMenu
          x={recentMenu.x}
          y={recentMenu.y}
          label={menuLabel(t('ctx.t.recentList'))}
          autoFocus
          onClose={() => setRecentMenu(null)}
          entries={recentFilesMenuItems({
            files: recent.map((r) => ({ key: `${r.path ?? ''}|${r.name}|${r.at}`, name: r.name, folder: r.path ? parentName(r.path) : t('start.thisBrowser'), onOpen: () => void openRecent(r) })),
            onClear: () => setRecent(clearRecent()),
            onVcd: () => void pickVcd().then((x) => x && openVcdTab(x)),
          })}
        />
      )}
      {saveMenu && (
        <ContextMenu
          x={saveMenu.x}
          y={saveMenu.y}
          label={menuLabel(t('tb.save'))}
          autoFocus
          onClose={() => setSaveMenu(null)}
          entries={
            isVcd
              ? vcdSaveMenuItems({ onSave: () => void saveViewSessionRef.current(), onLoad: () => void loadViewSession() })
              : saveMenuItems({ onSave: () => void saveDoc(false), onSaveAs: () => void saveDoc(true) })
          }
        />
      )}
      {moreMenu && (
        <ContextMenu
          x={moreMenu.x}
          y={moreMenu.y}
          label={menuLabel(t('ctx.t.more'))}
          autoFocus
          onClose={() => setMoreMenu(null)}
          entries={moreMenuItems({
            narrow,
            tiny,
            compact,
            huge,
            edgeStyle,
            setEdgeStyle,
            zoom: {
              onFit: fitZoom,
              onActual: zoomActual,
              onIn: () => zoomBy(1.2),
              onOut: () => zoomBy(1 / 1.2),
              onSelection: zoomSelection,
              onOverview: toggleOverview,
              overviewShown: ovShown,
            },
            cycles: statusChipIds(doc).includes('cycles') ? { value: doc.cycles, onChange: (n: number) => editApply((d) => setCycles(d, n)) } : null,
            onAddDomain: () => editApply(addDomain),
            onCopyImage: () => void copyImage(),
          })}
        />
      )}

      {dlg?.k === 'unsaved' && <UnsavedDialog name={displayName(file)} onChoose={dlg.resolve} />}
      {dlg?.k === 'unsavedMany' && <UnsavedManyDialog names={dlg.names} onChoose={dlg.resolve} />}
      {dlg?.k === 'export' && (
        <Suspense fallback={null}><ExportDialog doc={doc} dump={exportEnv} zoom={zoom} edgeStyle={edgeStyle} fileName={displayName(file)} onNotify={flash} onClose={() => setDlg(null)} /></Suspense>
      )}
      {dlg?.k === 'update' && update && (
        <Suspense fallback={null}><UpdateDialog
          update={update}
          onInstalled={async () => {
            saveSessionNow()
            await restartApp()
          }}
          onClose={() => setDlg(null)}
        /></Suspense>
      )}
      {dlg?.k === 'shortcuts' && <Suspense fallback={null}><ShortcutSheet onClose={() => setDlg(null)} onEdit={() => setDlg({ k: 'settings', section: 'shortcuts' })} /></Suspense>}
      {dlg?.k === 'about' && <Suspense fallback={null}><AboutDialog onNotify={flash} onClose={() => setDlg({ k: 'settings', section: 'updates' })} /></Suspense>}
      {dlg?.k === 'settings' && (
        <Suspense fallback={null}><SettingsModal
          initialSection={dlg.section}
          theme={themePref}
          onTheme={setTheme}
          edgeStyle={edgeStyle}
          onEdgeStyle={setEdgeStyle}
          defaults={defaults}
          onDefaults={setDefaults}
          ovPref={ovPref}
          onOvPref={(p) => {
            setOvPref(p)
            saveOverviewPref(p)
          }}
          onNotify={flash}
          recentCount={recent.length}
          onClearRecent={() => setRecent(clearRecent())}
          onResetAll={resetAllSettings}
          updates={
            isDesktop()
              ? {
                  auto: updatePrefs.auto,
                  onAuto: setAutoUpdate,
                  state: updateState,
                  version: update?.version ?? null,
                  lastCheck: updatePrefs.lastCheck,
                  onCheck: () => void runUpdateCheck(true),
                  onInstall: () => setDlg({ k: 'update' }),
                  onAbout: () => setDlg({ k: 'about' }),
                }
              : undefined
          }
          onClose={() => setDlg(null)}
        /></Suspense>
      )}
      {dropOver && (
        <div className="drop-veil">
          <div className="drop-card">{t('app.drop')}</div>
        </div>
      )}
      {mcpHost && <Suspense fallback={null}><AiActivityPill host={mcpHost} onSettings={() => setDlg({ k: 'settings', section: 'ai' })} /></Suspense>}
      {toast && <div className="toast">{toast}</div>}
    </div>
  )
}

function parentName(path: string): string {
  const parts = path.split(/[\\/]/)
  return parts.length > 1 ? (parts[parts.length - 2] ?? '') : ''
}
