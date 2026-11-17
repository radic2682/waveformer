import {
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { CaretDown, CaretRight, Clock, DotsSixVertical, LinkBreak, Plus, Trash } from '@phosphor-icons/react'
import {
  type Grain,
  type Value,
  type WaveDoc,
  addArrow,
  addDomain,
  deleteArrow,
  deleteDomain,
  deleteRow,
  grainRange,
  hasClock,
  insertRow,
  moveRow,
  findRow,
  newId,
  normalizeBusInput,
  normalizeCellInput,
  type RowPreset,
  setRange,
  setDomainClock,
  setRowKind,
  updateArrow,
  updateDomain,
  updateRow,
  valueAt,
  nameWidthOf,
  setNameWidth,
  MAX_CYCLES,
  MIN_CYCLES,
  setCycles,
} from '../core/model'
import {
  type AnchorPoint,
  type EdgeStyle,
  type GroupItem,
  allAnchors,
  anchorPoint,
  arrowGeom,
  bandOf,
  dimGeom,
  groupAtY,
  itemAtY,
  itemById,
  layoutDoc,
  nearestAnchor,
  rowIndexAtY,
  rowSpanY,
} from '../core/geometry'
import { screenRowColor } from '../core/laneColor'
import { freqLabel } from '../core/clocklabel'
import { commonGroup, groupRows, moveGroup, newGroupId, renameGroup, setGroupCollapsed, ungroup } from '../core/groups'
import { addDim, deleteDim, dimText, dimsOf, setDimText, updateDim } from '../core/annotations'
import { setExportPick, setExportView } from './export/selectionBridge'
import { type Clip, type Selection, autoIncrement, clampSelection, clearSelection, copySelection, extendSelection, fillSelection, hasBusRow, invertSelection, makeSelection, pasteClip } from '../core/selection'
import { deleteCycle, insertCycle } from '../core/cycles'
import { nearestGapBoundary } from '../core/gaps'
import { gapMenuItems } from './edit/gapMenu'
import { RowStylePanel } from './edit/RowStylePanel'
import { MAX_MARKERS, addMarker, clearMarkers, deleteMarker, moveMarker } from '../core/markers'
import { normalizeForRow, setBusRadix } from '../core/busvalue'
import { ArrowsBody, DimensionsBody, GapsBody, GroupsBody, MarkersBody, SCREEN_PAL, WaveDefs } from './WaveLayers'
import { WaveWindow, cullByX } from './WaveWindow'
import { useViewNav } from './useViewNav'
import { Overview, RangeChip } from './Overview'
import { ZOOM_CEIL, ZOOM_FLOOR, visibleCycleLabels } from '../core/viewport'
import { InlineText } from './InlineText'
import type { EditorCommands } from './edit/editorCommands'
import { deriveSelectionInfo } from './edit/selectionAdapter'
import type { SelectionInfo } from './edit/selectionInfo'
import { Floating, Menu, type MenuItem } from './Floating'
import { isEditableTarget } from './contextBlock'
import { type CycleMenuCtx, type ZoomMenuCtx, arrowMenuItems, canvasMenuItems, joinMenu, cellMenuItems, clockRowMenuItems, cycleMenuItems, dimMenuItems, domainMenuItems, groupMenuItems, rulerMenuItems } from './edit/contextMenus'
import { useRowHeight } from './shell/settings'
import { type RowPick, canMoveRows, deleteRows, duplicateRows, moveRowsBy, orderedRowIds, pickRow, pruneRowPick, setRowsColor, setRowsKind } from '../core/rowops'
import { type PatternSpec, applyPattern } from '../core/patterns'
import { FindBar, findRows, revealRow, useFind } from './edit/find'
import { registerEditorControl } from './mcp/editorControl'
import { BulkBar, ColorPop, type RowActions, rowMenuItems } from './edit/RowTools'
import { NameSplitter } from './edit/NameSplitter'
import { PatternPopover } from './edit/PatternPopover'
import { useT } from '../i18n/react'

/** 앱 안의 클립보드. 문서를 바꾸거나 새로 열어도 붙여넣을 수 있다. */
let sharedClip: Clip | null = null

export type Tool = 'hand' | 'point' | 'select'

/** The absolute zoom limits. The real range also depends on the document (see zoomBounds in core/viewport). */
export const ZOOM_MIN = ZOOM_FLOOR
export const ZOOM_MAX = ZOOM_CEIL

/** 두 테마 모두에서 읽히는 중간 밝기 색 */
export const ROW_COLORS = ['#2f7be6', '#1293a8', '#1e9e69', '#e07a24', '#d6487f', '#7a5cd6', '#cf4a3c', '#757575']

export const RIGHT_PAD = 12
/** 마지막 행 아래 여백(클럭 도메인 추가 단추 자리) */
export const CONTENT_PAD = 68
const SNAP = 12
const EMPTY_PICK: RowPick = { ids: [], anchor: null }

interface Props {
  doc: WaveDoc
  tool: Tool
  grain: Grain
  edgeStyle: EdgeStyle
  zoom: number
  onZoom: (zoom: number) => void
  /** 오른쪽 클릭 메뉴의 확대 항목. 없으면 그 항목은 숨긴다. */
  onFitZoom?: () => void
  onActualZoom?: () => void
  apply: (fn: (doc: WaveDoc) => WaveDoc) => void
  begin: () => void
  end: () => void
  selectedArrow: string | null
  onSelectArrow: (id: string | null) => void
  /** show the overview strip under the waves */
  overview?: boolean
  onToggleOverview?: () => void
  /** Reports the selection (SelectionInfo contract) whenever it changes. */
  onSelectionInfo?: (info: SelectionInfo) => void
  /** Filled with the commands the format bar can call. */
  commandsRef?: { current: EditorCommands | null }
}

/** The fields of a pointer-down event that the drawing code reads. */
interface DownSnap {
  button: number
  ctrlKey: boolean
  metaKey: boolean
  shiftKey: boolean
  altKey: boolean
  pointerId: number
  clientX: number
  clientY: number
  currentTarget: Element
}

interface Cell {
  rowId: string
  domainId: string
  start: number
  end: number
}

export { freqLabel }

export function WaveEditor({ doc, tool, grain, edgeStyle, zoom: zoomProp, onZoom, onFitZoom, onActualZoom, apply, begin, end, selectedArrow, onSelectArrow, overview = false, onToggleOverview: onOverview, onSelectionInfo, commandsRef }: Props) {
  const tr = useT()
  const rowH = useRowHeight()
  // 행 높이(설정)와 이름 열 너비(문서)는 화면마다 달라서 상수 대신 이 값을 쓴다
  const ROW_H = rowH
  const NAME_W = nameWidthOf(doc)
  const nameWRef = useRef(NAME_W)
  nameWRef.current = NAME_W
  const scrollRef = useRef<HTMLDivElement>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  // zoom, scroll, animation and the render window live in one hook (see useViewNav.ts)
  const selCyclesRef = useRef<() => [number, number] | null>(() => null)
  const nav = useViewNav({
    scrollRef,
    cycles: doc.cycles,
    periodNs: doc.domains[0]?.period ?? 10,
    pad: RIGHT_PAD,
    nameW: NAME_W,
    zoom: zoomProp,
    onZoom,
    getSelectionCycles: () => selCyclesRef.current(),
  })
  const zoom = nav.zoom
  const layout = useMemo(() => layoutDoc(doc, zoom, edgeStyle, rowH), [doc, zoom, edgeStyle, rowH])
  const win = nav.getWindow(layout.height)
  const anchors = useMemo(() => (tool === 'point' ? allAnchors(layout, win) : []), [layout, tool, win])

  const [hoverCell, setHoverCell] = useState<Cell | null>(null)
  const [hoverRow, setHoverRow] = useState<string | null>(null)
  const [hoverAnchor, setHoverAnchor] = useState<AnchorPoint | null>(null)
  const [connect, setConnect] = useState<{ from: AnchorPoint; x: number; y: number; dim: boolean } | null>(null)
  const paint = useRef<{ rowId: string; domainId: string; value: Value; last: number } | null>(null)
  const [busSel, setBusSel] = useState<{ rowId: string; domainId: string; a: number; b: number } | null>(null)
  const [busEdit, setBusEdit] = useState<Cell | null>(null)
  const [insertHover, setInsertHover] = useState<{ domainId: string; index: number; y: number; group?: string | null } | null>(null)
  const [drag, setDrag] = useState<{ rowId: string; domainId: string; target: number; y: number; group?: string | null; isGroup?: boolean } | null>(null)
  const [labelEdit, setLabelEdit] = useState<{ arrowId: string; x: number; y: number } | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; items: (MenuItem | 'sep')[] } | null>(null)
  const [pop, setPop] = useState<{ kind: 'color' | 'type'; rowId: string; x: number; y: number } | null>(null)
  const nameColRef = useRef<HTMLDivElement>(null)
  const [rowPick, setRowPick] = useState<RowPick>(EMPTY_PICK)
  const [bulkColor, setBulkColor] = useState<{ x: number; y: number; ids: string[] } | null>(null)
  const [pattern, setPattern] = useState<{ sel: Selection; x: number; y: number } | null>(null)
  const [previewDoc, setPreviewDoc] = useState<WaveDoc | null>(null)
  // 패턴 미리보기 동안은 미리 본 문서로 그린다(행 수와 길이는 같다)
  const shownLayout = useMemo(() => (previewDoc ? layoutDoc(previewDoc, zoom, edgeStyle, rowH) : layout), [previewDoc, layout, zoom, edgeStyle, rowH])
  const [band, setBand] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null)
  /** Alt pressed on the waves: a click draws Z as before, a drag draws a zoom box. */
  const altDown = useRef<{ snap: DownSnap; x: number; y: number; banding: boolean } | null>(null)
  const find = useFind(doc)
  const pickedSet = useMemo(() => new Set(rowPick.ids), [rowPick])
  const hitSet = useMemo(() => new Set(find.matches), [find.matches])
  const [editName, setEditName] = useState<string | null>(null)
  const [sel, setSel] = useState<Selection | null>(null)
  const selDrag = useRef<{ domainId: string; anchor: { row: number; slot: number } } | null>(null)
  const [clip, setClipState] = useState<Clip | null>(sharedClip)
  const [selMarker, setSelMarker] = useState<string | null>(null)
  const markerDrag = useRef<{ id: string; domainId: string } | null>(null)
  const [rulerHover, setRulerHover] = useState<{ x: number; marker: string | null } | null>(null)
  /** 연결 도구가 만드는 것: 화살표 또는 시간 치수. Alt 를 누르고 끌면 반대로 만든다. */
  const [linkMode, setLinkMode] = useState<'arrow' | 'dim'>('arrow')
  const [selDim, setSelDim] = useState<string | null>(null)
  const [dimEdit, setDimEdit] = useState<{ dimId: string; x: number; y: number } | null>(null)
  const [editGroup, setEditGroup] = useState<string | null>(null)
  const [editDomain, setEditDomain] = useState<string | null>(null)

  const svgW = layout.width + RIGHT_PAD
  /** 여러 행 도구 줄이 떠 있는 동안은 그 높이만큼 아래 여백을 더해 내용을 가리지 않게 한다 */
  const bulkPad = rowPick.ids.length > 1 ? 56 : 0
  /** 마지막 행 아래: 행 추가 칩과 도메인 추가 단추 자리. 이름 열이 좁으면 칩이 두 줄이 된다. */
  const endPad = NAME_W < 200 ? CONTENT_PAD + 26 : CONTENT_PAD

  // 선택이 바뀔 때마다 서식 막대에 알린다. (편집 담당이 진짜 SelectionInfo 를 보내면 이 어댑터는 없어진다)
  const infoRef = useRef(onSelectionInfo)
  infoRef.current = onSelectionInfo
  useEffect(() => {
    infoRef.current?.(deriveSelectionInfo(doc, { sel, rowIds: rowPick.ids, arrowId: selectedArrow, dimId: selDim }))
  }, [doc, sel, rowPick, selectedArrow, selDim])
  const selRef = useRef(sel)
  selRef.current = sel
  useEffect(() => {
    if (!commandsRef) return
    const cmds: EditorCommands = { openPattern: (at) => selRef.current && setPattern({ sel: selRef.current, x: at.x, y: at.y }) }
    commandsRef.current = cmds
    return () => {
      if (commandsRef.current === cmds) commandsRef.current = null
    }
  }, [commandsRef])

  /** 이름 열의 "+ 신호/버스/텍스트/클럭" 칩: 고른 행 바로 아래에, 고른 행이 없으면 도메인 맨 끝에 넣는다. */
  function addRowAfterSelection(preset: RowPreset) {
    const lastPick = rowPick.ids[rowPick.ids.length - 1]
    const found = lastPick ? findRow(doc, lastPick) : null
    if (found) return insertAt(found.domain.id, found.index + 1, preset)
    const selDomain = sel ? doc.domains.find((d) => d.id === sel.domainId) : undefined
    if (selDomain && sel) return insertAt(selDomain.id, Math.min(sel.r1 + 1, selDomain.rows.length), preset)
    const last = doc.domains[doc.domains.length - 1]
    if (last) insertAt(last.id, last.rows.length, preset)
  }

  const setClip = (c: Clip) => {
    sharedClip = c
    setClipState(c)
  }
  const changeSel = (next: Selection | null) =>
    setSel((cur) =>
      cur === next || (cur && next && cur.domainId === next.domainId && cur.r0 === next.r0 && cur.r1 === next.r1 && cur.s0 === next.s0 && cur.s1 === next.s1)
        ? cur
        : next,
    )

  // 문서가 바뀌어 사라진 칸을 가리키는 선택과 표지는 정리한다
  useEffect(() => {
    setRowPick((p) => pruneRowPick(doc, p))
    setSel((s) => clampSelection(doc, s))
    setSelMarker((m) => (m && doc.markers.some((x) => x.id === m) ? m : null))
    setSelDim((m) => (m && dimsOf(doc).some((x) => x.id === m) ? m : null))
  }, [doc])

  selCyclesRef.current = () => {
    if (!sel) return null
    const b = bandOf(layout, sel.domainId)
    return b ? [(sel.s0 * b.slotW) / zoom, (sel.s1 * b.slotW) / zoom] : null
  }

  // 내보내기 창이 "선택한 행만"을 쓸 수 있게 선택한 행 범위를 알려 준다
  useEffect(() => {
    setExportPick(sel ? { domainId: sel.domainId, r0: sel.r0, r1: sel.r1 } : null)
  }, [sel])

  // the export dialog can use the cycles on screen as its range
  useEffect(() => {
    const push = () => {
      const sn = nav.store.get()
      if (sn.viewW <= 0) return
      const v = visibleCycleLabels({ zoom: sn.zoom, left: sn.left }, sn.viewW, sn.cycles)
      setExportView({ from: v.first, to: v.last })
    }
    push()
    const off = nav.store.subscribe(push)
    return () => {
      off()
      setExportView(null)
    }
  }, [nav.store])

  /* ── 좌표 ── */
  const local = useCallback((e: { clientX: number; clientY: number }) => {
    const r = svgRef.current!.getBoundingClientRect()
    return { x: e.clientX - r.left + (scrollRef.current?.scrollLeft ?? 0), y: e.clientY - r.top }
  }, [])

  const cellAt = useCallback(
    (rowId: string, domainId: string, x: number): Cell | null => {
      const band = bandOf(layout, domainId)
      if (!band) return null
      const slot = Math.max(0, Math.min(band.slots - 1, Math.floor(x / band.slotW)))
      const [start, e] = grainRange(slot, grain)
      return { rowId, domainId, start, end: Math.min(e, band.slots) }
    },
    [layout, grain],
  )

  const cellRect = (c: Cell) => {
    const band = bandOf(layout, c.domainId)
    const it = itemById(layout, c.rowId)
    if (!band || !it) return null
    return { x: c.start * band.slotW, w: (c.end - c.start) * band.slotW, y: it.y, h: it.h }
  }

  /* ── 줌(Ctrl+휠)과 가로 스크롤 ── */
  const { wheelZoom, stop: stopNav } = nav
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey) {
        e.preventDefault()
        wheelZoom(e)
        return
      }
      // 세로로 넘칠 게 없으면 휠을 가로 스크롤로 쓴다(Shift+휠은 브라우저가 가로로 옮긴다)
      if (!e.shiftKey && el.scrollHeight <= el.clientHeight + 1 && e.deltaY !== 0) {
        e.preventDefault()
        stopNav()
        el.scrollLeft += e.deltaY
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [wheelZoom, stopNav])

  /* ── 파형 영역 포인터 ── */
  /* ── 선택·표지 보조 ── */
  const markerAtX = (x: number) => doc.markers.find((m) => Math.abs(m.t * layout.pxPerNs - x) <= 6)

  /** 도메인의 반주기 격자에 맞춘 시각(ns) */
  const snapTime = (domainId: string, x: number) => {
    const band = bandOf(layout, domainId)
    if (!band) return 0
    return Math.round(x / band.slotW) * (band.domain.period / 2)
  }

  const gridCell = (domainId: string, x: number, y: number) => {
    const band = bandOf(layout, domainId)
    if (!band) return null
    const row = rowIndexAtY(layout, domainId, y)
    if (row < 0) return null
    const slot = Math.max(0, Math.min(band.slots - 1, Math.floor(x / band.slotW)))
    return { row, slot, slots: band.slots }
  }

  function startRuler(e: DownSnap, domainId: string, x: number) {
    onSelectArrow(null)
    changeSel(null)
    e.currentTarget.setPointerCapture(e.pointerId)
    const hit = markerAtX(x)
    begin()
    if (hit) {
      setSelMarker(hit.id)
      markerDrag.current = { id: hit.id, domainId }
      return
    }
    // id 는 바깥에서 만든다 — StrictMode 가 갱신 함수를 두 번 부른다
    const id = newId('m')
    const t = snapTime(domainId, x)
    apply((d) => addMarker(d, t, id))
    setSelMarker(id)
    markerDrag.current = { id, domainId }
  }

  function onPointerDown(e: ReactPointerEvent<SVGSVGElement>) {
    // 가운데 단추나 Space 를 누른 채 끌면 화면을 옮긴다
    if (e.button === 1 || (e.button === 0 && nav.spaceDown.current)) {
      e.preventDefault()
      nav.startPan(e)
      return
    }
    if (e.button !== 0) return
    // Alt+끌기는 확대 상자. 끌지 않고 놓으면 예전처럼 Alt+클릭(Z 칠하기)이다.
    if (e.altKey && tool !== 'point' && !itemAtYIsHeader(local(e).y)) {
      e.currentTarget.setPointerCapture(e.pointerId)
      const p = local(e)
      altDown.current = { snap: snapOf(e), x: p.x, y: p.y, banding: false }
      return
    }
    downAt(e)
  }

  function itemAtYIsHeader(y: number): boolean {
    return itemAtY(layout, y)?.kind === 'header'
  }

  /** The parts of a pointer event the paint code needs, so it can run after the pointer was released. */
  function snapOf(e: ReactPointerEvent<SVGSVGElement>): DownSnap {
    return { button: e.button, ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey, altKey: e.altKey, pointerId: e.pointerId, clientX: e.clientX, clientY: e.clientY, currentTarget: e.currentTarget }
  }

  function downAt(e: DownSnap) {
    setRowPick((p) => (p.ids.length ? EMPTY_PICK : p))
    setSelDim(null)
    const p = local(e)
    const head = itemAtY(layout, p.y)
    if (head && head.kind === 'header' && p.x >= -2 && p.x <= layout.width + 4) {
      startRuler(e, head.domain.id, p.x)
      return
    }
    if (tool === 'point') {
      const a = nearestAnchor(anchors, p.x, p.y, SNAP)
      if (a) {
        setConnect({ from: a, x: p.x, y: p.y, dim: (linkMode === 'dim') !== e.altKey })
        e.currentTarget.setPointerCapture(e.pointerId)
      } else {
        onSelectArrow(null)
      }
      return
    }
    onSelectArrow(null)
    setSelMarker(null)
    const it = itemAtY(layout, p.y)
    if (!it || it.kind !== 'row') return
    const cell = cellAt(it.id, it.domain.id, p.x)
    if (!cell) return
    e.currentTarget.setPointerCapture(e.pointerId)
    if (tool === 'select' || e.ctrlKey || e.metaKey) {
      setBusEdit(null)
      const grid = gridCell(it.domain.id, p.x, p.y)
      if (!grid) return
      const corner = { row: it.index, slot: cell.start }
      if (e.shiftKey && sel) {
        changeSel(extendSelection(sel, it.domain.id, corner, grain, grid.slots))
        return
      }
      selDrag.current = { domainId: it.domain.id, anchor: corner }
      changeSel(makeSelection(it.domain.id, corner, corner, grain, grid.slots))
      return
    }
    changeSel(null)
    if (it.row.kind === 'bit') {
      const cur = valueAt(it.row, cell.start)
      const value = e.shiftKey ? 'x' : e.altKey ? 'z' : cur === '1' ? '0' : '1'
      begin()
      apply((d) => setRange(d, cell.rowId, cell.start, cell.end, value))
      paint.current = { rowId: it.id, domainId: it.domain.id, value, last: cell.start }
    } else {
      setBusSel({ rowId: it.id, domainId: it.domain.id, a: cell.start, b: cell.start })
    }
  }

  function onPointerMove(e: ReactPointerEvent<SVGSVGElement>) {
    const p = local(e)
    const ad = altDown.current
    if (ad) {
      if (!ad.banding && Math.hypot(p.x - ad.x, p.y - ad.y) > 4) ad.banding = true
      if (ad.banding) setBand({ x0: ad.x, y0: ad.y, x1: p.x, y1: p.y })
      return
    }
    if (connect) {
      const target = nearestAnchor(anchors, p.x, p.y, SNAP)
      setHoverAnchor(target && !(target.rowId === connect.from.rowId && target.b === connect.from.b) ? target : null)
      setConnect({ ...connect, x: p.x, y: p.y })
      return
    }
    if (markerDrag.current) {
      const md = markerDrag.current
      const t = snapTime(md.domainId, p.x)
      apply((d) => moveMarker(d, md.id, t))
      return
    }
    if (selDrag.current) {
      if (hoverCell) setHoverCell(null)
      const sd = selDrag.current
      const grid = gridCell(sd.domainId, p.x, p.y)
      if (grid) changeSel(makeSelection(sd.domainId, sd.anchor, { row: grid.row, slot: grid.slot }, grain, grid.slots))
      return
    }
    if (paint.current) {
      if (hoverCell) setHoverCell(null)
      const pr = paint.current
      const cell = cellAt(pr.rowId, pr.domainId, p.x)
      if (cell && cell.start !== pr.last) {
        pr.last = cell.start
        apply((d) => setRange(d, cell.rowId, cell.start, cell.end, pr.value))
      }
      return
    }
    if (busSel) {
      const cell = cellAt(busSel.rowId, busSel.domainId, p.x)
      if (cell && cell.start !== busSel.b) setBusSel({ ...busSel, b: cell.start })
      return
    }
    const it = itemAtY(layout, p.y)
    if (it && it.kind === 'header' && p.x >= -2 && p.x <= layout.width + 4) {
      const m = markerAtX(p.x)
      const x = snapTime(it.domain.id, p.x) * layout.pxPerNs
      if (!rulerHover || rulerHover.x !== x || rulerHover.marker !== (m?.id ?? null)) setRulerHover({ x, marker: m?.id ?? null })
      if (hoverCell) setHoverCell(null)
      setHoverAnchor(null)
      return
    }
    if (rulerHover) setRulerHover(null)
    if (tool === 'point') {
      setHoverAnchor(nearestAnchor(anchors, p.x, p.y, SNAP))
      setHoverRow(it && it.kind !== 'header' ? it.id : null)
      return
    }
    if (it && it.kind === 'row' && p.x < layout.width) {
      const cell = cellAt(it.id, it.domain.id, p.x)
      if (!hoverCell || !cell || cell.rowId !== hoverCell.rowId || cell.start !== hoverCell.start || cell.end !== hoverCell.end) setHoverCell(cell)
    } else if (hoverCell) setHoverCell(null)
  }

  function onPointerUp(e: ReactPointerEvent<SVGSVGElement>) {
    const ad = altDown.current
    if (ad) {
      altDown.current = null
      setBand(null)
      if (!ad.banding) {
        downAt(ad.snap)
        return
      }
      const p = local(e)
      const lo = Math.min(ad.x, p.x)
      const hi = Math.max(ad.x, p.x)
      if (hi - lo >= 8) nav.api.zoomToCycles(lo / zoom, hi / zoom)
      return
    }
    if (connect) {
      const p = local(e)
      const target = nearestAnchor(anchors, p.x, p.y, SNAP)
      const from = connect.from
      setConnect(null)
      if (target && !(target.rowId === from.rowId && target.b === from.b)) {
        // id 는 바깥에서 만든다 — StrictMode 가 갱신 함수를 두 번 부른다
        if (connect.dim) {
          const id = newId('n')
          apply((d) => addDim(d, { rowId: from.rowId, b: from.b }, { rowId: target.rowId, b: target.b }, id).doc)
          onSelectArrow(null)
          setSelDim(id)
        } else {
          const id = newId('a')
          apply((d) => addArrow(d, { rowId: from.rowId, b: from.b }, { rowId: target.rowId, b: target.b }, id).doc)
          onSelectArrow(id)
          setSelDim(null)
        }
      }
      return
    }
    if (markerDrag.current) {
      markerDrag.current = null
      end()
      return
    }
    if (selDrag.current) {
      selDrag.current = null
      return
    }
    if (paint.current) {
      paint.current = null
      end()
      return
    }
    if (busSel) {
      const s = busSel
      setBusSel(null)
      const band = bandOf(layout, s.domainId)!
      const lo = grainRange(Math.min(s.a, s.b), grain)[0]
      const hi = Math.min(band.slots, grainRange(Math.max(s.a, s.b), grain)[1])
      setBusEdit({ rowId: s.rowId, domainId: s.domainId, start: lo, end: hi })
    }
  }

  function onPointerLeave() {
    if (!connect) setHoverAnchor(null)
    setHoverCell(null)
    setHoverRow(null)
    setRulerHover(null)
  }

  function onDoubleClick(e: React.MouseEvent<SVGSVGElement>) {
    const grp = groupAtY(layout, local(e).y)
    if (grp) {
      apply((d) => setGroupCollapsed(d, grp.group.id, !grp.collapsed))
      return
    }
    if (tool !== 'select') return
    const p = local(e)
    const it = itemAtY(layout, p.y)
    if (!it || it.kind !== 'row' || it.row.kind === 'bit') return
    const cell = cellAt(it.id, it.domain.id, p.x)
    if (cell) setBusEdit(cell)
  }

  const zoomCtx: ZoomMenuCtx = {
    onFit: nav.api.fit,
    onActual: nav.api.actual,
    onIn: () => nav.api.zoomBy(1.25),
    onOut: () => nav.api.zoomBy(1 / 1.25),
    onSelection: selCyclesRef.current() ? () => nav.api.zoomToSelection() : undefined,
    onOverview,
    overviewShown: overview,
  }
  const cycleCtx = (domainId: string, cycle: number, cycles: number): CycleMenuCtx => ({
    cycles,
    onInsert: () => {
      changeSel(null)
      apply((d) => insertCycle(d, domainId, cycle))
    },
    onDelete: () => {
      changeSel(null)
      apply((d) => deleteCycle(d, domainId, cycle))
    },
  })
  const showMenu = (x: number, y: number, items: (MenuItem | 'sep')[]) => {
    if (items.length) setMenu({ x, y, items })
  }

  /** 파형 영역(SVG)의 오른쪽 클릭: 눈금, 칸, 그룹 띠. 아무 데도 아니면 빈 캔버스 메뉴로 넘긴다. */
  function onContextMenu(e: React.MouseEvent<SVGSVGElement>) {
    e.preventDefault()
    const p = local(e)
    const grp = groupAtY(layout, p.y)
    if (grp) return onGroupMenu(e, grp)
    const it = itemAtY(layout, p.y)
    if (!it) return
    const band = bandOf(layout, it.domain.id)
    if (!band) return
    e.stopPropagation()
    const slotAt = Math.max(0, Math.min(band.slots - 1, Math.floor(p.x / band.slotW)))
    const cycle = Math.floor(slotAt / 2)
    const domainId = it.domain.id
    const cycles = Math.ceil(band.slots / 2)
    // 물결표: 클릭한 자리에서 가장 가까운 경계(1T 편집이면 사이클 경계)
    const gapItems = gapMenuItems({ doc, domainId, rowId: it.kind === 'row' ? it.id : null, b: nearestGapBoundary(p.x / band.slotW, band.slots, grain), apply })
    const cyc = cycleCtx(domainId, cycle, cycles)
    if (it.kind === 'header') {
      const hit = markerAtX(p.x)
      const t = snapTime(domainId, p.x)
      if (hit) setSelMarker(hit.id)
      showMenu(
        e.clientX,
        e.clientY,
        rulerMenuItems({
          onMarker: !!hit,
          markerCount: doc.markers.length,
          canAddMarker: doc.markers.length < MAX_MARKERS,
          cycles: cyc,
          zoom: zoomCtx,
          canCyclesUp: doc.cycles < MAX_CYCLES,
          canCyclesDown: doc.cycles > MIN_CYCLES,
          extra: gapItems,
          act: {
            addMarker: () => apply((d) => addMarker(d, t, newId('m'))),
            deleteMarker: () => hit && apply((d) => deleteMarker(d, hit.id)),
            clearMarkers: () => apply(clearMarkers),
            cyclesUp: () => apply((d) => setCycles(d, d.cycles + 1)),
            cyclesDown: () => apply((d) => setCycles(d, d.cycles - 1)),
          },
        }),
      )
      return
    }
    if (it.kind !== 'row') {
      showMenu(e.clientX, e.clientY, joinMenu(gapItems, cycleMenuItems(cyc)))
      return
    }
    const cell = cellAt(it.id, it.domain.id, p.x)
    if (!cell) return
    const inSel = !!sel && sel.domainId === domainId && it.index >= sel.r0 && it.index <= sel.r1 && cell.start >= sel.s0 && cell.start < sel.s1
    let target: Selection | null = null
    if (inSel || tool === 'select') {
      target = sel
      if (!inSel) {
        const corner = { row: it.index, slot: cell.start }
        target = makeSelection(domainId, corner, corner, grain, band.slots)
        changeSel(target)
      }
    }
    const at = { domainId, row: it.index, slot: cell.start }
    const set = (v: Value) => apply((d) => setRange(d, cell.rowId, cell.start, cell.end, v))
    const markerT = cell.start * (band.domain.period / 2)
    showMenu(
      e.clientX,
      e.clientY,
      cellMenuItems({
        kind: it.row.kind,
        extra: gapItems,
        onSelection: !!target,
        canPaste: !!clip,
        hasBus: !!target && hasBusRow(doc, target),
        canAddMarker: doc.markers.length < MAX_MARKERS,
        cycles: cyc,
        act: {
          set,
          enterValue: () => setBusEdit(cell),
          copy: () => doCopy(target),
          cut: () => doCut(target),
          paste: () => doPaste(at),
          clear: () => doClear(target),
          fill: (v) => doFill(v, target),
          invert: () => doInvert(target),
          increment: () => doIncrement(target),
          pattern: () => target && setPattern({ sel: target, x: e.clientX, y: e.clientY }),
          group: () => doGroup([]),
          selectRow: () => changeSel(makeSelection(domainId, { row: it.index, slot: 0 }, { row: it.index, slot: band.slots - 1 }, grain, band.slots)),
          selectCycle: () =>
            changeSel(makeSelection(domainId, { row: 0, slot: cycle * 2 }, { row: Math.max(0, it.domain.rows.length - 1), slot: cycle * 2 + 1 }, grain, band.slots)),
          addMarker: () => apply((d) => addMarker(d, markerT, newId('m'))),
          deleteRow: () => apply((d) => deleteRow(d, it.id)),
        },
      }),
    )
  }

  /** 아무 항목도 없는 곳(빈 캔버스, 이름 열의 빈 자리)의 오른쪽 클릭 */
  function onCanvasMenu(e: React.MouseEvent) {
    if (isEditableTarget(e.target)) return
    e.preventDefault()
    if ((e.target as HTMLElement).closest('.edit-overlay, .floating, button, input')) return
    const last = doc.domains[doc.domains.length - 1]
    showMenu(
      e.clientX,
      e.clientY,
      canvasMenuItems({
        canPaste: !!clip && !!pasteTarget(),
        canAddRow: !!last,
        zoom: zoomCtx,
        act: {
          paste: () => doPaste(),
          addRow: (preset) => last && insertAt(last.id, last.rows.length, preset),
          addDomain: () => apply(addDomain),
        },
      }),
    )
  }

  function onDomainMenu(e: React.MouseEvent, domainId: string) {
    if (isEditableTarget(e.target)) return
    e.preventDefault()
    e.stopPropagation()
    const dom = doc.domains.find((d) => d.id === domainId)
    if (!dom) return
    showMenu(
      e.clientX,
      e.clientY,
      domainMenuItems({
        domainCount: doc.domains.length,
        hasClock: hasClock(dom),
        act: {
          rename: () => setEditDomain(domainId),
          editPeriod: () => focusPeriod(domainId),
          toggleClock: () => apply((d) => setDomainClock(d, domainId, !hasClock(dom))),
          addRow: (preset) => insertAt(domainId, dom.rows.length, preset),
          delete: () => apply((d) => deleteDomain(d, domainId)),
        },
      }),
    )
  }
  function onClockMenu(e: React.MouseEvent, domainId: string) {
    if (isEditableTarget(e.target)) return
    e.preventDefault()
    e.stopPropagation()
    showMenu(
      e.clientX,
      e.clientY,
      clockRowMenuItems({
        act: {
          editPeriod: () => focusPeriod(domainId),
          rename: () => setEditDomain(domainId),
          makeAsync: () => apply((d) => setDomainClock(d, domainId, false)),
        },
      }),
    )
  }
  function focusPeriod(domainId: string) {
    const input = nameColRef.current?.querySelector<HTMLInputElement>(`[data-domain="${domainId}"] .nm-period input`)
    input?.focus()
    input?.select()
  }

  /* ── 선택 편집 ── */
  interface PasteTarget {
    domainId: string
    row: number
    slot: number
  }

  function pasteTarget(): PasteTarget | null {
    if (hoverCell) {
      const it = itemById(layout, hoverCell.rowId)
      if (it && it.kind === 'row') return { domainId: it.domain.id, row: it.index, slot: hoverCell.start }
    }
    return sel ? { domainId: sel.domainId, row: sel.r0, slot: sel.s0 } : null
  }

  function doCopy(s: Selection | null = sel) {
    const c = s ? copySelection(doc, s) : null
    if (c) setClip(c)
  }
  function doClear(s: Selection | null = sel) {
    if (s) apply((d) => clearSelection(d, s))
  }
  function doCut(s: Selection | null = sel) {
    doCopy(s)
    doClear(s)
  }
  function doPaste(target: PasteTarget | null = pasteTarget()) {
    if (!clip || !target) return
    const res = pasteClip(doc, target.domainId, target.row, target.slot, clip)
    if (!res.sel) return
    apply((d) => pasteClip(d, target.domainId, target.row, target.slot, clip).doc)
    changeSel(res.sel)
  }
  function doFill(v: '0' | '1' | 'x' | 'z', s: Selection | null = sel) {
    if (s) apply((d) => fillSelection(d, s, v))
  }
  function doInvert(s: Selection | null = sel) {
    if (s) apply((d) => invertSelection(d, s))
  }
  function doIncrement(s: Selection | null = sel) {
    if (s) apply((d) => autoIncrement(d, s, grain === 'full' ? 2 : 1))
  }
  function selectAll() {
    const target = pasteTarget()
    const domain = doc.domains.find((d) => d.id === (target?.domainId ?? doc.domains[0]?.id))
    const band = domain ? bandOf(layout, domain.id) : undefined
    if (!domain || !band || domain.rows.length === 0) return
    changeSel({ domainId: domain.id, r0: 0, r1: domain.rows.length - 1, s0: 0, s1: band.slots })
  }

  function selectionItems(s: Selection, at: PasteTarget, pos: { x: number; y: number }): (MenuItem | 'sep')[] {
    const items: (MenuItem | 'sep')[] = [
      { label: tr('edit.copy'), hint: 'Ctrl+C', onSelect: () => doCopy(s) },
      { label: tr('edit.cut'), hint: 'Ctrl+X', onSelect: () => doCut(s) },
      { label: tr('sc.paste'), hint: 'Ctrl+V', disabled: !clip, onSelect: () => doPaste(at) },
      'sep',
      { label: tr('edit.clear'), hint: 'Del', onSelect: () => doClear(s) },
      { label: tr('edit.fillHigh'), hint: '1', onSelect: () => doFill('1', s) },
      { label: tr('edit.fillLow'), hint: '0', onSelect: () => doFill('0', s) },
      { label: tr('edit.fillX'), hint: 'X', onSelect: () => doFill('x', s) },
      { label: tr('edit.fillZ'), hint: 'Z', onSelect: () => doFill('z', s) },
      { label: tr('edit.invert'), hint: 'I', onSelect: () => doInvert(s) },
    ]
    if (hasBusRow(doc, s)) items.push({ label: tr('edit.increment'), onSelect: () => doIncrement(s) })
    items.push({ label: tr('edit.pattern'), onSelect: () => setPattern({ sel: s, x: pos.x, y: pos.y }) })
    items.push('sep', { label: tr('edit.group'), hint: 'Ctrl+G', onSelect: () => doGroup([]) })
    return items
  }

  /* ── 행 복제와 여러 행 편집 ── */
  function duplicateIds(ids: string[]) {
    const ordered = orderedRowIds(doc, ids)
    if (ordered.length === 0) return
    // id 는 바깥에서 만든다 — StrictMode 가 갱신 함수를 두 번 부른다
    const fresh = ordered.map(() => newId('r'))
    apply((d) => duplicateRows(d, ordered, fresh).doc)
    setRowPick({ ids: fresh, anchor: fresh[0] ?? null })
  }
  function rowActions(ids: string[]): RowActions {
    return {
      onColor: (c) => apply((d) => setRowsColor(d, ids, c)),
      onKind: (k) => apply((d) => setRowsKind(d, ids, k)),
      onMove: (dir) => apply((d) => moveRowsBy(d, ids, dir)),
      onDuplicate: () => duplicateIds(ids),
      onDelete: () => apply((d) => deleteRows(d, ids)),
    }
  }
  /** Ctrl+D: 고른 행, 없으면 범위 선택이 걸친 행을 복제한다 */
  function doDuplicate() {
    if (rowPick.ids.length) return duplicateIds(rowPick.ids)
    if (!sel) return
    const domain = doc.domains.find((d) => d.id === sel.domainId)
    if (domain) duplicateIds(domain.rows.slice(sel.r0, sel.r1 + 1).map((r) => r.id))
  }
  /** 고른 행(없으면 범위 선택의 행)을 새 그룹으로 묶는다. 묶은 뒤 이름을 바로 고칠 수 있다. */
  function groupTarget(ids: string[] = rowPick.ids): { domainId: string; r0: number; r1: number } | null {
    if (ids.length) {
      const first = findRow(doc, ids[0]!)
      if (!first) return null
      const idx = ids.map((id) => findRow(doc, id)).filter((f) => f && f.domain.id === first.domain.id).map((f) => f!.index)
      return { domainId: first.domain.id, r0: Math.min(...idx), r1: Math.max(...idx) }
    }
    return sel ? { domainId: sel.domainId, r0: sel.r0, r1: sel.r1 } : null
  }
  function doGroup(ids?: string[]) {
    const t = groupTarget(ids)
    if (!t) return
    // id 는 바깥에서 만든다 — StrictMode 가 갱신 함수를 두 번 부른다
    const id = newGroupId()
    if (groupRows(doc, t.domainId, t.r0, t.r1, undefined, id).groupId !== id) return
    apply((d) => groupRows(d, t.domainId, t.r0, t.r1, undefined, id).doc)
    setRowPick(EMPTY_PICK)
    changeSel(null)
    setEditGroup(id)
  }
  function groupRowIds(g: GroupItem): string[] {
    return g.domain.rows.slice(g.first, g.last + 1).map((r) => r.id)
  }
  function onGroupMenu(e: React.MouseEvent, g: GroupItem) {
    if (isEditableTarget(e.target)) return
    e.preventDefault()
    e.stopPropagation()
    const gid = g.group.id
    showMenu(
      e.clientX,
      e.clientY,
      groupMenuItems({
        collapsed: g.collapsed,
        act: {
          toggle: () => apply((d) => setGroupCollapsed(d, gid, !g.collapsed)),
          rename: () => setEditGroup(gid),
          selectRows: () => setRowPick({ ids: groupRowIds(g), anchor: groupRowIds(g)[0] ?? null }),
          ungroup: () => apply((d) => ungroup(d, gid)),
        },
      }),
    )
  }

  /* ── 시간 치수 ── */
  function openDimEdit(id: string) {
    const dim = dimsOf(doc).find((n) => n.id === id)
    if (!dim) return
    const p1 = anchorPoint(layout, dim.from)
    const p2 = anchorPoint(layout, dim.to)
    if (!p1 || !p2) return
    const g = dimGeom(p1, p2, dim.side, 0)
    setDimEdit({ dimId: id, x: (g.x1 + g.x2) / 2, y: g.y })
  }
  const dimHandlers = {
    onDown(id: string, e: ReactPointerEvent) {
      if (tool === 'point' && nearestAnchor(anchors, local(e).x, local(e).y, 9)) return
      e.stopPropagation()
      changeSel(null)
      onSelectArrow(null)
      setSelDim(id)
    },
    onDoubleClick(id: string) {
      openDimEdit(id)
    },
    onContextMenu(id: string, e: React.MouseEvent) {
      e.preventDefault()
      e.stopPropagation()
      onSelectArrow(null)
      setSelDim(id)
      const dim = dimsOf(doc).find((n) => n.id === id)
      if (!dim) return
      showMenu(
        e.clientX,
        e.clientY,
        dimMenuItems({
          hasCustomText: dim.override !== null || !!dim.name,
          above: dim.side === 'above',
          act: {
            edit: () => openDimEdit(id),
            reset: () => apply((d) => setDimText(d, id, '')),
            flip: () => apply((d) => updateDim(d, id, { side: dim.side === 'above' ? 'below' : 'above' })),
            delete: () => {
              apply((d) => deleteDim(d, id))
              setSelDim(null)
            },
          },
        }),
      )
    },
  }

  function onRowClick(e: React.MouseEvent, id: string) {
    const mod = e.ctrlKey || e.metaKey || e.shiftKey
    if (!mod && (e.target as HTMLElement).closest('button, input, .inline-text, .nm-handle')) return
    if (mod) {
      e.preventDefault()
      e.stopPropagation()
    }
    setRowPick((p) => (!mod && p.ids.length === 1 && p.ids[0] === id ? EMPTY_PICK : pickRow(doc, p, id, { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey })))
  }
  function onRowMenu(e: React.MouseEvent, id: string) {
    if (isEditableTarget(e.target)) return
    e.preventDefault()
    e.stopPropagation()
    const ids = rowPick.ids.includes(id) ? rowPick.ids : [id]
    if (ids !== rowPick.ids) setRowPick({ ids, anchor: id })
    const x = e.clientX
    const y = e.clientY
    setMenu({
      x,
      y,
      items: rowMenuItems({
        count: ids.length,
        canUp: canMoveRows(doc, ids, -1),
        canDown: canMoveRows(doc, ids, 1),
        actions: rowActions(ids),
        onColor: () => setBulkColor({ x, y, ids }),
      }).concat(['sep' as const, { label: tr('edit.group'), hint: 'Ctrl+G', onSelect: () => doGroup(ids) }]),
    })
  }
  function rowMarks(id: string): string {
    let c = ''
    if (pickedSet.has(id)) c += ' nm-picked'
    if (find.open && hitSet.has(id)) c += find.current === id ? ' find-hit find-cur' : ' find-hit'
    else if (find.open && find.filter && find.query.trim()) c += ' find-dim'
    return c
  }

  // 찾은 행이 바뀌면 그 행이 보이게 스크롤한다
  useEffect(() => {
    const it = find.current ? itemById(layout, find.current) : undefined
    const el = scrollRef.current
    if (it && el) revealRow(el, it.y, it.h)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [find.current])

  // 외부 AI 연결이 선택·스크롤·찾기를 대신 하게 하는 손잡이. 이 편집기가 떠 있는 동안만 등록한다.
  const navApiRef = useRef(nav.api)
  navApiRef.current = nav.api
  const mcpRef = useRef({ doc, layout, sel, find })
  mcpRef.current = { doc, layout, sel, find }
  useEffect(() => {
    registerEditorControl({
      getSelection: () => mcpRef.current.sel,
      select: (s) => changeSel(s),
      scrollTo: ({ rowId, slot }) => {
        const el = scrollRef.current
        const { layout: lay, doc: d } = mcpRef.current
        if (!el) return
        const it = rowId ? itemById(lay, rowId) : undefined
        if (it) revealRow(el, it.y, it.h)
        if (slot !== undefined) {
          const dom = (rowId ? findRow(d, rowId)?.domain.id : undefined) ?? d.domains[0]?.id
          const band = dom ? bandOf(lay, dom) : undefined
          if (band) navApiRef.current.centerOn((slot * band.slotW) / navApiRef.current.getView().zoom)
        }
      },
      find: (q, opts) => {
        mcpRef.current.find.show(q, opts?.filter)
        return { matches: findRows(mcpRef.current.doc, q).map((id) => findRow(mcpRef.current.doc, id)?.row.name ?? id) }
      },
      closeFind: () => mcpRef.current.find.close(),
      zoomToCycles: (c0, c1) => navApiRef.current.zoomToCycles(c0, c1),
      fit: () => navApiRef.current.fit(),
      view: () => {
        const sn = navApiRef.current.store.get()
        const v = visibleCycleLabels({ zoom: sn.zoom, left: sn.left }, sn.viewW, sn.cycles)
        return { zoom: sn.zoom, first: v.first, last: v.last, cycles: sn.cycles }
      },
    })
    return () => registerEditorControl(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /**
   * Shift+F10 / 메뉴 키: 골라 둔 것(화살표, 치수, 표지, 칸 범위, 행)의 메뉴를 그 자리에 연다.
   * 마우스 처리기를 그대로 쓰도록 좌표만 있는 가짜 이벤트를 넘긴다.
   */
  function openMenuForSelection(): boolean {
    const svg = svgRef.current?.getBoundingClientRect()
    if (!svg) return false
    const fake = (x: number, y: number) =>
      ({ clientX: svg.left + x, clientY: svg.top + y, preventDefault() {}, stopPropagation() {} }) as unknown as React.MouseEvent<SVGSVGElement>
    if (selectedArrow) {
      const arrow = doc.arrows.find((a) => a.id === selectedArrow)
      const p1 = arrow && anchorPoint(layout, arrow.from)
      const p2 = arrow && anchorPoint(layout, arrow.to)
      if (arrow && p1 && p2) {
        const g = arrowGeom(p1, p2, arrow.shape === 'curve')
        arrowHandlers.onContextMenu(arrow.id, fake(g.mid.x, g.mid.y))
        return true
      }
    }
    if (selDim) {
      const dim = dimsOf(doc).find((n) => n.id === selDim)
      const p1 = dim && anchorPoint(layout, dim.from)
      const p2 = dim && anchorPoint(layout, dim.to)
      if (dim && p1 && p2) {
        const g = dimGeom(p1, p2, dim.side, 0)
        dimHandlers.onContextMenu(dim.id, fake((g.x1 + g.x2) / 2, g.y))
        return true
      }
    }
    const marker = selMarker ? doc.markers.find((m) => m.id === selMarker) : undefined
    if (marker) {
      const head = layout.items.find((i) => i.kind === 'header')
      if (head) {
        onContextMenu(fake(marker.t * layout.pxPerNs, head.y + head.h / 2))
        return true
      }
    }
    if (sel) {
      const band = bandOf(layout, sel.domainId)
      const row = rowSpanY(layout, sel.domainId, sel.r0)
      if (band && row) {
        onContextMenu(fake(sel.s0 * band.slotW + band.slotW / 2, row.y + row.h / 2))
        return true
      }
    }
    if (rowPick.ids.length) {
      const id = rowPick.ids[0]!
      const it = itemById(layout, id)
      const col = nameColRef.current?.getBoundingClientRect()
      if (it && col) {
        onRowMenu({ clientX: col.left + 40, clientY: svg.top + it.y + it.h / 2, preventDefault() {}, stopPropagation() {} } as unknown as React.MouseEvent, id)
        return true
      }
    }
    return false
  }
  const kbMenuRef = useRef(openMenuForSelection)
  kbMenuRef.current = openMenuForSelection

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const isMenuKey = e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)
      if (!isMenuKey || isEditableTarget(e.target)) return
      // 버튼이나 탭처럼 초점이 있는 요소는 웹뷰가 contextmenu 이벤트를 따로 보낸다
      if ((e.target as HTMLElement | null)?.closest?.('button, [role="tab"], a')) return
      if (kbMenuRef.current()) e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const actionsRef = useRef({ doCopy, doCut, doClear, doPaste, doFill, doInvert, doDuplicate, doGroup, selectAll, hasSel: false, canPaste: false, selMarker: null as string | null, selDim: null as string | null })
  actionsRef.current = { doCopy, doCut, doClear, doPaste, doFill, doInvert, doDuplicate, doGroup, selectAll, hasSel: sel !== null, canPaste: clip !== null, selMarker, selDim }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      const a = actionsRef.current
      const k = e.key.toLowerCase()
      // 이동과 확대: ←/→ 이동, +/- 확대와 축소, Home/End 처음과 끝, Alt+←/→ 이전·다음 확대 상태
      if (!e.ctrlKey && !e.metaKey && !(t && t.closest?.('[role="dialog"]'))) {
        const v = navApiRef.current
        let used = true
        if (e.altKey) {
          if (e.key === 'ArrowLeft') v.back()
          else if (e.key === 'ArrowRight') v.forward()
          else used = false
        } else if (e.key === 'ArrowLeft') v.panBy(e.shiftKey ? -0.9 : -0.25)
        else if (e.key === 'ArrowRight') v.panBy(e.shiftKey ? 0.9 : 0.25)
        else if (e.key === 'Home') v.home()
        else if (e.key === 'End') v.end()
        else if (e.key === '+' || e.key === '=') v.zoomBy(1.5)
        else if (e.key === '-' || e.key === '_') v.zoomBy(1 / 1.5)
        else used = false
        if (used) {
          e.preventDefault()
          return
        }
      }
      if (e.ctrlKey || e.metaKey) {
        if (e.shiftKey || e.altKey) return
        if (k === 'c' && a.hasSel) a.doCopy()
        else if (k === 'x' && a.hasSel) a.doCut()
        else if (k === 'v' && a.canPaste) a.doPaste()
        else if (k === 'a') a.selectAll()
        else if (k === 'd') a.doDuplicate()
        else if (k === 'g') a.doGroup()
        else return
        e.preventDefault()
        return
      }
      if (e.altKey) return
      if (a.selDim && (k === 'delete' || k === 'backspace')) {
        const id = a.selDim
        apply((d) => deleteDim(d, id))
        setSelDim(null)
        e.preventDefault()
        return
      }
      if (a.selMarker && (k === 'delete' || k === 'backspace')) {
        const id = a.selMarker
        apply((d) => deleteMarker(d, id))
        e.preventDefault()
        return
      }
      if (k === 'escape') {
        changeSel(null)
        setSelMarker(null)
        setSelDim(null)
        setRowPick((p) => (p.ids.length ? EMPTY_PICK : p))
        return
      }
      if (!a.hasSel) return
      if (k === 'delete' || k === 'backspace') a.doClear()
      else if (k === '1' || k === '0' || k === 'x' || k === 'z') a.doFill(k)
      else if (k === 'i') a.doInvert()
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apply])

  /* ── 화살표 ── */
  const arrowHandlers = {
    onDown(id: string, e: ReactPointerEvent) {
      // 점 도구로 화살표 끝의 연결점을 잡을 때는 화살표가 가로채지 않는다
      if (tool === 'point' && nearestAnchor(anchors, local(e).x, local(e).y, 9)) return
      e.stopPropagation()
      changeSel(null)
      setSelDim(null)
      onSelectArrow(id)
    },
    onDoubleClick(id: string) {
      openLabelEdit(id)
    },
    onContextMenu(id: string, e: React.MouseEvent) {
      e.preventDefault()
      e.stopPropagation()
      onSelectArrow(id)
      const arrow = doc.arrows.find((a) => a.id === id)
      if (!arrow) return
      showMenu(
        e.clientX,
        e.clientY,
        arrowMenuItems({
          curved: arrow.shape === 'curve',
          act: {
            editLabel: () => openLabelEdit(id),
            toggleShape: () => apply((d) => updateArrow(d, id, { shape: arrow.shape === 'curve' ? 'straight' : 'curve' })),
            delete: () => apply((d) => deleteArrow(d, id)),
          },
        }),
      )
    },
  }

  function openLabelEdit(id: string) {
    const arrow = doc.arrows.find((a) => a.id === id)
    if (!arrow) return
    const p1 = anchorPoint(layout, arrow.from)
    const p2 = anchorPoint(layout, arrow.to)
    if (!p1 || !p2) return
    const g = arrowGeom(p1, p2, arrow.shape === 'curve')
    setLabelEdit({ arrowId: id, x: g.mid.x, y: g.mid.y })
  }

  /* ── 행 끌어 옮기기 ── */
  function startDrag(e: ReactPointerEvent, rowId: string, domainId: string, index: number) {
    e.preventDefault()
    e.stopPropagation()
    ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
    const it = itemById(layout, rowId)
    const here = zones.find((z) => z.domainId === domainId && z.index === index && Math.abs(z.y - (it?.y ?? 0)) < 1)
    setDrag({ rowId, domainId, target: index, y: it?.y ?? 0, group: here?.group })
  }

  function startGroupDrag(e: ReactPointerEvent, g: GroupItem) {
    e.preventDefault()
    e.stopPropagation()
    ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
    setDrag({ rowId: g.group.id, domainId: g.domain.id, target: g.first, y: g.y, group: g.group.parent, isGroup: true })
  }

  function moveDrag(e: ReactPointerEvent) {
    if (!drag) return
    const y = local(e).y
    const g = drag.isGroup ? layout.groups.find((x) => x.group.id === drag.rowId) : undefined
    let best: (typeof zones)[number] | null = null
    for (const z of zones) {
      if (z.domainId !== drag.domainId) continue
      // 그룹은 자기 안쪽으로는 옮기지 않는다
      if (g && z.index > g.first && z.index <= g.last) continue
      if (!best || Math.abs(z.y - y) < Math.abs(best.y - y)) best = z
    }
    if (best && (best.index !== drag.target || best.y !== drag.y || best.group !== drag.group)) {
      setDrag({ ...drag, target: best.index, y: best.y, group: best.group })
    }
  }

  function endDrag() {
    if (!drag) return
    const d0 = drag
    setDrag(null)
    if (d0.isGroup) apply((d) => moveGroup(d, d0.rowId, d0.target, d0.group))
    else apply((d) => moveRow(d, d0.rowId, d0.target, d0.group))
  }

  /* ── 삽입 자리(행 사이의 + ───) ── */
  // 보이는 행과 그룹 머리줄 위, 그리고 도메인 맨 아래. group 은 그 자리에 넣은 행이 속할 그룹이다.
  const zones = useMemo(() => {
    const out: { domainId: string; index: number; y: number; group: string | null }[] = []
    for (const band of layout.bands) {
      const domain = band.domain
      type Entry = { y: number; row?: { index: number; group: string | null }; grp?: GroupItem }
      const entries: Entry[] = [
        ...layout.items
          .filter((it) => it.kind === 'row' && it.domain.id === domain.id)
          .map((it) => (it.kind === 'row' ? { y: it.y, row: { index: it.index, group: it.row.group ?? null } } : { y: it.y })),
        ...layout.groups.filter((g) => g.domain.id === domain.id).map((g) => ({ y: g.y, grp: g })),
      ].sort((a, b) => a.y - b.y)
      let prevGroup: string | null | undefined
      for (const e of entries) {
        if (e.grp) {
          out.push({ domainId: domain.id, index: e.grp.first, y: e.y, group: e.grp.group.parent })
          prevGroup = e.grp.group.id
        } else if (e.row) {
          out.push({ domainId: domain.id, index: e.row.index, y: e.y, group: prevGroup === undefined ? null : commonGroup(domain, prevGroup, e.row.group) })
          prevGroup = e.row.group
        }
      }
      out.push({ domainId: domain.id, index: domain.rows.length, y: band.y1, group: null })
    }
    return out
  }, [layout])

  function insertAt(domainId: string, index: number, preset: RowPreset, group?: string | null) {
    const id = newId('r')
    apply((d) => insertRow(d, domainId, index, preset, id, group).doc)
    setInsertHover(null)
    setEditName(id)
  }

  // 편집기가 바뀐 문서에서 사라진 행을 가리키면 닫는다
  useEffect(() => {
    if (busEdit && !itemById(layout, busEdit.rowId)) setBusEdit(null)
    if (labelEdit && !doc.arrows.some((a) => a.id === labelEdit.arrowId)) setLabelEdit(null)
  }, [layout, doc.arrows, busEdit, labelEdit])

  /* ── 그리기 ── */
  const busEditRect = busEdit ? cellRect(busEdit) : null
  const busEditRow = busEdit ? itemById(layout, busEdit.rowId) : null
  const busSelRect = busSel
    ? (() => {
        const band = bandOf(layout, busSel.domainId)!
        const lo = grainRange(Math.min(busSel.a, busSel.b), grain)[0]
        const hi = Math.min(band.slots, grainRange(Math.max(busSel.a, busSel.b), grain)[1])
        return cellRect({ rowId: busSel.rowId, domainId: busSel.domainId, start: lo, end: hi })
      })()
    : null
  const hoverRect = hoverCell && !busSel && !busEdit ? cellRect(hoverCell) : null
  const selRect = (() => {
    if (!sel) return null
    const band = bandOf(layout, sel.domainId)
    if (!band) return null
    const top = rowSpanY(layout, sel.domainId, sel.r0)
    const bottom = rowSpanY(layout, sel.domainId, sel.r1)
    if (!top || !bottom) return null
    return {
      x: sel.s0 * band.slotW,
      y: top.y,
      w: (sel.s1 - sel.s0) * band.slotW,
      h: bottom.y + bottom.h - top.y,
    }
  })()
  const culled = useMemo(() => cullByX(doc, layout, win, [selectedArrow, selDim]), [doc, layout, win, selectedArrow, selDim])
  const popRow = pop ? doc.domains.flatMap((d) => d.rows).find((r) => r.id === pop.rowId) : undefined

  return (
    <>
    <div
      className={`wave-scroll tool-${tool}${connect ? ' connecting' : ''}${hoverAnchor ? ' on-anchor' : ''}${rulerHover ? (rulerHover.marker ? ' on-marker' : ' on-ruler') : ''}${markerDrag.current ? ' dragging-marker' : ''}`}
      ref={scrollRef}
      onContextMenu={onCanvasMenu}
    >
      <div className="edit-overlay edit-overlay-top">
        <FindBar find={find} width={NAME_W} />
      </div>
      <div className="wave-inner" style={{ width: NAME_W + svgW, height: layout.height + endPad + bulkPad }}>
        {/* 이름 열 — 가로 스크롤해도 왼쪽에 붙어 있다 */}
        <div
          className={`name-col${find.open && find.filter ? ' find-filter' : ''}`}
          ref={nameColRef}
          style={{ height: layout.height + endPad + bulkPad, width: NAME_W, flexBasis: NAME_W }}
        >
          {layout.items.map((it) => {
            if (it.kind === 'header') {
              return (
                <div key={it.id} className="nm-head" data-domain={it.domain.id} style={{ top: it.y, height: it.h }} onContextMenu={(e) => onDomainMenu(e, it.domain.id)}>
                  <InlineText
                    className="nm-domain"
                    value={it.domain.name}
                    title={tr('domain.renameTip')}
                    editing={editDomain === it.domain.id}
                    onEditingChange={(v) => !v && setEditDomain(null)}
                    onCommit={(v) => v && apply((d) => updateDomain(d, it.domain.id, { name: v }))}
                  />
                  <PeriodInput
                    value={it.domain.period}
                    title={hasClock(it.domain) ? tr('domain.periodTip') : tr('domain.gridTip')}
                    onCommit={(p) => apply((d) => updateDomain(d, it.domain.id, { period: p }))}
                  />
                  {!hasClock(it.domain) && (
                    <>
                      <span className="nm-async" title={tr('domain.asyncTip')}>async</span>
                      <button
                        type="button"
                        className="icon-btn nm-addclk"
                        title={tr('domain.showClockTip')}
                        onClick={() => apply((d) => setDomainClock(d, it.domain.id, true))}
                      >
                        <Clock size={13} />
                      </button>
                    </>
                  )}
                  {doc.domains.length > 1 && (
                    <button
                      type="button"
                      className="icon-btn nm-del"
                      title={tr('domain.deleteTip')}
                      onClick={() => apply((d) => deleteDomain(d, it.domain.id))}
                    >
                      <Trash size={13} />
                    </button>
                  )}
                </div>
              )
            }
            if (it.kind === 'clock') {
              return (
                <div key={it.id} className="nm-row nm-clock" data-domain={it.domain.id} style={{ top: it.y, height: it.h }} onContextMenu={(e) => onClockMenu(e, it.domain.id)}>
                  <ClockGlyph />
                  <span className="nm-clkfreq">{freqLabel(it.domain.period)}</span>
                  <button
                    type="button"
                    className="icon-btn nm-del"
                    title={tr('domain.makeAsyncTip')}
                    onClick={() => apply((d) => setDomainClock(d, it.domain.id, false))}
                  >
                    <Trash size={13} />
                  </button>
                </div>
              )
            }
            if (it.kind === 'empty') {
              return (
                <div key={it.id} className="nm-row nm-empty" style={{ top: it.y, height: it.h }} onContextMenu={(e) => onDomainMenu(e, it.domain.id)}>
                  <span>{tr('domain.noSignals')}</span>
                  <button type="button" title={tr('domain.addSignalTip')} onClick={() => insertAt(it.domain.id, 0, 'bit')}>
                    <Plus size={10} weight="bold" /> {tr('bulk.signal')}
                  </button>
                  <button type="button" title={tr('domain.addBusTip')} onClick={() => insertAt(it.domain.id, 0, 'bus')}>
                    <Plus size={10} weight="bold" /> {tr('bulk.bus')}
                  </button>
                </div>
              )
            }
            const row = it.row
            return (
              <div
                key={it.id}
                className={`nm-row${drag?.rowId === it.id ? ' nm-dragging' : ''}${it.depth ? ' nm-grouped' : ''}${rowMarks(it.id)}`}
                style={{ top: it.y, height: it.h, '--depth': it.depth ?? 0 } as React.CSSProperties}
                onClickCapture={(e) => onRowClick(e, it.id)}
                onContextMenu={(e) => onRowMenu(e, it.id)}
              >
                <span
                  className="nm-handle"
                  title={tr('row.dragTip')}
                  onPointerDown={(e) => startDrag(e, it.id, it.domain.id, it.index)}
                  onPointerMove={moveDrag}
                  onPointerUp={endDrag}
                >
                  <DotsSixVertical size={14} weight="bold" />
                </span>
                <button
                  type="button"
                  className="nm-color"
                  title={tr('row.colorTip')}
                  style={{ background: screenRowColor(row.color) ?? 'var(--wave)' }}
                  onClick={(e) => {
                    const r = e.currentTarget.getBoundingClientRect()
                    setPop({ kind: 'color', rowId: row.id, x: r.left, y: r.bottom + 4 })
                  }}
                />
                <InlineText
                  className="nm-name"
                  value={row.name}
                  placeholder={tr('row.namePlaceholder')}
                  editing={editName === row.id}
                  onEditingChange={(v) => !v && setEditName(null)}
                  onCommit={(v) => apply((d) => updateRow(d, row.id, { name: v }))}
                  onEnter={() => {
                    // 마지막 행에서 Enter 를 치면 같은 종류의 행을 이어서 추가한다
                    if (it.index === it.domain.rows.length - 1) insertAt(it.domain.id, it.index + 1, row.kind, row.group ?? null)
                  }}
                />
                <button
                  type="button"
                  className="nm-kind"
                  title={tr('row.kindTip')}
                  onClick={(e) => {
                    const r = e.currentTarget.getBoundingClientRect()
                    setPop({ kind: 'type', rowId: row.id, x: r.left, y: r.bottom + 4 })
                  }}
                >
                  {row.kind === 'bit' ? tr('row.oneBit') : row.kind === 'text' ? tr('row.textChip') : `[${row.width - 1}:0]${row.radix ? ` ${row.radix}` : ''}`}
                </button>
                <button type="button" className="icon-btn nm-del" title={tr('row.deleteTip')} onClick={() => apply((d) => deleteRow(d, row.id))}>
                  <Trash size={13} />
                </button>
              </div>
            )
          })}

          {layout.groups.map((g) => (
            <div
              key={g.id}
              className={`nm-group${g.collapsed ? ' is-collapsed' : ''}${drag?.rowId === g.group.id ? ' nm-dragging' : ''}`}
              style={{ top: g.y, height: g.h, '--depth': g.depth } as React.CSSProperties}
              onContextMenu={(e) => onGroupMenu(e, g)}
            >
              <span
                className="nm-handle"
                title={tr('group.dragTip')}
                onPointerDown={(e) => startGroupDrag(e, g)}
                onPointerMove={moveDrag}
                onPointerUp={endDrag}
              >
                <DotsSixVertical size={14} weight="bold" />
              </span>
              <button
                type="button"
                className="nm-chev"
                aria-expanded={!g.collapsed}
                title={g.collapsed ? tr('group.expandTip') : tr('group.collapseTip')}
                onClick={() => apply((d) => setGroupCollapsed(d, g.group.id, !g.collapsed))}
              >
                {g.collapsed ? <CaretRight size={12} weight="bold" /> : <CaretDown size={12} weight="bold" />}
              </button>
              <InlineText
                className="nm-gname"
                value={g.group.name}
                placeholder={tr('group.namePlaceholder')}
                title={tr('group.renameTip')}
                editing={editGroup === g.group.id}
                onEditingChange={(v) => !v && setEditGroup(null)}
                onCommit={(v) => v && apply((d) => renameGroup(d, g.group.id, v))}
              />
              <span className="nm-gcount" title={tr('group.countTip')}>{g.count}</span>
              <button type="button" className="icon-btn nm-ungroup" title={tr('group.ungroupTip')} onClick={() => apply((d) => ungroup(d, g.group.id))}>
                <LinkBreak size={13} />
              </button>
            </div>
          ))}

          {!drag &&
            zones.map((z) => (
              <div
                key={`${z.domainId}:${z.index}:${z.y}`}
                className={`ins-zone${z.index === 0 ? ' first' : ''}`}
                style={{ top: z.y - 6 }}
                onMouseEnter={() => setInsertHover(z)}
                onMouseLeave={() => setInsertHover(null)}
                onClick={() => insertAt(z.domainId, z.index, 'bit', z.group)}
              >
                <span className="ins-chips" onClick={(e) => e.stopPropagation()}>
                  <button type="button" title={tr('domain.addSignalTip')} onClick={() => insertAt(z.domainId, z.index, 'bit', z.group)}>
                    <Plus size={10} weight="bold" /> {tr('bulk.signal')}
                  </button>
                  <button type="button" title={tr('domain.addBusTip')} onClick={() => insertAt(z.domainId, z.index, 'bus', z.group)}>
                    <Plus size={10} weight="bold" /> {tr('bulk.bus')}
                  </button>
                  <button type="button" title={tr('domain.addClockTip')} onClick={() => insertAt(z.domainId, z.index, 'clock', z.group)}>
                    <Plus size={10} weight="bold" /> {tr('domain.clockBtn')}
                  </button>
                </span>
              </div>
            ))}

          {insertHover && <div className="ins-line-name" style={{ top: insertHover.y - 1 }} />}
          {drag && <div className="ins-line-name" style={{ top: drag.y - 1 }} />}

          <div className="add-chips" role="group" style={{ top: layout.height + 8 }}>
            {(
              [
                ['bit', 'domain.addSignalTip', 'bulk.signal'],
                ['bus', 'domain.addBusTip', 'bulk.bus'],
                ['text', 'add.textTip', 'bulk.text'],
                ['clock', 'domain.addClockTip', 'domain.clockBtn'],
              ] as const
            ).map(([preset, tip, label]) => (
              <button key={preset} type="button" className="add-chip" title={tr(tip)} onClick={() => addRowAfterSelection(preset)}>
                <Plus size={10} weight="bold" /> {tr(label)}
              </button>
            ))}
          </div>
          <button type="button" className="add-domain" style={{ top: layout.height + endPad - 27 }} onClick={() => apply(addDomain)}>
            <Plus size={12} weight="bold" /> {tr('domain.add')}
          </button>
          <NameSplitter
            width={NAME_W}
            nameCol={nameColRef}
            names={doc.domains.flatMap((d) => d.rows.map((r) => r.name))}
            begin={begin}
            end={end}
            onChange={(w) => apply((d) => setNameWidth(d, w))}
          />
        </div>

        <svg
          ref={svgRef}
          className="wave-svg"
          width={nav.viewW}
          height={layout.height}
          style={{ left: NAME_W }}
          onMouseDown={(e) => e.button === 1 && e.preventDefault()}
          onAuxClick={(e) => e.preventDefault()}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerLeave={onPointerLeave}
          onContextMenu={onContextMenu}
          onDoubleClick={onDoubleClick}
        >
          <WaveDefs pal={SCREEN_PAL} prefix="wf" />
          <g ref={nav.viewG} transform={`translate(${-nav.leftNow()} 0)`}>
          <WaveWindow doc={previewDoc ?? doc} layout={shownLayout} pal={SCREEN_PAL} prefix="wf" showHalf={grain === 'half'} win={win} />
          <GapsBody layout={shownLayout} pal={SCREEN_PAL} win={win} />
          {hoverRect && <rect className="cell-hover" x={hoverRect.x} y={hoverRect.y + 3} width={hoverRect.w} height={hoverRect.h - 6} rx={3} />}
          {busSelRect && <rect className="cell-select" x={busSelRect.x} y={busSelRect.y + 3} width={busSelRect.w} height={busSelRect.h - 6} rx={3} />}
          {selRect && <rect className="range-select" x={selRect.x} y={selRect.y + 1.5} width={selRect.w} height={selRect.h - 3} rx={3} />}
          <GroupsBody layout={layout} pal={SCREEN_PAL} win={win} />
          <ArrowsBody doc={culled} layout={layout} pal={SCREEN_PAL} selectedId={selectedArrow} handlers={arrowHandlers} />
          <DimensionsBody doc={culled} layout={layout} pal={SCREEN_PAL} selectedId={selDim} handlers={dimHandlers} />
          {rulerHover && !rulerHover.marker && <line className="marker-ghost" x1={rulerHover.x} x2={rulerHover.x} y1={0} y2={layout.height} />}
          <MarkersBody doc={doc} layout={layout} pal={SCREEN_PAL} selectedId={selMarker} />

          {tool === 'point' &&
            anchors
              .filter((a) => a.rowId === hoverRow || a.rowId === connect?.from.rowId)
              .map((a) => <circle key={`${a.rowId}@${a.b}`} className="anchor-dot" cx={a.x} cy={a.y} r={3} />)}
          {tool === 'point' && hoverAnchor && <circle className="anchor-hot" cx={hoverAnchor.x} cy={hoverAnchor.y} r={5.5} />}
          {connect && (
            <ConnectPreview from={connect.from} to={hoverAnchor ?? { x: connect.x, y: connect.y }} dim={connect.dim} />
          )}

          {insertHover && <line className="ins-line" x1={win.x0} x2={win.x1} y1={insertHover.y} y2={insertHover.y} />}
          {drag && <line className="ins-line" x1={win.x0} x2={win.x1} y1={drag.y} y2={drag.y} />}
          {band && <rect className="zoom-band" x={Math.min(band.x0, band.x1)} y={Math.min(band.y0, band.y1)} width={Math.abs(band.x1 - band.x0)} height={Math.abs(band.y1 - band.y0)} />}
          </g>
        </svg>


        {busEdit && busEditRect && busEditRow?.kind === 'row' && (
          <BusEditor
            key={`${busEdit.rowId}:${busEdit.start}:${busEdit.end}`}
            x={NAME_W + busEditRect.x}
            y={busEditRect.y + 6}
            w={Math.max(64, busEditRect.w)}
            h={busEditRect.h - 12}
            initial={(() => {
              const v = valueAt(busEditRow.row, busEdit.start)
              return busEditRow.row.kind !== 'text' && (v === 'x' || v === 'z') ? '' : v
            })()}
            onCommit={(text, advance) => {
              const cell = busEdit
              const value = normalizeForRow(normalizeCellInput(busEditRow.row, text), busEditRow.row)
              apply((d) => setRange(d, cell.rowId, cell.start, cell.end, value))
              const band = bandOf(layout, cell.domainId)
              if (advance && band && cell.end < band.slots) {
                const len = cell.end - cell.start
                setBusEdit({ ...cell, start: cell.end, end: Math.min(band.slots, cell.end + len) })
              } else setBusEdit(null)
            }}
            onCancel={() => setBusEdit(null)}
          />
        )}

        {dimEdit && (
          <LabelEditor
            x={NAME_W + dimEdit.x}
            y={dimEdit.y}
            wide
            initial={(() => {
              const dim = dimsOf(doc).find((n) => n.id === dimEdit.dimId)
              return dim ? dimText(doc, dim) : ''
            })()}
            placeholder={tr('dim.placeholder')}
            onDone={(text) => {
              if (text !== null) apply((d) => setDimText(d, dimEdit.dimId, text))
              setDimEdit(null)
            }}
          />
        )}

        {labelEdit && (
          <LabelEditor
            x={NAME_W + labelEdit.x}
            y={labelEdit.y}
            initial={doc.arrows.find((a) => a.id === labelEdit.arrowId)?.label ?? ''}
            onDone={(text) => {
              if (text !== null) apply((d) => updateArrow(d, labelEdit.arrowId, { label: text.trim() }))
              setLabelEdit(null)
            }}
          />
        )}
      </div>

      {menu && <Menu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}

      {tool === 'point' && (
        <div className="edit-overlay edit-overlay-bottom">
          <div className="link-mode seg" role="group" aria-label={tr('link.label')} onPointerDown={(e) => e.stopPropagation()}>
            <button
              type="button"
              className={linkMode === 'arrow' ? 'on' : ''}
              aria-pressed={linkMode === 'arrow'}
              title={tr('link.arrowTip')}
              onClick={() => setLinkMode('arrow')}
            >
              {tr('link.arrow')}
            </button>
            <button
              type="button"
              className={linkMode === 'dim' ? 'on' : ''}
              aria-pressed={linkMode === 'dim'}
              title={tr('link.dimTip')}
              onClick={() => setLinkMode('dim')}
            >
              {tr('link.dim')}
            </button>
          </div>
        </div>
      )}

      {rowPick.ids.length > 1 && (
        <div className="edit-overlay edit-overlay-bottom">
          <BulkBar
            count={rowPick.ids.length}
            colors={ROW_COLORS}
            canUp={canMoveRows(doc, rowPick.ids, -1)}
            canDown={canMoveRows(doc, rowPick.ids, 1)}
            actions={rowActions(rowPick.ids)}
            onClear={() => setRowPick(EMPTY_PICK)}
          />
        </div>
      )}

      {bulkColor && (
        <ColorPop
          x={bulkColor.x}
          y={bulkColor.y}
          colors={ROW_COLORS}
          onPick={(c) => {
            apply((d) => setRowsColor(d, bulkColor.ids, c))
            setBulkColor(null)
          }}
          onClose={() => setBulkColor(null)}
        />
      )}

      {pattern && (
        <PatternPopover
          x={pattern.x}
          y={pattern.y}
          doc={doc}
          sel={pattern.sel}
          unit={grain === 'full' ? 2 : 1}
          onPreview={setPreviewDoc}
          onApply={(spec: PatternSpec) => {
            const target = pattern.sel
            const unit = grain === 'full' ? 2 : 1
            setPattern(null)
            apply((d) => applyPattern(d, target, spec, unit))
          }}
          onClose={() => setPattern(null)}
        />
      )}

      {pop && popRow && pop.kind === 'color' && (
        <Floating x={pop.x} y={pop.y} onClose={() => setPop(null)} className="pop">
          <div className="pop-title">{tr('color.line')}</div>
          <div className="swatches">
            <button
              type="button"
              className={`swatch swatch-default${popRow.color === null ? ' on' : ''}`}
              title={tr('color.default')}
              onClick={() => {
                apply((d) => updateRow(d, popRow.id, { color: null }))
                setPop(null)
              }}
            />
            {ROW_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                className={`swatch${popRow.color === c ? ' on' : ''}`}
                style={{ background: c }}
                title={c}
                onClick={() => {
                  apply((d) => updateRow(d, popRow.id, { color: c }))
                  setPop(null)
                }}
              />
            ))}
          </div>
          <label className="pop-custom">
            <span>{tr('color.custom')}</span>
            <input
              type="color"
              value={popRow.color ?? '#2f7be6'}
              onChange={(e) => apply((d) => updateRow(d, popRow.id, { color: e.target.value }))}
            />
          </label>
        </Floating>
      )}

      {pop && popRow && pop.kind === 'type' && (
        <Floating x={pop.x} y={pop.y} onClose={() => setPop(null)} className={popRow.kind === 'bit' ? 'pop' : 'pop pop-wide'}>
          <div className="pop-title">{tr('rowType.title')}</div>
          <div className="seg seg-wide">
            <button
              type="button"
              className={popRow.kind === 'bit' ? 'on' : ''}
              onClick={() => apply((d) => setRowKind(d, popRow.id, 'bit'))}
            >
              {tr('bulk.signal')}
            </button>
            <button
              type="button"
              className={popRow.kind === 'bus' ? 'on' : ''}
              onClick={() => apply((d) => setRowKind(d, popRow.id, 'bus'))}
            >
              {tr('bulk.bus')}
            </button>
            <button
              type="button"
              className={popRow.kind === 'text' ? 'on' : ''}
              onClick={() => apply((d) => setRowKind(d, popRow.id, 'text'))}
            >
              {tr('rowType.text')}
            </button>
          </div>
          {popRow.kind === 'bus' && (
            <>
              <div className="pop-title pop-title-gap">{tr('rowType.valueDisplay')}</div>
              <div className="seg seg-wide seg-radix">
                <button type="button" title={tr('rowType.asTypedTip')} className={!popRow.radix ? 'on' : ''} onClick={() => apply((d) => setBusRadix(d, popRow.id, null))}>
                  {tr('rowType.asTyped')}
                </button>
                {(['hex', 'dec', 'bin'] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    title={tr(`radix.${r}.tip`)}
                    className={popRow.radix === r ? 'on' : ''}
                    onClick={() => apply((d) => setBusRadix(d, popRow.id, r))}
                  >
                    {r}
                  </button>
                ))}
              </div>
            </>
          )}
          {popRow.kind === 'bus' && (
            <label className="pop-field">
              <span>{tr('rowType.bits')}</span>
              <input
                type="number"
                min={2}
                max={1024}
                value={popRow.width}
                onChange={(e) => {
                  const w = Math.max(2, Math.min(1024, Number(e.target.value) || 2))
                  apply((d) => updateRow(d, popRow.id, { width: w }))
                }}
              />
            </label>
          )}
          {popRow.kind !== 'bit' && <RowStylePanel row={popRow} apply={apply} />}
        </Floating>
      )}
    </div>
    {overview ? <Overview doc={doc} api={nav.api} nameW={NAME_W} /> : <RangeChip api={nav.api} />}
    </>
  )
}

