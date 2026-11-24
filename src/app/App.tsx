import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { ArrowsHorizontal, Eye, PaintBrush, PencilSimpleLine } from '@phosphor-icons/react'
import { type VcdSource, VcdTabLazy, isVcdFileName, pickVcd, vcdSourceOf } from '../vcd/entry'
import { sourceFromPath } from '../vcd/files'
import { getVcdActions, useVcdUi } from '../vcd/vcdUi'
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
  Hand,
  BracketsCurly,
  ImageSquare,
  LineSegment,
  MagnifyingGlassMinus,
  MagnifyingGlassPlus,
  PictureInPicture,
  Selection as SelectionIcon,
} from '@phosphor-icons/react'
import { type Grain, type WaveDoc, createDoc, docWeight, nameWidthOf, addDomain, deleteArrow } from '../core/model'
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
import { SettingsDialog } from './shell/SettingsDialog'
import { ShortcutSheet } from './shell/ShortcutSheet'
import { StatusBar, hintFor, hoverKindOf, type HoverKind } from './shell/StatusBar'
import { type DocDefaults, createDocWithDefaults, loadDefaults, loadSaveFolder, saveDefaults, saveCopyTheme, useCopyTheme, useRowHeight } from './shell/settings'
import { SourcePane } from './edit/SourcePane'
import { type RecentFile, clearRecent, forgetRecent, isWaveFileName, loadRecent, rememberRecent } from './shell/recent'
import { useViewportWidth } from './shell/useViewportWidth'
import { useHistory } from './useHistory'
import { useWindowFit } from './useWindowFit'
import { loadSession, saveSession } from '../core/draft'
import { TabBar, type TabItem } from './tabs/TabBar'
import { type TabState, type TabsAction, type TabsState, cycleTabId, dirtyTabs, findByPath, isDirty, isPristine, newTabId, sessionInput, tabsReducer } from './tabs/tabsState'
import { StartView } from './start/StartView'
import { type Example, loadExample } from '../examples'
import { UpdateDialog } from './shell/UpdateDialog'
import type { UpdateCheckState } from './shell/UpdateSettings'
import { STARTUP_DELAY_MS, loadUpdatePrefs, saveUpdatePrefs, shouldAutoCheck } from './shell/updateCheck'
import { type AvailableUpdate, checkForUpdate, restartApp } from '../bridge/updater'
import { takeLaunchFiles, watchOpenFiles } from '../bridge/opener'
import { FormatBar } from './edit/FormatBar'
import { type EditorCommands, type EditorTool, type SelectionInfo, useEditorTool } from './edit/selectionInfo'
import { VIEW_MODE_SHORTCUT, canToggleViewMode, effectiveTool, guardEdit, toggledViewMode, toolAllowed, viewModeOf } from './edit/viewMode'
import { RIGHT_PAD, WaveEditor, ZOOM_MAX, ZOOM_MIN } from './WaveEditor'
import { getViewControl } from './viewControl'
import { loadOverviewPref, overviewShown, saveOverviewPref, zoomPercent } from './shell/viewPrefs'
import { WindowControls } from './WindowControls'
import { ContextMenu } from './menu/ContextMenu'
import { menuLabel } from './menu/model'
import { exportMenuItems, moreMenuItems, newMenuItems, recentFilesMenuItems, saveMenuItems, vcdSaveMenuItems } from './shell/appMenus'
import { buildPng, buildSvg } from './exportImage'
import { ExportDialog } from './export/ExportDialog'
import { CopyThemeMenu } from './export/CopyThemeMenu'
import { loadExportOptions } from './export/options'
import { type EdgeStyle, fitZoomFor, layoutDoc } from '../core/geometry'
import { useLang, useT } from '../i18n/react'
import { displayName, untitledFile } from '../core/untitled'
import { routeSave } from '../core/saveTarget'
import { type AppApi, createAppHost, useMcpBridge } from './mcp/useMcpBridge'
import { AiActivityPill } from './mcp/AiActivityPill'


const DEFAULT_ZOOM = 48

