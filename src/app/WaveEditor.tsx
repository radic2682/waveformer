import {
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import type { Anchor, ArrowOffset, SignalRow } from '../core/model'
import { FS, textWidthEst } from '../core/typography'
import type { Layout } from '../core/geometry'
import { DOC_SOURCE, type RowFeeds, type WaveSource } from '../core/feeds'
import { CaretDown, CaretRight, Clock, DotsSixVertical, LinkBreak, Minus, Plus, SlidersHorizontal, Trash } from '@phosphor-icons/react'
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
  insertDivider,
  setDivider,
  setRowShift,
  shiftRowsBy,
  rowShift,
  setClockRow,
  clockOf,
  clockChipText,
  updateArrow,
  setArrowEnds,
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
  arrowHandlePoint,
  vectorToChord,
  bandOf,
  dimGeom,
  groupAtY,
  itemAtY,
  dividerAtY,
  dividerHitBox,
  itemById,
  layoutDoc,
  SCREEN_GAPS,
  END_PAD,
  BLOCK_GAP,
  nearestAnchor,
  nearestAnchorIn,
  rowIndexAtY,
  rowSpanY,
  busBoxAtBy,
  rowShiftPx,
  HEADER_H,
  layoutGaps,
  type GapSpan,
  waveBox,
} from '../core/geometry'
import { rowStyleOf } from '../core/rowstyle'
import { screenRowColor } from '../core/laneColor'
import { PeriodField } from './edit/PeriodField'
import { commonGroup, groupRows, moveGroup, newGroupId, renameGroup, setGroupCollapsed, ungroup } from '../core/groups'
import { addDim, deleteDim, dimText, dimsOf, setDimText, updateDim } from '../core/annotations'
import { setExportPick, setExportView } from './export/selectionBridge'
import { type Clip, type PasteMode, type Selection, autoIncrement, clampSelection, clearSelection, copyRows, copySelection, extendSelection, fillSelection, hasBusRow, invertSelection, makeSelection, pasteClip, pasteRows, setSelectionValue } from '../core/selection'
import { type DropMode, type SegRef, canMergeSegments, createSegment, mergeSegments, splitSegment, emptyFor, isSegRow, moveSegments, nextBoundaryBy, resizeSegment, segmentAtBy, segmentExists, setSegmentValue } from '../core/segments'
import { type Format, type FormatTarget, type FormatPatch, applyFormat, applyRowStyle, copyFormat } from '../core/painter'
import { setRowBits } from '../core/rowbits'
import { type EditorCommands, type EditorTool, type SegmentSelection, deriveSelectionInfo, sameSelectionInfo, type SelectionInfo } from './edit/selectionInfo'
import { BitsField } from './edit/BitsField'
import { matches } from './shortcuts'
import { deleteCycle, insertCycle } from '../core/cycles'
import { addGap, gapById, moveGap, nearestGapBoundary, removeGapById } from '../core/gaps'
import { gapMenuItems } from './edit/gapMenu'
import { RowStylePanel } from './edit/RowStylePanel'
import { MAX_MARKERS, addMarker, clearMarkers, deleteMarker, renameMarker } from '../core/markers'
import { MAX_REGIONS, addRegion, deleteRegion, updateRegion } from '../core/regions'
import { type RangeHit, type RegionDragMode, type SnapOpts, dragMarker, dragRegion, hitRange, snapTargetsOf, snapTimeTo, zoomBoxRange } from '../core/rangeedit'
import { normalizeForRow, setBusRadix } from '../core/busvalue'
import { MarkupLayer, useMarkupTools } from './MarkupLayer'
import { MarkupBar } from './MarkupBar'
import { ClockSettings } from './edit/ClockSettings'
import { ArrowsBody, DimensionsBody, GapsBody, GroupsBody, MarkersBody, RegionsBody, SCREEN_PAL, WaveDefs } from './WaveLayers'
import { placeFlags } from './flags'
import { WaveWindow, cullByX } from './WaveWindow'
import { useViewNav } from './useViewNav'
import { Overview, RangeChip } from './Overview'
import { ZOOM_CEIL, ZOOM_FLOOR, visibleCycleLabels } from '../core/viewport'
import { InlineText } from './InlineText'
import { Floating } from './Floating'
import { ContextMenu } from './menu/ContextMenu'
import { type MenuEntry, menuLabel } from './menu/model'
import { DUMP_MENU_KEYS, hasPickable, viewOnlyEntries } from './edit/viewMode'
import { isEditableTarget } from './contextBlock'
import { type CycleMenuCtx, type ZoomMenuCtx, arrowMenuItems, canvasMenuItems, joinMenu, cellMenuItems, clockRowMenuItems, derivedClockMenuItems, cycleMenuItems, dimMenuItems, domainMenuItems, groupMenuItems, rulerMenuItems } from './edit/contextMenus'
import { useRowHeight } from './shell/settings'
import { type RowPick, canMoveRows, chipInsertSlot, slotAroundRows, deleteRows, duplicateRows, moveRowsBy, orderedRowIds, pickRow, pruneRowPick, setRowsColor, setRowsKind } from '../core/rowops'
import { type PatternSpec, applyPattern } from '../core/patterns'
import { FindBar, findRows, revealRow, useFind } from './edit/find'
import { registerEditorControl } from './mcp/editorControl'
import { dividerStyleEntries } from './edit/dividerMenu'
import { addRowMenuItems } from './edit/addRowMenu'
import { BulkBar, ColorPop, type RowActions, rowMenuItems } from './edit/RowTools'
import { HoverReadout, type HoverReadoutHandle } from './HoverReadout'
import { ValueMapDialog } from './ValueMapDialog'
import { busViewMenuItems } from './edit/busViewMenu'
import { readoutAt } from '../core/readout'
import { formatTime } from '../core/timefmt'
import { analogOf, formatAxis, rowChart, setRowAnalog, setRowColorByValue } from '../core/analog'
import { setValueMapsAndAssign } from '../core/valuemap'
import { NameSplitter } from './edit/NameSplitter'
import { PatternPopover } from './edit/PatternPopover'
import { useT } from '../i18n/react'
import type { MessageKey } from '../i18n'

/** 앱 안의 클립보드. 문서를 바꾸거나 새로 열어도 붙여넣을 수 있다. */
let sharedClip: Clip | null = null

export type Tool = EditorTool

/** The absolute zoom limits. The real range also depends on the document (see zoomBounds in core/viewport). */
export const ZOOM_MIN = ZOOM_FLOOR
export const ZOOM_MAX = ZOOM_CEIL

/** 두 테마 모두에서 읽히는 중간 밝기 색 */
/** The default palette: Ratatosk's eight signal hues. Rows already coloured grey keep it. */
export const ROW_COLORS = ['#2f7be6', '#7a5cd6', '#1e9e69', '#e07a24', '#d6487f', '#1293a8', '#5f9a1e', '#cf4a3c']

export const RIGHT_PAD = 12
/** 마지막 행 아래 여백(클럭 도메인 추가 단추 자리) */
export const CONTENT_PAD = 68
const SNAP = 12
/** 그리기 도구에서 전이 점을 잡는 거리. 연결 도구보다 좁게 두어 칸 누르기와 겹침을 줄인다. */
const DRAW_LINK_SNAP = 7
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
  /** Reports the selection on every change (format bar). */
  onSelectionInfo?: (info: SelectionInfo) => void
  /** Tells the app while the gap placing mode is on (the edit strip shows it). */
  onGapPlace?: (on: boolean) => void
  /** Filled with the editor's command handle while mounted. */
  commandsRef?: { current: EditorCommands | null }
  /** The editor asks the shell to change tool (Esc ends the painter). */
  onTool?: (tool: EditorTool) => void
  /** The painter stays armed after one use. */
  painterSticky?: boolean
  /** Short messages for the shell (toast). */
  onNotice?: (message: string) => void
  /** 마크업 모드. 켜면 파형 편집이 잠기고 마크업 도구 모음이 뜬다. */
  markup?: boolean
  /** 마크업 도구 줄이 들어갈 서식 줄 자리 */
  markupHost?: HTMLElement | null
  /** 도구 모음의 완료 단추와 Esc (선택 도구로 돌아가기) */
  onMarkupDone?: () => void
  /** 보기 모드: 칸을 고르고 복사할 수 있지만 문서를 고칠 수 없다. 쓰기 입구(apply, begin, end)는 바깥에서 막혀 있다. */
  viewMode?: boolean
  /** Where the rows get their data (default: the document itself). A dump supplies the values of its rows. */
  source?: WaveSource
  /**
   * View actions never change waveform data, so they work in view mode and on dumps, are undone with the document and
   * saved with it: name width, row order and colour, radix, chart view, value names, collapse, markers, regions, markup.
   * `apply`, `begin` and `end` are for value edits and are blocked in view mode.
   */
  viewApply?: (fn: (doc: WaveDoc) => WaveDoc) => void
  viewBegin?: () => void
  viewEnd?: () => void
  /** Dump tab: the "+ signal" chip opens the signal list here. */
  onPickSignals?: (anchor: { x: number; y: number }) => void
  /** the region highlighted in the regions pane (controlled by the app so the pane and the waves agree) */
  selectedRegion?: string | null
  onSelectRegion?: (id: string | null) => void
  /** the selected marker, likewise */
  selectedMarker?: string | null
  onSelectMarker?: (id: string | null) => void
  /** zoom-box mode: dragging across the waves zooms to that range. Esc or the toolbar toggle ends it. */
  zoomBox?: boolean
  onZoomBoxChange?: (on: boolean) => void
}

/** A marker or region being pressed, moved, resized, or a region being drawn on the ruler. */
type RangeGesture =
  | { kind: 'marker'; id: string; domainId: string; began: boolean }
  | { kind: 'region'; id: string; mode: RegionDragMode; start: { t0: number; t1: number }; grabT: number; domainId: string; x0: number; began: boolean }
  | { kind: 'new'; domainId: string; t0: number; x0: number; regionId: string; markerId: string; created: boolean; began: boolean }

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


/**
 * In view mode only these keys do anything: arrows, Home/End, zoom keys, Escape, Ctrl+A and Ctrl+C.
 * Everything else would edit (values, delete, paste, duplicate, rename, group).
 */
function viewModeKeyOk(e: KeyboardEvent, k: string): boolean {
  if (e.ctrlKey || e.metaKey) return matches('edit.copy', e) || matches('edit.selectAll', e) || (!e.altKey && !e.shiftKey && (k === 'arrowleft' || k === 'arrowright' || k === 'arrowup' || k === 'arrowdown'))
  return k.startsWith('arrow') || k === 'home' || k === 'end' || k === 'escape' || k === '+' || k === '=' || k === '-' || k === '_'
}

const NO_ANCHORS: AnchorPoint[] = []