function ClockGlyph() {
  return (
    <svg className="clk-glyph" viewBox="0 0 16 10" aria-hidden="true">
      <path d="M1 8.5H4V1.5H8V8.5H12V1.5H15" />
    </svg>
  )
}

function ConnectPreview({ from, to, dim }: { from: { x: number; y: number }; to: { x: number; y: number }; dim: boolean }) {
  if (dim) {
    const d = dimGeom(from, to, 'above', 0)
    return (
      <g className="connect-preview">
        <path d={d.ext} fill="none" />
        <path d={d.line} fill="none" />
        {d.heads.map((pts, i) => (
          <polygon key={i} points={pts} />
        ))}
        <circle cx={from.x} cy={from.y} r={3} />
      </g>
    )
  }
  const g = arrowGeom(from, to, true)
  return (
    <g className="connect-preview">
      <path d={g.d} fill="none" />
      <polygon points={g.head} />
      <circle cx={from.x} cy={from.y} r={3} />
    </g>
  )
}

function PeriodInput({ value, title, onCommit }: { value: number; title: string; onCommit: (v: number) => void }) {
  const [draft, setDraft] = useState(String(value))
  useEffect(() => setDraft(String(value)), [value])
  const commit = () => {
    const v = Number(draft)
    if (Number.isFinite(v) && v > 0 && v !== value) onCommit(Math.round(v * 1000) / 1000)
    else setDraft(String(value))
  }
  return (
    <label className="nm-period" title={title}>
      <input
        value={draft}
        inputMode="decimal"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          if (e.key === 'Escape') {
            setDraft(String(value))
            ;(e.target as HTMLInputElement).blur()
          }
        }}
      />
      <span>ns</span>
    </label>
  )
}

