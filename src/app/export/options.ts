/**
 * 이미지 내보내기 옵션과 그 계산. React 를 모른다.
 * 범위 자르기, 행 거르기, 배율·여백 계산이 여기 있고 단위 시험이 따라붙는다.
 */
import {
  type Anchor,
  type Domain,
  type DumpInfo,
  type SignalRow,
  type WaveDoc,
  baseDomain,
  clockRowId,
  duration,
  normalizeClock,
  rowValues,
  slotCount,
  withRowValues,
} from '../../core/model'
import { repairGroups } from '../../core/groups'

import { type ExportStyleId, isStyleId } from './styles'
import { loadImageTheme } from '../shell/settings'
export type { ExportStyleId }
export type ExportFormat = 'png' | 'svg'
export type RulerMode = 'off' | 'cycle' | 'time'
export type EdgeChoice = 'auto' | 'square' | 'slope'
export type DumpSpan = 'visible' | 'all' | 'custom'

export interface ExportOptions {
  format: ExportFormat
  style: ExportStyleId
  scale: 1 | 2 | 3
  transparent: boolean
  /** 그림 둘레 여백(px) */
  padding: number
  ruler: RulerMode
  grid: boolean
  names: boolean
  edge: EdgeChoice
  /** 사이클 범위(눈금에 보이는 번호, 양끝 포함). null 이면 처음부터 끝까지 */
  from: number | null
  to: number | null
  selectedOnly: boolean
  title: string
  caption: string
  /** 한 사이클의 가로 px. null 이면 화면 확대와 같게 */
  cycleW: number | null
  /** 마크업(도형, 펜, 글자 상자)을 그림에 넣는다. 기본은 켬이고 고른 값을 기억한다. */
  markup: boolean
  /** Dump tabs only: which stretch of time. 'visible' is what the screen shows, 'custom' uses tFrom/tTo. */
  span: DumpSpan
  /** Dump tabs only: custom window in ns from the start of the dump (null: the start / the end) */
  tFrom: number | null
  tTo: number | null
  /** Dump tabs only: width of the whole image in px. null: twice the screen's wave width plus the name column. */
  imgW: number | null
}

export const DEFAULT_OPTIONS: ExportOptions = {
  format: 'png',
  style: 'paper',
  scale: 2,
  transparent: false,
  padding: 16,
  ruler: 'cycle',
  grid: false,
  names: true,
  edge: 'auto',
  from: null,
  to: null,
  selectedOnly: false,
  title: '',
  caption: '',
  cycleW: null,
  markup: true,
  span: 'visible',
  tFrom: null,
  tTo: null,
  imgW: null,
}

export const PAD_MIN = 0
export const PAD_MAX = 96
export const CYCLE_W_MIN = 12
export const CYCLE_W_MAX = 240
/** Image width of a dump export (px). The cap keeps the size known and bounded before anything is drawn. */
export const IMG_W_MIN = 320
export const IMG_W_MAX = 40000

const KEY = 'waveformer.export'

/** The theme is the app's image theme setting, not part of the remembered options. */
/** 문서마다 다른 값(범위·선택·제목·사이클 폭)은 기억하지 않는다. */
const REMEMBERED = ['format', 'scale', 'transparent', 'padding', 'ruler', 'grid', 'names', 'edge', 'markup'] as const

const clampInt = (n: unknown, lo: number, hi: number, fallback: number): number => {
  const v = typeof n === 'number' ? n : Number(n)
  return Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : fallback
}

