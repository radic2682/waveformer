import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Waveform } from '@phosphor-icons/react'
import { type VcdSource, VcdScreenLazy, isVcdFileName, pickVcd, vcdSourceOf } from '../vcd/entry'
import {
  ArrowClockwise,
  ArrowCounterClockwise,
  CaretDown,
  ClockCounterClockwise,
  Copy,
  DotsThree,
  FilePlus,
  FloppyDisk,
  FolderOpen,
  Gear,
  Hand,
  ImageSquare,
  LineSegment,
  MagnifyingGlassMinus,
  MagnifyingGlassPlus,
  Minus,
  Plus,
  Selection as SelectionIcon,
} from '@phosphor-icons/react'
import { type Grain, type WaveDoc, MAX_CYCLES, MIN_CYCLES, addDomain, deleteArrow, setCycles } from '../core/model'
import { parseWaveFile, serializeDoc } from '../core/wavedrom'
import { markerSummary } from '../core/markers'
import { type ThemePreference, loadEdgeStyle, loadThemePreference, saveEdgeStyle, saveThemePreference } from '../core/theme'
import {
  type FileRef,
  copyImageToClipboard,
  openWaveFile,
  readDroppedFile,
  readWaveFile,
  saveImageFile,
  saveWaveFile,
  showError,
} from '../bridge/files'
import { interceptWindowClose, isDesktop, setWindowTitle, watchFileDrop } from '../bridge/window'
import { Dialog, UnsavedDialog, type UnsavedChoice } from './shell/Dialog'
import { SettingsDialog } from './shell/SettingsDialog'
import { ShortcutSheet } from './shell/ShortcutSheet'
import { StatusBar, hintFor, hoverKindOf, type HoverKind } from './shell/StatusBar'
import { type DocDefaults, createDocWithDefaults, loadDefaults, saveDefaults } from './shell/settings'
import { type RecentFile, clearRecent, forgetRecent, isWaveFileName, loadRecent, rememberRecent } from './shell/recent'
import { useViewportWidth } from './shell/useViewportWidth'
import { useHistory } from './useHistory'
import { useWindowFit } from './useWindowFit'
import { loadDraft, saveDraft } from '../core/draft'
import { type Tool, WaveEditor, ZOOM_MAX, ZOOM_MIN } from './WaveEditor'
import { WindowControls } from './WindowControls'
import { Menu } from './Floating'
import { buildPng, buildSvg } from './exportImage'
import { type EdgeStyle, layoutDoc } from '../core/geometry'

const UNTITLED: FileRef = { path: null, name: '제목 없음' }
const DEFAULT_ZOOM = 48

type Dlg = { k: 'unsaved'; resolve: (c: UnsavedChoice) => void } | { k: 'settings' } | { k: 'shortcuts' } | null

