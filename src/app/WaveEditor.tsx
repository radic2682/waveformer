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
  rowValues,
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
import { commonGroup, groupRows, moveGroup, newGroupId, renameGroup, setGroupCollapsed, ungroup } from '../core/groups'
import { addDim, deleteDim, dimText, dimsOf, setDimText, updateDim } from '../core/annotations'
import { setExportPick } from './export/selectionBridge'
import { type Clip, type PasteMode, type Selection, autoIncrement, clampSelection, clearSelection, copyRows, copySelection, extendSelection, fillSelection, hasBusRow, invertSelection, makeSelection, pasteClip, pasteRows, setSelectionValue } from '../core/selection'
import { type DropMode, type SegRef, createSegment, moveSegments, nextBoundary, resizeSegment, segmentAt, segmentExists } from '../core/segments'
import { type Format, type FormatTarget, type RowStyle, applyFormat, applyRowStyle, copyFormat } from '../core/painter'
import { setRowBits } from '../core/rowbits'
import { type EditorCommands, type EditorTool, type SegmentSelection, deriveSelectionInfo, sameSelectionInfo, type SelectionInfo } from './edit/selectionInfo'
import { BitsField } from './edit/BitsField'
import { deleteCycle, insertCycle } from '../core/cycles'
import { addMarker, clearMarkers, deleteMarker, moveMarker } from '../core/markers'
import { normalizeForRow, setBusRadix } from '../core/busvalue'
import { ArrowsBody, DimensionsBody, GroupsBody, MarkersBody, SCREEN_PAL, WaveBody, WaveDefs } from './WaveLayers'
import { InlineText } from './InlineText'
import { Floating, Menu, type MenuItem } from './Floating'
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

export type Tool = EditorTool

export const ZOOM_MIN = 10
export const ZOOM_MAX = 240

/** 두 테마 모두에서 읽히는 중간 밝기 색 */
export const ROW_COLORS = ['#2f7be6', '#1293a8', '#1e9e69', '#e07a24', '#d6487f', '#7a5cd6', '#cf4a3c', '#757575']

export const RIGHT_PAD = 12
/** 마지막 행 아래 여백(클럭 도메인 추가 단추 자리) */
export const CONTENT_PAD = 48
const SNAP = 12
const EMPTY_PICK: RowPick = { ids: [], anchor: null }

interface Props {
  doc: WaveDoc
  tool: Tool
  grain: Grain
  edgeStyle: EdgeStyle
  zoom: number
  onZoom: (zoom: number) => void
  apply: (fn: (doc: WaveDoc) => WaveDoc) => void
  begin: () => void
  end: () => void
  selectedArrow: string | null
  onSelectArrow: (id: string | null) => void
  /** Reports the selection on every change (format bar). */
  onSelectionInfo?: (info: SelectionInfo) => void
  /** Filled with the editor's command handle while mounted. */
  commandsRef?: { current: EditorCommands | null }
  /** The editor asks the shell to change tool (Esc ends the painter). */
  onTool?: (tool: EditorTool) => void
  /** The painter stays armed after one use. */
  painterSticky?: boolean
  /** Short messages for the shell (toast). */
  onNotice?: (message: string) => void
}

/** 버스 구간을 끌고 있는 동안의 상태. 한 제스처는 시작 문서에서 매번 새로 계산해 한 번에 적용한다. */
interface SegGesture {
  kind: 'move' | 'resize'
  edge?: 'start' | 'end'
  domainId: string
  startDoc: WaveDoc
  items: SegRef[]
  /** 누른 구간(여럿 중 하나를 그냥 눌렀을 때 손을 떼면 그 구간만 남긴다) */
  pressed: SegRef
  slot0: number
  rowIndex0: number
  x0: number
  y0: number
  moved: boolean
  collapse: boolean
}

interface HoverBus {
  zone: 'move' | 'resize' | 'text'
  ref: SegRef | null
}

type RowLayoutItem = Extract<ReturnType<typeof itemAtY>, { kind: 'row' }>

interface Cell {
  rowId: string
  domainId: string
  start: number
  end: number
}

export function freqLabel(periodNs: number): string {
  const mhz = 1000 / periodNs
  const r = (n: number) => (Math.round(n * 10) / 10).toString()
  if (mhz >= 1000) return `${r(mhz / 1000)} GHz`
  if (mhz < 1) return `${r(mhz * 1000)} kHz`
  return `${r(mhz)} MHz`
}