/** 바깥에서 온 값(저장소, 입력칸)을 안전한 옵션으로 고친다. */
export function normalizeOptions(raw: Partial<Record<keyof ExportOptions, unknown>> | null | undefined): ExportOptions {
  const o = { ...DEFAULT_OPTIONS }
  if (!raw) return o
  if (raw.format === 'png' || raw.format === 'svg') o.format = raw.format
  if (isStyleId(raw.style)) o.style = raw.style
  if (raw.scale === 1 || raw.scale === 2 || raw.scale === 3) o.scale = raw.scale
  if (typeof raw.transparent === 'boolean') o.transparent = raw.transparent
  o.padding = clampInt(raw.padding, PAD_MIN, PAD_MAX, o.padding)
  if (raw.ruler === 'off' || raw.ruler === 'cycle' || raw.ruler === 'time') o.ruler = raw.ruler
  if (typeof raw.grid === 'boolean') o.grid = raw.grid
  if (typeof raw.names === 'boolean') o.names = raw.names
  if (raw.edge === 'auto' || raw.edge === 'square' || raw.edge === 'slope') o.edge = raw.edge
  o.from = raw.from == null ? null : clampInt(raw.from, 0, 100000, 0)
  o.to = raw.to == null ? null : clampInt(raw.to, 0, 100000, 0)
  if (typeof raw.selectedOnly === 'boolean') o.selectedOnly = raw.selectedOnly
  if (typeof raw.title === 'string') o.title = raw.title.slice(0, 200)
  if (typeof raw.caption === 'string') o.caption = raw.caption.slice(0, 400)
  if (typeof raw.markup === 'boolean') o.markup = raw.markup
  if (raw.span === 'visible' || raw.span === 'all' || raw.span === 'custom') o.span = raw.span
  const ns = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
  o.tFrom = ns(raw.tFrom)
  o.tTo = ns(raw.tTo)
  o.imgW = raw.imgW == null ? null : clampInt(raw.imgW, IMG_W_MIN, IMG_W_MAX, 2800)
  o.cycleW = raw.cycleW == null ? null : clampInt(raw.cycleW, CYCLE_W_MIN, CYCLE_W_MAX, 48)
  return o
}

export function loadExportOptions(): ExportOptions {
  try {
    const text = localStorage.getItem(KEY)
    return { ...normalizeOptions(text ? (JSON.parse(text) as Record<string, unknown>) : null), style: loadImageTheme() }
  } catch {
    return { ...DEFAULT_OPTIONS, style: loadImageTheme() }
  }
}

export function saveExportOptions(o: ExportOptions): void {
  try {
    const keep: Record<string, unknown> = {}
    for (const k of REMEMBERED) keep[k] = o[k]
    localStorage.setItem(KEY, JSON.stringify(keep))
  } catch {}
}

/* ── 사이클 범위 ───────────────────────────────────────────────────── */

export interface CycleRange {
  /** 첫 사이클 번호 */
  from: number
  /** 마지막 사이클 번호(포함) */
  to: number
}

/** 범위를 문서 안으로 맞춘다. 거꾸로 입력해도 from <= to 가 되도록 고친다. */
export function resolveRange(doc: WaveDoc, from: number | null, to: number | null): CycleRange {
  const last = Math.max(0, doc.cycles - 1)
  const a = from == null ? 0 : Math.min(last, Math.max(0, Math.round(from)))
  const b = to == null ? last : Math.min(last, Math.max(0, Math.round(to)))
  return a <= b ? { from: a, to: b } : { from: b, to: a }
}

export function isFullRange(doc: WaveDoc, r: CycleRange): boolean {
  return r.from === 0 && r.to === doc.cycles - 1
}

/* ── 문서 자르기 ───────────────────────────────────────────────────── */

export interface RowPick {
  domainId: string
  /** 도메인 안의 행 번호, 양끝 포함 */
  r0: number
  r1: number
}

export interface CropResult {
  doc: WaveDoc
  /** 자른 문서의 0 ns 가 원래 문서의 몇 ns 인지 */
  timeOffset: number
  /** 원래 기준 도메인 주기 대비 새 기준 도메인 주기. 행을 걸러 기준이 바뀌면 1 이 아니다. */
  periodRatio: number
  /** 자른 그림의 첫 사이클 번호(원래 문서 기준) */
  firstCycle: number
}

/** 칸 수가 부족한 행은 마지막 값이 이어진다고 보고 채워 자른다. */
function sliceRow(row: SignalRow, total: number, off: number, n: number): SignalRow {
  if (row.kind === 'clock') {
    // 클럭 행은 규칙을 옮긴다: off 칸만큼 앞으로 당기면 위상과 게이트가 off/2 사이클 이동한다
    const c = normalizeClock(row.clock)
    const dc = off / 2
    return { ...row, clock: normalizeClock({ div: c.div, phase: c.phase - dc, gates: c.gates.map(([a, b]) => [a - dc, b - dc] as [number, number]) }) }
  }
  const all = rowValues(row, total)
  return withRowValues(row, all.slice(off, off + n), row.breaks?.filter((b) => b > off && b < off + n).map((b) => b - off))
}

/**
 * 사이클 범위와 행 선택으로 문서를 잘라 새 문서를 만든다. 원본은 건드리지 않는다.
 * 범위 밖을 가리키는 화살표와 표지는 버리고, 남은 것의 칸 번호와 시각은 새 문서 기준으로 옮긴다.
 */
