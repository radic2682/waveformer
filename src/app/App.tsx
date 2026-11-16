import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowClockwise,
  ArrowCounterClockwise,
  CaretDown,
  Copy,
  FilePlus,
  FloppyDisk,
  FolderOpen,
  Hand,
  ImageSquare,
  LineSegment,
  MagnifyingGlassMinus,
  MagnifyingGlassPlus,
  Minus,
  Monitor,
  Moon,
  Plus,
  Sun,
} from '@phosphor-icons/react'
import { type Grain, type WaveDoc, MAX_CYCLES, MIN_CYCLES, addDomain, createDoc, deleteArrow, setCycles } from '../core/model'
import { parseWaveFile, serializeDoc } from '../core/wavedrom'
import {
  type ThemePreference,
  loadEdgeStyle,
  loadThemePreference,
  nextThemePreference,
  resolveTheme,
  saveEdgeStyle,
  saveThemePreference,
} from '../core/theme'
import { type FileRef, confirmDiscard, copyImageToClipboard, openWaveFile, saveImageFile, saveWaveFile, showError } from '../bridge/files'
import { interceptWindowClose, setWindowTitle } from '../bridge/window'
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

/** 상태 표시줄 도움말: [키, 설명] */
const HINTS: Record<Tool, [string, string][]> = {
  hand: [
    ['클릭', '토글'],
    ['끌기', '칠하기'],
    ['Shift', 'X'],
    ['Alt', 'Z'],
    ['우클릭', '메뉴'],
    ['버스 칸', '값 입력 · Enter 다음'],
  ],
  point: [
    ['끌기', '전이 → 전이 화살표'],
    ['더블클릭', '레이블'],
    ['우클릭', '곡선/직선'],
    ['Del', '삭제'],
  ],
}