export function WaveEditor({ doc, tool, grain, edgeStyle, zoom, onZoom, apply, begin, end, selectedArrow, onSelectArrow, onSelectionInfo, commandsRef, onTool, painterSticky, onNotice }: Props) {
  const tr = useT()
  const rowH = useRowHeight()
  // 행 높이(설정)와 이름 열 너비(문서)는 화면마다 달라서 상수 대신 이 값을 쓴다
  const ROW_H = rowH
  const NAME_W = nameWidthOf(doc)
  const nameWRef = useRef(NAME_W)
  nameWRef.current = NAME_W
  const layout = useMemo(() => layoutDoc(doc, zoom, edgeStyle, rowH), [doc, zoom, edgeStyle, rowH])
  const anchors = useMemo(() => (tool === 'link' ? allAnchors(layout) : []), [layout, tool])
  const scrollRef = useRef<HTMLDivElement>(null)
  const svgRef = useRef<SVGSVGElement>(null)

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
  const [segSel, setSegSel] = useState<SegmentSelection | null>(null)
  /** 마지막으로 누른 칸. 붙여넣기 위치이고 화살표로 움직인다. */
  const [cursor, setCursor] = useState<{ rowId: string; slot: number } | null>(null)
  const anchorRef = useRef<{ rowId: string; slot: number } | null>(null)
  const segGesture = useRef<SegGesture | null>(null)
  const [hoverBus, setHoverBus] = useState<HoverBus | null>(null)
  const [painterFmt, setPainterFmt] = useState<Format | null>(null)
  const painterDrag = useRef<Set<string> | null>(null)
  const [pasteFlash, setPasteFlash] = useState<{ key: number; domainId: string; r0: number; r1: number; s0: number; s1: number } | null>(null)

  const svgW = layout.width + RIGHT_PAD
  /** 여러 행 도구 줄이 떠 있는 동안은 그 높이만큼 아래 여백을 더해 내용을 가리지 않게 한다 */
  const bulkPad = rowPick.ids.length > 1 ? 56 : 0

  const setClip = (c: Clip) => {
    sharedClip = c
    setClipState(c)
  }
  const changeSel = (next: Selection | null) => {
    setSegSel(null)
    setSel((cur) =>
      cur === next || (cur && next && cur.domainId === next.domainId && cur.r0 === next.r0 && cur.r1 === next.r1 && cur.s0 === next.s0 && cur.s1 === next.s1)
        ? cur
        : next,
    )
  }

  // 문서가 바뀌어 사라진 칸을 가리키는 선택과 표지는 정리한다
  useEffect(() => {
    setRowPick((p) => pruneRowPick(doc, p))
    setSel((s) => clampSelection(doc, s))
    setSegSel((s) => {
      if (!s) return s
      const keep = s.items.filter((i) => segmentExists(doc, i))
      return keep.length === s.items.length ? s : keep.length ? { ...s, items: keep } : null
    })
    setCursor((c) => {
      if (!c) return c
      const f = findRow(doc, c.rowId)
      if (!f) return null
      const slots = Math.max(1, Math.ceil((doc.cycles * doc.domains[0]!.period) / (f.domain.period / 2) - 1e-9))
      return c.slot < slots ? c : { ...c, slot: slots - 1 }
    })
    setSelMarker((m) => (m && doc.markers.some((x) => x.id === m) ? m : null))
    setSelDim((m) => (m && dimsOf(doc).some((x) => x.id === m) ? m : null))
  }, [doc])

  // 내보내기 창이 "선택한 행만"을 쓸 수 있게 선택한 행 범위를 알려 준다
  useEffect(() => {
    setExportPick(sel ? { domainId: sel.domainId, r0: sel.r0, r1: sel.r1 } : null)
  }, [sel])

  /* ── 좌표 ── */
  const local = useCallback((e: { clientX: number; clientY: number }) => {
    const r = svgRef.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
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
  const zoomRef = useRef(zoom)
  zoomRef.current = zoom
  const pendingScroll = useRef<{ contentX: number; viewX: number; oldZoom: number } | null>(null)

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey) {
        e.preventDefault()
        const old = zoomRef.current
        const next = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, old * (e.deltaY < 0 ? 1.15 : 1 / 1.15)))
        if (next === old) return
        const rect = el.getBoundingClientRect()
        const viewX = e.clientX - rect.left
        pendingScroll.current = { contentX: el.scrollLeft + viewX - nameWRef.current, viewX, oldZoom: old }
        onZoom(Math.round(next * 10) / 10)
        return
      }
      // 세로로 넘칠 게 없으면 휠을 가로 스크롤로 쓴다
      if (!e.shiftKey && el.scrollHeight <= el.clientHeight + 1 && e.deltaY !== 0) {
        e.preventDefault()
        el.scrollLeft += e.deltaY
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [onZoom])

  useLayoutEffect(() => {
    const p = pendingScroll.current
    const el = scrollRef.current
    if (!p || !el) return
    pendingScroll.current = null
    el.scrollLeft = (p.contentX * zoom) / p.oldZoom + NAME_W - p.viewX
  }, [zoom])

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

  function startRuler(e: ReactPointerEvent<SVGSVGElement>, domainId: string, x: number) {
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

  /** 버스 행에서 x 위치의 구간과, 구간 안의 어느 부분(몸통, 왼쪽 끝, 오른쪽 끝)을 눌렀는지 */
  function segHit(it: RowLayoutItem, x: number): { seg: { start: number; end: number; value: Value }; zone: 'move' | 'start' | 'end' } | null {
    const band = bandOf(layout, it.domain.id)
    if (!band) return null
    const slot = Math.max(0, Math.min(band.slots - 1, Math.floor(x / band.slotW)))
    const seg = segmentAt(rowValues(it.row, band.slots), slot)
    if (!seg) return null
    const x0 = seg.start * band.slotW
    const x1 = seg.end * band.slotW
    const edge = Math.min(6, (x1 - x0) / 3)
    return { seg, zone: x - x0 < edge ? 'start' : x1 - x < edge ? 'end' : 'move' }
  }

  function segDown(e: ReactPointerEvent<SVGSVGElement>, it: RowLayoutItem, hit: NonNullable<ReturnType<typeof segHit>>, p: { x: number; y: number }) {
    const ref: SegRef = { rowId: it.id, start: hit.seg.start, end: hit.seg.end }
    const cur = segSel && segSel.domainId === it.domain.id ? segSel.items : []
    const has = cur.some((x) => x.rowId === ref.rowId && x.start === ref.start && x.end === ref.end)
    setBusEdit(null)
    changeSel(null)
    if (e.shiftKey || e.ctrlKey || e.metaKey) {
      const items = has ? cur.filter((x) => x !== cur.find((y) => y.rowId === ref.rowId && y.start === ref.start && y.end === ref.end)) : [...cur, ref]
      setSegSel(items.length ? { domainId: it.domain.id, items } : null)
      return
    }
    const resize = hit.zone !== 'move'
    const items = resize || !has ? [ref] : cur
    setSegSel({ domainId: it.domain.id, items })
    const band = bandOf(layout, it.domain.id)!
    segGesture.current = {
      kind: resize ? 'resize' : 'move',
      edge: hit.zone === 'start' ? 'start' : hit.zone === 'end' ? 'end' : undefined,
      domainId: it.domain.id,
      startDoc: doc,
      items,
      pressed: ref,
      slot0: Math.max(0, Math.min(band.slots - 1, Math.floor(p.x / band.slotW))),
      rowIndex0: it.index,
      x0: p.x,
      y0: p.y,
      moved: false,
      collapse: !resize && has && cur.length > 1,
    }
  }

  /** 구간을 끄는 동안(final 이면 손을 뗄 때) 시작 문서에서 다시 계산해 적용한다 */
  function segDrag(e: { altKey: boolean }, p: { x: number; y: number }, final = false) {
    const g = segGesture.current
    if (!g) return
    if (!g.moved) {
      if (Math.hypot(p.x - g.x0, p.y - g.y0) < 3) return
      g.moved = true
      begin()
    }
    if (hoverCell) setHoverCell(null)
    const band = bandOf(layout, g.domainId)
    if (!band) return
    const unit = grain === 'full' ? 2 : 1
    const mode: DropMode = e.altKey ? 'insert' : 'overwrite'
    if (g.kind === 'move') {
      const slot = Math.max(0, Math.min(band.slots - 1, Math.floor(p.x / band.slotW)))
      const ri = rowIndexAtY(layout, g.domainId, p.y)
      const r = moveSegments(g.startDoc, g.domainId, g.items, Math.round((slot - g.slot0) / unit) * unit, ri < 0 ? 0 : ri - g.rowIndex0, mode)
      apply(() => r.doc)
      setSegSel({ domainId: g.domainId, items: r.items })
    } else {
      const pos = Math.max(0, Math.min(band.slots, Math.round(p.x / (band.slotW * unit)) * unit))
      const r = resizeSegment(g.startDoc, g.items[0]!, g.edge!, pos, mode)
      apply(() => r.doc)
      setSegSel({ domainId: g.domainId, items: [r.item] })
    }
    if (final) end()
  }

  function onPointerDown(e: ReactPointerEvent<SVGSVGElement>) {
    if (e.button !== 0) return
    if (tool === 'feedback') return
    setRowPick((p) => (p.ids.length ? EMPTY_PICK : p))
    setSelDim(null)
    const p = local(e)
    const head = itemAtY(layout, p.y)
    if (head && head.kind === 'header' && tool !== 'painter' && p.x >= -2 && p.x <= layout.width + 4) {
      startRuler(e, head.domain.id, p.x)
      return
    }
    if (tool === 'link') {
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
    const here = { rowId: it.id, slot: cell.start }
    setCursor(here)
    anchorRef.current = here
    if (tool === 'painter') {
      paintDown({ kind: 'row', rowId: it.id })
      return
    }
    if (it.row.kind === 'bus') {
      const hit = segHit(it, p.x)
      if (hit) {
        segDown(e, it, hit, p)
        return
      }
    }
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
    if (segGesture.current) {
      segDrag(e, p)
      return
    }
    if (painterDrag.current) {
      const it = itemAtY(layout, p.y)
      if (it && it.kind === 'row' && !painterDrag.current.has(it.id)) {
        painterDrag.current.add(it.id)
        paintApply({ kind: 'row', rowId: it.id })
      }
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
    if (tool === 'link') {
      setHoverAnchor(nearestAnchor(anchors, p.x, p.y, SNAP))
      setHoverRow(it && it.kind !== 'header' ? it.id : null)
      return
    }
    if (tool === 'feedback') return
    let zone: HoverBus | null = null
    if (it && it.kind === 'row' && p.x < layout.width && it.row.kind === 'bus' && (tool === 'draw' || tool === 'select')) {
      const hit = segHit(it, p.x)
      if (hit) zone = { zone: hit.zone === 'move' ? 'move' : 'resize', ref: { rowId: it.id, start: hit.seg.start, end: hit.seg.end } }
      else if (tool === 'draw') zone = { zone: 'text', ref: null }
    }
    if (zone?.zone !== hoverBus?.zone || zone?.ref?.rowId !== hoverBus?.ref?.rowId || zone?.ref?.start !== hoverBus?.ref?.start || zone?.ref?.end !== hoverBus?.ref?.end) setHoverBus(zone)
    if (it && it.kind === 'row' && p.x < layout.width) {
      const cell = cellAt(it.id, it.domain.id, p.x)
      if (!hoverCell || !cell || cell.rowId !== hoverCell.rowId || cell.start !== hoverCell.start || cell.end !== hoverCell.end) setHoverCell(cell)
    } else if (hoverCell) setHoverCell(null)
  }

  function onPointerUp(e: ReactPointerEvent<SVGSVGElement>) {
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
    if (segGesture.current) {
      const g = segGesture.current
      if (g.moved) segDrag(e, local(e), true)
      else if (g.collapse) setSegSel({ domainId: g.domainId, items: [g.pressed] })
      segGesture.current = null
      return
    }
    if (painterDrag.current) {
      painterDrag.current = null
      end()
      if (!painterSticky) endPainter()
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
    setHoverBus(null)
    setHoverCell(null)
    setHoverRow(null)
    setRulerHover(null)
  }

  function onDoubleClick(e: React.MouseEvent<SVGSVGElement>) {
    if (tool === 'feedback' || tool === 'painter') return
    const grp = groupAtY(layout, local(e).y)
    if (grp) {
      apply((d) => setGroupCollapsed(d, grp.group.id, !grp.collapsed))
      return
    }
    if (tool === 'link') return
    const p = local(e)
    const it = itemAtY(layout, p.y)
    if (!it || it.kind !== 'row' || it.row.kind !== 'bus') return
    const hit = segHit(it, p.x)
    if (hit) {
      setBusEdit({ rowId: it.id, domainId: it.domain.id, start: hit.seg.start, end: hit.seg.end })
      return
    }
    const cell = cellAt(it.id, it.domain.id, p.x)
    if (cell) setBusEdit(cell)
  }

  function onContextMenu(e: React.MouseEvent<SVGSVGElement>) {
    e.preventDefault()
    if (tool === 'link' || tool === 'painter' || tool === 'feedback') return
    const p = local(e)
    const grp = groupAtY(layout, p.y)
    if (grp) return onGroupMenu(e, grp)
    const it = itemAtY(layout, p.y)
    if (!it) return
    const band = bandOf(layout, it.domain.id)
    if (!band) return
    const slotAt = Math.max(0, Math.min(band.slots - 1, Math.floor(p.x / band.slotW)))
    const cycle = Math.floor(slotAt / 2)
    const domainId = it.domain.id
    const cycles = Math.ceil(band.slots / 2)
    const cycleItems: (MenuItem | 'sep')[] = [
      { label: tr('cycle.insert'), onSelect: () => { changeSel(null); apply((d) => insertCycle(d, domainId, cycle)) } },
      { label: tr('cycle.delete'), danger: true, disabled: cycles <= 1, onSelect: () => { changeSel(null); apply((d) => deleteCycle(d, domainId, cycle)) } },
    ]
    if (it.kind === 'header') {
      const hit = markerAtX(p.x)
      const t = snapTime(domainId, p.x)
      const mid = newId('m')
      const items: (MenuItem | 'sep')[] = hit
        ? [{ label: tr('marker.delete'), hint: 'Del', danger: true, onSelect: () => apply((d) => deleteMarker(d, hit.id)) }]
        : [{ label: tr('marker.add'), onSelect: () => apply((d) => addMarker(d, t, mid)) }]
      if (doc.markers.length > 1) items.push({ label: tr('marker.clearAll'), danger: true, onSelect: () => apply(clearMarkers) })
      items.push('sep', ...cycleItems)
      setMenu({ x: e.clientX, y: e.clientY, items })
      return
    }
    if (it.kind !== 'row') {
      setMenu({ x: e.clientX, y: e.clientY, items: cycleItems })
      return
    }
    const cell = cellAt(it.id, it.domain.id, p.x)
    if (!cell) return
    const inSel = !!sel && sel.domainId === domainId && it.index >= sel.r0 && it.index <= sel.r1 && cell.start >= sel.s0 && cell.start < sel.s1
    if (inSel || tool === 'select') {
      let target = sel
      if (!inSel) {
        const corner = { row: it.index, slot: cell.start }
        target = makeSelection(domainId, corner, corner, grain, band.slots)
        changeSel(target)
      }
      if (target) {
        setMenu({
          x: e.clientX,
          y: e.clientY,
          items: [...selectionItems(target, { domainId, row: it.index, slot: cell.start }, { x: e.clientX, y: e.clientY }), 'sep', ...cycleItems],
        })
        return
      }
    }
    const set = (v: Value) => () => apply((d) => setRange(d, cell.rowId, cell.start, cell.end, v))
    const items: (MenuItem | 'sep')[] =
      it.row.kind === 'bit'
        ? [
            { label: 'High', hint: '1', onSelect: set('1') },
            { label: 'Low', hint: '0', onSelect: set('0') },
            { label: 'X', hint: `Shift+${tr('sc.click')}`, onSelect: set('x') },
            { label: 'Z', hint: `Alt+${tr('sc.click')}`, onSelect: set('z') },
          ]
        : [
            { label: tr('cell.enterValue'), onSelect: () => setBusEdit(cell) },
            { label: 'X', onSelect: set('x') },
            { label: 'Z', onSelect: set('z') },
          ]
    items.push('sep', ...cycleItems, 'sep', { label: tr('rowMenu.delete'), danger: true, onSelect: () => apply((d) => deleteRow(d, it.id)) })
    setMenu({ x: e.clientX, y: e.clientY, items })
  }

  /* ── 선택 편집 ── */
  interface PasteTarget {
    domainId: string
    row: number
    slot: number
  }

  /** 붙여넣을 자리: 마지막으로 누른 칸(커서), 없으면 선택의 왼쪽 위, 없으면 마우스가 있는 칸 */
  function pasteTarget(): PasteTarget | null {
    if (cursor) {
      const it = itemById(layout, cursor.rowId)
      if (it && it.kind === 'row') return { domainId: it.domain.id, row: it.index, slot: cursor.slot }
    }
    if (sel) return { domainId: sel.domainId, row: sel.r0, slot: sel.s0 }
    if (hoverCell) {
      const it = itemById(layout, hoverCell.rowId)
      if (it && it.kind === 'row') return { domainId: it.domain.id, row: it.index, slot: hoverCell.start }
    }
    return null
  }

  /** 고른 구간들을 모두 덮는 칸 범위 */
  function segBox(g: SegmentSelection | null = segSel): Selection | null {
    if (!g || g.items.length === 0) return null
    const domain = doc.domains.find((d) => d.id === g.domainId)
    if (!domain) return null
    const idx = g.items.map((i) => domain.rows.findIndex((r) => r.id === i.rowId)).filter((i) => i >= 0)
    if (idx.length === 0) return null
    return { domainId: g.domainId, r0: Math.min(...idx), r1: Math.max(...idx), s0: Math.min(...g.items.map((i) => i.start)), s1: Math.max(...g.items.map((i) => i.end)) }
  }

  function flashPaste(r: { domainId: string; r0: number; r1: number; s0: number; s1: number }) {
    const key = Date.now()
    setPasteFlash({ key, ...r })
    window.setTimeout(() => setPasteFlash((c) => (c && c.key === key ? null : c)), 1100)
  }

  function doCopy(s: Selection | null = sel) {
    const target = s ?? segBox()
    if (target) {
      const c = copySelection(doc, target)
      if (c) setClip(c)
      return
    }
    if (rowPick.ids.length) {
      const c = copyRows(doc, rowPick.ids)
      if (c) setClip(c)
    }
  }
  function doClear(s: Selection | null = sel) {
    if (s) {
      apply((d) => clearSelection(d, s))
      return
    }
    if (segSel) {
      const items = segSel.items
      apply((d) => items.reduce((acc, i) => setRange(acc, i.rowId, i.start, i.end, 'x'), d))
      setSegSel(null)
    }
  }
  function doCut(s: Selection | null = sel) {
    doCopy(s)
    if (!s && !segSel && rowPick.ids.length) {
      const ids = rowPick.ids
      apply((d) => deleteRows(d, ids))
      setRowPick(EMPTY_PICK)
      return
    }
    doClear(s)
  }
  /** 붙여넣기. 기본은 덮어쓰기이고, 'insert' 는 끼워 넣어 뒤의 칸을 오른쪽으로 민다. 행을 통째로 복사했으면 새 행으로 붙는다. */
  function doPaste(target: PasteTarget | null = pasteTarget(), mode: PasteMode = 'overwrite') {
    if (!clip) return
    if (clip.whole) {
      const anchorId = rowPick.ids.length ? orderedRowIds(doc, rowPick.ids).at(-1) : (cursor?.rowId ?? (sel ? doc.domains.find((d) => d.id === sel.domainId)?.rows[sel.r1]?.id : undefined))
      const found = anchorId ? findRow(doc, anchorId) : null
      const domain = found?.domain ?? doc.domains[0]
      if (!domain) return
      const index = found ? found.index + 1 : domain.rows.length
      // id 는 바깥에서 만든다 — StrictMode 가 갱신 함수를 두 번 부른다
      const ids = clip.whole.map(() => newId('r'))
      apply((d) => pasteRows(d, domain.id, index, clip, ids).doc)
      setRowPick({ ids, anchor: ids[0] ?? null })
      changeSel(null)
      const band = bandOf(layout, domain.id)
      flashPaste({ domainId: domain.id, r0: index, r1: index + ids.length - 1, s0: 0, s1: band?.slots ?? 0 })
      return
    }
    if (!target) return
    const res = pasteClip(doc, target.domainId, target.row, target.slot, clip, mode)
    if (res.refused === 'busToBit') {
      onNotice?.(tr('ed.paste.busToBit'))
      return
    }
    if (!res.sel) return
    apply((d) => pasteClip(d, target.domainId, target.row, target.slot, clip, mode).doc)
    changeSel(res.sel)
    flashPaste(res.sel)
  }
  function doFill(v: '0' | '1' | 'x' | 'z', s: Selection | null = sel) {
    if (s) {
      apply((d) => fillSelection(d, s, v))
      return
    }
    if (segSel) {
      const items = segSel.items
      apply((d) => items.reduce((acc, i) => setRange(acc, i.rowId, i.start, i.end, v), d))
    }
  }
  function doInvert(s: Selection | null = sel) {
    if (s) apply((d) => invertSelection(d, s))
  }
  function doIncrement(s: Selection | null = sel ?? segBox()) {
    if (s) apply((d) => autoIncrement(d, s, grain === 'full' ? 2 : 1))
  }
  function selectAll() {
    const target = pasteTarget()
    const domain = doc.domains.find((d) => d.id === (target?.domainId ?? doc.domains[0]?.id))
    const band = domain ? bandOf(layout, domain.id) : undefined
    if (!domain || !band || domain.rows.length === 0) return
    changeSel({ domainId: domain.id, r0: 0, r1: domain.rows.length - 1, s0: 0, s1: band.slots })
  }

  /* ── 서식 붓 ── */
  function endPainter() {
    setPainterFmt(null)
    painterDrag.current = null
    onTool?.('select')
  }
  function paintApply(target: FormatTarget) {
    const fmt = painterFmt
    if (fmt) apply((d) => applyFormat(d, fmt, target))
  }
  /** 원본을 아직 안 집었으면 서식을 복사하고, 집었으면 대상에 입히기 시작한다(끌어서 이어 입힌다). */
  function paintDown(target: FormatTarget) {
    if (!painterFmt) {
      const f = copyFormat(doc, target)
      if (f) {
        setPainterFmt(f)
        onNotice?.(tr('ed.painter.copied'))
      }
      return
    }
    begin()
    painterDrag.current = new Set([target.kind === 'row' ? target.rowId : target.id])
    paintApply(target)
  }
  /** 화살표·치수·이름 열처럼 끌지 않는 대상: 한 번 누르면 끝 */
  function paintOne(target: FormatTarget) {
    if (!painterFmt) return paintDown(target)
    begin()
    paintApply(target)
    end()
    if (!painterSticky) endPainter()
  }
  useEffect(() => {
    if (tool !== 'painter') {
      setPainterFmt(null)
      painterDrag.current = null
    }
  }, [tool])

  /* ── 커서와 화살표 키 ── */
  function revealCursor(band: { slotW: number }, it: RowLayoutItem, slot: number) {
    const el = scrollRef.current
    if (!el) return
    const x = slot * band.slotW
    const room = el.clientWidth - nameWRef.current
    if (x < el.scrollLeft + 24) el.scrollLeft = Math.max(0, x - 24)
    else if (x + band.slotW > el.scrollLeft + room - 24) el.scrollLeft = x + band.slotW - room + 24
    revealRow(el, it.y, it.h)
  }

  /** 커서를 옮긴다. extend 는 Shift(범위 넓히기), jump 는 Ctrl(구간 경계로 건너뛰기). */
  function moveCursor(dxIn: number, dyIn: number, extend: boolean, jump: boolean) {
    let dx = dxIn
    let dy = dyIn
    let cur = cursor
    if (!cur) {
      if (sel) {
        const row = doc.domains.find((d) => d.id === sel.domainId)?.rows[sel.r0]
        if (row) cur = { rowId: row.id, slot: sel.s0 }
      } else if (segSel?.items[0]) cur = { rowId: segSel.items[0].rowId, slot: segSel.items[0].start }
      if (!cur) {
        const first = layout.items.find((i) => i.kind === 'row')
        if (!first || first.kind !== 'row') return
        cur = { rowId: first.id, slot: 0 }
        dx = 0
        dy = 0
      }
    }
    const it = itemById(layout, cur.rowId)
    if (!it || it.kind !== 'row') return
    const band = bandOf(layout, it.domain.id)
    if (!band) return
    const unit = grain === 'full' ? 2 : 1
    const vis = layout.items.filter((i): i is RowLayoutItem => i.kind === 'row' && i.domain.id === it.domain.id)
    const vi = vis.findIndex((i) => i.id === it.id)
    const target = vis[Math.max(0, Math.min(vis.length - 1, vi + dy))]!
    let slot = Math.floor(cur.slot / unit) * unit
    if (dx) {
      if (jump) {
        const b = nextBoundary(rowValues(target.row, band.slots), slot, dx > 0 ? 1 : -1)
        if (b !== null) slot = Math.floor(b / unit) * unit
      } else slot += dx * unit
    }
    slot = Math.max(0, Math.min(Math.max(0, band.slots - unit), slot))
    const next = { rowId: target.id, slot }
    setCursor(next)
    revealCursor(band, target, slot)
    const anchor = anchorRef.current
    const anchorFound = anchor ? findRow(doc, anchor.rowId) : null
    if (extend && anchor && anchorFound && anchorFound.domain.id === it.domain.id) {
      changeSel(makeSelection(it.domain.id, { row: anchorFound.index, slot: anchor.slot }, { row: target.index, slot }, grain, band.slots))
      return
    }
    anchorRef.current = next
    if (target.row.kind === 'bus') {
      const seg = segmentAt(rowValues(target.row, band.slots), slot)
      if (seg) {
        changeSel(null)
        setSegSel({ domainId: it.domain.id, items: [{ rowId: target.id, start: seg.start, end: seg.end }] })
        return
      }
    }
    changeSel(makeSelection(it.domain.id, { row: target.index, slot }, { row: target.index, slot }, grain, band.slots))
  }

  /* ── 값 편집, 이름 바꾸기, 서식 (서식 막대가 부르는 손잡이) ── */
  function startEditValue() {
    if (segSel?.items[0]) {
      const i = segSel.items[0]
      setBusEdit({ rowId: i.rowId, domainId: segSel.domainId, start: i.start, end: i.end })
      return
    }
    const at = pasteTarget()
    if (!at) return
    const domain = doc.domains.find((d) => d.id === at.domainId)
    const row = domain?.rows[at.row]
    const band = bandOf(layout, at.domainId)
    if (!row || row.kind !== 'bus' || !band) return
    const seg = segmentAt(rowValues(row, band.slots), at.slot)
    if (seg) setBusEdit({ rowId: row.id, domainId: at.domainId, start: seg.start, end: seg.end })
    else setBusEdit(cellAt(row.id, at.domainId, at.slot * band.slotW))
  }
  function startRename(id?: string) {
    const target =
      id ?? rowPick.ids[0] ?? segSel?.items[0]?.rowId ?? (sel ? doc.domains.find((d) => d.id === sel.domainId)?.rows[sel.r0]?.id : undefined) ?? cursor?.rowId
    if (!target || !findRow(doc, target)) return
    setEditName(null)
    window.setTimeout(() => setEditName(target), 0)
  }
  function setValueOnSelection(v: string) {
    if (segSel) {
      const g = segSel
      apply((d) =>
        g.items.reduce((acc, i) => {
          const row = findRow(acc, i.rowId)?.row
          return row ? setRange(acc, i.rowId, i.start, i.end, normalizeForRow(normalizeBusInput(v), row)) : acc
        }, d),
      )
      return
    }
    if (sel) apply((d) => setSelectionValue(d, sel, v))
  }
  function styleTargets(): string[] {
    if (segSel) return [...new Set(segSel.items.map((i) => i.rowId))]
    if (sel) return doc.domains.find((d) => d.id === sel.domainId)?.rows.slice(sel.r0, sel.r1 + 1).map((r) => r.id) ?? []
    return rowPick.ids
  }
  function applyStyleToSelection(style: RowStyle) {
    const ids = styleTargets()
    if (ids.length) apply((d) => applyRowStyle(d, ids, style))
  }
  if (commandsRef) {
    commandsRef.current = {
      insertGapAtSelection: () => {},
      editValue: startEditValue,
      renameRow: startRename,
      setValueOnSelection,
      invertSelection: () => doInvert(),
      applyRowStyle: applyStyleToSelection,
      autoIncrement: () => doIncrement(),
      clearPainter: () => setPainterFmt(null),
    }
  }
  useEffect(
    () => () => {
      if (commandsRef) commandsRef.current = null
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )

  // 선택이 바뀔 때마다 서식 막대에 알린다
  const lastInfo = useRef<SelectionInfo | null>(null)
  useEffect(() => {
    if (!onSelectionInfo) return
    const info = deriveSelectionInfo({
      doc,
      cursorDomainId: cursor ? (findRow(doc, cursor.rowId)?.domain.id ?? null) : null,
      sel,
      segs: segSel,
      rowIds: rowPick.ids,
      arrowId: selectedArrow,
      dimId: selDim,
    })
    if (lastInfo.current && sameSelectionInfo(lastInfo.current, info)) return
    lastInfo.current = info
    onSelectionInfo(info)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, sel, segSel, rowPick, selectedArrow, selDim, cursor?.rowId])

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
    e.preventDefault()
    e.stopPropagation()
    const gid = g.group.id
    setMenu({
      x: e.clientX,
      y: e.clientY,
      items: [
        { label: g.collapsed ? tr('group.expand') : tr('group.collapse'), onSelect: () => apply((d) => setGroupCollapsed(d, gid, !g.collapsed)) },
        { label: tr('group.rename'), onSelect: () => setEditGroup(gid) },
        { label: tr('group.selectRows'), onSelect: () => setRowPick({ ids: groupRowIds(g), anchor: groupRowIds(g)[0] ?? null }) },
        'sep',
        { label: tr('group.ungroup'), onSelect: () => apply((d) => ungroup(d, gid)) },
      ],
    })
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
      if (tool === 'link' && nearestAnchor(anchors, local(e).x, local(e).y, 9)) return
      e.stopPropagation()
      if (tool === 'painter') return paintOne({ kind: 'dimension', id })
      if (tool === 'feedback') return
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
      setMenu({
        x: e.clientX,
        y: e.clientY,
        items: [
          { label: tr('dim.edit'), onSelect: () => openDimEdit(id) },
          { label: tr('dim.reset'), disabled: dim.override === null && !dim.name, onSelect: () => apply((d) => setDimText(d, id, '')) },
          { label: dim.side === 'above' ? tr('dim.placeBelow') : tr('dim.placeAbove'), onSelect: () => apply((d) => updateDim(d, id, { side: dim.side === 'above' ? 'below' : 'above' })) },
          'sep',
          { label: tr('dim.delete'), hint: 'Del', danger: true, onSelect: () => { apply((d) => deleteDim(d, id)); setSelDim(null) } },
        ],
      })
    },
  }

  function onRowClick(e: React.MouseEvent, id: string) {
    if (tool === 'feedback') {
      e.preventDefault()
      e.stopPropagation()
      return
    }
    if (tool === 'painter') {
      e.preventDefault()
      e.stopPropagation()
      paintOne({ kind: 'row', rowId: id })
      return
    }
    const mod = e.ctrlKey || e.metaKey || e.shiftKey
    if (!mod && (e.target as HTMLElement).closest('button, input, .inline-text:not(.nm-name), .nm-handle')) return
    changeSel(null)
    if (mod) {
      e.preventDefault()
      e.stopPropagation()
    }
    setRowPick((p) => (!mod && p.ids.length === 1 && p.ids[0] === id ? EMPTY_PICK : pickRow(doc, p, id, { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey })))
  }
  function onRowMenu(e: React.MouseEvent, id: string) {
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
  const mcpRef = useRef({ doc, layout, sel, find })
  mcpRef.current = { doc, layout, sel, find }
  useEffect(() => {
    registerEditorControl({
      getSelection: () => mcpRef.current.sel,
      select: (s) => changeSel(s),
      selectSegments: (domainId, items) => {
        changeSel(null)
        setSegSel(items.length ? { domainId, items } : null)
      },
      scrollTo: ({ rowId, slot }) => {
        const el = scrollRef.current
        const { layout: lay, doc: d } = mcpRef.current
        if (!el) return
        const it = rowId ? itemById(lay, rowId) : undefined
        if (it) revealRow(el, it.y, it.h)
        if (slot !== undefined) {
          const dom = (rowId ? findRow(d, rowId)?.domain.id : undefined) ?? d.domains[0]?.id
          const band = dom ? bandOf(lay, dom) : undefined
          if (band) el.scrollLeft = Math.max(0, slot * band.slotW - (el.clientWidth - nameWRef.current) / 2)
        }
      },
      find: (q, opts) => {
        mcpRef.current.find.show(q, opts?.filter)
        return { matches: findRows(mcpRef.current.doc, q).map((id) => findRow(mcpRef.current.doc, id)?.row.name ?? id) }
      },
      closeFind: () => mcpRef.current.find.close(),
    })
    return () => registerEditorControl(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {})
  keyRef.current = (e) => {
    const t = e.target as HTMLElement | null
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
    if (tool === 'feedback') return
    const k = e.key.toLowerCase()
    const hasCells = sel !== null || segSel !== null
    const arrow = k === 'arrowleft' || k === 'arrowright' || k === 'arrowup' || k === 'arrowdown'
    const canMove = tool === 'draw' || tool === 'select'
    if (e.ctrlKey || e.metaKey) {
      if (e.altKey) return
      if (e.shiftKey) {
        if (k === 'v' && clip) doPaste(undefined, 'insert')
        else return
        e.preventDefault()
        return
      }
      if (k === 'c' && (hasCells || rowPick.ids.length)) doCopy()
      else if (k === 'x' && (hasCells || rowPick.ids.length)) doCut()
      else if (k === 'v' && clip) doPaste()
      else if (k === 'a') selectAll()
      else if (k === 'd') doDuplicate()
      else if (k === 'g') doGroup()
      else if (arrow && canMove) moveCursor(k === 'arrowleft' ? -1 : k === 'arrowright' ? 1 : 0, k === 'arrowup' ? -1 : k === 'arrowdown' ? 1 : 0, false, true)
      else return
      e.preventDefault()
      return
    }
    if (e.altKey) return
    if (selDim && (k === 'delete' || k === 'backspace')) {
      const id = selDim
      apply((d) => deleteDim(d, id))
      setSelDim(null)
      e.preventDefault()
      return
    }
    if (selMarker && (k === 'delete' || k === 'backspace')) {
      const id = selMarker
      apply((d) => deleteMarker(d, id))
      e.preventDefault()
      return
    }
    if (k === 'escape') {
      changeSel(null)
      setSelMarker(null)
      setSelDim(null)
      setRowPick((p) => (p.ids.length ? EMPTY_PICK : p))
      setBusEdit(null)
      if (tool === 'painter') endPainter()
      return
    }
    if (k === 'f2') {
      startRename()
      e.preventDefault()
      return
    }
    if (k === 'enter' && canMove && (hasCells || cursor)) {
      startEditValue()
      e.preventDefault()
      return
    }
    if (arrow && canMove) {
      moveCursor(k === 'arrowleft' ? -1 : k === 'arrowright' ? 1 : 0, k === 'arrowup' ? -1 : k === 'arrowdown' ? 1 : 0, e.shiftKey, false)
      e.preventDefault()
      return
    }
    if (!hasCells && rowPick.ids.length && (k === 'delete' || k === 'backspace')) {
      const ids = rowPick.ids
      apply((d) => deleteRows(d, ids))
      setRowPick(EMPTY_PICK)
      e.preventDefault()
      return
    }
    if (!hasCells) return
    if (k === 'delete' || k === 'backspace') doClear()
    else if (k === '1' || k === '0' || k === 'x' || k === 'z') doFill(k)
    else if (k === 'i') doInvert()
    else return
    e.preventDefault()
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keyRef.current(e)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  /* ── 화살표 ── */
  const arrowHandlers = {
    onDown(id: string, e: ReactPointerEvent) {
      // 점 도구로 화살표 끝의 연결점을 잡을 때는 화살표가 가로채지 않는다
      if (tool === 'link' && nearestAnchor(anchors, local(e).x, local(e).y, 9)) return
      e.stopPropagation()
      if (tool === 'painter') return paintOne({ kind: 'arrow', id })
      if (tool === 'feedback') return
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
      setMenu({
        x: e.clientX,
        y: e.clientY,
        items: [
          { label: tr('arrow.editLabel'), onSelect: () => openLabelEdit(id) },
          {
            label: arrow.shape === 'curve' ? tr('arrow.toStraight') : tr('arrow.toCurved'),
            onSelect: () => apply((d) => updateArrow(d, id, { shape: arrow.shape === 'curve' ? 'straight' : 'curve' })),
          },
          'sep',
          { label: tr('arrow.delete'), hint: 'Del', danger: true, onSelect: () => apply((d) => deleteArrow(d, id)) },
        ],
      })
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
  const hoverRect = hoverCell && !busSel && !busEdit && !hoverBus?.ref ? cellRect(hoverCell) : null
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
  const segRects = (segSel?.items ?? []).flatMap((i) => {
    const r = cellRect({ rowId: i.rowId, domainId: segSel!.domainId, start: i.start, end: i.end })
    return r ? [{ key: `${i.rowId}:${i.start}:${i.end}`, ...r }] : []
  })
  const hoverSegRect =
    hoverBus?.ref && !busSel && !busEdit && !segGesture.current
      ? cellRect({ rowId: hoverBus.ref.rowId, domainId: itemById(layout, hoverBus.ref.rowId)?.domain.id ?? '', start: hoverBus.ref.start, end: hoverBus.ref.end })
      : null
  const cursorLine = (() => {
    if (!cursor) return null
    const it = itemById(layout, cursor.rowId)
    const band = it ? bandOf(layout, it.domain.id) : undefined
    return it && band ? { x: cursor.slot * band.slotW, y: it.y, h: it.h } : null
  })()
  const pasteRect = (() => {
    if (!pasteFlash) return null
    const band = bandOf(layout, pasteFlash.domainId)
    const top = rowSpanY(layout, pasteFlash.domainId, pasteFlash.r0)
    const bottom = rowSpanY(layout, pasteFlash.domainId, pasteFlash.r1)
    if (!band || !top || !bottom) return null
    return { x: pasteFlash.s0 * band.slotW, y: top.y, w: (pasteFlash.s1 - pasteFlash.s0) * band.slotW, h: bottom.y + bottom.h - top.y }
  })()
  const popRow = pop ? doc.domains.flatMap((d) => d.rows).find((r) => r.id === pop.rowId) : undefined

  return (
    <div
      className={`wave-scroll tool-${tool}${hoverBus ? ` hz-${hoverBus.zone}` : ''}${painterFmt ? ' painter-armed' : ''}${connect ? ' connecting' : ''}${hoverAnchor ? ' on-anchor' : ''}${rulerHover ? (rulerHover.marker ? ' on-marker' : ' on-ruler') : ''}${markerDrag.current ? ' dragging-marker' : ''}`}
      ref={scrollRef}
    >
      <div className="edit-overlay edit-overlay-top">
        <FindBar find={find} width={NAME_W} />
      </div>
      <div className="wave-inner" style={{ width: NAME_W + svgW, height: layout.height + CONTENT_PAD + bulkPad }}>
        {/* 이름 열 — 가로 스크롤해도 왼쪽에 붙어 있다 */}
        <div
          className={`name-col${find.open && find.filter ? ' find-filter' : ''}`}
          ref={nameColRef}
          style={{ height: layout.height + CONTENT_PAD + bulkPad, width: NAME_W, flexBasis: NAME_W }}
        >
          {layout.items.map((it) => {
            if (it.kind === 'header') {
              return (
                <div key={it.id} className="nm-head" style={{ top: it.y, height: it.h }}>
                  <InlineText
                    className="nm-domain"
                    value={it.domain.name}
                    title={tr('domain.renameTip')}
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
                <div key={it.id} className="nm-row nm-clock" style={{ top: it.y, height: it.h }}>
                  <ClockGlyph />
                  <span className="nm-clkname">{it.domain.name}</span>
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
                <div key={it.id} className="nm-row nm-empty" style={{ top: it.y, height: it.h }}>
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
                onDoubleClick={() => tool !== 'painter' && setRowPick({ ids: [it.id], anchor: it.id })}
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
                  startOn="dblclick"
                  title={tr('ed.row.renameTip')}
                  value={row.name}
                  placeholder={tr('row.namePlaceholder')}
                  editing={editName === row.id}
                  onEditingChange={(v) => !v && setEditName(null)}
                  onCommit={(v) => apply((d) => updateRow(d, row.id, { name: v }))}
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
                  {row.kind === 'bit' ? tr('row.oneBit') : `[${row.width - 1}:0]${row.radix ? ` ${row.radix}` : ''}`}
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

          <button type="button" className="add-domain" style={{ top: layout.height + 11 }} onClick={() => apply(addDomain)}>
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
          width={svgW}
          height={layout.height}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerLeave={onPointerLeave}
          onContextMenu={onContextMenu}
          onDoubleClick={onDoubleClick}
        >
          <WaveDefs pal={SCREEN_PAL} prefix="wf" />
          <WaveBody doc={previewDoc ?? doc} layout={shownLayout} pal={SCREEN_PAL} prefix="wf" showHalf={grain === 'half'} />
          {hoverRect && <rect className="cell-hover" x={hoverRect.x} y={hoverRect.y + 3} width={hoverRect.w} height={hoverRect.h - 6} rx={3} />}
          {busSelRect && <rect className="cell-select" x={busSelRect.x} y={busSelRect.y + 3} width={busSelRect.w} height={busSelRect.h - 6} rx={3} />}
          {hoverSegRect && <rect className="seg-hover" x={hoverSegRect.x} y={hoverSegRect.y + 3} width={hoverSegRect.w} height={hoverSegRect.h - 6} rx={3} />}
          {selRect && <rect className="range-select" x={selRect.x} y={selRect.y + 1.5} width={selRect.w} height={selRect.h - 3} rx={3} />}
          {segRects.map((r) => (
            <g key={r.key} className="seg-sel" pointerEvents="none">
              <rect className="seg-outline" x={r.x} y={r.y + 3} width={r.w} height={r.h - 6} rx={3} />
              {[r.x, r.x + r.w].map((hx, i) => (
                <rect key={i} className="seg-handle" x={hx - 3} y={r.y + r.h / 2 - 8} width={6} height={16} rx={3} />
              ))}
            </g>
          ))}
          {pasteRect && <rect key={pasteFlash?.key} className="paste-flash" x={pasteRect.x - 2.5} y={pasteRect.y - 0.5} width={pasteRect.w + 5} height={pasteRect.h + 1} rx={4} />}
          {cursorLine && tool !== 'feedback' && <line className="cell-cursor" x1={cursorLine.x} x2={cursorLine.x} y1={cursorLine.y + 2} y2={cursorLine.y + cursorLine.h - 2} />}
          <GroupsBody layout={layout} pal={SCREEN_PAL} />
          <ArrowsBody doc={doc} layout={layout} pal={SCREEN_PAL} selectedId={selectedArrow} handlers={arrowHandlers} />
          <DimensionsBody doc={doc} layout={layout} pal={SCREEN_PAL} selectedId={selDim} handlers={dimHandlers} />
          {rulerHover && !rulerHover.marker && <line className="marker-ghost" x1={rulerHover.x} x2={rulerHover.x} y1={0} y2={layout.height} />}
          <MarkersBody doc={doc} layout={layout} pal={SCREEN_PAL} selectedId={selMarker} />

          {tool === 'link' &&
            anchors
              .filter((a) => a.rowId === hoverRow || a.rowId === connect?.from.rowId)
              .map((a) => <circle key={`${a.rowId}@${a.b}`} className="anchor-dot" cx={a.x} cy={a.y} r={3} />)}
          {tool === 'link' && hoverAnchor && <circle className="anchor-hot" cx={hoverAnchor.x} cy={hoverAnchor.y} r={5.5} />}
          {connect && (
            <ConnectPreview from={connect.from} to={hoverAnchor ?? { x: connect.x, y: connect.y }} dim={connect.dim} />
          )}

          {insertHover && <line className="ins-line" x1={0} x2={layout.width} y1={insertHover.y} y2={insertHover.y} />}
          {drag && <line className="ins-line" x1={0} x2={layout.width} y1={drag.y} y2={drag.y} />}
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
              return v === 'x' || v === 'z' ? '' : v
            })()}
            onCommit={(text, advance) => {
              const cell = busEdit
              const value = normalizeForRow(normalizeBusInput(text), busEditRow.row)
              apply((d) => setRange(d, cell.rowId, cell.start, cell.end, value))
              if (value !== 'x') {
                setSel(null)
                setSegSel({ domainId: cell.domainId, items: [{ rowId: cell.rowId, start: cell.start, end: cell.end }] })
              }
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

      {tool === 'link' && (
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

      {tool === 'painter' && (
        <div className="edit-overlay edit-overlay-bottom">
          <div className="painter-pill" role="status">
            <span className="painter-dot" aria-hidden="true" />
            {painterFmt ? (painterSticky ? tr('ed.painter.sticky') : tr('ed.painter.armed')) : tr('ed.painter.pick')}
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
        <Floating x={pop.x} y={pop.y} onClose={() => setPop(null)} className="pop">
          <div className="pop-title">{tr('rowType.title')}</div>
          <div className="seg seg-wide">
            <button type="button" className={popRow.kind === 'bit' ? 'on' : ''} onClick={() => apply((d) => setRowBits(d, popRow.id, 1))}>
              {tr('bulk.signal')}
            </button>
            <button
              type="button"
              className={popRow.kind === 'bus' ? 'on' : ''}
              onClick={() => apply((d) => setRowBits(d, popRow.id, popRow.kind === 'bus' ? popRow.width : 8))}
            >
              {tr('bulk.bus')}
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
          <BitsField value={popRow.width} onCommit={(n) => apply((d) => setRowBits(d, popRow.id, n))} />
        </Floating>
      )}
    </div>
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