const TOOL_BUTTONS: { tool: EditorTool; label: 'tool.select' | 'tool.draw' | 'tool.link' | 'tool.painter' | 'tool.feedback'; tip: 'tb.selectTip' | 'tb.drawTip' | 'tb.linkTip' | 'tb.painterTip' | 'tb.feedbackTip'; icon: React.ReactNode }[] = [
  { tool: 'select', label: 'tool.select', tip: 'tb.selectTip', icon: <SelectionIcon size={16} /> },
  { tool: 'draw', label: 'tool.draw', tip: 'tb.drawTip', icon: <Hand size={16} /> },
  { tool: 'link', label: 'tool.link', tip: 'tb.linkTip', icon: <LineSegment size={16} /> },
  { tool: 'painter', label: 'tool.painter', tip: 'tb.painterTip', icon: <PaintBrush size={16} /> },
  { tool: 'feedback', label: 'tool.feedback', tip: 'tb.feedbackTip', icon: <PencilSimpleLine size={16} /> },
]

/** 예제나 가져온 문서를 처음 열 때의 zoom. 창 폭에 맞추되 너무 작거나 커지지 않게 한다. */
function autoFitZoom(doc: WaveDoc): number {
  const z = fitZoomFor(doc, window.innerWidth, nameWidthOf(doc) + RIGHT_PAD)
  return Math.max(28, Math.min(160, Math.floor(z)))
}

type Dlg = { k: 'unsaved'; resolve: (c: UnsavedChoice) => void } | { k: 'unsavedMany'; names: string[]; resolve: (c: UnsavedChoice) => void } | { k: 'settings' } | { k: 'shortcuts' } | { k: 'export' } | { k: 'update' } | null