export function WaveEditor({ doc, tool, grain, edgeStyle, zoom: zoomProp, onZoom, onFitZoom, onActualZoom, apply, begin, end, selectedArrow, onSelectArrow, overview = false, onToggleOverview: onOverview, onSelectionInfo, onGapPlace, commandsRef, onTool, painterSticky, onNotice, markup = false, markupHost, onMarkupDone, viewMode = false, source, viewApply, viewBegin, viewEnd, onPickSignals, selectedRegion, onSelectRegion, selectedMarker, onSelectMarker, zoomBox = false, onZoomBoxChange }: Props) {
  const tr = useT()
  const src = source ?? DOC_SOURCE
  const srcVersion = useSyncExternalStore(src.subscribe, src.getVersion)
  const isDump = doc.dump !== undefined
  const dumpStart = doc.dump?.start
  const dumpTick = doc.dump?.tick
  const dumpTime = useMemo(() => (dumpStart === undefined || dumpTick === undefined ? null : { start: dumpStart, tick: dumpTick }), [dumpStart, dumpTick])
  // the data of rows that are not in the document (a dump); a new function whenever the source changed, so rows redraw
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const feeds = useMemo<RowFeeds>(() => (row, slots) => src.feedFor(row, slots), [src, srcVersion])
  const vApply = viewApply ?? apply
  const vBegin = viewBegin ?? begin
  const vEnd = viewEnd ?? end
  /** adding and removing rows: a value edit in a diagram, a view action in a dump (it picks which signals are shown) */
  const listApply = isDump ? vApply : apply
  const markupTools = useMarkupTools()
  const markupOn = markup
  const finishMarkup = () => onMarkupDone?.()
  /** 보기 모드의 메뉴는 고치는 항목을 뺀다 */
  const menuEntries = (items: MenuEntry[]) => (viewMode ? viewOnlyEntries(items, isDump ? DUMP_MENU_KEYS : undefined) : items)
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
    virtual: isDump,
    time: dumpTime,
    nameW: NAME_W,
    zoom: zoomProp,
    onZoom,
    getSelectionCycles: () => selCyclesRef.current(),
  })
  const zoom = nav.zoom
  // a dump tab shows the whole file once its length is known (the document starts as a one-cycle placeholder)
  const prevCycles = useRef(doc.cycles)
  useEffect(() => {
    if (isDump && prevCycles.current <= 1 && doc.cycles > 1) nav.api.fit()
    prevCycles.current = doc.cycles
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDump, doc.cycles])
  const chipsRef = useRef<HTMLDivElement>(null)
  const [chipsH, setChipsH] = useState(SCREEN_GAPS.tail)
  const gaps = useMemo(() => ({ ...SCREEN_GAPS, tail: chipsH }), [chipsH])
  const layout = useMemo(() => layoutDoc(doc, zoom, edgeStyle, rowH, gaps), [doc, zoom, edgeStyle, rowH, gaps])
  const win = nav.getWindow(layout.height)
  // marker flags, region names and the ruler numbers under them follow the visible range (moved by hand while scrolling)
  useLayoutEffect(() => {
    placeFlags(svgRef.current, nav.leftNow(), nav.viewW)
  })
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const on = () => placeFlags(svgRef.current, nav.leftNow(), nav.viewW)
    el.addEventListener('scroll', on, { passive: true })
    return () => el.removeEventListener('scroll', on)
  })
  // snap points: built when a pointer handler first asks for them after the layout or window changed, not on every layout change
  const anchorCache = useRef<{ layout: Layout; tool: Tool; win: typeof win; list: AnchorPoint[] } | null>(null)
  function getAnchors(): AnchorPoint[] {
    if (tool !== 'link' && tool !== 'draw') return NO_ANCHORS
    const c = anchorCache.current
    if (c && c.layout === layout && c.tool === tool && c.win === win) return c.list
    const list = allAnchors(layout, win)
    anchorCache.current = { layout, tool, win, list }
    return list
  }
  const anchors = tool === 'link' ? getAnchors() : NO_ANCHORS

  const [hoverCell, setHoverCell] = useState<Cell | null>(null)
  const readoutRef = useRef<HoverReadoutHandle>(null)
  const [mapDialog, setMapDialog] = useState<{ initial: string | null } | null>(null)
  const [hoverRow, setHoverRow] = useState<string | null>(null)
  const [hoverAnchor, setHoverAnchor] = useState<AnchorPoint | null>(null)
  /** 그리기 도구에서 전이 점을 눌렀을 때의 처음 자리. 끌지 않고 놓으면 그 자리의 칸 누르기로 되돌린다. */
  const linkStart = useRef<{ snap: DownSnap; x: number; y: number } | null>(null)
  /** 고른 물결표와 끌어 옮기는 중인 물결표, 마우스가 올라간 물결표 */
  const [selGap, setSelGap] = useState<{ domainId: string; id: string } | null>(null)
  const [hoverGap, setHoverGap] = useState<string | null>(null)
  const gapDrag = useRef<{ domainId: string; id: string; b: number; began: boolean; dx: number } | null>(null)
  /** 물결표 넣기: 켜면 경계를 눌러(끌어 맞춰) 놓는다 */
  const [gapPlace, setGapPlace] = useState(false)
  useEffect(() => onGapPlace?.(gapPlace), [gapPlace, onGapPlace])
  useEffect(() => () => onGapPlace?.(false), [onGapPlace])
  const [gapGhost, setGapGhost] = useState<{ x: number; y0: number; y1: number; b: number; domainId: string; rowId: string | null } | null>(null)
  type ArrowPatch = { shape?: 'curve' | 'straight'; bend?: ArrowOffset | null; labelAt?: ArrowOffset | null; from?: Anchor; to?: Anchor }
  const [arrowEdit, setArrowEdit] = useState<{ id: string; patch: ArrowPatch } | null>(null)
  const [arrowGhost, setArrowGhost] = useState<{ from: { x: number; y: number }; to: { x: number; y: number }; end: 'from' | 'to' } | null>(null)
  const [connect, setConnect] = useState<{ from: AnchorPoint; x: number; y: number; dim: boolean } | null>(null)
  const paint = useRef<{ rowId: string; domainId: string; value: Value; last: number } | null>(null)
  const [busSel, setBusSel] = useState<{ rowId: string; domainId: string; a: number; b: number } | null>(null)
  const [busEdit, setBusEdit] = useState<Cell | null>(null)
  /** Divider row under the pointer (name column or wave area); its whole hit box gets a tint. */
  const [hoverDiv, setHoverDiv] = useState<string | null>(null)
  const [insertHover, setInsertHover] = useState<{ domainId: string; index: number; y: number; group?: string | null } | null>(null)
  const [drag, setDrag] = useState<{ rowId: string; domainId: string; target: number; y: number; group?: string | null; isGroup?: boolean } | null>(null)
  const [labelEdit, setLabelEdit] = useState<{ arrowId: string; x: number; y: number } | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuEntry[]; target: MessageKey } | null>(null)
  const [pop, setPop] = useState<{ kind: 'color' | 'type'; rowId: string; x: number; y: number } | null>(null)
  const nameColRef = useRef<HTMLDivElement>(null)
  const [rowPick, setRowPick] = useState<RowPick>(EMPTY_PICK)
  const [bulkColor, setBulkColor] = useState<{ x: number; y: number; ids: string[] } | null>(null)
  const [pattern, setPattern] = useState<{ sel: Selection; x: number; y: number } | null>(null)
  const [previewDoc, setPreviewDoc] = useState<WaveDoc | null>(null)
  // 패턴 미리보기 동안은 미리 본 문서로 그린다(행 수와 길이는 같다)
  const shownLayout = useMemo(() => (previewDoc ? layoutDoc(previewDoc, zoom, edgeStyle, rowH, gaps) : layout), [previewDoc, layout, zoom, edgeStyle, rowH, gaps])
  const [band, setBand] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null)
  /** Alt pressed on the waves: a click draws Z as before, a drag draws a zoom box. */
  const altDown = useRef<{ snap: DownSnap; x: number; y: number; banding: boolean; zoom?: boolean } | null>(null)
  const find = useFind(doc)
  const pickedSet = useMemo(() => new Set(rowPick.ids), [rowPick])
  const hitSet = useMemo(() => new Set(find.matches), [find.matches])
  const [editName, setEditName] = useState<string | null>(null)
  const [sel, setSel] = useState<Selection | null>(null)
  const selDrag = useRef<{ domainId: string; anchor: { row: number; slot: number } } | null>(null)
  const [clip, setClipState] = useState<Clip | null>(sharedClip)
  const [selMarkerLocal, setSelMarkerLocal] = useState<string | null>(null)
  const [selRegionLocal, setSelRegionLocal] = useState<string | null>(null)
  const selMarker = selectedMarker !== undefined ? selectedMarker : selMarkerLocal
  const selRegion = selectedRegion !== undefined ? selectedRegion : selRegionLocal
  const setSelMarker = (id: string | null) => {
    setSelMarkerLocal(id)
    onSelectMarker?.(id)
  }
  const setSelRegion = (id: string | null) => {
    setSelRegionLocal(id)
    onSelectRegion?.(id)
  }
  /** one of the two is selected, never both */
  const pickRange = (kind: 'marker' | 'region' | null, id: string | null) => {
    setSelMarker(kind === 'marker' ? id : null)
    setSelRegion(kind === 'region' ? id : null)
  }
  /** a marker or region being pressed, moved, resized or created; the history step starts with the first change */
  const rangeDrag = useRef<RangeGesture | null>(null)
  const [rulerHover, setRulerHover] = useState<{ x: number; marker: string | null } | null>(null)
  /** what the pointer is over on a marker or region, for the cursor and the handles */
  const [rangeHover, setRangeHover] = useState<RangeHit | null>(null)
  const [rangeEdit, setRangeEdit] = useState<{ kind: 'marker' | 'region'; id: string; x: number; y: number } | null>(null)
  const lastT = useRef<number | null>(null)
  /** 연결 도구가 만드는 것: 화살표 또는 시간 치수. Alt 를 누르고 끌면 반대로 만든다. */
  const [linkMode, setLinkMode] = useState<'arrow' | 'dim'>('arrow')
  const [selDim, setSelDim] = useState<string | null>(null)
  const [dimEdit, setDimEdit] = useState<{ dimId: string; x: number; y: number } | null>(null)
  const [editGroup, setEditGroup] = useState<string | null>(null)
  const [editDomain, setEditDomain] = useState<string | null>(null)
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
  const lastBand = layout.bands[layout.bands.length - 1]
  const chipsTop = (lastBand?.y1 ?? layout.height) + 12
  useLayoutEffect(() => {
    const el = chipsRef.current
    if (!el) return
    const h = Math.ceil(el.offsetHeight) + 24
    if (h !== chipsH) setChipsH(h)
  })
  /** 여러 행 도구 줄이 떠 있는 동안은 그 높이만큼 아래 여백을 더해 내용을 가리지 않게 한다 */
  const bulkPad = rowPick.ids.length > 1 ? 56 : 0
  /** 마지막 행 아래: 행 추가 칩과 도메인 추가 단추 자리. 이름 열이 좁으면 칩이 두 줄이 된다. */
  const endPad = END_PAD


  /** 이름 열의 "+ 신호/버스/텍스트/클럭" 칩: 고른 행 바로 아래에, 고른 행이 없으면 도메인 맨 끝에 넣는다. */
  function addRowAfterSelection(preset: RowPreset) {
    const slot = chipInsertSlot(doc, rowPick.ids, sel)
    if (slot) insertAt(slot.domainId, slot.index, preset)
  }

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

  /** 빈 곳을 누르면 고른 것을 모두 푼다 */
  function clearAllSelection() {
    changeSel(null)
    pickRange(null, null)
    setSelDim(null)
    setBusSel(null)
    setCursor(null)
    anchorRef.current = null
    setSelGap(null)
    setRowPick((p) => (p.ids.length ? EMPTY_PICK : p))
    onSelectArrow(null)
  }

  /** 물결표를 누를 수 있는 곳(선 위 6px) */
  function gapAt(p: { x: number; y: number }): GapSpan | null {
    if (viewMode || isDump || (tool !== 'draw' && tool !== 'select' && tool !== 'link')) return null
    for (const s of layoutGaps(layout)) {
      if (Math.abs(p.x - s.x) > 6) continue
      if ((p.y >= s.body.y0 && p.y <= s.body.y1) || (s.head && p.y >= s.head.y0 && p.y <= s.head.y1)) return s
    }
    return null
  }

  /** 눌린 자리에서 물결표를 놓을 곳(행 하나 또는 도메인 전체)을 구한다 */
  function gapSpotAt(p: { x: number; y: number }, wholeDomain: boolean) {
    const it = itemAtY(layout, p.y)
    if (!it) return null
    const band = bandOf(layout, it.domain.id)
    if (!band) return null
    const row = it.kind === 'row' && it.row.kind !== 'clock' && !wholeDomain ? it : null
    const dx = row ? rowShiftPx(row.row, band.slotW) : 0
    const b = nearestGapBoundary((p.x - dx) / band.slotW, band.slots, grain)
    const y0 = row ? row.y + 2 : band.y0 - HEADER_H
    const y1 = row ? row.y + row.h - 2 : band.y1
    return { x: b * band.slotW + dx, y0, y1, b, domainId: it.domain.id, rowId: row ? row.id : null }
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
    if (selMarker && !doc.markers.some((x) => x.id === selMarker)) setSelMarker(null)
    if (selRegion && !(doc.regions ?? []).some((x) => x.id === selRegion)) setSelRegion(null)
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
    return { x: e.clientX - r.left + nav.leftNow(), y: e.clientY - r.top }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** 행 밀기로 이 행이 옮겨진 가로 거리(px) */
  const rowDx = useCallback(
    (rowId: string): number => {
      const it = itemById(layout, rowId)
      const band = it ? bandOf(layout, it.domain.id) : undefined
      return it && it.kind === 'row' && band ? rowShiftPx(it.row, band.slotW) : 0
    },
    [layout],
  )

  const cellAt = useCallback(
    (rowId: string, domainId: string, x: number): Cell | null => {
      const band = bandOf(layout, domainId)
      if (!band) return null
      // 칸막이에는 칸이 없다
      const hitRow = itemById(layout, rowId)
      if (hitRow && hitRow.kind === 'row' && hitRow.row.kind === 'divider') return null
      const slot = Math.max(0, Math.min(band.slots - 1, Math.floor((x - rowDx(rowId)) / band.slotW)))
      const [start, e] = grainRange(slot, grain)
      return { rowId, domainId, start, end: Math.min(e, band.slots) }
    },
    [layout, grain, rowDx],
  )

  const cellRect = (c: Cell) => {
    const band = bandOf(layout, c.domainId)
    const it = itemById(layout, c.rowId)
    if (!band || !it) return null
    return { x: c.start * band.slotW + rowDx(c.rowId), w: (c.end - c.start) * band.slotW, y: it.y, h: it.h }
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
        nav.api.setLeft(nav.leftNow() + e.deltaY)
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wheelZoom, stopNav])

  /* ── 파형 영역 포인터 ── */
  /* ── 선택·표지 보조 ── */
  /** what the pointer is on among the markers and regions */
  const rangeHitAt = (x: number, header: boolean) => hitRange({ markers: doc.markers, regions: doc.regions ?? [], pxPerNs: layout.pxPerNs, x, header, selectedRegion: selRegion })

  /** Snapping for a drag: a half-cycle grid (when its lines are far enough apart) and the markers and region edges; Alt turns it off. */
  const snapOpts = (domainId: string, alt: boolean, skip?: { region?: string; marker?: string; markers?: boolean }): SnapOpts => {
    const band = bandOf(layout, domainId)
    return { step: band ? band.domain.period / 2 : 1, pxPerNs: layout.pxPerNs, targets: snapTargetsOf(doc, skip), off: alt }
  }
  /** 도메인의 반주기 격자에 맞춘 시각(ns) */
  const snapTime = (domainId: string, x: number, alt = false) => snapTimeTo(x / layout.pxPerNs, snapOpts(domainId, alt))
  const rangeApply = (g: { began: boolean }, fn: (d: WaveDoc) => WaveDoc) => {
    if (!g.began) {
      g.began = true
      vBegin()
    }
    vApply(fn)
  }
  /** the name box over the ruler, at content x; kept inside what is on screen */
  const openRangeEdit = (kind: 'marker' | 'region', id: string, contentX: number) => {
    // the box sits in the scrolling content, so the scroll position is added back
    const inView = Math.max(NAME_W + 74, Math.min(NAME_W + nav.viewW - 74, NAME_W + contentX - nav.leftNow()))
    const x = inView + (scrollRef.current?.scrollLeft ?? 0)
    setRangeEdit({ kind, id, x, y: 13 })
  }

  const gridCell = (domainId: string, x: number, y: number, viaRow?: number) => {
    const band = bandOf(layout, domainId)
    if (!band) return null
    const row = rowIndexAtY(layout, domainId, y)
    if (row < 0) return null
    // 범위를 끌 때는 누르기 시작한 행의 칸을 기준으로 센다
    const via = viaRow !== undefined ? doc.domains.find((d) => d.id === domainId)?.rows[viaRow] : undefined
    const hit = itemAtY(layout, y)
    const dx = via ? rowShiftPx(via, band.slotW) : hit && hit.kind === 'row' ? rowShiftPx(hit.row, band.slotW) : 0
    const slot = Math.max(0, Math.min(band.slots - 1, Math.floor((x - dx) / band.slotW)))
    return { row, slot, slots: band.slots }
  }

  function startRuler(e: DownSnap, domainId: string, x: number) {
    onSelectArrow(null)
    changeSel(null)
    e.currentTarget.setPointerCapture(e.pointerId)
    const hit = rangeHitAt(x, true)
    if (hit) {
      startRange(hit, domainId, x)
      return
    }
    // empty ruler: a click makes a marker, a drag makes a region (ids are made out here: StrictMode calls updaters twice)
    pickRange(null, null)
    rangeDrag.current = { kind: 'new', domainId, t0: snapTime(domainId, x, e.altKey), x0: x, regionId: newId('g'), markerId: newId('m'), created: false, began: false }
    setRangeHover(null)
  }

  function startRange(hit: RangeHit, domainId: string, x: number) {
    pickRange(hit.kind, hit.id)
    setRangeHover(hit)
    if (hit.kind === 'marker') {
      rangeDrag.current = { kind: 'marker', id: hit.id, domainId, began: false }
      return
    }
    const r = (doc.regions ?? []).find((q) => q.id === hit.id)
    if (!r) return
    rangeDrag.current = { kind: 'region', id: r.id, mode: hit.zone, start: { t0: r.t0, t1: r.t1 }, grabT: x / layout.pxPerNs, domainId, x0: x, began: false }
  }

  /** 버스 행에서 x 위치의 구간과, 구간 안의 어느 부분(몸통, 왼쪽 끝, 오른쪽 끝)을 눌렀는지 */
  function segHit(it: RowLayoutItem, x: number): { seg: { start: number; end: number; value: Value }; zone: 'move' | 'start' | 'end' } | null {
    const band = bandOf(layout, it.domain.id)
    if (!band) return null
    x -= rowShiftPx(it.row, band.slotW)
    const slot = Math.max(0, Math.min(band.slots - 1, Math.floor(x / band.slotW)))
    // read the cells in place: expanding a long row into an array on every mouse move is what made hover slow on big dumps
    const row = it.row
    const seg = segmentAtBy((i) => valueAt(row, i), band.slots, slot, emptyFor(row.kind), row.breaks)
    if (!seg) return null
    const x0 = seg.start * band.slotW
    const x1 = seg.end * band.slotW
    const edge = Math.min(6, (x1 - x0) / 3)
    return { seg, zone: x - x0 < edge ? 'start' : x1 - x < edge ? 'end' : 'move' }
  }

  function segDown(e: DownSnap, it: RowLayoutItem, hit: NonNullable<ReturnType<typeof segHit>>, p: { x: number; y: number }) {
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
    if (viewMode) return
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
      const pos = Math.max(0, Math.min(band.slots, Math.round((p.x - rowDx(g.items[0]!.rowId)) / (band.slotW * unit)) * unit))
      const r = resizeSegment(g.startDoc, g.items[0]!, g.edge!, pos, mode)
      apply(() => r.doc)
      setSegSel({ domainId: g.domainId, items: [r.item] })
    }
    if (final) end()
  }

  function onPointerDown(e: ReactPointerEvent<SVGSVGElement>) {
    // 가운데 단추나 Space 를 누른 채 끌면 화면을 옮긴다
    if (e.button === 1 || (e.button === 0 && nav.spaceDown.current)) {
      e.preventDefault()
      nav.startPan(e)
      return
    }
    if (e.button !== 0) return
    if (gapPlace) {
      e.currentTarget.setPointerCapture(e.pointerId)
      setGapGhost(gapSpotAt(local(e), e.shiftKey))
      return
    }
    if (tool === 'markup') return
    // zoom-box mode: any drag across the waves is a zoom box (a click does nothing)
    if (zoomBox) {
      e.currentTarget.setPointerCapture(e.pointerId)
      const p = local(e)
      altDown.current = { snap: snapOf(e), x: p.x, y: p.y, banding: false, zoom: true }
      return
    }
    // Alt+끌기는 확대 상자. 끌지 않고 놓으면 예전처럼 Alt+클릭(Z 칠하기)이다.
    // 구간 위에서 누르면 구간을 끄는 동작이고, 그 안의 Alt 는 놓을 때 끼워 넣기로만 쓴다.
    if (e.altKey && tool !== 'link' && tool !== 'painter' && !itemAtYIsHeader(local(e).y) && !pressesSegment(e) && !(tool === 'draw' && nearestAnchorIn(layout, local(e).x, local(e).y, DRAW_LINK_SNAP))) {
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

  /** The pointer is on a bus or text segment that this tool can drag. */
  function pressesSegment(e: { clientX: number; clientY: number }): boolean {
    if (tool !== 'draw' && tool !== 'select') return false
    const p = local(e)
    const it = itemAtY(layout, p.y)
    return !!it && it.kind === 'row' && isSegRow(it.row.kind) && !!segHit(it, p.x)
  }

  /** The parts of a pointer event the paint code needs, so it can run after the pointer was released. */
  function snapOf(e: DownSnap): DownSnap {
    return { button: e.button, ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey, altKey: e.altKey, pointerId: e.pointerId, clientX: e.clientX, clientY: e.clientY, currentTarget: e.currentTarget }
  }

  /** `released`: the button is already up, so nothing may start that waits for a drag; the caller goes on to finish the gesture. */
  function downAt(e: DownSnap, released = false) {
    setRowPick((p) => (p.ids.length ? EMPTY_PICK : p))
    setSelDim(null)
    setSelGap(null)
    const p = local(e)
    const gh = gapAt(p)
    if (gh && !e.altKey && !e.ctrlKey && !e.metaKey) {
      clearAllSelection()
      setSelGap({ domainId: gh.domainId, id: gh.id })
      gapDrag.current = { domainId: gh.domainId, id: gh.id, b: gh.b, began: false, dx: gh.rowId ? rowDx(gh.rowId) : 0 }
      e.currentTarget.setPointerCapture(e.pointerId)
      return
    }
    const head = itemAtY(layout, p.y)
    if (head && head.kind === 'header' && tool !== 'painter' && p.x >= -2 && p.x <= layout.width + 4) {
      startRuler(e, head.domain.id, p.x)
      return
    }
    if (tool === 'link' || (tool === 'draw' && !released)) {
      const a = nearestAnchorIn(layout, p.x, p.y, tool === 'link' ? SNAP : DRAW_LINK_SNAP)
      if (a) {
        setConnect({ from: a, x: p.x, y: p.y, dim: (linkMode === 'dim') !== e.altKey })
        linkStart.current = tool === 'draw' ? { snap: snapOf(e), x: p.x, y: p.y } : null
        e.currentTarget.setPointerCapture(e.pointerId)
        return
      }
      if (tool === 'link') {
        clearAllSelection()
        return
      }
    }
    if (tool !== 'painter') {
      // a marker line, or an edge of the selected region, in the wave area
      const rh = rangeHitAt(p.x, false)
      if (rh) {
        e.currentTarget.setPointerCapture(e.pointerId)
        onSelectArrow(null)
        changeSel(null)
        startRange(rh, head?.domain.id ?? layout.bands[0]?.domain.id ?? '', p.x)
        return
      }
    }
    onSelectArrow(null)
    pickRange(null, null)
    if (tool === 'select' || tool === 'draw') {
      // a divider is thin: its whole hit box (at least 24px) picks the row
      const dv = dividerAtY(layout, p.y)
      if (dv) {
        changeSel(null)
        setRowPick({ ids: [dv.id], anchor: dv.id })
        return
      }
    }
    const it = itemAtY(layout, p.y)
    const cell = it && it.kind === 'row' ? cellAt(it.id, it.domain.id, p.x) : null
    if (!it || it.kind !== 'row' || !cell) {
      clearAllSelection()
      return
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    if (it.row.kind === 'clock') {
      // 클럭 행의 값은 규칙에서 나온다. 칸을 고치지 않고 행을 고른다.
      if (tool !== 'painter') {
        changeSel(null)
        setRowPick({ ids: [it.id], anchor: it.id })
        return
      }
    }
    const here = { rowId: it.id, slot: cell.start }
    setCursor(here)
    anchorRef.current = here
    if (tool === 'painter') {
      paintDown({ kind: 'row', rowId: it.id })
      return
    }
    if (isSegRow(it.row.kind)) {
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
      const [a, b] = grainRange(cell.start, grain)
      if (released) setBusEdit({ rowId: it.id, domainId: it.domain.id, start: a, end: Math.min(bandOf(layout, it.domain.id)!.slots, b) })
      else setBusSel({ rowId: it.id, domainId: it.domain.id, a: cell.start, b: cell.start })
    }
  }

  function updateReadout(e: ReactPointerEvent<SVGSVGElement>, p: { x: number; y: number }) {
    const busy = tool === 'link' || arrowEdit || altDown.current || gapDrag.current || gapPlace || connect || rangeDrag.current || segGesture.current || painterDrag.current || selDrag.current || paint.current || busSel || busEdit
    const r = busy || tool === 'markup' ? null : readoutAt(doc, layout, p.x, p.y, feeds)
    readoutRef.current?.show(
      e.clientX,
      e.clientY,
      r ? { time: r.time, extra: r.row === null || isDump ? undefined : tr('hov.cycle', { n: r.cycle }), row: r.row, value: r.value, name: r.name, radixes: r.radixes, changes: r.changes, duty: r.duty } : null,
    )
  }

  function onPointerMove(e: ReactPointerEvent<SVGSVGElement>) {
    const p = local(e)
    // 화살표(선, 레이블, 손잡이) 위에서는 그 밑의 칸이나 눈금을 가리키는 표시를 모두 거둔다
    if (tool !== 'link' && !altDown.current && !connect && !gapPlace && !gapDrag.current && (e.target as Element).closest?.('.arrow-label, .arrow-hit, .arrow-handles')) {
      readoutRef.current?.show(e.clientX, e.clientY, null)
      if (rulerHover) setRulerHover(null)
      if (hoverCell) setHoverCell(null)
      if (hoverBus) setHoverBus(null)
      return
    }
    updateReadout(e, p)
    {
      const dv = (tool === 'select' || tool === 'draw') && !altDown.current && !connect ? (dividerAtY(layout, p.y)?.id ?? null) : null
      if (dv !== hoverDiv) setHoverDiv(dv)
    }
    const ad = altDown.current
    if (ad) {
      if (!ad.banding && Math.hypot(p.x - ad.x, p.y - ad.y) > 4) ad.banding = true
      if (ad.banding) setBand(ad.zoom ? { x0: ad.x, y0: 0, x1: p.x, y1: layout.height } : { x0: ad.x, y0: ad.y, x1: p.x, y1: p.y })
      return
    }
    if (connect) {
      const target = nearestAnchorIn(layout, p.x, p.y, SNAP)
      setHoverAnchor(target && !(target.rowId === connect.from.rowId && target.b === connect.from.b) ? target : null)
      setConnect({ ...connect, x: p.x, y: p.y })
      return
    }
    if (gapPlace) {
      setGapGhost(gapSpotAt(p, e.shiftKey))
      return
    }
    const gd = gapDrag.current
    if (gd) {
      const band = bandOf(layout, gd.domainId)
      if (!band) return
      const b = nearestGapBoundary((p.x - gd.dx) / band.slotW, band.slots, 'full')
      if (b === gd.b) return
      if (!gd.began) {
        gd.began = true
        begin()
      }
      const next = moveGap(doc, gd.domainId, gd.id, b)
      if (next === doc) return
      gd.b = b
      apply((d) => moveGap(d, gd.domainId, gd.id, b))
      return
    }
    lastT.current = p.x / layout.pxPerNs
    const rd = rangeDrag.current
    if (rd) {
      const alt = e.altKey
      const t = p.x / layout.pxPerNs
      if (rd.kind === 'marker') {
        const o = snapOpts(rd.domainId, alt, { marker: rd.id, markers: false })
        rangeApply(rd, (d) => dragMarker(d, rd.id, t, o))
      } else if (rd.kind === 'region') {
        if (!rd.began && Math.abs(p.x - rd.x0) < 3) return
        const o = snapOpts(rd.domainId, alt, { region: rd.id })
        rangeApply(rd, (d) => dragRegion(d, rd.id, rd.start, rd.mode, rd.grabT, t, o))
      } else {
        if (!rd.created && Math.abs(p.x - rd.x0) < 4) return
        const b = snapTimeTo(t, snapOpts(rd.domainId, alt))
        if (!rd.created && Math.abs(b - rd.t0) < 1e-6) return
        const lo = Math.min(rd.t0, b)
        const hi = Math.max(rd.t0, b)
        if (!rd.created) {
          rd.created = true
          pickRange('region', rd.regionId)
          rangeApply(rd, (d) => addRegion(d, lo, hi, rd.regionId))
        } else rangeApply(rd, (d) => updateRegion(d, rd.regionId, { t0: lo, t1: hi }))
      }
      return
    }
    if (zoomBox) {
      if (hoverCell) setHoverCell(null)
      if (rangeHover) setRangeHover(null)
      if (rulerHover) setRulerHover(null)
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
      const grid = gridCell(sd.domainId, p.x, p.y, sd.anchor.row)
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
    const onRuler = !!it && it.kind === 'header' && p.x >= -2 && p.x <= layout.width + 4
    const rh = tool === 'markup' || tool === 'painter' || (tool === 'link' && !onRuler) ? null : rangeHitAt(p.x, onRuler)
    if (rh?.kind !== rangeHover?.kind || rh?.id !== rangeHover?.id || rh?.zone !== rangeHover?.zone) setRangeHover(rh)
    if (onRuler && it) {
      const x = snapTime(it.domain.id, p.x, e.altKey) * layout.pxPerNs
      if (!rulerHover || rulerHover.x !== x || rulerHover.marker !== (rh?.id ?? null)) setRulerHover({ x, marker: rh?.id ?? null })
      if (hoverCell) setHoverCell(null)
      setHoverAnchor(null)
      return
    }
    if (rulerHover) setRulerHover(null)
    if (rh) {
      if (hoverCell) setHoverCell(null)
      if (hoverBus) setHoverBus(null)
      return
    }
    {
      const gh = gapAt(p)?.id ?? null
      if (gh !== hoverGap) setHoverGap(gh)
    }
    if (tool === 'link') {
      setHoverAnchor(nearestAnchorIn(layout, p.x, p.y, SNAP))
      setHoverRow(it && it.kind !== 'header' ? it.id : null)
      return
    }
    if (tool === 'markup') return
    if (tool === 'draw') {
      const a = nearestAnchorIn(layout, p.x, p.y, DRAW_LINK_SNAP)
      if ((a?.rowId !== hoverAnchor?.rowId || a?.b !== hoverAnchor?.b) && !(a === null && hoverAnchor === null)) setHoverAnchor(a)
    }
    let zone: HoverBus | null = null
    if (it && it.kind === 'row' && p.x < layout.width && isSegRow(it.row.kind) && (tool === 'draw' || tool === 'select')) {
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

  /**
   * The pointer was taken away in the middle of a drag (cancel or lost capture): keep what is already done, close its
   * history step and forget the drag. After a normal release everything is already empty and this changes nothing.
   */
  function abortDrag() {
    if (gapDrag.current?.began) end()
    gapDrag.current = null
    if (rangeDrag.current?.began) vEnd()
    rangeDrag.current = null
    if (segGesture.current?.moved) end()
    segGesture.current = null
    if (paint.current) end()
    paint.current = null
    endPaintDrag()
    selDrag.current = null
    altDown.current = null
    linkStart.current = null
    setBand(null)
    setConnect(null)
    setBusSel(null)
    setGapGhost(null)
  }

  function onPointerUp(e: ReactPointerEvent<SVGSVGElement>) {
    if (gapPlace) {
      const g = gapGhost
      setGapPlace(false)
      setGapGhost(null)
      if (g) {
        const id = newId('p')
        apply((d) => addGap(d, g.domainId, g.b, g.rowId, id))
        setSelGap({ domainId: g.domainId, id })
      }
      return
    }
    if (gapDrag.current) {
      const gd = gapDrag.current
      gapDrag.current = null
      if (gd.began) end()
      return
    }
    const ad = altDown.current
    if (ad) {
      altDown.current = null
      setBand(null)
      if (ad.banding) {
        const r = zoomBoxRange(ad.x, local(e).x, zoom)
        if (r) nav.api.zoomToCycles(r[0], r[1])
        return
      }
      if (ad.zoom) return
      // a plain Alt+click: press now, and let the code below end the stroke it started
      downAt(ad.snap, true)
    }
    if (connect && linkStart.current && Math.hypot(local(e).x - linkStart.current.x, local(e).y - linkStart.current.y) < 4) {
      // 끌지 않고 놓았다: 전이 점이 아니라 칸을 누른 것이다
      const start = linkStart.current
      linkStart.current = null
      setConnect(null)
      setHoverAnchor(null)
      downAt(start.snap, true)
    } else if (connect) {
      const p = local(e)
      const target = nearestAnchorIn(layout, p.x, p.y, tool === 'draw' ? SNAP : SNAP)
      const from = connect.from
      linkStart.current = null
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
    if (rangeDrag.current) {
      const rd = rangeDrag.current
      rangeDrag.current = null
      if (rd.kind === 'new' && !rd.created) {
        // a click on the empty ruler: a marker
        const id = rd.markerId
        const at = rd.t0
        rangeApply(rd, (d) => addMarker(d, at, id))
        pickRange('marker', id)
      }
      if (rd.began) vEnd()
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
    readoutRef.current?.hide()
    if (!connect) setHoverAnchor(null)
    setHoverBus(null)
    setHoverCell(null)
    setHoverRow(null)
    setRulerHover(null)
    setRangeHover(null)
    setHoverGap(null)
    setHoverDiv(null)
  }

  function onDoubleClick(e: React.MouseEvent<SVGSVGElement>) {
    if (tool === 'markup' || tool === 'painter' || zoomBox) return
    {
      // a double-click on a marker or region names it
      const q = local(e)
      const hot = rangeHitAt(q.x, itemAtY(layout, q.y)?.kind === 'header')
      if (hot) {
        const reg = hot.kind === 'region' ? (doc.regions ?? []).find((r) => r.id === hot.id) : undefined
        const cx = hot.kind === 'marker' ? (doc.markers.find((m) => m.id === hot.id)?.t ?? 0) * layout.pxPerNs : reg ? Math.max(reg.t0 * layout.pxPerNs, nav.leftNow()) / 2 + Math.min(reg.t1 * layout.pxPerNs, nav.leftNow() + nav.viewW) / 2 : q.x
        pickRange(hot.kind, hot.id)
        openRangeEdit(hot.kind, hot.id, cx)
        return
      }
    }
    const grp = groupAtY(layout, local(e).y)
    if (grp) {
      vApply((d) => setGroupCollapsed(d, grp.group.id, !grp.collapsed))
      return
    }
    if (viewMode) return
    if (tool === 'link') return
    const p = local(e)
    const it = itemAtY(layout, p.y)
    if (!it || it.kind !== 'row' || !isSegRow(it.row.kind)) return
    const hit = segHit(it, p.x)
    if (hit) {
      setBusEdit({ rowId: it.id, domainId: it.domain.id, start: hit.seg.start, end: hit.seg.end })
      return
    }
    const cell = cellAt(it.id, it.domain.id, p.x)
    if (cell) setBusEdit(cell)
  }

  const zoomCtx: ZoomMenuCtx = {
    onFit: nav.api.fit,
    onActual: nav.api.actual,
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
  const showMenu = (x: number, y: number, target: MessageKey, items: MenuEntry[]) => {
    if (items.length) setMenu({ x, y, items, target })
  }

  /** 파형 영역(SVG)의 오른쪽 클릭: 눈금, 칸, 그룹 띠. 아무 데도 아니면 빈 캔버스 메뉴로 넘긴다. */
  function onContextMenu(e: React.MouseEvent<SVGSVGElement>) {
    e.preventDefault()
    if (tool === 'markup') return
    const p = local(e)
    const grp = groupAtY(layout, p.y)
    if (grp) return onGroupMenu(e, grp)
    const it = itemAtY(layout, p.y)
    if (!it) return
    const band = bandOf(layout, it.domain.id)
    if (!band) return
    e.stopPropagation()
    const slotAt = Math.max(0, Math.min(band.slots - 1, Math.floor(p.x / band.slotW)))
    // the cycle is read off the ruler; what belongs to the row itself (split, row gap) follows the row's shift
    const rowX = p.x - (it.kind === 'row' ? rowDx(it.id) : 0)
    const rowSlotAt = Math.max(0, Math.min(band.slots - 1, Math.floor(rowX / band.slotW)))
    const cycle = Math.floor(slotAt / 2)
    const domainId = it.domain.id
    const cycles = Math.ceil(band.slots / 2)
    // 물결표: 클릭한 자리에서 가장 가까운 경계(1T 편집이면 사이클 경계)
    const gapAtX = (x: number, rowId: string | null) => gapMenuItems({ doc, domainId, rowId, b: nearestGapBoundary(x / band.slotW, band.slots, grain), apply })
    const gapItems =
      rowX === p.x
        ? gapAtX(p.x, it.kind === 'row' ? it.id : null)
        : [...gapAtX(rowX, it.kind === 'row' ? it.id : null).filter((i) => 'key' in i && i.key.startsWith('gap-row')), ...gapAtX(p.x, null)]
    const cyc = cycleCtx(domainId, cycle, cycles)
    if (it.kind === 'header') {
      const hot = rangeHitAt(p.x, true)
      const hit = hot?.kind === 'marker' ? hot : null
      const hr = hot?.kind === 'region' ? (doc.regions ?? []).find((r) => r.id === hot.id) : undefined
      const t = snapTime(domainId, p.x)
      if (hot) pickRange(hot.kind, hot.id)
      const per = band.domain.period
      const span = Math.max(per, (nav.viewW / layout.pxPerNs) * 0.1)
      const newRegion = newId('g')
      showMenu(
        e.clientX,
        e.clientY,
        hr ? 'ctx.t.region' : hit ? 'ctx.t.marker' : 'ctx.t.ruler',
        rulerMenuItems({
          onMarker: !!hit,
          onRegion: hr ? { color: hr.color } : null,
          markerCount: doc.markers.length,
          canAddMarker: doc.markers.length < MAX_MARKERS,
          canAddRegion: (doc.regions?.length ?? 0) < MAX_REGIONS,
          cycles: cyc,
          zoom: zoomCtx,
          extra: hr ? [] : gapItems,
          act: {
            addMarker: () => vApply((d) => addMarker(d, t, newId('m'))),
            deleteMarker: () => hit && vApply((d) => deleteMarker(d, hit.id)),
            clearMarkers: () => vApply(clearMarkers),
            renameMarker: () => hit && openRangeEdit('marker', hit.id, (doc.markers.find((m) => m.id === hit.id)?.t ?? 0) * layout.pxPerNs),
            addRegion: () => {
              vApply((d) => addRegion(d, t, snapTimeTo(t + span, snapOpts(domainId, false)), newRegion))
              setSelRegion(newRegion)
              setSelMarker(null)
            },
            renameRegion: () => hr && openRangeEdit('region', hr.id, ((hr.t0 + hr.t1) / 2) * layout.pxPerNs),
            setRegionColor: (c) => hr && vApply((d) => updateRegion(d, hr.id, { color: c })),
            goRegion: () => {
              if (!hr) return
              const pad = (hr.t1 - hr.t0) * 0.08
              nav.api.zoomToCycles(Math.max(0, hr.t0 - pad) / per, (hr.t1 + pad) / per)
            },
            deleteRegion: () => {
              if (!hr) return
              vApply((d) => deleteRegion(d, hr.id))
              setSelRegion(null)
            },
          },
        }),
      )
      return
    }
    if (it.kind !== 'row') {
      showMenu(e.clientX, e.clientY, 'ctx.t.clock', joinMenu(gapItems, cycleMenuItems(cyc)))
      return
    }
    if (it.row.kind === 'clock') {
      const rowId = it.id
      const at = { x: e.clientX, y: e.clientY }
      showMenu(
        e.clientX,
        e.clientY,
        'ctx.t.clock',
        derivedClockMenuItems({
          extra: gapItems,
          cycles: cyc,
          act: { rename: () => startRename(rowId), settings: () => setPop({ kind: 'type', rowId, x: at.x, y: at.y }) },
        }),
      )
      return
    }
    const cell = cellAt(it.id, it.domain.id, p.x)
    if (!cell) return
    const inSel = !!sel && sel.domainId === domainId && it.index >= sel.r0 && it.index <= sel.r1 && cell.start >= sel.s0 && cell.start < sel.s1
    // a right click on a selected segment keeps the segment selection
    const inSeg = segSel?.domainId === domainId && segSel.items.some((i) => i.rowId === it.id && cell.start >= i.start && cell.start < i.end)
    let target: Selection | null = null
    if (!inSeg && (inSel || tool === 'select')) {
      target = sel
      if (!inSel) {
        const corner = { row: it.index, slot: cell.start }
        target = makeSelection(domainId, corner, corner, grain, band.slots)
        changeSel(target)
      }
    }
    const at = { domainId, row: it.index, slot: cell.start }
    const set = (v: Value) => apply((d) => setSegmentValue(d, cell.rowId, cell.start, cell.end, v))
    const markerT = cell.start * (band.domain.period / 2)
    // 구간 나누기: 누른 칸(편집 단위로 맞춘)이 구간의 처음이 아니면 거기서 나눈다. 합치기: 고른 구간들, 아니면 같은 값이 이어진 곳 전체.
    const splitSlot = Math.floor(rowSlotAt / (grain === 'full' ? 2 : 1)) * (grain === 'full' ? 2 : 1)
    const segRow = isSegRow(it.row.kind) ? it.row : null
    const cellOf = (k: number) => (segRow ? valueAt(segRow, k) : undefined)
    const hitSeg = segRow ? segmentAtBy(cellOf, band.slots, splitSlot, emptyFor(segRow.kind), segRow.breaks) : null
    const canSplit = !!hitSeg && hitSeg.start !== splitSlot
    let mergeRange: [number, number] | null = null
    if (segRow && hitSeg) {
      const picked = segSel?.items.filter((i) => i.rowId === it.id) ?? []
      // 고른 칸 범위가 이 구간보다 넓으면 그 범위를, 아니면 같은 값이 이어진 곳 전체를 합친다
      if (target && target.r0 <= it.index && target.r1 >= it.index && (target.s0 < hitSeg.start || target.s1 > hitSeg.end)) mergeRange = [target.s0, target.s1]
      else if (picked.length > 1 && picked.some((i) => i.start <= splitSlot && splitSlot < i.end)) mergeRange = [Math.min(...picked.map((i) => i.start)), Math.max(...picked.map((i) => i.end))]
      else {
        let lo = hitSeg.start
        let hi = hitSeg.end
        while (lo > 0 && cellOf(lo - 1) === hitSeg.value) lo -= 1
        while (hi < band.slots && cellOf(hi) === hitSeg.value) hi += 1
        mergeRange = [lo, hi]
      }
    }
    const canMerge = !!segRow && !!mergeRange && canMergeSegments(segRow, mergeRange[0], mergeRange[1])
    // the box the entries act on; copy, cut, clear and fill go by the segments themselves when there is no cell range
    const box = inSeg ? segBox() : target
    const [g0, g1] = box ? [box.r0, box.r1] : [it.index, it.index]
    showMenu(
      e.clientX,
      e.clientY,
      'ctx.t.cell',
      cellMenuItems({
        kind: it.row.kind === 'divider' ? 'bit' : it.row.kind,
        extra: gapItems,
        onSelection: !!box,
        canPaste: !!clip,
        hasBus: !!box && hasBusRow(doc, box),
        canAddMarker: doc.markers.length < MAX_MARKERS,
        canSplit,
        canMerge,
        cycles: cyc,
        act: {
          split: () => apply((d) => splitSegment(d, it.id, splitSlot)),
          merge: () => mergeRange && apply((d) => mergeSegments(d, it.id, mergeRange![0], mergeRange![1])),
          set,
          enterValue: () => setBusEdit(cell),
          copy: () => doCopy(target),
          cut: () => doCut(target),
          paste: () => doPaste(at),
          clear: () => doClear(target),
          fill: (v) => doFill(v, target),
          invert: () => doInvert(box),
          increment: () => doIncrement(box),
          pattern: () => box && setPattern({ sel: box, x: e.clientX, y: e.clientY }),
          group: () => doGroup(it.domain.rows.slice(g0, g1 + 1).map((r) => r.id)),
          selectRow: () => changeSel(makeSelection(domainId, { row: it.index, slot: 0 }, { row: it.index, slot: band.slots - 1 }, grain, band.slots)),
          selectCycle: () =>
            changeSel(makeSelection(domainId, { row: 0, slot: cycle * 2 }, { row: Math.max(0, it.domain.rows.length - 1), slot: cycle * 2 + 1 }, grain, band.slots)),
          addMarker: () => vApply((d) => addMarker(d, markerT, newId('m'))),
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
    // 마크업 모드의 메뉴는 마크업 레이어가 연다. 레이어 밖의 빈 곳에서는 열지 않는다.
    if (tool === 'markup') return
    const last = doc.domains[doc.domains.length - 1]
    showMenu(
      e.clientX,
      e.clientY,
      'ctx.t.canvas',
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
      'ctx.t.domain',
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
      'ctx.t.clock',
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
      apply((d) => items.reduce((acc, i) => setSegmentValue(acc, i.rowId, i.start, i.end, emptyFor(findRow(acc, i.rowId)?.row.kind ?? 'bus')), d))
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
      apply((d) =>
        items.reduce((acc, i) => {
          const kind = findRow(acc, i.rowId)?.row.kind
          // 글자 행에는 0/1 을 쓰지 않는다. X 와 Z 는 칸을 비운다.
          if (kind === 'text') return v === 'x' || v === 'z' ? setSegmentValue(acc, i.rowId, i.start, i.end, '') : acc
          return setSegmentValue(acc, i.rowId, i.start, i.end, v)
        }, d),
      )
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
  /** The paint drag stops here, whatever stopped it: its history step is closed. */
  function endPaintDrag() {
    if (!painterDrag.current) return
    painterDrag.current = null
    end()
  }
  function endPainter() {
    setPainterFmt(null)
    endPaintDrag()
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
      endPaintDrag()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
        const b = nextBoundaryBy((k) => valueAt(target.row, k), band.slots, slot, dx > 0 ? 1 : -1, target.row.breaks)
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
    if (isSegRow(target.row.kind)) {
      const seg = segmentAtBy((k) => valueAt(target.row, k), band.slots, slot, emptyFor(target.row.kind), target.row.breaks)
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
    if (!row || !isSegRow(row.kind) || !band) return
    const seg = segmentAtBy((k) => valueAt(row, k), band.slots, at.slot, emptyFor(row.kind), row.breaks)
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
          return row ? setSegmentValue(acc, i.rowId, i.start, i.end, normalizeForRow(normalizeCellInput(row, v), row)) : acc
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
  function applyStyleToSelection(style: FormatPatch) {
    const ids = styleTargets()
    if (ids.length) apply((d) => applyRowStyle(d, ids, style))
  }
  /** 고른 칸의 시작 경계에 물결표(시간 끊김)를 넣는다. 고른 행이 도메인의 전부면 도메인 전체에 넣는다. */
  function insertGapAtSelection() {
    let domainId: string
    let rowIds: string[]
    let s0: number
    let s1: number
    if (sel) {
      const d = doc.domains.find((x) => x.id === sel.domainId)
      if (!d) return
      domainId = d.id
      rowIds = d.rows.slice(sel.r0, sel.r1 + 1).map((r) => r.id)
      s0 = sel.s0
      s1 = sel.s1
    } else if (segSel) {
      domainId = segSel.domainId
      rowIds = [...new Set(segSel.items.map((i) => i.rowId))]
      s0 = Math.min(...segSel.items.map((i) => i.start))
      s1 = Math.max(...segSel.items.map((i) => i.end))
    } else if (cursor) {
      const f = findRow(doc, cursor.rowId)
      if (!f) return
      domainId = f.domain.id
      rowIds = [cursor.rowId]
      s0 = cursor.slot
      s1 = cursor.slot + 1
    } else return
    const domain = doc.domains.find((x) => x.id === domainId)
    const band = bandOf(layout, domainId)
    if (!domain || !band) return
    const b = nearestGapBoundary(s0 >= 1 ? s0 : s1, band.slots, grain)
    const whole = rowIds.length >= domain.rows.length
    const ids = whole ? [null] : rowIds
    apply((d) => ids.reduce<WaveDoc>((acc, r) => addGap(acc, domainId, b, r), d))
  }
  /** 서식 막대의 구간 나누기: 커서가 있는 칸(없으면 고른 구간·범위의 처음)에서 나눈다. */
  function splitAtCursor() {
    let rowId: string | undefined
    let slot: number | undefined
    if (cursor && findRow(doc, cursor.rowId) && isSegRow(findRow(doc, cursor.rowId)!.row.kind)) {
      rowId = cursor.rowId
      slot = cursor.slot
    } else if (segSel?.items[0]) {
      rowId = segSel.items[0].rowId
      slot = segSel.items[0].start
    } else if (sel) {
      rowId = doc.domains.find((d) => d.id === sel.domainId)?.rows[sel.r0]?.id
      slot = sel.s0
    }
    if (rowId === undefined || slot === undefined) return
    const id = rowId
    const at = slot
    apply((d) => splitSegment(d, id, at))
  }
  // 다른 도구나 편집 방식으로 넘어가면 물결표 놓기와 서식 붓은 끝난다. 확대 상자를 켜도 물결표 놓기는 끝난다.
  useEffect(() => {
    if (tool !== 'draw' || markup || viewMode || zoomBox) {
      setGapPlace(false)
      setGapGhost(null)
    }
    if (tool !== 'painter') setPainterFmt(null)
  }, [tool, markup, viewMode, zoomBox])
  if (commandsRef) {
    commandsRef.current = {
      splitSegment: splitAtCursor,
      insertGapAtSelection,
      cancelGap: () => setGapPlace(false),
      placeGap: () => {
        clearAllSelection()
        setGapPlace(true)
        onNotice?.(tr('gap.placeHint'))
      },
      openPattern: (at) => sel && setPattern({ sel, x: at.x, y: at.y }),
      openValueMaps: (mapId) => setMapDialog({ initial: mapId ?? null }),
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


  /* ── 행 복제와 여러 행 편집 ── */
  function duplicateIds(ids: string[]) {
    const ordered = orderedRowIds(doc, ids)
    if (ordered.length === 0) return
    // id 는 바깥에서 만든다 — StrictMode 가 갱신 함수를 두 번 부른다
    const fresh = ordered.map(() => newId('r'))
    apply((d) => duplicateRows(d, ordered, fresh).doc)
    setRowPick({ ids: fresh, anchor: fresh[0] ?? null })
  }
  /** 행 밀기: 한 번이 실행 취소 한 번이다. delta 가 null 이면 되돌린다. */
  function shiftRows(ids: string[], delta: number | null) {
    if (viewMode || ids.length === 0) return
    apply((d) => (delta === null ? setRowShift(d, ids, 0) : shiftRowsBy(d, ids, delta)))
  }
  /** 밀기를 적용할 행: 고른 행, 없으면 범위·구간 선택이 걸친 행, 없으면 마지막으로 누른 칸의 행 */
  function shiftTargetIds(): string[] {
    if (rowPick.ids.length) return rowPick.ids
    if (sel) return doc.domains.find((d) => d.id === sel.domainId)?.rows.slice(sel.r0, sel.r1 + 1).map((r) => r.id) ?? []
    if (segSel) return [...new Set(segSel.items.map((i) => i.rowId))]
    return cursor ? [cursor.rowId] : []
  }
  function rowActions(ids: string[]): RowActions {
    return {
      onColor: (c) => vApply((d) => setRowsColor(d, ids, c)),
      onKind: (k) => apply((d) => setRowsKind(d, ids, k)),
      onMove: (dir) => vApply((d) => moveRowsBy(d, ids, dir)),
      onDuplicate: () => duplicateIds(ids),
      onDelete: () => listApply((d) => deleteRows(d, ids)),
      onShift: (delta) => shiftRows(ids, delta),
      onDivider: (where) => {
        const slot = slotAroundRows(doc, ids, where)
        if (!slot) return
        const id = newId('r')
        apply((d) => insertDivider(d, slot.domainId, slot.index, 'solid', id, slot.group).doc)
        setRowPick({ ids: [id], anchor: id })
      },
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
      'ctx.t.group',
      groupMenuItems({
        collapsed: g.collapsed,
        act: {
          toggle: () => vApply((d) => setGroupCollapsed(d, gid, !g.collapsed)),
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
      if (tool === 'link' && nearestAnchorIn(layout, local(e).x, local(e).y, 9)) return
      e.stopPropagation()
      if (tool === 'painter') return paintOne({ kind: 'dimension', id })
      if (tool === 'markup') return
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
        'ctx.t.dim',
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
    if (tool === 'markup') {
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
    if (isEditableTarget(e.target)) return
    e.preventDefault()
    e.stopPropagation()
    const ids = rowPick.ids.includes(id) ? rowPick.ids : [id]
    if (ids !== rowPick.ids) setRowPick({ ids, anchor: id })
    const x = e.clientX
    const y = e.clientY
    const single = ids.length === 1 ? findRow(doc, id)?.row : undefined
    const dividerStyles = ids.map((rid) => findRow(doc, rid)?.row.divider?.style ?? 'solid')
    const busRows = ids.map((rid) => findRow(doc, rid)?.row).filter((r): r is NonNullable<typeof r> => !!r && r.kind === 'bus')
    setMenu({
      x,
      y,
      items: rowMenuItems({
        count: ids.length,
        canUp: canMoveRows(doc, ids, -1),
        canDown: canMoveRows(doc, ids, 1),
        actions: rowActions(ids),
        onColor: () => setBulkColor({ x, y, ids }),
        onGroup: () => doGroup(ids),
        kind: single?.kind,
        shifted: ids.some((rid) => rowShift(findRow(doc, rid)?.row ?? {}) !== 0),
        onRename: single ? () => startRename(id) : undefined,
        extra: ids.every((rid) => findRow(doc, rid)?.row.kind === 'divider') ? dividerStyleEntries({ current: dividerStyles.every((st) => st === dividerStyles[0]) ? dividerStyles[0] : null, keyPrefix: 'dstyle', onPick: (st) => apply((d) => ids.reduce((acc, rid) => setDivider(acc, rid, { style: st }), d)) }) : single?.kind === 'clock' ? [{ key: 'clock-settings', icon: SlidersHorizontal, label: tr('cm.clockSettings'), onSelect: () => setPop({ kind: 'type', rowId: id, x, y }) }] : busRows.length === ids.length ? busViewMenuItems({
          analog: busRows.every((r) => r.analog?.mode === 'step') ? 'step' : busRows.every((r) => r.analog?.mode === 'interp') ? 'interp' : null,
          colorByValue: busRows.every((r) => r.colorByValue === true),
          onAnalog: (m) => vApply((d) => ids.reduce((acc, rid) => setRowAnalog(acc, rid, m === null ? null : { mode: m }), d)),
          onColorByValue: () => {
            const on = !busRows.every((r) => r.colorByValue === true)
            vApply((d) => ids.reduce((acc, rid) => setRowColorByValue(acc, rid, on), d))
          },
          onNames: () => setMapDialog({ initial: busRows.find((r) => r.valueMap)?.valueMap ?? null }),
          radix: busRows.every((r) => r.radix === busRows[0]!.radix) ? (busRows[0]!.radix ?? null) : null,
          onRadix: (rx) => vApply((d) => busRows.reduce((acc, r) => setBusRadix(acc, r.id, rx), d)),
        }) : undefined,
      }),
      target: 'ctx.t.row',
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
    // x is in content coordinates; the handlers add the scroll position back
    const fake = (x: number, y: number) =>
      ({ clientX: svg.left + x - nav.leftNow(), clientY: svg.top + y, preventDefault() {}, stopPropagation() {} }) as unknown as React.MouseEvent<SVGSVGElement>
    if (selectedArrow) {
      const arrow = doc.arrows.find((a) => a.id === selectedArrow)
      const p1 = arrow && anchorPoint(layout, arrow.from)
      const p2 = arrow && anchorPoint(layout, arrow.to)
      if (arrow && p1 && p2) {
        const g = arrowGeom(p1, p2, arrow.shape === 'curve', { bend: arrow.bend, labelAt: arrow.labelAt })
        arrowHandlers.onContextMenu(arrow.id, fake(g.label.x, g.label.y))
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
    const region = selRegion ? (doc.regions ?? []).find((r) => r.id === selRegion) : undefined
    if (region) {
      const head = layout.items.find((i) => i.kind === 'header')
      if (head) {
        const mid = Math.max(region.t0 * layout.pxPerNs, nav.leftNow()) / 2 + Math.min(region.t1 * layout.pxPerNs, nav.leftNow() + nav.viewW) / 2
        onContextMenu(fake(mid, head.y + head.h / 2))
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
      if (!isMenuKey || isEditableTarget(e.target) || document.querySelector('[role="dialog"]')) return
      // 버튼이나 탭처럼 초점이 있는 요소는 웹뷰가 contextmenu 이벤트를 따로 보낸다
      if ((e.target as HTMLElement | null)?.closest?.('button, [role="tab"], a')) return
      if (kbMenuRef.current()) e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {})
  keyRef.current = (e) => {
    const t = e.target as HTMLElement | null
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return
    // an open dialog owns the keyboard
    if (document.querySelector('[role="dialog"]')) return
    if (tool === 'markup') return
    const k = e.key.toLowerCase()
    // Enter and Space press the focused button or menu item
    if ((k === 'enter' || k === ' ') && t?.closest?.('button, a[href], [role^="menuitem"], [role="tab"]')) return
    // markers and regions are view actions: they work in view mode too
    if (!e.ctrlKey && !e.metaKey && !e.altKey && !zoomBox) {
      const picked = selMarker ?? selRegion
      if (picked && (k === 'delete' || k === 'backspace')) {
        const mk = selMarker
        const rg = selRegion
        vApply((d) => (mk ? deleteMarker(d, mk) : rg ? deleteRegion(d, rg) : d))
        pickRange(null, null)
        e.preventDefault()
        return
      }
      if (picked && k === 'f2') {
        if (selMarker) openRangeEdit('marker', selMarker, (doc.markers.find((m) => m.id === selMarker)?.t ?? 0) * layout.pxPerNs)
        else {
          const r = (doc.regions ?? []).find((q) => q.id === selRegion)
          if (r) openRangeEdit('region', r.id, ((r.t0 + r.t1) / 2) * layout.pxPerNs)
        }
        e.preventDefault()
        return
      }
      if (matches('tool.marker', e)) {
        const base = doc.domains[0]
        const t = lastT.current ?? (nav.leftNow() + nav.viewW / 2) / layout.pxPerNs
        const id = newId('m')
        const at = snapTimeTo(t, snapOpts(base?.id ?? '', false))
        vApply((d) => addMarker(d, at, id))
        pickRange('marker', id)
        e.preventDefault()
        return
      }
    }
    if (viewMode && !viewModeKeyOk(e, k)) return
    const hasCells = sel !== null || segSel !== null
    const arrow = k === 'arrowleft' || k === 'arrowright' || k === 'arrowup' || k === 'arrowdown'
    const canMove = tool === 'draw' || tool === 'select'
    // 이동과 확대: 선택이 없을 때 ←/→ 이동, +/- 확대와 축소, Home/End 처음과 끝, Alt+←/→ 이전·다음 확대 상태
    const cursorArrow = arrow && canMove && (hasCells || cursor !== null) && !e.altKey
    if (!e.ctrlKey && !e.metaKey && !cursorArrow) {
      const v = navApiRef.current
      let used = true
      if (e.altKey) {
        // Alt+Shift+←/→ 는 행 밀기다
        if (e.shiftKey) used = false
        else if (e.key === 'ArrowLeft') v.back()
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
      if (e.altKey) return
      if (matches('edit.insertPaste', e) && clip) doPaste(undefined, 'insert')
      else if (matches('edit.copy', e) && (hasCells || rowPick.ids.length)) doCopy()
      else if (matches('edit.cut', e) && (hasCells || rowPick.ids.length)) doCut()
      else if (matches('edit.paste', e) && clip) doPaste()
      else if (matches('edit.selectAll', e)) selectAll()
      else if (matches('edit.duplicate', e)) doDuplicate()
      else if (matches('edit.group', e)) doGroup()
      else if (arrow && canMove && !e.shiftKey) moveCursor(k === 'arrowleft' ? -1 : k === 'arrowright' ? 1 : 0, k === 'arrowup' ? -1 : k === 'arrowdown' ? 1 : 0, false, true)
      else return
      e.preventDefault()
      return
    }
    if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && (k === 'arrowleft' || k === 'arrowright')) {
      const ids = shiftTargetIds()
      if (ids.length) {
        shiftRows(ids, k === 'arrowleft' ? -0.5 : 0.5)
        e.preventDefault()
      }
      return
    }
    if (e.altKey) return
    if (selGap && !viewMode && (k === 'delete' || k === 'backspace')) {
      const g = selGap
      apply((d) => removeGapById(d, g.domainId, g.id))
      setSelGap(null)
      e.preventDefault()
      return
    }
    if (k === 'escape' && gapPlace) {
      setGapPlace(false)
      setGapGhost(null)
      e.preventDefault()
      return
    }
    if (selDim && (k === 'delete' || k === 'backspace')) {
      const id = selDim
      apply((d) => deleteDim(d, id))
      setSelDim(null)
      e.preventDefault()
      return
    }
    if (k === 'escape') {
      changeSel(null)
      pickRange(null, null)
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
    else if (matches('edit.invert', e)) doInvert()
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
      if (tool === 'link' && nearestAnchorIn(layout, local(e).x, local(e).y, 9)) return
      e.stopPropagation()
      if (tool === 'painter') return paintOne({ kind: 'arrow', id })
      if (tool === 'markup') return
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
        'ctx.t.arrow',
        arrowMenuItems({
          curved: arrow.shape === 'curve',
          act: {
            editLabel: () => openLabelEdit(id),
            toggleShape: () => apply((d) => updateArrow(d, id, { shape: arrow.shape === 'curve' ? 'straight' : 'curve' })),
            resetLabel: arrow.labelAt ? () => apply((d) => updateArrow(d, id, { labelAt: null })) : undefined,
            delete: () => apply((d) => deleteArrow(d, id)),
          },
        }),
      )
    },
  }

  /** 화살표 고치기: 레이블 옮기기, 곡선 굽히기, 끝점 옮기기. 끌어서 미리 보고 놓을 때 실행 취소 한 번으로 적용한다. */
  function startArrowEdit(kind: 'label' | 'bend' | 'from' | 'to', id: string, e: ReactPointerEvent) {
    if (e.button !== 0 || viewMode) return
    e.stopPropagation()
    e.preventDefault()
    const arrow = doc.arrows.find((a) => a.id === id)
    if (!arrow) return
    onSelectArrow(id)
    changeSel(null)
    setSelDim(null)
    const lay = layout
    const p1 = anchorPoint(lay, arrow.from)
    const p2 = anchorPoint(lay, arrow.to)
    if (!p1 || !p2) return
    // 굽힘 손잡이가 레이블을 피해 곡선 가운데에서 비켜 있으면, 끄는 점과 곡선 가운데의 어긋남을 맞춘다
    const g0 = arrowGeom(p1, p2, arrow.shape === 'curve', { bend: arrow.bend, labelAt: arrow.labelAt })
    const hp = arrowHandlePoint(g0, p1, p2, arrow.label ? Math.ceil(textWidthEst(arrow.label, FS.sm)) + 12 : null)
    const grab = kind === 'bend' ? { x: hp.x - g0.mid.x, y: hp.y - g0.mid.y } : { x: 0, y: 0 }
    readoutRef.current?.show(0, 0, null)
    const start = local(e)
    const snapAnchors = kind === 'from' || kind === 'to' ? allAnchors(lay, win) : []
    const startLabelAt = arrow.labelAt ?? { u: 0, v: 0 }
    let patch: ArrowPatch | null = null
    let moved = false
    const move = (ev: PointerEvent) => {
      const p = local(ev)
      if (!moved && Math.hypot(p.x - start.x, p.y - start.y) < 3) return
      moved = true
      if (kind === 'label') {
        const d = vectorToChord(p1, p2, { x: p.x - start.x, y: p.y - start.y })
        patch = d ? { labelAt: { u: startLabelAt.u + d.u, v: startLabelAt.v + d.v } } : null
      } else if (kind === 'bend') {
        const vx = p.x - grab.x - (p1.x + p2.x) / 2
        const vy = p.y - grab.y - (p1.y + p2.y) / 2
        const off = vectorToChord(p1, p2, { x: vx, y: vy })
        patch = off ? (Math.hypot(vx, vy) < 3 ? { shape: 'straight', bend: null } : { shape: 'curve', bend: off }) : null
      } else {
        const near = nearestAnchor(snapAnchors, p.x, p.y, SNAP + 2)
        setHoverAnchor(near)
        patch = near ? { [kind]: { rowId: near.rowId, b: near.b } } : null
        setArrowGhost(near ? null : { from: kind === 'from' ? p2 : p1, to: p, end: kind })
      }
      setArrowEdit({ id, patch: patch ?? {} })
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      setArrowEdit(null)
      setArrowGhost(null)
      setHoverAnchor(null)
      const p = patch
      if (!moved || !p) return
      if ('from' in p || 'to' in p) apply((d) => setArrowEnds(d, id, { from: p.from, to: p.to }))
      else apply((d) => updateArrow(d, id, p))
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }
  const arrowEditHandlers = {
    ...arrowHandlers,
    onLabelDown: (id: string, e: ReactPointerEvent) => (tool === 'painter' || tool === 'markup' ? arrowHandlers.onDown(id, e) : startArrowEdit('label', id, e)),
    onBendDown: (id: string, e: ReactPointerEvent) => startArrowEdit('bend', id, e),
    onBendDouble: (id: string, e: React.MouseEvent) => {
      e.stopPropagation()
      apply((d) => updateArrow(d, id, { shape: 'straight', bend: null }))
    },
    onEndDown: (id: string, end: 'from' | 'to', e: ReactPointerEvent) => startArrowEdit(end, id, e),
  }

  function openLabelEdit(id: string) {
    const arrow = doc.arrows.find((a) => a.id === id)
    if (!arrow) return
    const p1 = anchorPoint(layout, arrow.from)
    const p2 = anchorPoint(layout, arrow.to)
    if (!p1 || !p2) return
    const g = arrowGeom(p1, p2, arrow.shape === 'curve', { bend: arrow.bend, labelAt: arrow.labelAt })
    setLabelEdit({ arrowId: id, x: g.label.x, y: g.label.y })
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

  /** a row drag that was taken away moves nothing */
  function cancelDrag() {
    setDrag(null)
  }

  function endDrag() {
    if (!drag) return
    const d0 = drag
    setDrag(null)
    if (d0.isGroup) vApply((d) => moveGroup(d, d0.rowId, d0.target, d0.group))
    else vApply((d) => moveRow(d, d0.rowId, d0.target, d0.group))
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
    if (preset !== 'divider') setEditName(id)
    else setRowPick({ ids: [id], anchor: id })
  }
  /** The compact add-row menu of the plus between two rows: signal, bus, text, clock, then a divider (solid). */
  function addRowMenu(anchor: { left: number; bottom: number }, domainId: string, index: number, group?: string | null) {
    showMenu(anchor.left, anchor.bottom + 4, 'ctx.t.row', addRowMenuItems({ onAdd: (preset) => insertAt(domainId, index, preset, group) }))
  }

  // 편집기가 바뀐 문서에서 사라진 행을 가리키면 닫는다
  useEffect(() => {
    if (busEdit && !itemById(layout, busEdit.rowId)) setBusEdit(null)
    if (labelEdit && !doc.arrows.some((a) => a.id === labelEdit.arrowId)) setLabelEdit(null)
  }, [layout, doc.arrows, busEdit, labelEdit])

  /* ── 그리기 ── */
  /** Hover and selection tint of divider rows: the full hit box, at least 24px tall. */
  const dividerTints = layout.items.flatMap((it) => {
    if (it.kind !== 'row' || it.row.kind !== 'divider') return []
    const picked = pickedSet.has(it.id)
    if (!picked && hoverDiv !== it.id) return []
    const box = dividerHitBox(it.y, it.h)
    return [{ id: it.id, y: box.y, h: box.h, picked, blank: (it.row.divider?.style ?? 'solid') === 'blank' }]
  })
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
  const hoverRect = hoverCell && !busSel && !busEdit && !hoverBus?.ref && !markupOn ? cellRect(hoverCell) : null
  /** 고른 칸 범위의 상자. 행마다 밀기가 다르면 행마다 제 칸 자리에 따로 그린다. */
  /** 이름 열 배지: 폭 칸("1", "[7:0]")과 종류 칸("bit", "hex", "text", "÷2") */
  function badgeCells(row: SignalRow): { w: string; t: string } {
    if (row.kind === 'bit') return { w: '1', t: tr('row.bitChip') }
    if (row.kind === 'bus') return { w: `[${row.width - 1}:0]`, t: row.radix ?? tr('row.busChip') }
    if (row.kind === 'text') return { w: '', t: tr('row.textChip') }
    return { w: '', t: row.kind === 'clock' ? clockChipText(row.clock) : '' }
  }
  const badgeCols = useMemo(() => {
    let w = 0
    let t = 0
    for (const d of doc.domains) {
      for (const r of d.rows) {
        if (r.kind === 'divider') continue
        const c = badgeCells(r)
        w = Math.max(w, c.w.length)
        t = Math.max(t, c.t.length)
      }
    }
    // 숫자 한 글자 약 7px, 한글은 두 칸. 안쪽 여백 12px.
    return { w: w ? Math.ceil(w * 7 + 12) : 0, t: t ? Math.ceil(t * 7.6 + 12) : 0 }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc])
  const selRects = (() => {
    if (!sel) return []
    const band = bandOf(layout, sel.domainId)
    if (!band) return []
    const dom = doc.domains.find((d) => d.id === sel.domainId)
    const chosen = dom ? dom.rows.slice(sel.r0, sel.r1 + 1) : []
    const dxs = chosen.map((r) => rowShiftPx(r, band.slotW))
    const w = (sel.s1 - sel.s0) * band.slotW
    if (dxs.every((d) => d === dxs[0])) {
      const top = rowSpanY(layout, sel.domainId, sel.r0)
      const bottom = rowSpanY(layout, sel.domainId, sel.r1)
      if (!top || !bottom) return []
      return [{ key: 'all', x: sel.s0 * band.slotW + (dxs[0] ?? 0), y: top.y, w, h: bottom.y + bottom.h - top.y }]
    }
    return chosen.flatMap((r, i) => {
      const it = itemById(layout, r.id)
      return it ? [{ key: r.id, x: sel.s0 * band.slotW + dxs[i]!, y: it.y, w, h: it.h }] : []
    })
  })()
  const culled = useMemo(() => cullByX(doc, layout, win, [selectedArrow, selDim]), [doc, layout, win, selectedArrow, selDim])
  // 끌고 있는 화살표는 미리 보이는 모양으로 그린다
  const arrowsShown = useMemo(() => {
    if (!arrowEdit) return culled
    const { id, patch } = arrowEdit
    return { ...culled, arrows: culled.arrows.map((a) => {
      if (a.id !== id) return a
      const next = { ...a, ...patch } as typeof a & { bend?: ArrowOffset | null; labelAt?: ArrowOffset | null }
      if (next.bend == null) delete next.bend
      if (next.labelAt == null) delete next.labelAt
      return next as typeof a
    }) }
  }, [culled, arrowEdit])
  const segRects = (segSel?.items ?? []).flatMap((i) => {
    const r = cellRect({ rowId: i.rowId, domainId: segSel!.domainId, start: i.start, end: i.end })
    return r ? [{ key: `${i.rowId}:${i.start}:${i.end}`, ...r, d: segOutline(i), dx: rowDx(i.rowId) }] : []
  })
  /** 고른 구간 상자의 윤곽(육각형·둥근 상자 그대로). 모양을 못 구하면 null 이고 사각형으로 그린다. */
  function segOutline(i: { rowId: string; start: number; end: number }): string | null {
    const it = itemById(layout, i.rowId)
    const band = bandOf(layout, segSel!.domainId)
    if (!it || it.kind !== 'row' || !band || !isSegRow(it.row.kind)) return null
    const row = it.row
    const text = row.kind === 'text'
    const { top, bottom } = waveBox(it.y, it.h, layout.rowH)
    // only the cells around the box are read, not the whole row
    const sh = busBoxAtBy((k) => valueAt(row, k), band.slots, i.start, band.slotW, top, bottom, edgeStyle, { style: rowStyleOf(row), text, breaks: row.breaks })
    return sh && (sh.kind === 'data' || sh.kind === 'x') ? sh.d : null
  }
  const hoverSegRect =
    hoverBus?.ref && !busSel && !busEdit && !segGesture.current
      ? cellRect({ rowId: hoverBus.ref.rowId, domainId: itemById(layout, hoverBus.ref.rowId)?.domain.id ?? '', start: hoverBus.ref.start, end: hoverBus.ref.end })
      : null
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
    <>
    <div
      className={`wave-scroll tool-${tool}${viewMode ? ' view-mode' : ''}${isDump ? ' dump-doc' : ''}${markupOn ? ' markup-on' : ''}${hoverBus ? ` hz-${hoverBus.zone}` : ''}${painterFmt ? ' painter-armed' : ''}${connect ? ' connecting' : ''}${hoverAnchor ? ' on-anchor' : ''}${rulerHover && !rulerHover.marker ? ' on-ruler' : ''}${rangeHover ? (rangeHover.kind === 'marker' || rangeHover.zone !== 'move' ? ' rh-resize' : ' rh-grab') : ''}${rangeDrag.current ? (rangeDrag.current.kind === 'region' && rangeDrag.current.mode === 'move' ? ' dragging-grab' : ' dragging-resize') : ''}${zoomBox ? ' zoom-box-on' : ''}${gapPlace ? ' gap-place' : hoverGap || gapDrag.current ? ' gap-hover' : ''}`}
      ref={scrollRef}
      onContextMenu={onCanvasMenu}
    >
      <div className="edit-overlay edit-overlay-top">
        <FindBar find={find} width={NAME_W} />
        {markupOn && <MarkupBar host={markupHost ?? null} tools={markupTools} doc={doc} layout={layout} apply={vApply} begin={vBegin} end={vEnd} onDone={finishMarkup} />}
      </div>
      <div className="wave-inner" style={{ width: NAME_W + svgW, height: layout.height + endPad + bulkPad }} onPointerDown={(e) => e.button === 0 && e.target === e.currentTarget && tool !== 'painter' && !zoomBox && clearAllSelection()}>
        {/* 이름 열 — 가로 스크롤해도 왼쪽에 붙어 있다 */}
        <div
          className={`name-col${find.open && find.filter ? ' find-filter' : ''}`}
          ref={nameColRef}
          style={{ height: layout.height + endPad + bulkPad, width: NAME_W, flexBasis: NAME_W, '--bw': `${badgeCols.w}px`, '--bt': `${badgeCols.t}px` } as React.CSSProperties}
          onPointerDown={(e) => e.button === 0 && e.target === e.currentTarget && tool !== 'painter' && !zoomBox && clearAllSelection()}
        >
          {layout.bands.map((b) => (
            <div key={`blk:${b.domain.id}`} className="nm-block" style={{ top: b.top, height: b.bottom - b.top }} />
          ))}
          {layout.items.map((it) => {
            if (it.kind === 'header') {
              return (
                <div key={it.id} className="nm-head" data-domain={it.domain.id} style={{ top: it.y, height: it.h }} onContextMenu={(e) => (isDump ? e.preventDefault() : onDomainMenu(e, it.domain.id))}>
                  {isDump ? (
                    <>
                      <span className="nm-domain" title={doc.dump!.name}>{it.domain.name}</span>
                      <span className="nm-span">{formatTime(doc.dump!.end - doc.dump!.start, doc.dump!.tick)}</span>
                    </>
                  ) : (
                  <>
                  <InlineText
                    className="nm-domain"
                    value={it.domain.name}
                    title={tr('domain.renameTip')}
                    editing={editDomain === it.domain.id}
                    onEditingChange={(v) => !v && setEditDomain(null)}
                    onCommit={(v) => v && apply((d) => updateDomain(d, it.domain.id, { name: v }))}
                  />
                  <PeriodField
                    period={it.domain.period}
                    periodUnit={it.domain.periodUnit}
                    clocked={hasClock(it.domain)}
                    onChange={(c) => apply((d) => updateDomain(d, it.domain.id, c))}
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
                  </>
                  )}
                </div>
              )
            }
            if (it.kind === 'clock') {
              return (
                <div key={it.id} className="nm-row nm-clock" data-domain={it.domain.id} style={{ top: it.y, height: it.h }} onContextMenu={(e) => onClockMenu(e, it.domain.id)}>
                  <ClockGlyph />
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
                    <Plus size={12} weight="bold" /> {tr('bulk.signal')}
                  </button>
                  <button type="button" title={tr('domain.addBusTip')} onClick={() => insertAt(it.domain.id, 0, 'bus')}>
                    <Plus size={12} weight="bold" /> {tr('bulk.bus')}
                  </button>
                </div>
              )
            }
            const row = it.row
            return (
              <div
                key={it.id}
                className={`nm-row${row.kind === 'divider' ? ' nm-divider' : ''}${drag?.rowId === it.id ? ' nm-dragging' : ''}${it.depth ? ' nm-grouped' : ''}${row.kind === 'divider' && hoverDiv === it.id ? ' nm-hot' : ''}${rowMarks(it.id)}`}
                data-dstyle={row.kind === 'divider' ? (row.divider?.style ?? 'solid') : undefined}
                style={{ top: it.y, height: it.h, '--depth': it.depth ?? 0, ...(row.kind === 'divider' && row.color ? { '--divc': screenRowColor(row.color) } : {}) } as React.CSSProperties}
                onClickCapture={(e) => onRowClick(e, it.id)}
                onMouseEnter={row.kind === 'divider' ? () => setHoverDiv(it.id) : undefined}
                onMouseLeave={row.kind === 'divider' ? () => setHoverDiv((cur) => (cur === it.id ? null : cur)) : undefined}
                onDoubleClick={() => tool !== 'painter' && setRowPick({ ids: [it.id], anchor: it.id })}
                onContextMenu={(e) => onRowMenu(e, it.id)}
              >
                <span
                  className="nm-handle"
                  title={tr('row.dragTip')}
                  onPointerDown={(e) => startDrag(e, it.id, it.domain.id, it.index)}
                  onPointerMove={moveDrag}
                  onPointerUp={endDrag}
                  onPointerCancel={cancelDrag}
                  onLostPointerCapture={cancelDrag}
                >
                  <DotsSixVertical size={14} weight="bold" />
                </span>
                {row.kind !== 'divider' && <button
                  type="button"
                  className="nm-color"
                  title={tr('row.colorTip')}
                  style={{ background: screenRowColor(row.color) ?? 'var(--wave)' }}
                  onClick={(e) => {
                    const r = e.currentTarget.getBoundingClientRect()
                    setPop({ kind: 'color', rowId: row.id, x: r.left, y: r.bottom + 4 })
                  }}
                />}
                {row.kind !== 'divider' && (
                  <span className="nm-kind">
                    {/* 폭 칸과 종류 칸은 문서에서 가장 긴 글자에 맞춘 고정 폭이라 모든 행에서 세로로 줄이 맞는다 */}
                    {[badgeCells(row).w, badgeCells(row).t].map((text, i) => (
                      <button
                        key={i}
                        type="button"
                        className={i === 0 ? 'nm-kw' : 'nm-kt'}
                        title={tr('row.kindTip')}
                        onClick={(e) => {
                          const r = e.currentTarget.getBoundingClientRect()
                          setPop({ kind: 'type', rowId: row.id, x: r.left, y: r.bottom + 4 })
                        }}
                      >
                        {text}
                      </button>
                    ))}
                  </span>
                )}
                <InlineText
                  className="nm-name"
                  startOn="dblclick"
                  title={tr('ed.row.renameTip')}
                  value={row.name}
                  placeholder={row.kind === 'divider' ? tr('divider.labelPlaceholder') : tr('row.namePlaceholder')}
                  editing={editName === row.id}
                  onEditingChange={(v) => !v && setEditName(null)}
                  onCommit={(v) => apply((d) => updateRow(d, row.id, { name: v }))}
                  onEnter={() => {
                    // 마지막 행에서 Enter 를 치면 같은 종류의 행을 이어서 추가한다
                    if (it.index === it.domain.rows.length - 1) insertAt(it.domain.id, it.index + 1, row.kind, row.group ?? null)
                  }}
                />
                {row.kind === 'divider' && <span className="nm-divline" aria-hidden />}
                <button type="button" className="icon-btn nm-del" title={tr('row.deleteTip')} onClick={() => listApply((d) => deleteRow(d, row.id))}>
                  <Trash size={13} />
                </button>
                {analogOf(row) && <AnalogAxis row={row} layout={layout} domainId={it.domain.id} win={win} />}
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
                onPointerCancel={cancelDrag}
                onLostPointerCapture={cancelDrag}
              >
                <DotsSixVertical size={14} weight="bold" />
              </span>
              <button
                type="button"
                className="nm-chev"
                aria-expanded={!g.collapsed}
                title={g.collapsed ? tr('group.expandTip') : tr('group.collapseTip')}
                onClick={() => vApply((d) => setGroupCollapsed(d, g.group.id, !g.collapsed))}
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

          {!drag && !isDump &&
            zones.map((z) => (
              <div
                key={`${z.domainId}:${z.index}:${z.y}`}
                className={`ins-zone${z.index === 0 ? ' first' : ''}`}
                style={{ top: z.y - 6 }}
                onMouseEnter={() => setInsertHover(z)}
                onMouseLeave={() => setInsertHover(null)}
                onClick={(e) => addRowMenu(e.currentTarget.getBoundingClientRect(), z.domainId, z.index, z.group)}
              >
                <button
                  type="button"
                  className="ins-plus"
                  title={tr('add.rowTip')}
                  aria-label={tr('add.rowTip')}
                  aria-haspopup="menu"
                  onClick={(e) => {
                    e.stopPropagation()
                    addRowMenu(e.currentTarget.getBoundingClientRect(), z.domainId, z.index, z.group)
                  }}
                >
                  <Plus size={12} weight="bold" />
                </button>
              </div>
            ))}

          {insertHover && <div className="ins-line-name" style={{ top: insertHover.y - 1 }} />}
          {drag && <div className="ins-line-name" style={{ top: drag.y - 1 }} />}

          {isDump ? (
            <div className="add-chips" role="group" ref={chipsRef} style={{ top: chipsTop }}>
              <button
                type="button"
                className="add-chip"
                title={tr('vcd.addSignalTip')}
                disabled={!onPickSignals}
                onClick={(ev) => {
                  const r = ev.currentTarget.getBoundingClientRect()
                  onPickSignals?.({ x: r.left, y: r.bottom + 4 })
                }}
              >
                <Plus size={12} weight="bold" /> {tr('bulk.signal')}
              </button>
            </div>
          ) : (
          <div className="add-split" role="group" ref={chipsRef} style={{ top: chipsTop }}>
            <button type="button" className="add-split-main" title={tr('domain.addSignalTip')} onClick={() => addRowAfterSelection('bit')}>
              <Plus size={12} weight="bold" /> {tr('bulk.signal')}
            </button>
            <button
              type="button"
              className="add-split-caret"
              title={tr('add.moreTip')}
              aria-label={tr('add.moreTip')}
              aria-haspopup="menu"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect()
                showMenu(r.left, r.bottom + 4, 'ctx.t.row', addRowMenuItems({ withSignal: false, onAdd: addRowAfterSelection }))
              }}
            >
              <CaretDown size={12} weight="bold" />
            </button>
          </div>
          )}
          {!isDump && <button type="button" className="add-domain" style={{ top: layout.height + BLOCK_GAP }} onClick={() => apply(addDomain)}>
            <Plus size={12} weight="bold" /> {tr('domain.add')}
          </button>}
          <NameSplitter
            width={NAME_W}
            nameCol={nameColRef}
            names={doc.domains.flatMap((d) => d.rows.map((r) => r.name))}
            begin={vBegin}
            end={vEnd}
            onChange={(w) => vApply((d) => setNameWidth(d, w))}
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
          onPointerCancel={abortDrag}
          onLostPointerCapture={(e) => e.target === e.currentTarget && abortDrag()}
          onPointerLeave={onPointerLeave}
          onContextMenu={onContextMenu}
          onDoubleClick={onDoubleClick}
        >
          <WaveDefs pal={SCREEN_PAL} prefix="wf" />
          {layout.bands.map((b) => (
            <g key={`blk:${b.domain.id}`} className="blk-bg" pointerEvents="none">
              <rect x={0} y={b.top} width={nav.viewW} height={b.bottom - b.top} />
              <line x1={0} x2={nav.viewW} y1={b.top + 0.5} y2={b.top + 0.5} />
              <line x1={0} x2={nav.viewW} y1={b.bottom - 0.5} y2={b.bottom - 0.5} />
            </g>
          ))}
          {dividerTints.map((d) => (
            <rect key={d.id} className={`div-tint${d.picked ? ' picked' : ''}${d.blank ? ' blank' : ''}`} x={0} y={d.y} width={nav.viewW} height={d.h} rx={4} pointerEvents="none" />
          ))}
          <clipPath id="wf-view-clip">
            <rect x={0} y={-60} width={nav.viewW} height={layout.height + 120} />
          </clipPath>
          <g clipPath="url(#wf-view-clip)">
          <g ref={nav.viewG} transform={`translate(${-nav.leftNow()} 0)`}>
          <RegionsBody regions={doc.regions ?? []} layout={layout} pal={SCREEN_PAL} selectedId={selRegion} hoverId={rangeHover?.kind === 'region' ? rangeHover.id : null} win={win} part="body" />
          <WaveWindow doc={previewDoc ?? doc} layout={shownLayout} pal={SCREEN_PAL} prefix="wf" showHalf={grain === 'half'} win={win} feeds={feeds} live />
          <GapsBody layout={shownLayout} pal={SCREEN_PAL} win={win} />
          {layoutGaps(layout)
            .filter((s) => s.id === hoverGap || s.id === selGap?.id)
            .map((s) => (
              <g key={s.id} pointerEvents="none">
                {[s.body, ...(s.head ? [s.head] : [])].map((r, i) => (
                  <rect key={i} className={s.id === selGap?.id ? 'gap-sel' : 'gap-hot'} x={s.x - 7} y={r.y0} width={14} height={r.y1 - r.y0} rx={4} />
                ))}
              </g>
            ))}
          {gapGhost && <rect className="gap-ghost" x={gapGhost.x - 1} y={gapGhost.y0} width={2} height={gapGhost.y1 - gapGhost.y0} />}
          {hoverRect && <rect className="cell-hover" x={hoverRect.x} y={hoverRect.y + 3} width={hoverRect.w} height={hoverRect.h - 6} rx={3} />}
          {busSelRect && <rect className="cell-select" x={busSelRect.x} y={busSelRect.y + 3} width={busSelRect.w} height={busSelRect.h - 6} rx={3} />}
          {hoverSegRect && <rect className="seg-hover" x={hoverSegRect.x} y={hoverSegRect.y + 3} width={hoverSegRect.w} height={hoverSegRect.h - 6} rx={3} />}
          {selRects.map((r) => <rect key={r.key} className="range-select" x={r.x} y={r.y + 1.5} width={r.w} height={r.h - 3} rx={3} />)}
          {segRects.map((r) => (
            <g key={r.key} className="seg-sel" pointerEvents="none">
              {r.d ? <path className="seg-outline" d={r.d} transform={`translate(${r.dx} 0)`} /> : <rect className="seg-outline" x={r.x} y={r.y + 3} width={r.w} height={r.h - 6} rx={3} />}
              {/* 윤곽을 따라 그린 상자는 뾰족한 끝을 가리지 않도록 손잡이를 두지 않는다(끝에 마우스를 올리면 커서가 바뀐다) */}
              {!r.d && [r.x, r.x + r.w].map((hx, i) => (
                <rect key={i} className="seg-handle" x={hx - 3} y={r.y + r.h / 2 - 8} width={6} height={16} rx={3} />
              ))}
            </g>
          ))}
          {pasteRect && <rect key={pasteFlash?.key} className="paste-flash" x={pasteRect.x - 2.5} y={pasteRect.y - 0.5} width={pasteRect.w + 5} height={pasteRect.h + 1} rx={4} />}
          <GroupsBody layout={layout} pal={SCREEN_PAL} win={win} feeds={feeds} />
          <ArrowsBody doc={arrowsShown} layout={layout} pal={SCREEN_PAL} selectedId={selectedArrow} handlers={viewMode || isDump ? arrowHandlers : arrowEditHandlers} />
          {arrowGhost && <ConnectPreview from={arrowGhost.end === 'to' ? arrowGhost.from : arrowGhost.to} to={arrowGhost.end === 'to' ? arrowGhost.to : arrowGhost.from} dim={false} />}
          <DimensionsBody doc={culled} layout={layout} pal={SCREEN_PAL} selectedId={selDim} handlers={dimHandlers} />
          {rulerHover && !rulerHover.marker && <line className="marker-ghost" x1={rulerHover.x} x2={rulerHover.x} y1={0} y2={layout.height} />}
          <RegionsBody regions={doc.regions ?? []} layout={layout} pal={SCREEN_PAL} selectedId={selRegion} hoverId={rangeHover?.kind === 'region' ? rangeHover.id : null} win={win} part="head" />
          <MarkersBody doc={doc} layout={layout} pal={SCREEN_PAL} selectedId={selMarker} hoverId={rangeHover?.kind === 'marker' ? rangeHover.id : null} win={win} live />
          <MarkupLayer doc={doc} layout={layout} active={markupOn} tools={markupTools} apply={vApply} scrollRef={scrollRef} nameW={NAME_W} onMenu={(x, y, items) => showMenu(x, y, 'ctx.t.markup', items)} onDone={finishMarkup} />

          {tool === 'link' &&
            anchors.length <= 2500 &&
            anchors.map((a) => {
              const near = a.rowId === hoverRow || a.rowId === connect?.from.rowId
              return <circle key={`${a.rowId}@${a.b}`} className={near ? 'anchor-dot' : 'anchor-dot anchor-faint'} cx={a.x} cy={a.y} r={near ? 3.5 : 2.5} />
            })}
          {(tool === 'link' || tool === 'draw') && hoverAnchor && (
            <g className="anchor-hover" pointerEvents="none">
              <circle className="anchor-halo" cx={hoverAnchor.x} cy={hoverAnchor.y} r={10} />
              <circle className="anchor-hot" cx={hoverAnchor.x} cy={hoverAnchor.y} r={6} />
            </g>
          )}
          {connect && (
            <ConnectPreview from={connect.from} to={hoverAnchor ?? { x: connect.x, y: connect.y }} dim={connect.dim} />
          )}

          {insertHover && <line className="ins-line" x1={win.x0} x2={win.x1} y1={insertHover.y} y2={insertHover.y} />}
          {drag && <line className="ins-line" x1={win.x0} x2={win.x1} y1={drag.y} y2={drag.y} />}
          {band && <rect className="zoom-band" x={Math.min(band.x0, band.x1)} y={Math.min(band.y0, band.y1)} width={Math.abs(band.x1 - band.x0)} height={Math.abs(band.y1 - band.y0)} />}
          </g>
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
              apply((d) => setSegmentValue(d, cell.rowId, cell.start, cell.end, value))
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

        {rangeEdit && (
          <LabelEditor
            x={rangeEdit.x}
            y={rangeEdit.y}
            wide
            initial={(rangeEdit.kind === 'marker' ? doc.markers.find((m) => m.id === rangeEdit.id)?.label : (doc.regions ?? []).find((r) => r.id === rangeEdit.id)?.label) ?? ''}
            placeholder={tr(rangeEdit.kind === 'marker' ? 'marker.namePlaceholder' : 'vcd.region.namePlaceholder')}
            onDone={(text) => {
              const ed = rangeEdit
              if (text !== null) vApply((d) => (ed.kind === 'marker' ? renameMarker(d, ed.id, text) : updateRegion(d, ed.id, { label: text.trim() })))
              setRangeEdit(null)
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

      {menu && hasPickable(menuEntries(menu.items)) && <ContextMenu x={menu.x} y={menu.y} label={menuLabel(tr(menu.target))} entries={menuEntries(menu.items)} onClose={() => setMenu(null)} />}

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
            vApply((d) => setRowsColor(d, bulkColor.ids, c))
            setBulkColor(null)
          }}
          onClose={() => setBulkColor(null)}
        />
      )}

      <HoverReadout ref={readoutRef} />
      {mapDialog && (
        <ValueMapDialog
          maps={doc.valueMaps ?? []}
          rows={doc.domains.flatMap((d) => d.rows.filter((r) => r.kind === 'bus').map((r) => ({ id: r.id, name: r.name, mapId: r.valueMap ?? null })))}
          initialId={mapDialog.initial}
          onClose={() => setMapDialog(null)}
          onApply={(maps, assign) => {
            setMapDialog(null)
            vApply((d) => setValueMapsAndAssign(d, maps, assign))
          }}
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
                vApply((d) => updateRow(d, popRow.id, { color: null }))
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
                  vApply((d) => updateRow(d, popRow.id, { color: c }))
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
              onChange={(e) => vApply((d) => updateRow(d, popRow.id, { color: e.target.value }))}
            />
          </label>
        </Floating>
      )}

      {pop && popRow && pop.kind === 'type' && (
        <Floating x={pop.x} y={pop.y} onClose={() => setPop(null)} className="pop pop-wide">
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
            <button
              type="button"
              className={popRow.kind === 'text' ? 'on' : ''}
              onClick={() => apply((d) => setRowKind(d, popRow.id, 'text'))}
            >
              {tr('rowType.text')}
            </button>
            <button
              type="button"
              className={popRow.kind === 'clock' ? 'on' : ''}
              onClick={() => apply((d) => setRowKind(d, popRow.id, 'clock'))}
            >
              {tr('rowType.clock')}
            </button>
          </div>
          {popRow.kind === 'clock' && (
            <ClockSettings spec={clockOf(popRow)} cycles={doc.cycles} onChange={(patch) => apply((d) => setClockRow(d, popRow.id, patch))} />
          )}
          {popRow.kind === 'bus' && (
            <>
              <div className="pop-title pop-title-gap">{tr('rowType.valueDisplay')}</div>
              <div className="seg seg-wide seg-radix">
                <button type="button" title={tr('rowType.asTypedTip')} className={!popRow.radix ? 'on' : ''} onClick={() => vApply((d) => setBusRadix(d, popRow.id, null))}>
                  {tr('rowType.asTyped')}
                </button>
                {(['hex', 'dec', 'bin'] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    title={tr(`radix.${r}.tip`)}
                    className={popRow.radix === r ? 'on' : ''}
                    onClick={() => vApply((d) => setBusRadix(d, popRow.id, r))}
                  >
                    {r}
                  </button>
                ))}
              </div>
            </>
          )}
          {popRow.kind !== 'text' && <BitsField value={popRow.kind === 'bit' ? 1 : popRow.width} onCommit={(n) => apply((d) => setRowBits(d, popRow.id, n))} />}
          {popRow.kind !== 'bit' && <RowStylePanel row={popRow} apply={apply} />}
        </Floating>
      )}
    </div>
    {overview ? <Overview doc={doc} api={nav.api} nameW={NAME_W} feeds={feeds} /> : <RangeChip api={nav.api} />}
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

/** Min and max of a chart row, small, at the left edge of the wave (the right edge of its name cell). */
function AnalogAxis({ row, layout, domainId, win }: { row: SignalRow; layout: Layout; domainId: string; win: { x0: number; x1: number } }) {
  const band = layout.bands.find((b) => b.domain.id === domainId)
  if (!band) return null
  const ch = rowChart(row, band.slots, band.slotW, win.x0, win.x1)
  if (!ch || !ch.range) return null
  const signed = ch.spec.signed === true
  const lo = ch.range.min
  const hi = ch.range.max
  // a flat series is drawn on a widened scale; the labels show the real value
  const flat = ch.range.flat === true
  const text = (v: number) => formatAxis(v, row.radix, row.width, signed)
  return (
    <span className="nm-axis" aria-hidden="true">
      <span>{text(flat ? (lo + hi) / 2 : hi)}</span>
      <span>{flat ? '' : text(lo)}</span>
    </span>
  )
}