function BusEditor({
  x,
  y,
  w,
  h,
  initial,
  onCommit,
  onCancel,
}: {
  x: number
  y: number
  w: number
  h: number
  initial: string
  onCommit: (text: string, advance: boolean) => void
  onCancel: () => void
}) {
  const tr = useT()
  const [draft, setDraft] = useState(initial)
  const done = useRef(false)
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    ref.current?.focus()
    ref.current?.select()
  }, [])
  const finish = (advance: boolean) => {
    if (done.current) return
    done.current = true
    onCommit(draft, advance)
  }
  return (
    <input
      ref={ref}
      className="bus-editor"
      style={{ left: x, top: y, width: w, height: h }}
      value={draft}
      placeholder={tr('busEditor.placeholder')}
      spellCheck={false}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => finish(false)}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter' || e.key === 'Tab') {
          e.preventDefault()
          finish(true)
        } else if (e.key === 'Escape') {
          done.current = true
          onCancel()
        }
      }}
    />
  )
}

function LabelEditor({
  x,
  y,
  initial,
  onDone,
  wide,
  placeholder,
}: {
  x: number
  y: number
  initial: string
  onDone: (text: string | null) => void
  wide?: boolean
  placeholder?: string
}) {
  const tr = useT()
  const [draft, setDraft] = useState(initial)
  const done = useRef(false)
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    ref.current?.focus()
    ref.current?.select()
  }, [])
  const finish = (text: string | null) => {
    if (done.current) return
    done.current = true
    onDone(text)
  }
  return (
    <input
      ref={ref}
      className="label-editor"
      style={{ left: x - 70, top: y - 13, ...(wide ? { width: 140 } : {}) }}
      value={draft}
      placeholder={placeholder ?? tr('labelEditor.placeholder')}
      spellCheck={false}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => finish(draft)}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') finish(draft)
        if (e.key === 'Escape') finish(null)
      }}
    />
  )
}