export function App() {
  const t = useT()
  // 임시 저장본이 있으면 그 상태로 시작한다(앱 재시작·화면 새로 고침 뒤에도 작업 유지)
  // 지난번에 열어 둔 탭을 되살린다(앱 재시작·화면 새로 고침 뒤에도 작업 유지). 저장 안 한 변경이 있던 탭은
  // "저장한 문서"를 다른 객체로 두어 ● 표시가 남게 한다.
  const [initial] = useState(() => {
    const session = loadSession()
    const tabs: TabState[] = (session?.tabs ?? []).map((t) => ({
      id: t.id,
      doc: t.doc,
      saved: t.dirty ? createDocWithDefaults() : t.doc,
      past: [],
      future: [],
      file: t.file,
      zoom: t.zoom !== null ? Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, t.zoom)) : DEFAULT_ZOOM,
      scroll: { left: 0, top: 0 },
      ...(t.kind === 'vcd' && t.vcd ? { kind: 'vcd' as const, vcd: t.vcd } : {}),
      ...(t.viewMode && t.kind !== 'vcd' ? { viewMode: true } : {}),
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
  const onSelectionInfo = useCallback((info: SelectionInfo) => {
    setPinNone(false)
    setSelInfo(info)
  }, [])
  const [grain, setGrain] = useState<Grain>('full')
  const [edgeStyle, setEdgeStyleState] = useState<EdgeStyle>(loadEdgeStyle)
  const setEdgeStyle = (s: EdgeStyle) => {
    setEdgeStyleState(s)
    saveEdgeStyle(s)
  }
  const [zoom, setZoom] = useState(initial.active?.zoom ?? DEFAULT_ZOOM)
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
  const dlgRef = useRef<Dlg>(null)
  dlgRef.current = dlg
  const [dropOver, setDropOver] = useState(false)
  // VCD 탭이 읽을 파일. 탭 아이디로 찾는다. 없으면 그 탭은 파일을 다시 고르게 한다.
  const [vcdSources, setVcdSources] = useState<Record<string, VcdSource>>({})
  const [hover, setHover] = useState<HoverKind>(null)
  const [mods, setMods] = useState({ shift: false, alt: false })
  const [toast, setToast] = useState<string | null>(null)
  const activeTab = tabsState.tabs.find((x) => x.id === tabsState.activeId)
  const isVcd = activeTab?.kind === 'vcd'
  const viewMode = viewModeOf(activeTab)
  const viewModeRef = useRef(viewMode)
  viewModeRef.current = viewMode
  const isVcdRef = useRef(isVcd)
  isVcdRef.current = isVcd
  const vcdUi = useVcdUi()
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
  const copyTheme = useCopyTheme()
  const [copyMenu, setCopyMenu] = useState<{ x: number; y: number } | null>(null)
  const [sourceOpen, setSourceOpen] = useState(false)
  const [ovPref, setOvPref] = useState(loadOverviewPref)
  const showStartNow = tabsState.tabs.length === 0 || startOpen
  useLayoutEffect(() => setLevel(0), [vw, lang, showStartNow, sourceOpen])
  useLayoutEffect(() => {
    const el = toolbarRef.current
    if (el && level < 4 && el.scrollWidth > el.clientWidth + 1) setLevel(level + 1)
  })

  // 창 높이를 내용물에 맞춘다 — 행·도메인 수가 바뀔 때만 다시 잰다
  const contentHeight = useMemo(() => layoutDoc(doc, zoom, 'square', rowH).height, [doc, zoom, rowH])
  useWindowFit(contentHeight, isVcd ? vcdUi.contentH : null, true)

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
          dirty: t.kind !== 'vcd' && d !== sv,
          zoom: live ? l.zoom : t.zoom,
          ...(t.kind === 'vcd' ? { kind: 'vcd' as const, vcd: t.vcd } : {}),
          ...(t.viewMode && t.kind !== 'vcd' ? { viewMode: true } : {}),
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
        setVcdSources((prev) => (prev[existing.id] ? prev : { ...prev, [existing.id]: source }))
        switchTo(existing.id)
        return existing.id
      }
      const active = tabsRef.current.tabs.find((x) => x.id === tabsRef.current.activeId)
      // VCD 탭의 doc 는 자리표시다. 파일 내용은 탭 안의 보기가 들고 있다.
      const blank = createDoc()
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
      setVcdSources((prev) => ({ ...prev, [tab.id]: source }))
      commitTabs({ type: 'open', tab, replaceId: active && isPristine(active) ? active.id : undefined })
      loadLive(tab)
      return tab.id
    },
    [stashActive, switchTo, commitTabs, loadLive],
  )

  // 다시 시작했을 때 되살린 VCD 탭: 경로를 알면(데스크톱) 파일을 다시 연다. 아니면 탭이 파일을 다시 고르게 한다.
  useEffect(() => {
    if (!isDesktop()) return
    for (const tab of tabsRef.current.tabs) {
      if (tab.kind !== 'vcd' || !tab.vcd?.path) continue
      const id = tab.id
      void sourceFromPath(tab.vcd.path).then(
        (src) => setVcdSources((prev) => (prev[id] ? prev : { ...prev, [id]: src })),
        () => undefined,
      )
    }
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
        await getVcdActions()?.saveSession()
        return true
      }
      const current = history.present
      try {
        const text = serializeDoc(current)
        const folder = loadSaveFolder()
        const toFolder = isDesktop() && routeSave({ path: file.path, saveAs: as, folder }) === 'folder'
        const ref = await saveWaveFile(text, as ? { path: null, name: displayName(file) } : { ...file, name: displayName(file) }, { saveAs: as, folder })
        if (!ref) return false
        setFile(ref)
        setSaved(current)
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
      if (isVcdRef.current) return
      try {
        const blob =
          kind === 'svg' ? new Blob([buildSvg(doc, zoom, edgeStyle, { rowH })], { type: 'image/svg+xml' }) : await buildPng(doc, zoom, edgeStyle, undefined, { rowH })
        const where = await saveImageFile(blob, kind, displayName(file), loadSaveFolder())
        if (where) flash(t('export.saved', { format: kind.toUpperCase(), note: '' }))
      } catch (cause) {
        await showError(`${t('export.err.save')}\n${cause instanceof Error ? cause.message : String(cause)}`)
      }
    },
    [doc, zoom, edgeStyle, rowH, file.name, flash],
  )

  const copyImage = useCallback(async () => {
    if (isVcdRef.current) return
    try {
      await copyImageToClipboard(await buildPng(doc, zoom, edgeStyle, undefined, { rowH, options: { style: copyTheme } }))
      flash(t('export.copied'))
    } catch (cause) {
      await showError(`${t('export.err.copy')}\n${cause instanceof Error ? cause.message : String(cause)}`)
    }
  }, [doc, zoom, edgeStyle, rowH, copyTheme, flash])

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

  /* ── 단축키 ── */
  /** 문서 전체가 가로로 꼭 들어오는 zoom. 이름 열과 오른쪽 여백을 뺀 폭 기준. */
  const fitZoom = useCallback(() => {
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
      const shown = overviewShown(p, isVcdRef.current ? Number.POSITIVE_INFINITY : historyRef.current.present.cycles)
      const next = shown ? 'off' : 'on'
      saveOverviewPref(next)
      return next
    })
  }, [])
  const toggleViewMode = useCallback(() => {
    const tab = tabsRef.current.tabs.find((x) => x.id === tabsRef.current.activeId)
    if (!tab || !canToggleViewMode(tab)) return
    const next = toggledViewMode(tab)
    commitTabs({ type: 'update', id: tab.id, patch: { viewMode: next } })
    flash(next ? t('tb.viewModeOn') : t('tb.viewModeOff'))
  }, [commitTabs, flash])
  const actions = {
    toggleViewMode,
    newDoc,
    openDoc,
    saveDoc,
    copyImage,
    openExport: () => setDlg({ k: 'export' }),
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

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      if (dlgRef.current) return
      const k = e.key.toLowerCase()
      const a = actionsRef.current
      if (e.ctrlKey || e.metaKey) {
        if (k === 'h' && e.shiftKey) a.toggleViewMode()
        else if (k === 'z' && !e.shiftKey) viewModeRef.current || history.undo()
        else if (k === 'y' || (k === 'z' && e.shiftKey)) viewModeRef.current || history.redo()
        else if (k === 's') void a.saveDoc(e.shiftKey)
        else if (k === 'o') void a.openDoc()
        else if (k === 'n' || k === 't') void a.newDoc()
        else if (k === 'w') (e.shiftKey ? a.closeAll() : a.closeTab())
        else if (k === 'tab') a.cycleTab(e.shiftKey ? -1 : 1)
        else if (k === 'c' && e.shiftKey) void a.copyImage()
        else if (k === 'e' && e.shiftKey) isVcdRef.current || a.openExport()
        else if (k === 'j' && e.shiftKey) viewModeRef.current || setSourceOpen((v) => !v)
        else if (k === ',') setDlg({ k: 'settings' })
        else if (k === 'm' && e.shiftKey) a.toggleOverview()
        else if (e.code === 'Digit0' && e.shiftKey) a.zoomSelection()
        else if (k === '=' || k === '+') a.zoomBy(1.2)
        else if (k === '-') a.zoomBy(1 / 1.2)
        else if (k === '0') a.fitZoom()
        else if (k === '1') a.zoomActual()
        else return
        e.preventDefault()
        return
      }
      // 보기 모드에서는 선택 도구만 쓴다. VCD 탭에서는 도구 키가 아무 일도 하지 않는다.
      const locked = viewModeRef.current
      if (k === 'v') setTool('select')
      else if (k === 'b') locked || setTool('draw')
      else if (k === 'l') locked || setTool('link')
      else if (k === 'p') locked || setTool('painter', { sticky: tool === 'painter' })
      else if (k === 'f') locked ? undefined : setTool('feedback')
      else if (k === 'g') locked || setGrain((g) => (g === 'full' ? 'half' : 'full'))
      else if (k === '?' || k === 'f1') setDlg({ k: 'shortcuts' })
      else if ((k === 'delete' || k === 'backspace') && selectedArrow && !locked) {
        const id = selectedArrow
        history.apply((d) => deleteArrow(d, id))
        setSelectedArrow(null)
      } else if (k === 'escape') setSelectedArrow(null)
      else return
      // 도구 키를 눌러도 보기 모드에서는 아무 일도 없으므로 키는 그대로 다른 곳으로 간다
      if (locked && 'blpfg'.includes(k) && k.length === 1) return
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
      if (!tab || !canToggleViewMode(tab)) return false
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
  }
  const mcpHost = useMemo(() => createAppHost(() => apiRef.current), [])
  useMcpBridge(mcpHost)
  const tabItems: TabItem[] = tabsState.tabs.map((t) =>
    t.id === tabsState.activeId
      ? { id: t.id, name: file.name, path: file.path, dirty, kind: t.kind ?? 'diagram' }
      : { id: t.id, name: t.file.name, path: t.file.path, dirty: isDirty(t), kind: t.kind ?? 'diagram' },
  )
  const zoomPct = isVcd ? vcdUi.pct : zoomPercent(zoom, DEFAULT_ZOOM)
  const ovShown = isVcd ? ovPref !== 'off' : overviewShown(ovPref, doc.cycles)
  // 보기 모드에서는 쓰기 입구(apply, begin, end)가 아무 일도 하지 않는다. 도구도 선택 하나뿐이다.
  const editApply = useMemo(() => guardEdit(history.apply, viewMode), [history.apply, viewMode])
  const editBegin = useMemo(() => guardEdit(history.begin, viewMode), [history.begin, viewMode])
  const editEnd = useMemo(() => guardEdit(history.end, viewMode), [history.end, viewMode])
  const shownTool = effectiveTool(tool, viewMode)
  const hint = viewMode ? t('hint.viewMode') : hintFor({ tool, hover, shift: mods.shift, alt: mods.alt, arrowSelected: !!selectedArrow })
  const viewModeTip = isVcd ? t('tb.viewModeVcdTip') : t('tb.viewModeTip')

  return (
    <div className="app">
      <header className="topbar" data-tauri-drag-region>
        <div className="brand" data-tauri-drag-region>
          <img src="/logo.svg" alt="" width={18} height={18} draggable={false} data-tauri-drag-region />
          <span data-tauri-drag-region>Waveformer</span>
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
            <FilePlus size={17} />
          </button>
          <span className="tb-split">
            <button type="button" className="tb-btn" title={t('tb.openTip')} aria-label={t('tb.open')} onClick={() => void openDoc()}>
              <FolderOpen size={17} />
            </button>
            <button type="button" className="tb-btn caret" title={t('tb.openMore')} aria-label={t('tb.openMore')} aria-haspopup="menu" onClick={openRecentMenu}>
              <CaretDown size={10} weight="bold" />
            </button>
          </span>
          <span className="tb-split">
            <button type="button" className="tb-btn" title={t('tb.saveTip')} aria-label={t('tb.save')} onClick={() => void saveDoc(false)}>
              <FloppyDisk size={17} />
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
              <CaretDown size={10} weight="bold" />
            </button>
          </span>
        </div>
        <div className="tb-sep" />
        <div className="tb-group">
          <button type="button" className="tb-btn" title={t('tb.undoTip')} aria-label={t('tb.undo')} disabled={!history.canUndo || viewMode} onClick={history.undo}>
            <ArrowCounterClockwise size={17} />
          </button>
          <button type="button" className="tb-btn" title={t('tb.redoTip')} aria-label={t('tb.redo')} disabled={!history.canRedo || viewMode} onClick={history.redo}>
            <ArrowClockwise size={17} />
          </button>
        </div>
        <div className="tb-sep" />
        <div className={`seg tools${tiny ? ' icons' : ''}`} role="group" aria-label={t('tb.tools')}>
          {TOOL_BUTTONS.map((b) => (
            <button
              key={b.tool}
              type="button"
              className={shownTool === b.tool && !isVcd ? 'on' : ''}
              aria-pressed={shownTool === b.tool && !isVcd}
              aria-label={t(b.label)}
              title={t(b.tip)}
              disabled={!toolAllowed(b.tool, viewMode) || (isVcd && b.tool === 'select')}
              onClick={() => setTool(b.tool)}
              onDoubleClick={b.tool === 'painter' ? () => setTool('painter', { sticky: true }) : undefined}
            >
              {b.icon} {!tiny && t(b.label)}
            </button>
          ))}
        </div>
        <div className="tb-sep" />
        <div className="seg" role="group" aria-label={t('tb.step')}>
          <button type="button" className={grain === 'full' ? 'on' : ''} aria-pressed={grain === 'full'} title={t('tb.stepFullTip')} disabled={isVcd} onClick={() => setGrain('full')}>
            1T
          </button>
          <button type="button" className={grain === 'half' ? 'on' : ''} aria-pressed={grain === 'half'} title={t('tb.stepHalfTip')} disabled={isVcd} onClick={() => setGrain('half')}>
            ½T
          </button>
        </div>
        {!narrow && (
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
        )}
        {!huge && (
          <>
            <div className="tb-sep" />
            <div className="tb-group">
              <button type="button" className="tb-btn" title={t('tb.zoomOutTip')} aria-label={t('tb.zoomOut')} onClick={() => zoomBy(1 / 1.2)}>
                <MagnifyingGlassMinus size={17} />
              </button>
              <button type="button" className="tb-zoom" title={t('tb.zoomActualTip')} onClick={zoomActual}>
                {zoomPct}
              </button>
              <button type="button" className="tb-btn" title={t('tb.zoomInTip')} aria-label={t('tb.zoomIn')} onClick={() => zoomBy(1.2)}>
                <MagnifyingGlassPlus size={17} />
              </button>
              <button type="button" className="tb-btn" title={t('tb.fitTip')} aria-label={t('tb.fit')} onClick={fitZoom}>
                <ArrowsHorizontal size={17} />
              </button>
              <button type="button" className={`tb-btn${ovShown ? ' on' : ''}`} title={t('tb.overviewTip')} aria-label={t('tb.overview')} aria-pressed={ovShown} onClick={toggleOverview}>
                <PictureInPicture size={17} />
              </button>
              <button
                type="button"
                className={`tb-btn${viewMode ? ' on' : ''}`}
                title={viewModeTip}
                aria-label={t('tb.viewMode')}
                aria-pressed={viewMode}
                disabled={isVcd}
                onClick={toggleViewMode}
              >
                <Eye size={17} />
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
        <button
          type="button"
          className="tb-text"
          title={t('tb.exportTip')}
          disabled={isVcd}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            setExportMenu({ x: r.left, y: r.bottom + 4 })
          }}
        >
          <ImageSquare size={16} /> {t('tb.export')} <CaretDown size={11} />
        </button>
        {!compact && (
          <span className="tb-split">
            <button type="button" className="tb-text" title={t('tb.copyTip')} disabled={isVcd} onClick={() => void copyImage()}>
              <Copy size={16} /> {t('tb.copy')}
            </button>
            <button
              type="button"
              className="tb-text tb-caret"
              title={t('export.copyThemeTip')}
              aria-label={t('export.copyThemeTip')}
              aria-haspopup="menu"
              disabled={isVcd}
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect()
                setCopyMenu({ x: r.right - 190, y: r.bottom + 4 })
              }}
            >
              <CaretDown size={11} />
            </button>
          </span>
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

      {isVcd ? null : tool !== 'feedback' || viewMode ? (
        <FormatBar doc={doc} info={pinNone ? { kind: 'none', domainId: null } : selInfo} grain={grain} apply={editApply} commands={commandsRef.current} viewMode={viewMode} />
      ) : (
        // 같은 높이의 안내 줄: 피드백 모드에 들어가도 화면이 위로 튀지 않는다
        <div className="fmtbar fmtbar-feedback" role="status">
          <PencilSimpleLine size={15} />
          <span className="fb-label">{t('fb.modeHint')}</span>
        </div>
      )}

      {isVcd ? null : (
      <main className={`editor${ovShown ? ' has-overview' : ''}`} onPointerOver={(e) => setHover(hoverKindOf(e.target))} onPointerLeave={() => setHover(null)}>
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
          begin={editBegin}
          end={editEnd}
          selectedArrow={selectedArrow}
          onSelectArrow={setSelectedArrow}
          overview={ovShown}
          onToggleOverview={toggleOverview}
          onSelectionInfo={onSelectionInfo}
          commandsRef={commandsRef}
          onTool={setTool}
          feedback={shownTool === 'feedback'}
          onFeedbackDone={() => setTool('select')}
          painterSticky={painterSticky}
          onNotice={flash}
        />
        {sourceOpen && !viewMode && <SourcePane doc={doc} apply={history.apply} begin={history.begin} end={history.end} onClose={() => setSourceOpen(false)} />}
      </main>
      )}

      {isVcd ? null : (
      <StatusBar
        tool={shownTool}
        viewMode={viewMode}
        onViewMode={toggleViewMode}
        onToggleTool={() => setTool(tool === 'draw' ? 'link' : 'draw')}
        hint={hint}
        onShortcuts={() => setDlg({ k: 'shortcuts' })}
        draftAt={draftAt}
        grain={grain}
        onToggleGrain={() => setGrain((g) => (g === 'full' ? 'half' : 'full'))}
        cycles={doc.cycles}
        onCycles={() => {
          // The cycles field lives in the format bar's "nothing selected" mode
          setPinNone(true)
          requestAnimationFrame(() => {
            const input = document.querySelector<HTMLInputElement>('.fb-cycles')
            input?.focus()
            input?.select()
          })
        }}
        domains={doc.domains.length}
        arrows={doc.arrows.length}
        onArrows={() => setTool('link')}
        markers={markerSummary(doc)}
        update={update?.version ?? null}
        onUpdate={() => setDlg({ k: 'update' })}
      />
      )}
        </>
      )}

      {/* VCD 탭은 가려 둔 채로도 살아 있다. 다시 돌아오면 바로 보이고, 파일을 두 번 읽지 않는다. */}
      <Suspense fallback={null}>
        {tabsState.tabs
          .filter((x) => x.kind === 'vcd' && x.vcd)
          .map((x) => (
            <VcdTabLazy
              key={x.id}
              tabId={x.id}
              active={!showStart && x.id === tabsState.activeId}
              info={x.vcd!}
              source={vcdSources[x.id] ?? null}
              overview={ovPref !== 'off'}
              onSession={(json) => commitTabs({ type: 'update', id: x.id, patch: { vcd: { ...(tabsRef.current.tabs.find((y) => y.id === x.id)?.vcd ?? x.vcd!), session: json } } })}
              onRelink={(src) => setVcdSources((prev) => ({ ...prev, [x.id]: src }))}
              onImport={(next, name) => openInTab(next, { path: null, name }, { fit: true })}
              onShortcuts={() => setDlg({ k: 'shortcuts' })}
            />
          ))}
      </Suspense>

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
            onOptions: () => setDlg({ k: 'export' }),
            onPng: () => void exportImage('png'),
            onSvg: () => void exportImage('svg'),
            onCopy: () => void copyImage(),
            onCopyTheme: () => setCopyMenu({ x: exportMenu.x, y: exportMenu.y }),
          })}
        />
      )}
      {copyMenu && <CopyThemeMenu x={copyMenu.x} y={copyMenu.y} current={copyTheme} onPick={saveCopyTheme} onClose={() => setCopyMenu(null)} />}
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
              ? vcdSaveMenuItems({ onSave: () => void getVcdActions()?.saveSession(), onLoad: () => void getVcdActions()?.loadSession() })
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
            onAddDomain: () => editApply(addDomain),
            onCopyImage: () => void copyImage(),
          })}
        />
      )}

      {dlg?.k === 'unsaved' && <UnsavedDialog name={displayName(file)} onChoose={dlg.resolve} />}
      {dlg?.k === 'unsavedMany' && <UnsavedManyDialog names={dlg.names} onChoose={dlg.resolve} />}
      {dlg?.k === 'export' && (
        <ExportDialog doc={doc} zoom={zoom} edgeStyle={edgeStyle} fileName={displayName(file)} onNotify={flash} onClose={() => setDlg(null)} />
      )}
      {dlg?.k === 'update' && update && (
        <UpdateDialog
          update={update}
          onInstalled={async () => {
            saveSessionNow()
            await restartApp()
          }}
          onClose={() => setDlg(null)}
        />
      )}
      {dlg?.k === 'shortcuts' && <ShortcutSheet onClose={() => setDlg(null)} />}
      {dlg?.k === 'settings' && (
        <SettingsDialog
          theme={themePref}
          onTheme={setTheme}
          edgeStyle={edgeStyle}
          onEdgeStyle={setEdgeStyle}
          defaults={defaults}
          onDefaults={setDefaults}
          onNotify={flash}
          updates={
            isDesktop()
              ? {
                  auto: updatePrefs.auto,
                  onAuto: setAutoUpdate,
                  state: updateState,
                  version: update?.version ?? null,
                  onCheck: () => void runUpdateCheck(true),
                  onInstall: () => setDlg({ k: 'update' }),
                }
              : undefined
          }
          onClose={() => setDlg(null)}
        />
      )}
      {dropOver && (
        <div className="drop-veil">
          <div className="drop-card">{t('app.drop')}</div>
        </div>
      )}
      <AiActivityPill host={mcpHost} />
      {toast && <div className="toast">{toast}</div>}
    </div>
  )
}

function parentName(path: string): string {
  const parts = path.split(/[\\/]/)
  return parts.length > 1 ? (parts[parts.length - 2] ?? '') : ''
}