function clockTime(ms: number): string {
  const d = new Date(ms)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`
}

export function App() {
  // 임시 저장본이 있으면 그 상태로 시작한다(앱 재시작·화면 새로 고침 뒤에도 작업 유지)
  const [initial] = useState(() => {
    const draft = loadDraft()
    if (!draft) return { doc: createDoc(), file: UNTITLED, dirty: false, restored: false }
    return { doc: draft.doc, file: draft.file, dirty: draft.dirty, restored: draft.dirty }
  })
  const history = useHistory<WaveDoc>(initial.doc)
  const doc = history.present
  // 저장 안 한 변경이 있던 임시본이면 "저장한 문서"를 다른 객체로 두어 ● 표시가 남게 한다
  const [saved, setSaved] = useState<WaveDoc>(() => (initial.dirty ? createDoc() : initial.doc))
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
  const [exportMenu, setExportMenu] = useState<{ x: number; y: number } | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const dirty = doc !== saved

  // 창 높이를 내용물에 맞춘다 — 행·도메인 수가 바뀔 때만 다시 잰다
  const contentHeight = useMemo(() => layoutDoc(doc, zoom).height, [doc, zoom])
  useWindowFit(contentHeight)

  /* ── 테마 ── */
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const applyTheme = () => {
      document.documentElement.dataset.theme = resolveTheme(themePref, mq.matches)
    }
    applyTheme()
    mq.addEventListener('change', applyTheme)
    return () => mq.removeEventListener('change', applyTheme)
  }, [themePref])

  useEffect(() => {
    setWindowTitle(`${dirty ? '● ' : ''}${file.name} — Waveformer`)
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

  const okToDiscard = useCallback(async () => {
    if (!dirtyRef.current) return true
    return confirmDiscard('저장하지 않은 변경이 있습니다. 버릴까요?')
  }, [])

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
    load(createDoc(), UNTITLED)
  }, [okToDiscard, load])

  const openDoc = useCallback(async () => {
    if (!(await okToDiscard())) return
    try {
      const opened = await openWaveFile()
      if (!opened) return
      load(parseWaveFile(opened.text), { path: opened.path, name: opened.name })
    } catch (cause) {
      await showError(`파일을 열 수 없습니다.\n${cause instanceof Error ? cause.message : String(cause)}`)
    }
  }, [okToDiscard, load])

  const saveDoc = useCallback(
    async (as: boolean) => {
      const current = history.present
      try {
        const ref = await saveWaveFile(serializeDoc(current), as ? { path: null, name: file.name } : file)
        if (!ref) return
        setFile(ref)
        setSaved(current)
        flash('저장했습니다')
      } catch (cause) {
        await showError(`저장하지 못했습니다.\n${cause instanceof Error ? cause.message : String(cause)}`)
      }
    },
    [history.present, file, flash],
  )

  const exportImage = useCallback(
    async (kind: 'png' | 'svg') => {
      try {
        const blob =
          kind === 'svg' ? new Blob([buildSvg(doc, zoom, edgeStyle)], { type: 'image/svg+xml' }) : await buildPng(doc, zoom, edgeStyle)
        const where = await saveImageFile(blob, kind, file.name)
        if (where) flash(`${kind.toUpperCase()} 로 저장했습니다`)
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

  /* ── 단축키 ── */
  const changeZoom = useCallback((z: number) => setZoom(Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, z))), [])
  const actions = { newDoc, openDoc, saveDoc, copyImage }
  const actionsRef = useRef(actions)
  actionsRef.current = actions

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      const k = e.key.toLowerCase()
      const a = actionsRef.current
      if (e.ctrlKey || e.metaKey) {
        if (k === 'z' && !e.shiftKey) history.undo()
        else if (k === 'y' || (k === 'z' && e.shiftKey)) history.redo()
        else if (k === 's') void a.saveDoc(e.shiftKey)
        else if (k === 'o') void a.openDoc()
        else if (k === 'n') void a.newDoc()
        else if (k === 'c' && e.shiftKey) void a.copyImage()
        else if (k === '=' || k === '+') setZoom((z) => Math.min(ZOOM_MAX, z * 1.2))
        else if (k === '-') setZoom((z) => Math.max(ZOOM_MIN, z / 1.2))
        else if (k === '0') setZoom(DEFAULT_ZOOM)
        else return
        e.preventDefault()
        return
      }
      if (k === 'h' || k === 'v') setTool('hand')
      else if (k === 'p' || k === 'a') setTool('point')
      else if (k === 'g') setGrain((g) => (g === 'full' ? 'half' : 'full'))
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

  const ThemeIcon = themePref === 'system' ? Monitor : themePref === 'light' ? Sun : Moon
  const themeLabel = themePref === 'system' ? '시스템 테마' : themePref === 'light' ? '라이트' : '다크'

  return (
    <div className="app">
      <header className="topbar" data-tauri-drag-region>
        <div className="brand" data-tauri-drag-region>
          <img src="/logo.svg" alt="" width={18} height={18} />
          <span>Waveformer</span>
        </div>
        <div className="doc-title" data-tauri-drag-region>
          {file.name}
          {dirty && <span className="dirty-dot" title="저장하지 않은 변경" />}
        </div>
        <div className="drag-fill" data-tauri-drag-region />
        <button
          type="button"
          className="tb-btn"
          title={`테마: ${themeLabel}`}
          onClick={() => {
            const next = nextThemePreference(themePref)
            setThemePref(next)
            saveThemePreference(next)
          }}
        >
          <ThemeIcon size={16} />
        </button>
        <WindowControls />
      </header>

      <div className="toolbar">
        <div className="tb-group">
          <button type="button" className="tb-btn" title="새로 만들기 (Ctrl+N)" onClick={() => void newDoc()}>
            <FilePlus size={17} />
          </button>
          <button type="button" className="tb-btn" title="열기 (Ctrl+O)" onClick={() => void openDoc()}>
            <FolderOpen size={17} />
          </button>
          <button type="button" className="tb-btn" title="저장 (Ctrl+S) · 다른 이름으로: Ctrl+Shift+S" onClick={() => void saveDoc(false)}>
            <FloppyDisk size={17} />
          </button>
        </div>
        <div className="tb-sep" />
        <div className="tb-group">
          <button type="button" className="tb-btn" title="실행 취소 (Ctrl+Z)" disabled={!history.canUndo} onClick={history.undo}>
            <ArrowCounterClockwise size={17} />
          </button>
          <button type="button" className="tb-btn" title="다시 실행 (Ctrl+Y)" disabled={!history.canRedo} onClick={history.redo}>
            <ArrowClockwise size={17} />
          </button>
        </div>
        <div className="tb-sep" />
        <div className="seg" role="group" aria-label="도구">
          <button type="button" className={tool === 'hand' ? 'on' : ''} title="손 도구 — 값 그리기 (H)" onClick={() => setTool('hand')}>
            <Hand size={16} /> 그리기
          </button>
          <button type="button" className={tool === 'point' ? 'on' : ''} title="점 도구 — 전이 연결 (P)" onClick={() => setTool('point')}>
            <LineSegment size={16} /> 연결
          </button>
        </div>
        <div className="seg" role="group" aria-label="편집 단위">
          <button type="button" className={grain === 'full' ? 'on' : ''} title="한 사이클 단위로 편집 (G)" onClick={() => setGrain('full')}>
            1T
          </button>
          <button type="button" className={grain === 'half' ? 'on' : ''} title="반 사이클 단위로 편집 (G)" onClick={() => setGrain('half')}>
            ½T
          </button>
        </div>
        <div className="seg" role="group" aria-label="전이 모양">
          <button
            type="button"
            className={edgeStyle === 'square' ? 'on' : ''}
            title="직각 전이 — 시뮬레이터처럼 클럭 edge 에서 바로 바뀜"
            onClick={() => setEdgeStyle('square')}
          >
            직각
          </button>
          <button
            type="button"
            className={edgeStyle === 'slope' ? 'on' : ''}
            title="사선 전이 — 데이터시트처럼 edge 직후(clk-to-q)에 바뀜"
            onClick={() => setEdgeStyle('slope')}
          >
            사선
          </button>
        </div>
        <div className="tb-sep" />
        <div className="tb-group stepper" title="사이클 수 (기준 클럭)">
          <span className="tb-label">사이클</span>
          <button type="button" className="tb-btn sm" onClick={() => history.apply((d) => setCycles(d, d.cycles - 1))}>
            <Minus size={13} />
          </button>
          <CycleInput value={doc.cycles} onCommit={(n) => history.apply((d) => setCycles(d, n))} />
          <button type="button" className="tb-btn sm" onClick={() => history.apply((d) => setCycles(d, d.cycles + 1))}>
            <Plus size={13} />
          </button>
        </div>
        <div className="tb-group">
          <button type="button" className="tb-btn" title="축소 (Ctrl+-, Ctrl+휠)" onClick={() => changeZoom(zoom / 1.2)}>
            <MagnifyingGlassMinus size={17} />
          </button>
          <button type="button" className="tb-zoom" title="원래 크기 (Ctrl+0)" onClick={() => setZoom(DEFAULT_ZOOM)}>
            {Math.round((zoom / DEFAULT_ZOOM) * 100)}%
          </button>
          <button type="button" className="tb-btn" title="확대 (Ctrl+=, Ctrl+휠)" onClick={() => changeZoom(zoom * 1.2)}>
            <MagnifyingGlassPlus size={17} />
          </button>
        </div>
        <div className="tb-sep" />
        <button type="button" className="tb-text" title="클럭 도메인 추가" onClick={() => history.apply(addDomain)}>
          <Plus size={14} weight="bold" /> 클럭
        </button>
        <div className="drag-fill" />
        <button
          type="button"
          className="tb-text"
          title="이미지로 내보내기"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            setExportMenu({ x: r.left, y: r.bottom + 4 })
          }}
        >
          <ImageSquare size={16} /> 이미지 <CaretDown size={11} />
        </button>
        <button type="button" className="tb-text" title="이미지를 클립보드로 복사 (Ctrl+Shift+C)" onClick={() => void copyImage()}>
          <Copy size={16} /> 복사
        </button>
      </div>

      <main className="editor">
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

      <footer className="statusbar">
        <span className={`status-tool status-tool-${tool}`}>
          {tool === 'hand' ? <Hand size={12} weight="bold" /> : <LineSegment size={12} weight="bold" />}
          {tool === 'hand' ? '그리기' : '연결'}
        </span>
        <span className="status-hints">
          {HINTS[tool].map(([key, label]) => (
            <span key={key} className="status-hint">
              <kbd>{key}</kbd>
              {label}
            </span>
          ))}
        </span>
        <span className="status-meta">
          {draftAt !== null && (
            <span className="status-chip" title="이 컴퓨터에 임시 저장됨 — 앱을 다시 열면 이어서 작업합니다">
              <span className="status-dot" />
              임시 저장 {clockTime(draftAt)}
            </span>
          )}
          <span className="status-chip">{grain === 'full' ? '1T' : '½T'}</span>
          <span className="status-chip">
            {doc.cycles} cycles
            {doc.domains.length > 1 ? ` · 도메인 ${doc.domains.length}` : ''}
          </span>
          <span className="status-chip">화살표 {doc.arrows.length}</span>
        </span>
      </footer>

      {exportMenu && (
        <Menu
          x={exportMenu.x}
          y={exportMenu.y}
          onClose={() => setExportMenu(null)}
          items={[
            { label: 'PNG 로 저장…', hint: '2배 해상도', onSelect: () => void exportImage('png') },
            { label: 'SVG 로 저장…', hint: '벡터', onSelect: () => void exportImage('svg') },
            'sep',
            { label: '클립보드로 복사', hint: 'Ctrl+Shift+C', onSelect: () => void copyImage() },
          ]}
        />
      )}
      {toast && <div className="toast">{toast}</div>}
    </div>
  )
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