export function App() {
  // 임시 저장본이 있으면 그 상태로 시작한다(앱 재시작·화면 새로 고침 뒤에도 작업 유지)
  const [initial] = useState(() => {
    const draft = loadDraft()
    if (!draft) return { doc: createDocWithDefaults(), file: UNTITLED, dirty: false, restored: false }
    return { doc: draft.doc, file: draft.file, dirty: draft.dirty, restored: draft.dirty }
  })
  const history = useHistory<WaveDoc>(initial.doc)
  const doc = history.present
  // 저장 안 한 변경이 있던 임시본이면 "저장한 문서"를 다른 객체로 두어 ● 표시가 남게 한다
  const [saved, setSaved] = useState<WaveDoc>(() => (initial.dirty ? createDocWithDefaults() : initial.doc))
  const [file, setFile] = useState<FileRef>(initial.file)
  const [draftAt, setDraftAt] = useState<number | null>(null)
  const [tool, setTool] = useState<Tool>('hand')
  const [grain, setGrain] = useState<Grain>('full')
  const [edgeStyle, setEdgeStyleState] = useState<EdgeStyle>(loadEdgeStyle)
  const setEdgeStyle = (s: EdgeStyle) => {
    setEdgeStyleState(s)
    saveEdgeStyle(s)
  }
  const [zoom, setZoom] = useState(DEFAULT_ZOOM)
  const [selectedArrow, setSelectedArrow] = useState<string | null>(null)
  const [themePref, setThemePref] = useState<ThemePreference>(loadThemePreference)
  const [defaults, setDefaultsState] = useState<DocDefaults>(loadDefaults)
  const [exportMenu, setExportMenu] = useState<{ x: number; y: number } | null>(null)
  const [recentMenu, setRecentMenu] = useState<{ x: number; y: number } | null>(null)
  const [moreMenu, setMoreMenu] = useState<{ x: number; y: number } | null>(null)
  const [recent, setRecent] = useState<RecentFile[]>(loadRecent)
  const [dlg, setDlg] = useState<Dlg>(null)
  const dlgRef = useRef<Dlg>(null)
  dlgRef.current = dlg
  const [dropOver, setDropOver] = useState(false)
  const [vcd, setVcd] = useState<VcdSource | null>(null)
  const [hover, setHover] = useState<HoverKind>(null)
  const [mods, setMods] = useState({ shift: false, alt: false })
  const [toast, setToast] = useState<string | null>(null)
  const dirty = doc !== saved
  const vw = useViewportWidth()
  const compact = vw < 1200
  const narrow = vw < 1040

  // 창 높이를 내용물에 맞춘다 — 행·도메인 수가 바뀔 때만 다시 잰다
  const contentHeight = useMemo(() => layoutDoc(doc, zoom).height, [doc, zoom])
  useWindowFit(contentHeight)

  /* ── 테마: 시스템이면 data-theme 을 비워 tokens.css 의 prefers-color-scheme 을 따른다 ── */
  useEffect(() => {
    const root = document.documentElement
    if (themePref === 'system') delete root.dataset.theme
    else root.dataset.theme = themePref
  }, [themePref])

  useEffect(() => {
    setWindowTitle(`${dirty ? '• ' : ''}${file.name} — Waveformer`)
  }, [file.name, dirty])

  useEffect(() => {
    const t = window.setTimeout(() => {
      const at = saveDraft({ doc, file, dirty })
      if (at) setDraftAt(at)
    }, 400)
    return () => window.clearTimeout(t)
  }, [doc, file, dirty])

  const flash = useCallback((msg: string) => {
    setToast(msg)
    window.setTimeout(() => setToast((t) => (t === msg ? null : t)), 2200)
  }, [])

  // 임시 저장본에서 저장 안 한 작업을 되살렸으면 한 번 알린다
  useEffect(() => {
    if (initial.restored) flash('저장하지 않은 작업을 임시 저장본에서 되살렸습니다')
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

  /** 저장 안 한 변경을 버려도 되는가. 앱 스타일 대화상자로 저장 / 저장 안 함 / 취소를 묻는다. */
  const okToDiscard = useCallback(async () => {
    if (!dirtyRef.current) return true
    const choice = await askUnsaved()
    if (choice === 'cancel') return false
    if (choice === 'discard') return true
    return saveRef.current(false)
  }, [askUnsaved])

  const load = useCallback(
    (next: WaveDoc, ref: FileRef) => {
      history.reset(next)
      setSaved(next)
      setFile(ref)
      setSelectedArrow(null)
    },
    [history],
  )

  const newDoc = useCallback(async () => {
    if (!(await okToDiscard())) return
    load(createDocWithDefaults(), UNTITLED)
  }, [okToDiscard, load])

  const openOpened = useCallback(
    async (opened: { path: string | null; name: string; text: string }) => {
      let next: WaveDoc
      try {
        next = parseWaveFile(opened.text)
      } catch (cause) {
        await showError(`파일을 열 수 없습니다.\n${cause instanceof Error ? cause.message : String(cause)}`)
        return
      }
      if (!(await okToDiscard())) return
      load(next, { path: opened.path, name: opened.name })
      setRecent(rememberRecent({ path: opened.path, name: opened.name }, opened.text))
    },
    [okToDiscard, load],
  )

  const showVcd = useCallback(
    (x: { file?: File; path?: string }) =>
      void vcdSourceOf(x).then(setVcd, (cause) => showError(`파일을 열 수 없습니다.\n${cause instanceof Error ? cause.message : String(cause)}`)),
    [],
  )

  const openDoc = useCallback(async () => {
    let opened: Awaited<ReturnType<typeof openWaveFile>>
    try {
      opened = await openWaveFile()
    } catch (cause) {
      await showError(`파일을 열 수 없습니다.\n${cause instanceof Error ? cause.message : String(cause)}`)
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
        else throw new Error('이 파일은 다시 열 수 없습니다.')
      } catch (cause) {
        setRecent(forgetRecent(r))
        await showError(`파일을 열 수 없습니다.\n${cause instanceof Error ? cause.message : String(cause)}`)
        return
      }
      await openOpened(opened)
    },
    [openOpened],
  )

  const saveDoc = useCallback(
    async (as: boolean): Promise<boolean> => {
      const current = history.present
      try {
        const text = serializeDoc(current)
        const ref = await saveWaveFile(text, as ? { path: null, name: file.name } : file)
        if (!ref) return false
        setFile(ref)
        setSaved(current)
        setRecent(rememberRecent(ref, text))
        flash('저장했습니다')
        return true
      } catch (cause) {
        await showError(`저장하지 못했습니다.\n${cause instanceof Error ? cause.message : String(cause)}`)
        return false
      }
    },
    [history.present, file, flash],
  )
  saveRef.current = saveDoc

  const exportImage = useCallback(
    async (kind: 'png' | 'svg') => {
      try {
        const blob =
          kind === 'svg' ? new Blob([buildSvg(doc, zoom, edgeStyle)], { type: 'image/svg+xml' }) : await buildPng(doc, zoom, edgeStyle)
        const where = await saveImageFile(blob, kind, file.name)
        if (where) flash(`${kind.toUpperCase()}로 저장했습니다`)
      } catch (cause) {
        await showError(`이미지를 저장하지 못했습니다.\n${cause instanceof Error ? cause.message : String(cause)}`)
      }
    },
    [doc, zoom, edgeStyle, file.name, flash],
  )

  const copyImage = useCallback(async () => {
    try {
      await copyImageToClipboard(await buildPng(doc, zoom, edgeStyle))
      flash('이미지를 클립보드에 복사했습니다')
    } catch (cause) {
      await showError(`복사하지 못했습니다.\n${cause instanceof Error ? cause.message : String(cause)}`)
    }
  }, [doc, zoom, edgeStyle, flash])

  /* 창을 닫을 때 저장 안 한 변경 확인 */
  useEffect(() => {
    let stop: (() => void) | undefined
    let alive = true
    void interceptWindowClose(
      async () => {
        if (!(await okToDiscard())) throw new Error('cancelled')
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
  }, [okToDiscard])

  /* 파일을 창에 끌어다 놓아 열기 */
  const openDroppedRef = useRef<(f: File | string) => void>(() => undefined)
  openDroppedRef.current = (f) => {
    const name = typeof f === 'string' ? (f.split(/[\\/]/).pop() ?? f) : f.name
    if (isVcdFileName(name)) {
      showVcd(typeof f === 'string' ? { path: f } : { file: f })
      return
    }
    if (!isWaveFileName(name)) {
      void showError('.json, .json5, .wavejson 파일만 열 수 있습니다.')
      return
    }
    void (typeof f === 'string' ? readWaveFile(f) : readDroppedFile(f)).then(openOpened, (cause) =>
      showError(`파일을 열 수 없습니다.\n${cause instanceof Error ? cause.message : String(cause)}`),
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

  /* ── 단축키 ── */
  const changeZoom = useCallback((z: number) => setZoom(Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, z))), [])
  const actions = { newDoc, openDoc, saveDoc, copyImage }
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
        if (k === 'z' && !e.shiftKey) history.undo()
        else if (k === 'y' || (k === 'z' && e.shiftKey)) history.redo()
        else if (k === 's') void a.saveDoc(e.shiftKey)
        else if (k === 'o') void a.openDoc()
        else if (k === 'n') void a.newDoc()
        else if (k === 'c' && e.shiftKey) void a.copyImage()
        else if (k === ',') setDlg({ k: 'settings' })
        else if (k === '=' || k === '+') setZoom((z) => Math.min(ZOOM_MAX, z * 1.2))
        else if (k === '-') setZoom((z) => Math.max(ZOOM_MIN, z / 1.2))
        else if (k === '0') setZoom(DEFAULT_ZOOM)
        else return
        e.preventDefault()
        return
      }
      if (k === 'h' || k === 'v') setTool('hand')
      else if (k === 'p' || k === 'a') setTool('point')
      else if (k === 's') setTool('select')
      else if (k === 'g') setGrain((g) => (g === 'full' ? 'half' : 'full'))
      else if (k === '?' || k === 'f1') setDlg({ k: 'shortcuts' })
      else if ((k === 'delete' || k === 'backspace') && selectedArrow) {
        const id = selectedArrow
        history.apply((d) => deleteArrow(d, id))
        setSelectedArrow(null)
      } else if (k === 'escape') setSelectedArrow(null)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [history, selectedArrow])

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
  const zoomPct = Math.round((zoom / DEFAULT_ZOOM) * 100)
  const hint = hintFor({ tool, hover, shift: mods.shift, alt: mods.alt, arrowSelected: !!selectedArrow })

  return (
    <div className="app">
      <header className="topbar" data-tauri-drag-region>
        <div className="brand" data-tauri-drag-region>
          <img src="/logo.svg" alt="" width={18} height={18} draggable={false} data-tauri-drag-region />
          <span data-tauri-drag-region>Waveformer</span>
        </div>
        <div className="doc-title" data-tauri-drag-region title={file.path ?? file.name}>
          <span className="doc-name" data-tauri-drag-region>
            {file.name}
          </span>
          {dirty && <span className="dirty-dot" title="저장하지 않은 변경이 있습니다" />}
        </div>
        <div className="drag-fill" data-tauri-drag-region />
        <button type="button" className="winbtn winbtn-gear" title="설정 (Ctrl+,)" aria-label="설정" onClick={() => setDlg({ k: 'settings' })}>
          <Gear size={16} />
        </button>
        <WindowControls />
      </header>

      <div className="toolbar">
        <div className="tb-group">
          <button type="button" className="tb-btn" title="새로 만들기 (Ctrl+N)" aria-label="새로 만들기" onClick={() => void newDoc()}>
            <FilePlus size={17} />
          </button>
          <button type="button" className="tb-btn" title="열기 (Ctrl+O)" aria-label="열기" onClick={() => void openDoc()}>
            <FolderOpen size={17} />
          </button>
          <button type="button" className="tb-btn" title="VCD 파일을 엽니다" aria-label="VCD 열기" onClick={() => void pickVcd().then((s) => s && setVcd(s))}>
            <Waveform size={17} />
          </button>
          <button type="button" className="tb-btn" title="최근 파일" aria-label="최근 파일" onClick={openRecentMenu}>
            <ClockCounterClockwise size={17} />
          </button>
          <button type="button" className="tb-btn" title="저장 (Ctrl+S)" aria-label="저장" onClick={() => void saveDoc(false)}>
            <FloppyDisk size={17} />
          </button>
        </div>
        <div className="tb-sep" />
        <div className="tb-group">
          <button type="button" className="tb-btn" title="실행 취소 (Ctrl+Z)" aria-label="실행 취소" disabled={!history.canUndo} onClick={history.undo}>
            <ArrowCounterClockwise size={17} />
          </button>
          <button type="button" className="tb-btn" title="다시 실행 (Ctrl+Y)" aria-label="다시 실행" disabled={!history.canRedo} onClick={history.redo}>
            <ArrowClockwise size={17} />
          </button>
        </div>
        <div className="tb-sep" />
        <div className="seg" role="group" aria-label="도구">
          <button type="button" className={tool === 'hand' ? 'on' : ''} aria-pressed={tool === 'hand'} title="칸을 눌러 값을 그립니다 (H)" onClick={() => setTool('hand')}>
            <Hand size={16} /> 그리기
          </button>
          <button type="button" className={tool === 'point' ? 'on' : ''} aria-pressed={tool === 'point'} title="전이끼리 화살표로 연결합니다 (P)" onClick={() => setTool('point')}>
            <LineSegment size={16} /> 연결
          </button>
          <button type="button" className={tool === 'select' ? 'on' : ''} aria-pressed={tool === 'select'} title="끌어서 칸 범위를 고릅니다 (S)" onClick={() => setTool('select')}>
            <SelectionIcon size={16} /> 선택
          </button>
        </div>
        <div className="seg" role="group" aria-label="편집 단위">
          <button type="button" className={grain === 'full' ? 'on' : ''} aria-pressed={grain === 'full'} title="한 사이클 단위로 편집합니다 (G)" onClick={() => setGrain('full')}>
            1T
          </button>
          <button type="button" className={grain === 'half' ? 'on' : ''} aria-pressed={grain === 'half'} title="반 사이클 단위로 편집합니다 (G)" onClick={() => setGrain('half')}>
            ½T
          </button>
        </div>
        {!narrow && (
          <div className="seg" role="group" aria-label="전이 모양">
            <button
              type="button"
              className={edgeStyle === 'square' ? 'on' : ''}
              aria-pressed={edgeStyle === 'square'}
              title="직각 전이는 클럭 edge에서 바로 바뀝니다"
              onClick={() => setEdgeStyle('square')}
            >
              직각
            </button>
            <button
              type="button"
              className={edgeStyle === 'slope' ? 'on' : ''}
              aria-pressed={edgeStyle === 'slope'}
              title="사선 전이는 edge 직후에 바뀝니다"
              onClick={() => setEdgeStyle('slope')}
            >
              사선
            </button>
          </div>
        )}
        <div className="tb-sep" />
        <div className="tb-group stepper" role="group" aria-label="사이클 수" title="기준 클럭의 사이클 수">
          <span className="tb-label">사이클</span>
          <button type="button" className="tb-btn sm" title="사이클 줄이기" aria-label="사이클 줄이기" disabled={doc.cycles <= MIN_CYCLES} onClick={() => history.apply((d) => setCycles(d, d.cycles - 1))}>
            <Minus size={13} />
          </button>
          <CycleInput value={doc.cycles} onCommit={(n) => history.apply((d) => setCycles(d, n))} />
          <button type="button" className="tb-btn sm" title="사이클 늘리기" aria-label="사이클 늘리기" disabled={doc.cycles >= MAX_CYCLES} onClick={() => history.apply((d) => setCycles(d, d.cycles + 1))}>
            <Plus size={13} />
          </button>
        </div>
        {!narrow && (
          <>
            <div className="tb-sep" />
            <div className="tb-group">
              <button type="button" className="tb-btn" title="축소 (Ctrl+-)" aria-label="축소" onClick={() => changeZoom(zoom / 1.2)}>
                <MagnifyingGlassMinus size={17} />
              </button>
              <button type="button" className="tb-zoom" title="원래 크기 (Ctrl+0)" onClick={() => setZoom(DEFAULT_ZOOM)}>
                {zoomPct}%
              </button>
              <button type="button" className="tb-btn" title="확대 (Ctrl+=)" aria-label="확대" onClick={() => changeZoom(zoom * 1.2)}>
                <MagnifyingGlassPlus size={17} />
              </button>
            </div>
            <div className="tb-sep" />
            <button type="button" className="tb-text" title="클럭 도메인 추가" onClick={() => history.apply(addDomain)}>
              <Plus size={14} weight="bold" /> 클럭
            </button>
          </>
        )}
        <div className="tb-fill" />
        {narrow && (
          <button
            type="button"
            className="tb-btn"
            title="더 보기"
            aria-label="더 보기"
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
          title="이미지로 내보냅니다"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            setExportMenu({ x: r.left, y: r.bottom + 4 })
          }}
        >
          <ImageSquare size={16} /> 이미지 <CaretDown size={11} />
        </button>
        {!compact && (
          <button type="button" className="tb-text" title="이미지를 클립보드로 복사합니다 (Ctrl+Shift+C)" onClick={() => void copyImage()}>
            <Copy size={16} /> 복사
          </button>
        )}
      </div>

      <main className="editor" onPointerOver={(e) => setHover(hoverKindOf(e.target))} onPointerLeave={() => setHover(null)}>
        <WaveEditor
          doc={doc}
          tool={tool}
          grain={grain}
          edgeStyle={edgeStyle}
          zoom={zoom}
          onZoom={changeZoom}
          apply={history.apply}
          begin={history.begin}
          end={history.end}
          selectedArrow={selectedArrow}
          onSelectArrow={setSelectedArrow}
        />
      </main>

      <StatusBar
        tool={tool}
        onToggleTool={() => setTool((t) => (t === 'hand' ? 'point' : 'hand'))}
        hint={hint}
        onShortcuts={() => setDlg({ k: 'shortcuts' })}
        draftAt={draftAt}
        grain={grain}
        onToggleGrain={() => setGrain((g) => (g === 'full' ? 'half' : 'full'))}
        cycles={doc.cycles}
        onCycles={() => {
          const input = document.querySelector<HTMLInputElement>('.tb-num')
          input?.focus()
          input?.select()
        }}
        domains={doc.domains.length}
        arrows={doc.arrows.length}
        onArrows={() => setTool('point')}
        markers={markerSummary(doc)}
      />

      {exportMenu && (
        <Menu
          x={exportMenu.x}
          y={exportMenu.y}
          onClose={() => setExportMenu(null)}
          items={[
            { label: 'PNG로 저장…', hint: '2배 해상도', onSelect: () => void exportImage('png') },
            { label: 'SVG로 저장…', hint: '벡터', onSelect: () => void exportImage('svg') },
            'sep',
            { label: '클립보드로 복사', hint: 'Ctrl+Shift+C', onSelect: () => void copyImage() },
          ]}
        />
      )}
      {recentMenu && (
        <Menu
          x={recentMenu.x}
          y={recentMenu.y}
          onClose={() => setRecentMenu(null)}
          items={
            recent.length
              ? [
                  ...recent.map((r) => ({
                    label: r.name,
                    hint: r.path ? parentName(r.path) : '이 브라우저',
                    onSelect: () => void openRecent(r),
                  })),
                  'sep' as const,
                  { label: '목록 지우기', onSelect: () => setRecent(clearRecent()) },
                ]
            : [{ label: '최근 파일이 없습니다', disabled: true, onSelect: () => undefined }]
          }
        />
      )}
      {moreMenu && (
        <Menu
          x={moreMenu.x}
          y={moreMenu.y}
          onClose={() => setMoreMenu(null)}
          items={[
            { label: '직각 전이', checked: edgeStyle === 'square', onSelect: () => setEdgeStyle('square') },
            { label: '사선 전이', checked: edgeStyle === 'slope', onSelect: () => setEdgeStyle('slope') },
            'sep',
            { label: '확대', hint: 'Ctrl+=', onSelect: () => changeZoom(zoom * 1.2) },
            { label: '축소', hint: 'Ctrl+-', onSelect: () => changeZoom(zoom / 1.2) },
            { label: '원래 크기', hint: 'Ctrl+0', onSelect: () => setZoom(DEFAULT_ZOOM) },
            'sep',
            { label: '클럭 도메인 추가', onSelect: () => history.apply(addDomain) },
            ...(compact ? [{ label: '이미지 복사', hint: 'Ctrl+Shift+C', onSelect: () => void copyImage() }] : []),
          ]}
        />
      )}

      {dlg?.k === 'unsaved' && <UnsavedDialog name={file.name} onChoose={dlg.resolve} />}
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
          onClose={() => setDlg(null)}
        />
      )}
      {dropOver && (
        <div className="drop-veil">
          <div className="drop-card">파일을 놓으면 엽니다</div>
        </div>
      )}
      {vcd && (
        <Suspense fallback={null}>
          <VcdScreenLazy
            source={vcd}
            onBack={() => setVcd(null)}
            onImport={(next, name) =>
              void okToDiscard().then((ok) => {
                if (!ok) return
                load(next, { path: null, name })
                setVcd(null)
              })
            }
          />
        </Suspense>
      )}
      {toast && <div className="toast">{toast}</div>}
    </div>
  )
}

function parentName(path: string): string {
  const parts = path.split(/[\\/]/)
  return parts.length > 1 ? (parts[parts.length - 2] ?? '') : ''
}

function CycleInput({ value, onCommit }: { value: number; onCommit: (n: number) => void }) {
  const [draft, setDraft] = useState(String(value))
  useEffect(() => setDraft(String(value)), [value])
  const commit = () => {
    const n = Math.round(Number(draft))
    if (Number.isFinite(n) && n >= MIN_CYCLES && n <= MAX_CYCLES) onCommit(n)
    else setDraft(String(value))
  }
  return (
    <input
      className="tb-num"
      value={draft}
      inputMode="numeric"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
        if (e.key === 'Escape') {
          setDraft(String(value))
          ;(e.target as HTMLInputElement).blur()
        }
      }}
    />
  )
}