export function cropDoc(doc: WaveDoc, range: CycleRange, pick: RowPick | null): CropResult {
  const base0 = baseDomain(doc)
  const timeOffset = range.from * base0.period
  const spanNs = (range.to - range.from + 1) * base0.period

  let domains: Domain[] = doc.domains
  if (pick) {
    const d = doc.domains.find((x) => x.id === pick.domainId)
    if (d && d.rows.length > 0) {
      const lo = Math.max(0, Math.min(pick.r0, pick.r1))
      const hi = Math.min(d.rows.length - 1, Math.max(pick.r0, pick.r1))
      domains = [repairGroups({ ...d, rows: d.rows.slice(lo, hi + 1) })]
    }
  }
  const newBase = domains[0]!
  const cycles = Math.max(1, Math.round(spanNs / newBase.period))
  const shell: WaveDoc = { ...doc, cycles, domains }

  const slotOff = new Map<string, number>()
  const cropped = domains.map((d) => {
    const total = slotCount(doc, d)
    const off = Math.min(total - 1, Math.round(timeOffset / (d.period / 2)))
    slotOff.set(d.id, off)
    const n = slotCount(shell, d)
    const { gaps, ...rest } = d
    const kept = (gaps ?? []).map((g) => ({ ...g, b: g.b - off })).filter((g) => g.b >= 1 && g.b < n)
    return { ...rest, rows: d.rows.map((r) => sliceRow(r, total, off, n)), ...(kept.length ? { gaps: kept } : {}) }
  })
  const out: WaveDoc = { ...shell, domains: cropped }

  // 행이 속한 도메인. 클럭 행은 id 에 도메인이 들어 있다.
  const rowDomain = new Map<string, Domain>()
  for (const d of cropped) {
    rowDomain.set(clockRowId(d.id), d)
    for (const r of d.rows) rowDomain.set(r.id, d)
  }
  const shift = (a: Anchor): Anchor | null => {
    const dom = rowDomain.get(a.rowId)
    if (!dom) return null
    const b = a.b - (slotOff.get(dom.id) ?? 0)
    return b < 0 || b > slotCount(out, dom) ? null : { rowId: a.rowId, b }
  }
  const arrows = doc.arrows.flatMap((a) => {
    const from = shift(a.from)
    const to = shift(a.to)
    return from && to ? [{ ...a, from, to }] : []
  })
  const dims = (doc.dims ?? []).flatMap((a) => {
    const from = shift(a.from)
    const to = shift(a.to)
    return from && to ? [{ ...a, from, to }] : []
  })
  const dur = duration(out)
  const markers = doc.markers
    .filter((m) => m.t >= timeOffset - 1e-6 && m.t <= timeOffset + spanNs + 1e-6)
    .map((m) => ({ ...m, t: Math.min(dur, Math.max(0, Math.round((m.t - timeOffset) * 1000) / 1000)) }))

  return {
    doc: { ...out, arrows, markers, ...(doc.dims ? { dims } : {}) },
    timeOffset,
    periodRatio: newBase.period / base0.period,
    firstCycle: range.from,
  }
}

/** 선택이 가리키는 도메인이 문서에 아직 있고 행이 있어야 쓸 수 있는 선택이다. */
export function validPick(doc: WaveDoc, pick: RowPick | null): RowPick | null {
  if (!pick) return null
  const d = doc.domains.find((x) => x.id === pick.domainId)
  return d && d.rows.length > 0 ? pick : null
}

/* ── 크기 계산 ─────────────────────────────────────────────────────── */

/** 브라우저 캔버스가 안전하게 다루는 한계 */
export const MAX_CANVAS_SIDE = 16384
export const MAX_CANVAS_AREA = 120_000_000

export interface RasterSize {
  width: number
  height: number
  /** 실제로 쓴 배율. 한계에 걸리면 요청보다 작다. */
  scale: number
  clamped: boolean
}

/** 그림 크기(px)와 배율로 PNG 크기를 정한다. 캔버스 한계를 넘으면 배율을 낮춘다. */
export function rasterSize(width: number, height: number, scale: number): RasterSize {
  const w = Math.max(1, width)
  const h = Math.max(1, height)
  let s = Math.min(scale, MAX_CANVAS_SIDE / w, MAX_CANVAS_SIDE / h, Math.sqrt(MAX_CANVAS_AREA / (w * h)))
  if (s < scale) s = Math.floor(s * 20) / 20
  s = Math.max(0.05, s)
  return { width: Math.max(1, Math.ceil(w * s)), height: Math.max(1, Math.ceil(h * s)), scale: s, clamped: s < scale }
}

/** 이미지 한 변이 이 값(px)을 넘으면 너무 크다고 알린다 */
export const HUGE_IMAGE_PX = 16000

/** 내보낼 그림의 대략의 크기(px): 이름 열 + 사이클 수 × 사이클 폭 + 여백. 높이는 미리보기에서 얻은 값을 쓴다. */
export function estimateExportSize(rangeCycles: number, cycleW: number, nameW: number, padding: number, height: number): { width: number; height: number } {
  return { width: Math.round(nameW + rangeCycles * Math.max(10, cycleW) + padding * 2), height }
}

export function isHugeImage(width: number, height: number, scale: number): boolean {
  return Math.max(width, height) * scale > HUGE_IMAGE_PX * 2 || rasterSize(width, height, scale).clamped
}

/** 한 사이클 px 를 기기 픽셀 격자에 맞춘다. 반 사이클도 격자에 앉도록 2/snap 의 배수로 한다. */
export function snapCycleWidth(px: number, snap: number): number {
  const unit = 2 / snap
  return Math.max(unit, Math.round(px / unit) * unit)
}

/** 선을 기기 픽셀 한가운데에 앉히는 좌표. devWidth 는 기기 픽셀 단위 선 굵기. */
export function snapLine(c: number, devWidth: number, snap: number): number {
  const off = (devWidth % 2) / 2
  return (Math.round(c * snap - off) + off) / snap
}

/** 선 굵기 기준값(px)을 기기 픽셀에 맞춘 굵기로 바꾼다. */
export function crispWidth(base: number, snap: number): { dev: number; px: number } {
  const dev = Math.max(1, Math.round(base * snap))
  return { dev, px: dev / snap }
}

export function clampPadding(n: number): number {
  return clampInt(n, PAD_MIN, PAD_MAX, DEFAULT_OPTIONS.padding)
}

/* ── dump tabs: a time window instead of a cycle range ─────────────── */

/** Space around the picture that the diagram export also keeps (the stroke margin). */
const IMG_MARGIN = 2

/** A stretch of a dump in ticks: from t0 up to (not including) t1. Always at least one tick long. */
export interface DumpWindow {
  t0: number
  t1: number
}

/** The whole dump: first tick to the end of the last tick. */
export function wholeDump(info: DumpInfo): DumpWindow {
  return { t0: info.start, t1: Math.max(info.end, info.start) + 1 }
}

/** The time window an export draws, from the options and the stretch the screen shows (null when unknown). */
export function resolveDumpWindow(info: DumpInfo, o: Pick<ExportOptions, 'span' | 'tFrom' | 'tTo'>, visible: DumpWindow | null): DumpWindow {
  const whole = wholeDump(info)
  const fit = (a: number, b: number): DumpWindow => {
    let t0 = Math.min(whole.t1 - 1, Math.max(whole.t0, Math.min(a, b)))
    let t1 = Math.min(whole.t1, Math.max(a, b))
    if (!(t1 > t0)) t1 = Math.min(whole.t1, t0 + 1)
    if (!(t1 > t0)) t0 = t1 - 1
    return { t0, t1 }
  }
  if (o.span === 'all') return whole
  if (o.span === 'visible') return visible && visible.t1 > visible.t0 ? fit(visible.t0, visible.t1) : whole
  const ns = info.tick * 1e9
  const a = o.tFrom == null ? whole.t0 : info.start + o.tFrom / ns
  const b = o.tTo == null ? whole.t1 : info.start + o.tTo / ns
  return fit(a, b)
}

/** Whole picture width in px: the option, or twice the screen's wave width plus the name column and margins. */
export function dumpImageWidth(o: Pick<ExportOptions, 'imgW' | 'names' | 'padding'>, viewW: number, nameW: number): number {
  const frame = (o.names ? nameW : 0) + 2 * (o.padding + IMG_MARGIN)
  const w = o.imgW ?? Math.round(Math.max(200, viewW) * 2 + frame)
  return Math.min(IMG_W_MAX, Math.max(IMG_W_MIN, Math.round(w)))
}

/** Width in px of the waves alone, once the name column and margins are taken out of the picture width. */
export function dumpWaveWidth(imgW: number, o: Pick<ExportOptions, 'names' | 'padding'>, nameW: number): number {
  return Math.max(120, imgW - (o.names ? nameW : 0) - 2 * (o.padding + IMG_MARGIN))
}
