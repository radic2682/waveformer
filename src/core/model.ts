/**
 * 파형 문서 모델. 모든 함수는 순수하다 — 문서를 고치지 않고 새 문서를 돌려준다.
 * (되돌리기가 "이전 문서 객체를 다시 꺼내기"만으로 끝나려면 이 규칙이 필요하다.)
 *
 * 시간 해상도는 항상 반주기(slot)다. 1T 모드는 편집 방식만 다를 뿐,
 * 저장되는 값은 같은 반주기 배열이다.
 */
import { t } from '../i18n'
import { commonGroup, flattenDomain, moveRowInGroups, pruneGroups, repairGroups } from './groups'
import { type TimeUnit, isTimeUnit } from './period'

/** bit: 1비트 신호, bus: 값이 있는 여러 비트, text: 폭 없는 글자 칸, clock: 도메인 클럭에서 만들어 내는 클럭 행 */
export type RowKind = 'bit' | 'bus' | 'text' | 'clock' | 'divider'
export type Grain = 'full' | 'half'
export type ArrowShape = 'curve' | 'straight'

/** bit 행: '0' | '1' | 'x' | 'z'. bus 행: 'x' | 'z' | 그 밖의 문자열(값). */
export type Value = string

/** bus 값을 보여 주는 진법. 없으면 입력한 그대로 보인다. */
export type Radix = 'hex' | 'dec' | 'bin'

/** 칸 모양. hex 는 끝이 뾰족한 육각형, rect 는 세로 모서리, round 는 둥근 상자 */
export type SegShape = 'hex' | 'rect' | 'round'
export type SegFill = 'none' | 'tint' | 'solid'
export type SegAlign = 'center' | 'left'

/** bus 와 text 행의 칸 꾸밈 */
export interface RowStyle {
  shape: SegShape
  /** round 의 모서리 반지름(px) */
  radius: number
  fill: SegFill
  border: boolean
  align: SegAlign
}

/**
 * 클럭 행 규칙(도메인 클럭 기준). div: 몇 사이클마다 한 번 오르내리는가(1 은 도메인 클럭과 같다).
 * phase: 사이클 단위로 늦춘 정도(0.5 단위). gates: 이 사이클 범위 [시작, 끝)에서는 Low 로 붙잡는다(0.5 단위 허용).
 */
export interface ClockSpec {
  div: number
  phase: number
  gates: [number, number][]
}

export const CLOCK_DIVS = [1, 2, 4, 8, 16] as const
export const MAX_CLOCK_DIV = 64

/** 버스 행을 숫자 그래프로 그리는 방식: step 은 계단, interp 는 값 사이를 직선으로 잇는다 */
export type AnalogMode = 'step' | 'interp'
/** 세로 눈금: visible 은 지금 그려진 구간의 최소·최대, all 은 행 전체 */
export type AnalogScale = 'visible' | 'all'
export interface AnalogSpec {
  mode: AnalogMode
  scale: AnalogScale
  /** 행 높이 배수(1..4) */
  height: 1 | 2 | 3 | 4
  /** 최상위 비트를 부호로 읽는다 */
  signed?: boolean
}

/** 값 이름표. value 는 버스 값(0, 0x1F, 0b101 모두 같은 수로 본다), name 은 칸에 보일 이름 */
export interface ValueMap {
  id: string
  name: string
  entries: { value: string; name: string }[]
}

/** 칸막이 모양: 실선·파선·점선·굵은 선·이중선·빈 칸(선 없음)·제목(왼쪽 글자와 오른쪽으로 이어지는 선) */
export type DividerStyle = 'solid' | 'dashed' | 'dotted' | 'thick' | 'double' | 'blank' | 'title'
export type DividerHeight = 'small' | 'normal' | 'large'
export const DIVIDER_STYLES: readonly DividerStyle[] = ['solid', 'dashed', 'dotted', 'thick', 'double', 'blank', 'title']
export const DIVIDER_HEIGHTS: readonly DividerHeight[] = ['small', 'normal', 'large']
/** 칸막이 한 줄의 설정. 이름(name)이 제목 글자, color 가 선 색이다. */
export interface DividerSpec {
  style: DividerStyle
  height: DividerHeight
}

export function normalizeDivider(raw: unknown): DividerSpec {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  return {
    style: DIVIDER_STYLES.includes(o.style as DividerStyle) ? (o.style as DividerStyle) : 'solid',
    height: DIVIDER_HEIGHTS.includes(o.height as DividerHeight) ? (o.height as DividerHeight) : 'normal',
  }
}

export interface SignalRow {
  id: string
  name: string
  kind: RowKind
  /** bus 폭(비트). bit 행은 1. 표시용이다. */
  width: number
  /** null 이면 테마 기본색 */
  color: string | null
  /** 반주기 단위 값. 짧으면 마지막 값이 이어진다고 본다. */
  values: Value[]
  /**
   * bus·text 행: 앞 칸과 값이 같아도 새 구간이 시작되는 칸 번호(반주기 칸, 오름차순).
   * 값이 앞 칸과 다른 곳은 이미 구간 경계이므로 담지 않는다. normalizeBreaks 로 늘 정리해 둔다.
   */
  breaks?: number[]
  /** bus 행의 진법. 없으면 입력한 그대로. */
  radix?: Radix
  /** bus 행: 숫자 그래프로 그린다. 없으면 보통 칸. */
  analog?: AnalogSpec
  /** bus 행: 값 이름표(doc.valueMaps 의 id) */
  valueMap?: string
  /** bus 행: 값마다 색을 달리 칠한다 */
  colorByValue?: boolean
  /** clock 행: 도메인 클럭에서 만들어 내는 값의 규칙. clock 행의 values 는 비어 있고 값은 여기서 나온다. */
  clock?: ClockSpec
  /**
   * 행 밀기: 이 행의 파형을 사이클 단위로 옆으로 민 정도. 양수는 오른쪽, 음수는 왼쪽(소수 가능).
   * 값과 칸 번호는 그대로이고 그림과 눌리는 자리만 옮겨진다. WaveJSON 에는 WaveDrom 의 phase(부호 반대)로 쓴다.
   * 클럭 행에는 쓰지 않는다. 0 이면 담지 않는다.
   */
  shift?: number
  /** divider 행: 모양과 높이. 값도 칸도 없다. */
  divider?: DividerSpec
  /** 이 행이 속한 가장 안쪽 그룹의 id. 없으면 도메인에 바로 속한다. */
  group?: string | null
  /** bus·text 행의 칸 꾸밈. 빠진 항목은 행 종류의 기본값을 쓴다. */
  style?: Partial<RowStyle>
  /** 덤프(VCD) 행: 값은 문서가 아니라 덤프 파일에서 온다(values 는 비어 있다). path 는 신호의 계층 경로. */
  src?: DumpSrc
}

/** 덤프 파일의 신호 하나를 가리킨다. 문서에는 경로만 두고, 값은 DumpSource 가 읽어 온다. */
export interface DumpSrc {
  path: string
}

/**
 * 시간 끊김 표시(물결표). b 는 도메인의 반주기 경계 번호(1..칸 수-1).
 * row 가 있으면 그 행만, null 이면 클럭 행과 눈금까지 도메인 전체를 가른다.
 */
export interface Gap {
  id: string
  b: number
  row: string | null
}

/** 한 도메인 안에서 행을 묶는 그룹. 묶인 행은 서로 이웃해 있다. parent 가 있으면 안쪽 그룹이다. */
export interface RowGroup {
  id: string
  name: string
  collapsed: boolean
  parent: string | null
}

export interface Domain {
  id: string
  name: string
  /** 클럭 주기(ns). async 도메인에서는 시간 격자 간격이다. */
  period: number
  /** The unit the period is shown in (display only; the period stays in ns). Absent: the unit that fits the number. */
  periodUnit?: TimeUnit
  /** false 면 async — 클럭 행 없이 시간 격자만 그린다 */
  clock: boolean
  rows: SignalRow[]
  /** 행 그룹. 없으면 묶인 행이 없다. */
  groups?: RowGroup[]
  /** 시간 끊김 표시. 없으면 없다. */
  gaps?: Gap[]
}

/** 행의 b 번째 반주기 경계(b × 반주기 시각)에 있는 전이 */
export interface Anchor {
  rowId: string
  b: number
}

/**
 * 화살표의 곡선과 레이블 자리를 두 끝점을 잇는 선(코드)을 기준으로 적는다. 코드의 가운데에서
 * u 는 코드 방향으로 코드 길이의 몇 배, v 는 코드를 왼쪽으로 90도 돌린 방향으로 코드 길이의 몇 배다.
 * 화면 픽셀이 아니라서 확대나 행 높이를 바꿔도 모양이 따라온다.
 */
export interface ArrowOffset {
  u: number
  v: number
}

export interface Arrow {
  id: string
  from: Anchor
  to: Anchor
  label: string
  shape: ArrowShape
  /** 곡선이 코드 가운데에서 얼마나 벗어나는가. 없으면 기본 곡선. */
  bend?: ArrowOffset
  /** 레이블이 기본 자리(곡선의 가운데)에서 얼마나 벗어나는가 */
  labelAt?: ArrowOffset
}

function cleanOffset(raw: unknown): ArrowOffset | undefined {
  const o = raw as Record<string, unknown> | null | undefined
  if (!o || typeof o.u !== 'number' || typeof o.v !== 'number' || !Number.isFinite(o.u) || !Number.isFinite(o.v)) return undefined
  const r = (n: number) => Math.round(Math.max(-20, Math.min(20, n)) * 10000) / 10000
  return { u: r(o.u), v: r(o.v) }
}
export { cleanOffset as cleanArrowOffset }

export type DimSide = 'above' | 'below'

/** 두 전이 사이의 시간 치수(tSU, tH 등). 끝점은 다른 행이나 도메인이어도 된다. */
export interface Dimension {
  id: string
  from: Anchor
  to: Anchor
  /** 이름(tSU 등). 자동 글자 앞에 붙는다. */
  name: string
  /** 글자를 직접 정했으면 그 글자. null 이면 측정값으로 자동. */
  override: string | null
  side: DimSide
}

/** 시간 표지. t 는 문서 시작에서부터의 시각(ns). */
export interface Marker {
  id: string
  t: number
  /** a name shown instead of the letter A, B, C … */
  label?: string
}

/**
 * 문서 형식 버전. 2: markers 와 bus radix 추가. 3: 행 그룹과 시간 치수 추가.
 * 4: text 행, 칸 꾸밈, 끊김 표시(gaps)와 clock 행, ink(피드백)가 따로 추가되었다(두 갈래).
 * 5: 위의 모두. 새 필드는 모두 선택이라 3과 두 갈래의 4 도 그대로 열린다.
 * 6: ink 가 markup(마크업)으로 바뀌었다. 도형과 스타일이 늘었고, 예전 ink 는 읽을 때 markup 으로 옮긴다.
 */
export const DOC_VERSION = 6

export interface WaveDoc {
  version: number
  /** 첫 번째(기준) 도메인의 사이클 수. 다른 도메인은 같은 시간 길이를 덮는다. */
  cycles: number
  domains: Domain[]
  arrows: Arrow[]
  markers: Marker[]
  /** 시간 치수. 없으면 치수가 없다. */
  dims?: Dimension[]
  /** 이름 열 너비(px). 없으면 기본 너비. */
  nameWidth?: number
  /** 마크업 모드에서 그린 표시. 없으면 없다. */
  markup?: MarkupItem[]
  /** 버스 값 이름표. 없으면 없다. */
  valueMaps?: ValueMap[]
  /** 덤프(VCD) 문서: 행의 값이 덤프 파일에서 온다. 없으면 보통 다이어그램. */
  dump?: DumpInfo
  /** 구간(영역). 시각은 문서 시작에서부터의 ns. 없으면 없다. */
  regions?: Region[]
}

/**
 * 덤프 문서가 가리키는 파일과 시간 범위. 문서의 한 칸(반주기)은 덤프의 한 틱이다. start 는 0번 칸의 틱.
 * tick 은 틱 하나의 길이(초).
 */
export interface DumpInfo {
  name: string
  start: number
  end: number
  tick: number
}

export const REGION_COLORS = ['yellow', 'green', 'blue', 'pink', 'orange', 'violet'] as const
export type RegionColor = (typeof REGION_COLORS)[number]

/** 시간 구간 표시(영역): 이름과 색이 있고 눈금자 띠와 파형 위에 칠해진다. */
export interface Region {
  id: string
  t0: number
  t1: number
  color: RegionColor
  label: string
}

export type MarkupKind = 'pen' | 'highlighter' | 'rect' | 'round' | 'ellipse' | 'line' | 'arrow' | 'text' | 'span'
export const MARKUP_KINDS: readonly MarkupKind[] = ['pen', 'highlighter', 'rect', 'round', 'ellipse', 'line', 'arrow', 'text', 'span']
export type MarkupDash = 'solid' | 'dashed' | 'dotted'
export type MarkupFill = 'none' | 'tint' | 'solid'
export type MarkupHead = 'none' | 'end' | 'both'

/**
 * 마크업 항목 하나. 시간(ns)과 행에 묶여 확대·스크롤을 따라간다.
 * points 는 [시각 ns, 세로 위치]. 세로 위치는 행(머리줄·클럭 줄 포함) 윗변에서 아래로 행 높이 단위, 행이 없으면 그림 맨 위에서 px.
 * 점의 뜻은 종류마다 다르다:
 * - pen, highlighter: 획의 점들(모두 row 기준)
 * - rect, round, ellipse: 두 모서리(첫 점은 row, 둘째 점은 row2 기준)
 * - line, arrow: 시작과 끝(row, row2)
 * - text: 첫 점이 상자의 왼쪽 위(row), 있으면 둘째 점이 가리키는 끝(row2)
 * - span: 시작과 끝 시각(같은 세로 위치, row)
 */
export interface MarkupItem {
  id: string
  kind: MarkupKind
  points: [number, number][]
  /** 첫 점이 놓인 행(레이아웃 항목) id. 행이 없어지면 그림 위에서부터 px 로 읽는다. */
  row?: string | null
  /** 둘째 점이 놓인 행 id. 없으면 row 와 같다. */
  row2?: string | null
  /** 선 색. 라이트 레인 색 hex 는 테마 색으로 바뀌고, 'text' 는 테마 글자색이다. */
  color: string
  /** 선 굵기(px). 0 이면 선이 없다. */
  width: number
  dash: MarkupDash
  fill: MarkupFill
  /** 0.1 .. 1 */
  opacity: number
  /** 글자 크기(px). text 와 span 의 레이블에 쓴다. */
  size: number
  /** 화살촉: line 과 arrow 에서 쓴다. */
  head: MarkupHead
  /** text 의 글자, span 의 레이블 */
  text?: string
}

export const NAME_WIDTH_DEFAULT = 232
export const NAME_WIDTH_MIN = 140
export const NAME_WIDTH_MAX = 520

export function clampNameWidth(w: number): number {
  return Math.round(Math.max(NAME_WIDTH_MIN, Math.min(NAME_WIDTH_MAX, Number.isFinite(w) ? w : NAME_WIDTH_DEFAULT)))
}

export function nameWidthOf(doc: Pick<WaveDoc, 'nameWidth'>): number {
  return typeof doc.nameWidth === 'number' ? clampNameWidth(doc.nameWidth) : NAME_WIDTH_DEFAULT
}

export function setNameWidth(doc: WaveDoc, width: number): WaveDoc {
  const w = clampNameWidth(width)
  return w === nameWidthOf(doc) && doc.nameWidth === w ? doc : { ...doc, nameWidth: w }
}

export const MIN_CYCLES = 1
export const MAX_CYCLES = 100_000

let idCounter = 0
export function newId(prefix: string): string {
  idCounter += 1
  return `${prefix}${Date.now().toString(36).slice(-4)}${idCounter.toString(36)}${Math.random().toString(36).slice(2, 5)}`
}

/** 도메인마다 자동으로 그리는 클럭 행의 id. 화살표가 클럭 edge 에 붙을 때 쓴다. */
export function clockRowId(domainId: string): string {
  return `clk:${domainId}`
}

export function isClockRowId(rowId: string): boolean {
  return rowId.startsWith('clk:')
}

export function defaultValue(kind: RowKind): Value {
  return kind === 'bit' || kind === 'clock' ? '0' : kind === 'text' || kind === 'divider' ? '' : 'x'
}

export function baseDomain(doc: WaveDoc): Domain {
  const d = doc.domains[0]
  if (!d) throw new Error(t('err.noDomain'))
  return d
}

/** 문서 전체 시간 길이(ns) */
export function duration(doc: WaveDoc): number {
  return doc.cycles * baseDomain(doc).period
}

/** 도메인이 문서 시간 안에 가지는 반주기 칸 수 */
export function slotCount(doc: WaveDoc, domain: Domain): number {
  return Math.max(1, Math.ceil(duration(doc) / (domain.period / 2) - 1e-9))
}

/** 문서의 무게: 가장 긴 행의 칸 수. 되돌리기 기록의 크기를 정할 때 쓴다. */
export function docWeight(doc: WaveDoc): number {
  let w = 0
  for (const d of doc.domains) for (const r of d.rows) if (r.values.length > w) w = r.values.length
  return w
}

/* ── 클럭 행 ─────────────────────────────────────────────────────────── */

export const DEFAULT_CLOCK: ClockSpec = { div: 1, phase: 0, gates: [] }

const clampDiv = (n: unknown): number => {
  const v = typeof n === 'number' ? Math.round(n) : Number(n)
  return Number.isFinite(v) ? Math.max(1, Math.min(MAX_CLOCK_DIV, v)) : 1
}

const halfStep = (n: number): number => Math.round(n * 2) / 2

/** 규칙을 바르게 고친다: div 는 정수, phase 는 0..div 사이 0.5 단위, gates 는 정렬·병합한 0.5 단위 범위 */
export function normalizeClock(spec: Partial<ClockSpec> | undefined | null): ClockSpec {
  const div = clampDiv(spec?.div ?? 1)
  const raw0 = typeof spec?.phase === 'number' && Number.isFinite(spec.phase) ? spec.phase : 0
  const ph = halfStep(raw0)
  const phase = ((ph % div) + div) % div
  const raw = (spec?.gates ?? [])
    .map((g) => [halfStep(Math.max(0, Number(g[0]))), halfStep(Math.max(0, Number(g[1])))] as [number, number])
    .filter((g) => Number.isFinite(g[0]) && Number.isFinite(g[1]) && g[1] > g[0])
    .sort((a, b) => a[0] - b[0])
  const gates: [number, number][] = []
  for (const g of raw) {
    const last = gates[gates.length - 1]
    if (last && g[0] <= last[1]) last[1] = Math.max(last[1], g[1])
    else gates.push([g[0], g[1]])
  }
  return { div, phase, gates }
}

/** [a, b) 번째 반주기 칸의 클럭 행 값. 긴 문서에서 보이는 부분만 만들 때 쓴다. */
export function clockSlice(spec: ClockSpec, a: number, b: number): Value[] {
  const div = clampDiv(spec.div)
  const period = div * 2
  const shift = Math.round(halfStep(spec.phase) * 2)
  const n = Math.max(0, b - a)
  const out: Value[] = new Array(n)
  for (let i = 0; i < n; i += 1) out[i] = (((a + i - shift) % period) + period) % period < div ? '1' : '0'
  for (const [g0, g1] of spec.gates) {
    const s = Math.max(a, Math.round(g0 * 2))
    const e = Math.min(b, Math.round(g1 * 2))
    for (let i = s; i < e; i += 1) out[i - a] = '0'
  }
  return out
}

/** n 개 반주기 칸의 클럭 행 값. 짝수 칸이 High 로 시작하는 도메인 클럭에서 div 와 phase 로 만들고, 게이트 안은 Low. */
export function clockValues(spec: ClockSpec, n: number): Value[] {
  return clockSlice(spec, 0, n)
}

/** 칩에 쓰는 글자: ÷2, ÷4 … phase 가 있으면 +½, 게이트가 있으면 뒤에 g. */
export function clockChipText(spec: ClockSpec | undefined | null): string {
  const c = normalizeClock(spec)
  return `÷${c.div}${c.phase % 1 !== 0 ? '+½' : ''}${c.gates.length ? '·g' : ''}`
}

export function clockOf(row: SignalRow): ClockSpec {
  return normalizeClock(row.clock)
}

/** at 사이클 앞에 count 사이클을 끼우거나(count > 0) at 부터 지울 때(count < 0) 게이트를 옮긴다. */
export function shiftClockGates(spec: ClockSpec, at: number, count: number): ClockSpec {
  const gates: [number, number][] = []
  for (const [a, b] of spec.gates) {
    if (count > 0) gates.push([a >= at ? a + count : a, b > at ? b + count : b])
    else {
      const k = -count
      const map = (x: number) => (x <= at ? x : x >= at + k ? x - k : at)
      gates.push([map(a), map(b)])
    }
  }
  return normalizeClock({ ...spec, gates })
}

export function valueAt(row: SignalRow, i: number): Value {
  if (row.kind === 'clock') return clockSlice(clockOf(row), i, i + 1)[0]!
  return row.values[i] ?? row.values[row.values.length - 1] ?? defaultValue(row.kind)
}

/** 정확히 n 칸짜리 값 배열 */
export function rowValues(row: SignalRow, n: number): Value[] {
  if (row.kind === 'clock') return clockValues(clockOf(row), n)
  const out: Value[] = new Array(n)
  for (let i = 0; i < n; i += 1) out[i] = valueAt(row, i)
  return out
}

/** 편집 단위로 칸 범위를 넓힌다: 1T 모드면 칸이 속한 사이클 전체(2칸) */
export function grainRange(slot: number, grain: Grain): [number, number] {
  if (grain === 'half') return [slot, slot + 1]
  const start = Math.floor(slot / 2) * 2
  return [start, start + 2]
}

export function newRow(kind: RowKind, name: string, slots: number): SignalRow {
  if (kind === 'clock') return { id: newId('r'), name, kind, width: 1, color: null, values: [], clock: { ...DEFAULT_CLOCK, gates: [] } }
  if (kind === 'divider') return { id: newId('r'), name, kind, width: 1, color: null, values: [], divider: { style: 'solid', height: 'normal' } }
  return {
    id: newId('r'),
    name,
    kind,
    width: kind === 'bus' ? 8 : 1,
    color: null,
    values: new Array(slots).fill(defaultValue(kind)),
  }
}

export function createDoc(): WaveDoc {
  const cycles = 24
  const domain: Domain = { id: newId('d'), name: 'clk', period: 10, clock: true, rows: [] }
  for (let i = 0; i < 5; i += 1) domain.rows.push(newRow('bit', `sig${i}`, cycles * 2))
  return { version: DOC_VERSION, cycles, domains: [domain], arrows: [], markers: [] }
}

/* ── 찾기 ───────────────────────────────────────────────────────────── */

export function findRow(doc: WaveDoc, rowId: string): { domain: Domain; row: SignalRow; index: number } | null {
  for (const domain of doc.domains) {
    const index = domain.rows.findIndex((r) => r.id === rowId)
    if (index >= 0) return { domain, row: domain.rows[index]!, index }
  }
  return null
}

/** 신호 행이든 클럭 행이든 그 행이 속한 도메인 */
export function domainOfRow(doc: WaveDoc, rowId: string): Domain | null {
  if (isClockRowId(rowId)) return doc.domains.find((d) => clockRowId(d.id) === rowId) ?? null
  return findRow(doc, rowId)?.domain ?? null
}

/** 전이가 있는 경계 목록(1..n-1). 값이 바뀌는 곳만. */
export function transitions(values: readonly Value[], breaks?: readonly number[]): number[] {
  const out: number[] = []
  if (!breaks || breaks.length === 0) {
    for (let b = 1; b < values.length; b += 1) if (values[b] !== values[b - 1]) out.push(b)
    return out
  }
  const br = new Set(breaks)
  for (let b = 1; b < values.length; b += 1) if (values[b] !== values[b - 1] || br.has(b)) out.push(b)
  return out
}

/**
 * 구간 나눔을 정리한다. 정수이고 1 이상이며 값 배열 안에 있고 앞 칸과 값이 같은 곳만 남기고 오름차순·중복 없이 돌려준다.
 * 남는 것이 없으면 undefined(저장하지 않는다).
 */
export function normalizeBreaks(values: readonly Value[], breaks: readonly number[] | undefined): number[] | undefined {
  if (!breaks || breaks.length === 0) return undefined
  const out: number[] = []
  const sorted = [...breaks].sort((a, b) => a - b)
  for (const b of sorted) {
    if (!Number.isInteger(b) || b < 1 || b >= values.length || values[b] !== values[b - 1] || values[b] === '') continue
    if (out[out.length - 1] !== b) out.push(b)
  }
  return out.length ? out : undefined
}

/** 값과 구간 나눔을 함께 바꾼 행. 나눔은 정리되고, 없으면 breaks 항목 자체가 없다. */
export function withRowValues(row: SignalRow, values: Value[], breaks: readonly number[] | undefined = row.breaks): SignalRow {
  const { breaks: _old, ...rest } = row
  const nb = row.kind === 'bus' || row.kind === 'text' ? normalizeBreaks(values, breaks) : undefined
  return nb ? { ...rest, values, breaks: nb } : { ...rest, values }
}

/** 행의 구간 나눔을 n 칸짜리 배열 기준으로 정리해서 돌려준다(값이 다른 곳은 버린다). */
export function breaksOf(row: SignalRow, values: readonly Value[]): number[] | undefined {
  return row.kind === 'bus' || row.kind === 'text' ? normalizeBreaks(values, row.breaks) : undefined
}

/** [a, b) 칸 창으로 자른 나눔을 창 안 번호(a 가 0)로 옮긴다. */
export function breaksWindow(breaks: readonly number[] | undefined, a: number, b: number): number[] | undefined {
  if (!breaks) return undefined
  const out: number[] = []
  for (const k of breaks) if (k > a && k < b) out.push(k - a)
  return out.length ? out : undefined
}

/** at 칸 앞에 count 칸을 끼운 뒤(count > 0) 또는 [at, at-count) 를 지운 뒤(count < 0) 나눔 번호를 옮긴다. */
export function shiftBreaks(breaks: readonly number[] | undefined, at: number, count: number): number[] | undefined {
  if (!breaks || breaks.length === 0) return undefined
  const out: number[] = []
  for (const b of breaks) {
    if (count > 0) out.push(b >= at ? b + count : b)
    else {
      const k = -count
      if (b > at && b < at + k) continue
      out.push(b >= at + k ? b - k : b)
    }
  }
  return out
}

/* ── 고치기 ─────────────────────────────────────────────────────────── */

export function mapRow(doc: WaveDoc, rowId: string, fn: (row: SignalRow, domain: Domain) => SignalRow): WaveDoc {
  let changed = false
  const domains = doc.domains.map((domain) => {
    const index = domain.rows.findIndex((r) => r.id === rowId)
    if (index < 0) return domain
    const row = domain.rows[index]!
    const next = fn(row, domain)
    if (next === row) return domain
    changed = true
    const rows = domain.rows.slice()
    rows[index] = next
    return { ...domain, rows }
  })
  return changed ? { ...doc, domains } : doc
}

export function mapDomain(doc: WaveDoc, domainId: string, fn: (domain: Domain) => Domain): WaveDoc {
  let changed = false
  const domains = doc.domains.map((d) => {
    if (d.id !== domainId) return d
    const next = fn(d)
    if (next !== d) changed = true
    return next
  })
  return changed ? { ...doc, domains } : doc
}

/** [start, end) 칸에 값을 넣는다. 배열이 짧으면 이어지는 값으로 채워 늘린다. */
export function setRange(doc: WaveDoc, rowId: string, start: number, end: number, value: Value): WaveDoc {
  return mapRow(doc, rowId, (row) => {
    if (row.kind === 'clock' || row.kind === 'divider') return row
    const n = Math.max(end, row.values.length)
    let same = true
    for (let i = start; i < end; i += 1) if (valueAt(row, i) !== value) same = false
    if (same && !row.breaks?.some((b) => b > start && b < end)) return row
    const values = rowValues(row, n)
    for (let i = Math.max(0, start); i < end; i += 1) values[i] = value
    // 값을 새로 채운 범위 안의 나눔은 없어진다
    const breaks = row.breaks?.filter((b) => b <= start || b >= end)
    return withRowValues(row, values, breaks)
  })
}

export function updateRow(doc: WaveDoc, rowId: string, patch: Partial<Pick<SignalRow, 'name' | 'color' | 'width'>>): WaveDoc {
  return mapRow(doc, rowId, (row) => {
    const keys = Object.keys(patch) as (keyof typeof patch)[]
    if (keys.every((k) => row[k] === patch[k])) return row
    return { ...row, ...patch }
  })
}

/** 행 밀기 값을 바르게 고친다: 유한한 수, 천분의 일 단위, 문서 길이 안. */
export function normalizeShift(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return 0
  const r = Math.round(v * 1000) / 1000
  return Math.max(-MAX_CYCLES, Math.min(MAX_CYCLES, r)) + 0
}

/** 행의 밀기(사이클). 없으면 0. */
export function rowShift(row: Pick<SignalRow, 'shift'>): number {
  return row.shift ?? 0
}

/** 행들의 밀기를 같은 값으로 정한다(0 이면 지운다). 클럭 행은 건드리지 않는다. */
export function setRowShift(doc: WaveDoc, rowIds: readonly string[], shift: number): WaveDoc {
  const v = normalizeShift(shift)
  return rowIds.reduce(
    (acc, id) =>
      mapRow(acc, id, (row) => {
        if (row.kind === 'clock' || rowShift(row) === v) return row
        const { shift: _drop, ...rest } = row
        return v === 0 ? rest : { ...rest, shift: v }
      }),
    doc,
  )
}

/** 행들의 밀기를 같은 만큼 더한다. 행마다 제 값에서 출발한다. */
export function shiftRowsBy(doc: WaveDoc, rowIds: readonly string[], delta: number): WaveDoc {
  return rowIds.reduce((acc, id) => {
    const f = findRow(acc, id)
    return f ? setRowShift(acc, [id], rowShift(f.row) + delta) : acc
  }, doc)
}

/** 칸막이 행의 모양·높이를 고치고 제목 글자와 색은 name·color 로 둔다. 칸막이가 아니면 그대로. */
export function setDivider(doc: WaveDoc, rowId: string, patch: Partial<DividerSpec> & { label?: string; color?: string | null }): WaveDoc {
  return mapRow(doc, rowId, (row) => {
    if (row.kind !== 'divider') return row
    const cur = normalizeDivider(row.divider)
    const next: SignalRow = { ...row, divider: normalizeDivider({ ...cur, ...patch }) }
    if (patch.label !== undefined) next.name = patch.label
    // 제목 모양으로 바꿀 때 글자가 비어 있으면 기본 글자를 넣는다
    else if (patch.style === 'title' && cur.style !== 'title' && !row.name) next.name = t('divider.defaultLabel')
    if (patch.color !== undefined) next.color = patch.color
    return JSON.stringify(next) === JSON.stringify(row) ? row : next
  })
}

/** 행 index 자리에 칸막이를 끼운다. */
export function insertDivider(doc: WaveDoc, domainId: string, index: number, style: DividerStyle = 'solid', id = newId('r'), group?: string | null): { doc: WaveDoc; rowId: string } {
  const r = insertRow(doc, domainId, index, 'divider', id, group)
  return r.rowId ? { doc: setDivider(r.doc, r.rowId, { style }), rowId: r.rowId } : r
}

/** 클럭 행의 분주·위상·게이트를 바꾼다. 클럭 행이 아니면 그대로. */
export function setClockRow(doc: WaveDoc, rowId: string, patch: Partial<ClockSpec>): WaveDoc {
  return mapRow(doc, rowId, (row) => {
    if (row.kind !== 'clock') return row
    const next = normalizeClock({ ...clockOf(row), ...patch })
    return JSON.stringify(next) === JSON.stringify(row.clock) ? row : { ...row, clock: next }
  })
}

/** bit ↔ bus. 값은 뜻이 이어지게 옮긴다(bus 의 0 이 아닌 값은 1). */
export function setRowKind(doc: WaveDoc, rowId: string, kind: RowKind): WaveDoc {
  return mapRow(doc, rowId, (row0, domain) => {
    const out = convertRowKind(doc, row0, domain, kind)
    if (out === row0 || out.kind === 'bus') return out
    // 그래프·이름표·값 색은 버스만 쓴다
    const { analog: _a, valueMap: _m, colorByValue: _c, ...plain } = out
    return plain
  })
}

function convertRowKind(doc: WaveDoc, row: SignalRow, domain: Domain, kind: RowKind): SignalRow {
  {
    if (row.kind === kind) return row
    if (kind === 'clock') {
      const { radix: _radix, style: _style, breaks: _breaks, ...rest } = row
      const spec = row.clock ?? { ...DEFAULT_CLOCK, gates: [] }
      return { ...rest, kind, width: 1, values: [], clock: spec }
    }
    if (row.kind === 'clock') {
      // 클럭 행을 신호·버스·글자로 바꾸면 지금 보이는 값을 그대로 칠해 둔 값으로 굳힌다
      const n = Math.max(2, Math.ceil(duration(doc) / (domain.period / 2) - 1e-9))
      const { clock: _spec, breaks: _brk, ...plain } = row
      const frozen: SignalRow = { ...plain, kind: 'bit', width: 1, values: clockValues(clockOf(row), n) }
      if (kind === 'bit') return frozen
      if (kind === 'text') return { ...frozen, kind, values: frozen.values.map((v) => (v === '0' ? '' : v)) }
      return { ...frozen, kind, width: 8 }
    }
    if (kind === 'text') {
      // 글자 행: x/z 와 0 은 빈 칸, 그 밖의 값은 글자로 남는다. radix 는 버린다.
      const { radix: _radix, ...rest } = row
      const values = row.values.map((v) => (v === 'x' || v === 'z' || (row.kind === 'bit' && v === '0') ? '' : v))
      return withRowValues({ ...rest, kind, width: 1 }, values)
    }
    if (row.kind === 'text') {
      // 글자 행 → bit: 글자가 있으면 High. → bus: 빈 칸은 X
      const values = row.values.map((v) => (kind === 'bit' ? (v === '' ? '0' : '1') : v === '' ? 'x' : v))
      return withRowValues({ ...row, kind, width: kind === 'bit' ? 1 : 8 }, values)
    }
    // 아무것도 그리지 않은 bit 행(전부 0)을 bus 로 바꾸면 "0" 값 대신 빈(X) 버스로 시작한다
    if (kind === 'bus' && row.values.every((v) => v === '0')) {
      const { breaks: _b, ...plain } = row
      return { ...plain, kind, width: Math.max(2, row.width === 1 ? 8 : row.width), values: row.values.map(() => 'x') }
    }
    const values = row.values.map((v) => {
      if (v === 'x' || v === 'z') return v
      if (kind === 'bus') return v
      return /^(0+|0x0+|'?h?0+|)$/i.test(v.trim()) ? '0' : '1'
    })
    return withRowValues({ ...row, kind, width: kind === 'bit' ? 1 : Math.max(2, row.width === 1 ? 8 : row.width) }, values)
  }
}

/** 새 행의 종류. clock 은 도메인 주기로 토글하는 1-bit 행(이후 손으로 고칠 수 있다 — gated clock 등). */
export type RowPreset = 'bit' | 'bus' | 'text' | 'clock' | 'paintedClock' | 'divider'

export function insertRow(
  doc: WaveDoc,
  domainId: string,
  index: number,
  preset: RowPreset = 'bit',
  id = newId('r'),
  group?: string | null,
): { doc: WaveDoc; rowId: string } {
  const domain = doc.domains.find((d) => d.id === domainId)
  if (!domain) return { doc, rowId: '' }
  const slots = slotCount(doc, domain)
  const prefix = preset === 'clock' || preset === 'paintedClock' ? 'clk' : preset === 'bus' ? 'data' : preset === 'text' ? 'phase' : 'sig'
  const base = preset === 'divider' ? newRow('divider', '', slots) : newRow(preset === 'bus' ? 'bus' : preset === 'text' ? 'text' : preset === 'clock' ? 'clock' : 'bit', uniqueName(doc, prefix), slots)
  const row: SignalRow =
    preset === 'paintedClock' ? { ...base, id, values: Array.from({ length: slots }, (_, i) => (i % 2 === 0 ? '1' : '0')) } : { ...base, id }
  const next = mapDomain(doc, domainId, (d) => {
    const rows = d.rows.slice()
    const at = Math.max(0, Math.min(index, rows.length))
    // 그룹: 지정하지 않으면 양옆 행이 함께 속한 그룹
    const g = group !== undefined ? group : at > 0 && at < rows.length ? commonGroup(d, rows[at - 1]!.group ?? null, rows[at]!.group ?? null) : null
    rows.splice(at, 0, g ? { ...row, group: g } : row)
    return { ...d, rows }
  })
  return { doc: next, rowId: row.id }
}

/** The layout ids markup can be anchored to (header, clock lane, group lines, rows) in picture order, with their domain. */
export function markupAnchors(doc: WaveDoc): { id: string; domainId: string }[] {
  return doc.domains.flatMap((d) =>
    [`hdr:${d.id}`, ...(hasClock(d) ? [clockRowId(d.id)] : []), ...flattenDomain(d).map((e) => (e.type === 'group' ? `grp:${e.group.id}` : e.row.id))].map((id) => ({ id, domainId: d.id })),
  )
}

/**
 * Markup whose anchor lines are gone in `doc` (they were in `before`). With no anchor left the item goes away with them, as
 * arrows do. With one of two left it stays on that line, keeping its offset in rows.
 */
export function pruneMarkup(before: WaveDoc, doc: WaveDoc): WaveDoc {
  if (!doc.markup?.length) return doc
  const order = markupAnchors(before).map((a) => a.id)
  const now = new Set(markupAnchors(doc).map((a) => a.id))
  const dead = (id: string | null | undefined) => !!id && !now.has(id) && order.includes(id)
  let changed = false
  const markup = doc.markup.flatMap((m) => {
    const a = m.row
    const b = m.kind === 'pen' || m.kind === 'highlighter' ? m.row : (m.row2 ?? m.row)
    const da = dead(a)
    const db = dead(b)
    if (!da && !db) return [m]
    changed = true
    const stay = da ? b : a
    if ((da && db) || !stay) return []
    const dy = order.indexOf((da ? a : b)!) - order.indexOf(stay)
    const points = m.points.map((p, i): [number, number] => ((i === 0 ? da : db) ? [p[0], Math.round((p[1] + dy) * 1000) / 1000] : p))
    return [{ ...m, points, row: stay, row2: stay }]
  })
  if (!changed) return doc
  if (markup.length) return { ...doc, markup }
  const { markup: _drop, ...rest } = doc
  return rest
}

function dropArrowsOf(arrows: Arrow[], rowIds: Set<string>): Arrow[] {
  const kept = arrows.filter((a) => !rowIds.has(a.from.rowId) && !rowIds.has(a.to.rowId))
  return kept.length === arrows.length ? arrows : kept
}

/** 지운 행에 붙은 시간 치수를 함께 지운다. dims 가 없으면 문서 그대로. */
function dropDimsOf(doc: WaveDoc, rowIds: Set<string>): WaveDoc {
  if (!doc.dims) return doc
  const kept = doc.dims.filter((a) => !rowIds.has(a.from.rowId) && !rowIds.has(a.to.rowId))
  return kept.length === doc.dims.length ? doc : { ...doc, dims: kept }
}

export function deleteRow(doc: WaveDoc, rowId: string): WaveDoc {
  const found = findRow(doc, rowId)
  if (!found) return doc
  const next = mapDomain(doc, found.domain.id, (d) => {
    const pruned = pruneGroups({ ...d, rows: d.rows.filter((r) => r.id !== rowId) })
    if (!pruned.gaps) return pruned
    const gaps = pruned.gaps.filter((g) => g.row !== rowId)
    return gaps.length === pruned.gaps.length ? pruned : gaps.length ? { ...pruned, gaps } : omitGaps(pruned)
  })
  return pruneMarkup(doc, dropDimsOf({ ...next, arrows: dropArrowsOf(next.arrows, new Set([rowId])) }, new Set([rowId])))
}

/** 같은 도메인 안에서 순서를 바꾼다. toIndex 는 "빼기 전" 기준의 삽입 위치. */
export function moveRow(doc: WaveDoc, rowId: string, toIndex: number, group?: string | null): WaveDoc {
  const found = findRow(doc, rowId)
  if (!found) return doc
  let target = toIndex > found.index ? toIndex - 1 : toIndex
  target = Math.max(0, Math.min(target, found.domain.rows.length - 1))
  if (found.domain.groups?.length) {
    const g = group === undefined ? undefined : group
    const moved = moveRowInGroups(found.domain, found.index, toIndex, g)
    return moved === found.domain ? doc : mapDomain(doc, found.domain.id, () => moved)
  }
  if (target === found.index) return doc
  return mapDomain(doc, found.domain.id, (d) => {
    const rows = d.rows.slice()
    const [row] = rows.splice(found.index, 1)
    rows.splice(target, 0, row!)
    return { ...d, rows }
  })
}

export function setCycles(doc: WaveDoc, cycles: number): WaveDoc {
  const c = Math.round(Math.max(MIN_CYCLES, Math.min(MAX_CYCLES, cycles)))
  return c === doc.cycles ? doc : { ...doc, cycles: c }
}

export function updateDomain(doc: WaveDoc, domainId: string, patch: Partial<Pick<Domain, 'name' | 'period' | 'periodUnit'>>): WaveDoc {
  return mapDomain(doc, domainId, (d) => {
    const keys = Object.keys(patch) as (keyof typeof patch)[]
    if (keys.every((k) => d[k] === patch[k])) return d
    return { ...d, ...patch }
  })
}

/** 클럭 행이 있는 도메인인가. 필드가 없던 예전 문서는 클럭이 있는 것으로 본다. */
export function hasClock(domain: Domain): boolean {
  return domain.clock !== false
}

/** 클럭 행을 지우거나(async) 되살린다. 지울 때 그 클럭 edge 에 붙은 화살표도 지운다. */
export function setDomainClock(doc: WaveDoc, domainId: string, clock: boolean): WaveDoc {
  const next = mapDomain(doc, domainId, (d) => (hasClock(d) === clock ? d : { ...d, clock }))
  if (next === doc || clock) return next
  return pruneMarkup(doc, dropDimsOf({ ...next, arrows: dropArrowsOf(next.arrows, new Set([clockRowId(domainId)])) }, new Set([clockRowId(domainId)])))
}

export function uniqueName(doc: WaveDoc, prefix: string): string {
  const used = new Set<string>()
  for (const d of doc.domains) {
    used.add(d.name)
    for (const r of d.rows) used.add(r.name)
  }
  for (let i = 0; ; i += 1) {
    const name = `${prefix}${i}`
    if (!used.has(name)) return name
  }
}

export function addDomain(doc: WaveDoc): WaveDoc {
  const base = baseDomain(doc)
  const names = new Set(doc.domains.map((d) => d.name))
  let name = 'clk_b'
  for (let c = 98; names.has(name); c += 1) name = `clk_${String.fromCharCode(c + 1)}`
  const domain: Domain = { id: newId('d'), name, period: base.period * 2, clock: true, rows: [] }
  const slots = Math.max(1, Math.ceil(duration(doc) / (domain.period / 2)))
  domain.rows.push(newRow('bit', uniqueName(doc, 'sig'), slots))
  return { ...doc, domains: [...doc.domains, domain] }
}

export function deleteDomain(doc: WaveDoc, domainId: string): WaveDoc {
  if (doc.domains.length <= 1) return doc
  const domain = doc.domains.find((d) => d.id === domainId)
  if (!domain) return doc
  const gone = new Set([clockRowId(domain.id), ...domain.rows.map((r) => r.id)])
  const domains = doc.domains.filter((d) => d.id !== domainId)
  // 기준 도메인이 지워지면 같은 시간 길이를 새 기준 도메인 사이클로 다시 센다.
  let cycles = doc.cycles
  if (doc.domains[0]?.id === domainId) cycles = Math.max(1, Math.round(duration(doc) / domains[0]!.period))
  return pruneMarkup(doc, dropDimsOf({ ...doc, cycles, domains, arrows: dropArrowsOf(doc.arrows, gone) }, gone))
}

export function addArrow(doc: WaveDoc, from: Anchor, to: Anchor, id = newId('a')): { doc: WaveDoc; arrowId: string } {
  const arrow: Arrow = { id, from, to, label: '', shape: 'curve' }
  return { doc: { ...doc, arrows: [...doc.arrows, arrow] }, arrowId: arrow.id }
}

export function updateArrow(
  doc: WaveDoc,
  arrowId: string,
  patch: Partial<Pick<Arrow, 'label' | 'shape'>> & { bend?: ArrowOffset | null; labelAt?: ArrowOffset | null },
): WaveDoc {
  const arrow = doc.arrows.find((a) => a.id === arrowId)
  if (!arrow) return doc
  if ('bend' in patch || 'labelAt' in patch) {
    const next: Arrow = { ...arrow }
    if (patch.label !== undefined) next.label = patch.label
    if (patch.shape !== undefined) next.shape = patch.shape
    for (const k of ['bend', 'labelAt'] as const) {
      if (!(k in patch)) continue
      const v = cleanOffset(patch[k])
      if (v && (v.u !== 0 || v.v !== 0)) next[k] = v
      else delete next[k]
    }
    return JSON.stringify(next) === JSON.stringify(arrow) ? doc : { ...doc, arrows: doc.arrows.map((a) => (a.id === arrowId ? next : a)) }
  }
  const basic: Partial<Pick<Arrow, 'label' | 'shape'>> = { ...(patch.label !== undefined ? { label: patch.label } : {}), ...(patch.shape !== undefined ? { shape: patch.shape } : {}) }
  const keys = Object.keys(basic) as (keyof typeof basic)[]
  if (keys.every((k) => arrow[k] === basic[k])) return doc
  return { ...doc, arrows: doc.arrows.map((a) => (a.id === arrowId ? { ...a, ...basic } : a)) }
}

/** 화살표의 끝점을 다른 전이로 옮긴다. 두 끝이 같아지거나 같은 화살표가 이미 있으면 그대로 둔다. */
export function setArrowEnds(doc: WaveDoc, arrowId: string, ends: { from?: Anchor; to?: Anchor }): WaveDoc {
  const arrow = doc.arrows.find((a) => a.id === arrowId)
  if (!arrow) return doc
  const from = ends.from ?? arrow.from
  const to = ends.to ?? arrow.to
  if (from.rowId === to.rowId && from.b === to.b) return doc
  if (from.rowId === arrow.from.rowId && from.b === arrow.from.b && to.rowId === arrow.to.rowId && to.b === arrow.to.b) return doc
  if (doc.arrows.some((x) => x.id !== arrowId && x.from.rowId === from.rowId && x.from.b === from.b && x.to.rowId === to.rowId && x.to.b === to.b)) return doc
  return { ...doc, arrows: doc.arrows.map((a) => (a.id === arrowId ? { ...a, from: { rowId: from.rowId, b: from.b }, to: { rowId: to.rowId, b: to.b } } : a)) }
}

export function deleteArrow(doc: WaveDoc, arrowId: string): WaveDoc {
  const arrows = doc.arrows.filter((a) => a.id !== arrowId)
  return arrows.length === doc.arrows.length ? doc : { ...doc, arrows }
}

/** 저장용: 값 배열을 문서 길이에 맞춰 자른다(편집 중에는 줄였다 늘려도 값이 남도록 자르지 않는다). */
export function trimDoc(doc: WaveDoc): WaveDoc {
  return {
    ...doc,
    domains: doc.domains.map((d) => {
      const n = slotCount(doc, d)
      const gaps = d.gaps?.filter((g) => g.b >= 1 && g.b < n)
      const out: Domain = { ...d, rows: d.rows.map((r) => (r.kind === 'clock' ? r : withRowValues(r, rowValues(r, n)))) }
      if (gaps && gaps.length) out.gaps = gaps
      else delete out.gaps
      return out
    }),
  }
}

function omitGaps(d: Domain): Domain {
  const { gaps: _gaps, ...rest } = d
  return rest
}

/** 칸에 입력한 글자를 행 종류에 맞게 정리한다. text 행은 글자 그대로이고 빈 값은 빈 칸이다. */
export function normalizeCellInput(row: Pick<SignalRow, 'kind'>, text: string): Value {
  return row.kind === 'text' ? text.trim() : normalizeBusInput(text)
}

/** 입력한 bus 값을 정리한다. 빈 값은 Z, x 는 X. */
export function normalizeBusInput(text: string): Value {
  const t = text.trim()
  if (t === '' || t.toLowerCase() === 'z') return 'z'
  if (t.toLowerCase() === 'x') return 'x'
  return t
}

function coerceStyle(raw: unknown): Partial<RowStyle> | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const out: Partial<RowStyle> = {}
  if (o.shape === 'hex' || o.shape === 'rect' || o.shape === 'round') out.shape = o.shape
  if (typeof o.radius === 'number' && Number.isFinite(o.radius)) out.radius = Math.max(0, Math.min(20, Math.round(o.radius)))
  if (o.fill === 'none' || o.fill === 'tint' || o.fill === 'solid') out.fill = o.fill
  if (typeof o.border === 'boolean') out.border = o.border
  if (o.align === 'center' || o.align === 'left') out.align = o.align
  return Object.keys(out).length ? out : null
}

function coerceGaps(raw: unknown, rows: SignalRow[]): Gap[] {
  if (!Array.isArray(raw)) return []
  const ids = new Set(rows.map((r) => r.id))
  const out: Gap[] = []
  const seen = new Set<string>()
  for (const gRaw of raw) {
    const g = gRaw as Record<string, unknown> | null
    if (!g || typeof g.b !== 'number' || !Number.isInteger(g.b) || g.b < 1) continue
    const row = typeof g.row === 'string' ? g.row : null
    if (row !== null && !ids.has(row)) continue
    const key = `${row ?? ''}@${g.b}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ id: typeof g.id === 'string' ? g.id : newId('p'), b: g.b, row })
  }
  return out
}

/** 저장용 압축: 긴 값 배열을 [값, 길이] 묶음(runs)으로 바꾼다. 읽을 때(coerceDoc)는 자동으로 되돌린다. */
export const PACK_MIN_SLOTS = 48

function unrun(runs: unknown[]): Value[] {
  const out: Value[] = []
  for (const run of runs) {
    if (!Array.isArray(run)) continue
    const n = Math.max(0, Math.min(MAX_CYCLES * 2, Math.round(Number(run[1]) || 0)))
    const v = String(run[0])
    for (let i = 0; i < n; i += 1) out.push(v)
  }
  return out.length ? out : ['0']
}

/** 값이 바뀌는 곳마다 한 묶음. */
export function runsOf(values: readonly Value[]): [Value, number][] {
  const runs: [Value, number][] = []
  for (const v of values) {
    const last = runs[runs.length - 1]
    if (last && last[0] === v) last[1] += 1
    else runs.push([v, 1])
  }
  return runs
}

/** Runs of a long values array, kept per array: an edit makes a new array, so unchanged rows are not walked again on every autosave. */
const RUNS_CACHE = new WeakMap<readonly Value[], ReturnType<typeof runsOf>>()
function packedRuns(values: readonly Value[]): ReturnType<typeof runsOf> {
  let r = RUNS_CACHE.get(values)
  if (!r) {
    r = runsOf(values)
    RUNS_CACHE.set(values, r)
  }
  return r
}

/** JSON 에 쓸 문서. values 가 긴 행은 runs 로 바꿔 파일과 임시 저장 크기를 줄인다. */
export function packDoc(doc: WaveDoc): WaveDoc {
  return {
    ...doc,
    domains: doc.domains.map((d) => ({
      ...d,
      rows: d.rows.map((r) => (r.values.length < PACK_MIN_SLOTS ? r : ({ ...r, values: undefined, runs: packedRuns(r.values) } as unknown as SignalRow))),
    })),
  }
}

function coerceBreaks(r: Record<string, unknown>): { breaks?: number[] } {
  if (!Array.isArray(r.breaks)) return {}
  const values = Array.isArray(r.runs) ? unrun(r.runs) : Array.isArray(r.values) ? r.values.map((v) => String(v)) : []
  const breaks = normalizeBreaks(values, r.breaks.filter((b): b is number => typeof b === 'number'))
  return breaks ? { breaks } : {}
}

/** 외부에서 읽은 객체가 문서 모양인지 확인하고, 빠진 값을 채운다. 아니면 null. */
export function coerceDoc(raw: unknown): WaveDoc | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  if (!Array.isArray(o.domains) || o.domains.length === 0) return null
  const domains: Domain[] = []
  for (const dRaw of o.domains) {
    if (!dRaw || typeof dRaw !== 'object') return null
    const d = dRaw as Record<string, unknown>
    if (!Array.isArray(d.rows)) return null
    const rows: SignalRow[] = []
    for (const rRaw of d.rows) {
      if (!rRaw || typeof rRaw !== 'object') return null
      const r = rRaw as Record<string, unknown>
      const kind: RowKind = r.kind === 'bus' ? 'bus' : r.kind === 'text' ? 'text' : r.kind === 'clock' ? 'clock' : r.kind === 'divider' ? 'divider' : 'bit'
      rows.push({
        id: typeof r.id === 'string' ? r.id : newId('r'),
        name: typeof r.name === 'string' ? r.name : '',
        kind,
        width: kind === 'text' ? 1 : typeof r.width === 'number' ? r.width : kind === 'bit' ? 1 : 8,
        color: typeof r.color === 'string' ? r.color : null,
        values: kind === 'clock' || kind === 'divider' ? [] : Array.isArray(r.runs) ? unrun(r.runs) : Array.isArray(r.values) ? r.values.map((v) => String(v)) : [defaultValue(kind)],
        ...(kind === 'bus' || kind === 'text' ? coerceBreaks(r) : {}),
        ...(kind === 'divider' ? { divider: normalizeDivider(r.divider) } : {}),
        ...(kind === 'clock' ? { clock: normalizeClock(r.clock as Partial<ClockSpec> | undefined) } : {}),
        ...(kind === 'bus' && (r.radix === 'hex' || r.radix === 'dec' || r.radix === 'bin') ? { radix: r.radix } : {}),
        ...(kind === 'bus' && coerceAnalog(r.analog) ? { analog: coerceAnalog(r.analog)! } : {}),
        ...(kind === 'bus' && typeof r.valueMap === 'string' ? { valueMap: r.valueMap } : {}),
        ...(kind === 'bus' && r.colorByValue === true ? { colorByValue: true } : {}),
        ...(kind !== 'clock' && normalizeShift(r.shift) !== 0 ? { shift: normalizeShift(r.shift) } : {}),
        ...(typeof r.group === 'string' ? { group: r.group } : {}),
        ...(r.src && typeof (r.src as Record<string, unknown>).path === 'string' ? { src: { path: (r.src as { path: string }).path } } : {}),
        ...(kind !== 'bit' && coerceStyle(r.style) ? { style: coerceStyle(r.style)! } : {}),
      })
    }
    const groups: RowGroup[] = []
    if (Array.isArray(d.groups)) {
      for (const gRaw of d.groups) {
        const g = gRaw as Record<string, unknown> | null
        if (!g || typeof g.id !== 'string') continue
        groups.push({
          id: g.id,
          name: typeof g.name === 'string' ? g.name : '',
          collapsed: g.collapsed === true,
          parent: typeof g.parent === 'string' ? g.parent : null,
        })
      }
    }
    const period = typeof d.period === 'number' && d.period > 0 ? d.period : 10
    const domain: Domain = {
      id: typeof d.id === 'string' ? d.id : newId('d'),
      name: typeof d.name === 'string' ? d.name : 'clk',
      period,
      ...(isTimeUnit(d.periodUnit) ? { periodUnit: d.periodUnit } : {}),
      clock: d.clock !== false,
      rows,
      ...(groups.length ? { groups } : {}),
    }
    const gaps = coerceGaps(d.gaps, rows)
    if (gaps.length) domain.gaps = gaps
    // 깨진 그룹(없는 부모, 이웃하지 않은 행 등)은 읽을 때 바로잡는다
    domains.push(repairGroups(domain))
  }
  const arrows: Arrow[] = []
  if (Array.isArray(o.arrows)) {
    for (const aRaw of o.arrows) {
      const a = aRaw as Record<string, unknown> | null
      const from = a?.from as Anchor | undefined
      const to = a?.to as Anchor | undefined
      if (!a || !from || !to || typeof from.rowId !== 'string' || typeof to.rowId !== 'string') continue
      arrows.push({
        id: typeof a.id === 'string' ? a.id : newId('a'),
        from: { rowId: from.rowId, b: Number(from.b) || 0 },
        to: { rowId: to.rowId, b: Number(to.b) || 0 },
        label: typeof a.label === 'string' ? a.label : '',
        shape: a.shape === 'straight' ? 'straight' : 'curve',
        ...(cleanOffset(a.bend) ? { bend: cleanOffset(a.bend)! } : {}),
        ...(cleanOffset(a.labelAt) ? { labelAt: cleanOffset(a.labelAt)! } : {}),
      })
    }
  }
  const markers: Marker[] = []
  if (Array.isArray(o.markers)) {
    for (const mRaw of o.markers) {
      const m = mRaw as Record<string, unknown> | null
      if (!m || typeof m.t !== 'number' || !Number.isFinite(m.t) || m.t < 0) continue
      markers.push({ id: typeof m.id === 'string' ? m.id : newId('m'), t: m.t, ...(typeof m.label === 'string' && m.label.trim() ? { label: m.label.trim().slice(0, 24) } : {}) })
    }
  }
  const cycles = typeof o.cycles === 'number' ? o.cycles : 24
  const dump = coerceDump(o.dump)
  // a dump document is as long as its file (not limited to MAX_CYCLES, it has no value arrays)
  const out: WaveDoc = { version: DOC_VERSION, cycles: dump ? Math.max(MIN_CYCLES, Math.round(cycles)) : Math.max(MIN_CYCLES, Math.min(MAX_CYCLES, Math.round(cycles))), domains, arrows, markers }
  if (dump) out.dump = dump
  const regions = coerceRegions(o.regions)
  if (regions.length) out.regions = regions
  // 끊김 표시는 도메인 칸 수 안의 경계에만 둘 수 있다
  out.domains = out.domains.map((d) => {
    if (!d.gaps) return d
    const n = slotCount(out, d)
    const gaps = d.gaps.filter((g) => g.b >= 1 && g.b < n)
    return gaps.length === d.gaps.length ? d : gaps.length ? { ...d, gaps } : omitGaps(d)
  })
  const markup = coerceMarkup(o.markup, o.ink)
  if (markup.length) out.markup = markup
  const valueMaps = coerceValueMaps(o.valueMaps)
  if (valueMaps.length) {
    out.valueMaps = valueMaps
    // 없는 이름표를 가리키는 행은 이름표를 잃는다
    const have = new Set(valueMaps.map((m) => m.id))
    out.domains = out.domains.map((d) => (d.rows.some((r) => r.valueMap && !have.has(r.valueMap)) ? { ...d, rows: d.rows.map((r) => (r.valueMap && !have.has(r.valueMap) ? omitKey(r, 'valueMap') : r)) } : d))
  } else {
    out.domains = out.domains.map((d) => (d.rows.some((r) => r.valueMap) ? { ...d, rows: d.rows.map((r) => (r.valueMap ? omitKey(r, 'valueMap') : r)) } : d))
  }
  if (typeof o.nameWidth === 'number' && Number.isFinite(o.nameWidth)) out.nameWidth = clampNameWidth(o.nameWidth)
  if (Array.isArray(o.dims)) {
    const dims: Dimension[] = []
    for (const r of o.dims) {
      const n = r as Record<string, unknown> | null
      const from = n?.from as Anchor | undefined
      const to = n?.to as Anchor | undefined
      if (!n || !from || !to || typeof from.rowId !== 'string' || typeof to.rowId !== 'string') continue
      dims.push({
        id: typeof n.id === 'string' ? n.id : newId('n'),
        from: { rowId: from.rowId, b: Number(from.b) || 0 },
        to: { rowId: to.rowId, b: Number(to.b) || 0 },
        name: typeof n.name === 'string' ? n.name : '',
        override: typeof n.override === 'string' ? n.override : null,
        side: n.side === 'below' ? 'below' : 'above',
      })
    }
    if (dims.length) out.dims = dims
  }
  return out
}

function coerceDump(raw: unknown): DumpInfo | null {
  const o = raw as Record<string, unknown> | null
  if (!o || typeof o !== 'object') return null
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
  const start = num(o.start)
  const end = num(o.end)
  const tick = num(o.tick)
  if (start === null || end === null || tick === null || !(tick > 0) || end < start) return null
  return { name: typeof o.name === 'string' ? o.name : '', start, end, tick }
}

function coerceRegions(raw: unknown): Region[] {
  if (!Array.isArray(raw)) return []
  const out: Region[] = []
  for (const r of raw) {
    const o = r as Record<string, unknown> | null
    if (!o || typeof o.t0 !== 'number' || typeof o.t1 !== 'number' || !Number.isFinite(o.t0) || !Number.isFinite(o.t1)) continue
    out.push({
      id: typeof o.id === 'string' ? o.id : newId('g'),
      t0: Math.min(o.t0, o.t1),
      t1: Math.max(o.t0, o.t1),
      color: (REGION_COLORS as readonly unknown[]).includes(o.color) ? (o.color as RegionColor) : 'yellow',
      label: typeof o.label === 'string' ? o.label : '',
    })
  }
  return out
}

function omitKey<K extends keyof SignalRow>(r: SignalRow, k: K): SignalRow {
  const { [k]: _drop, ...rest } = r
  return rest as SignalRow
}

/** 저장된 숫자 그래프 설정을 읽는다. 모양이 틀리면 null. */
export function coerceAnalog(raw: unknown): AnalogSpec | null {
  const o = raw as Record<string, unknown> | null
  if (!o || typeof o !== 'object') return null
  const h = Math.round(Number(o.height))
  return {
    mode: o.mode === 'interp' ? 'interp' : 'step',
    scale: o.scale === 'all' ? 'all' : 'visible',
    height: h === 2 || h === 3 || h === 4 ? h : 1,
    ...(o.signed === true ? { signed: true } : {}),
  }
}

/** 저장된 값 이름표들을 읽는다. 깨진 항목은 버린다. */
export function coerceValueMaps(raw: unknown): ValueMap[] {
  const out: ValueMap[] = []
  if (!Array.isArray(raw)) return out
  const seen = new Set<string>()
  for (const r of raw) {
    const o = r as Record<string, unknown> | null
    if (!o || typeof o.id !== 'string' || seen.has(o.id)) continue
    const entries: { value: string; name: string }[] = []
    if (Array.isArray(o.entries)) {
      for (const e of o.entries) {
        const x = e as Record<string, unknown> | null
        if (x && typeof x.value === 'string' && typeof x.name === 'string' && x.value.trim() && x.name.trim()) entries.push({ value: x.value.trim(), name: x.name.trim() })
      }
    }
    seen.add(o.id)
    out.push({ id: o.id, name: typeof o.name === 'string' ? o.name : '', entries })
  }
  return out
}

const clampN = (n: unknown, lo: number, hi: number, d: number): number => (typeof n === 'number' && Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d)

export const MARKUP_HIGHLIGHT_WIDTH = 16
export const MARKUP_HIGHLIGHT_OPACITY = 0.32
export const MARKUP_DEFAULT_SIZE = 13

/** 종류별 기본 스타일 */
export function markupDefaults(kind: MarkupKind, color = '#cf4a3c'): Pick<MarkupItem, 'color' | 'width' | 'dash' | 'fill' | 'opacity' | 'size' | 'head'> {
  const base = { color, width: 2, dash: 'solid' as MarkupDash, fill: 'none' as MarkupFill, opacity: 1, size: MARKUP_DEFAULT_SIZE, head: 'none' as MarkupHead }
  if (kind === 'highlighter') return { ...base, width: MARKUP_HIGHLIGHT_WIDTH, opacity: MARKUP_HIGHLIGHT_OPACITY }
  if (kind === 'arrow') return { ...base, head: 'end' }
  if (kind === 'text') return { ...base, width: 1.2 }
  return base
}

/** 항목 하나를 읽는다. 깨졌으면 null. legacy 는 예전 ink 항목(tool: pen, highlighter, note). */
export function coerceMarkupItem(raw: unknown, legacy = false): MarkupItem | null {
  const o = raw as Record<string, unknown> | null
  if (!o || typeof o !== 'object' || !Array.isArray(o.points)) return null
  let kind: MarkupKind | null = null
  if (legacy) kind = o.tool === 'pen' || o.tool === 'highlighter' ? o.tool : o.tool === 'note' ? 'text' : null
  else kind = MARKUP_KINDS.includes(o.kind as MarkupKind) ? (o.kind as MarkupKind) : null
  if (!kind) return null
  const points: [number, number][] = []
  for (const p of o.points) {
    if (Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])) points.push([Number(p[0]), Number(p[1])])
  }
  const need = kind === 'pen' || kind === 'highlighter' || kind === 'text' ? 1 : 2
  if (points.length < need) return null
  const d = markupDefaults(kind, typeof o.color === 'string' ? o.color : '#cf4a3c')
  const item: MarkupItem = {
    id: typeof o.id === 'string' ? o.id : newId('k'),
    kind,
    points: kind === 'pen' || kind === 'highlighter' ? points : points.slice(0, kind === 'text' ? 2 : 2),
    color: d.color,
    width: legacy && kind === 'text' ? 1.2 : clampN(o.width, 0, 40, d.width),
    dash: o.dash === 'dashed' || o.dash === 'dotted' || o.dash === 'solid' ? o.dash : d.dash,
    fill: o.fill === 'tint' || o.fill === 'solid' || o.fill === 'none' ? o.fill : d.fill,
    opacity: clampN(o.opacity, 0.1, 1, d.opacity),
    size: clampN(o.size, 8, 48, d.size),
    head: o.head === 'end' || o.head === 'both' || o.head === 'none' ? o.head : d.head,
  }
  if (typeof o.row === 'string') item.row = o.row
  if (typeof o.row2 === 'string') item.row2 = o.row2
  if (kind === 'text' || kind === 'span') item.text = typeof o.text === 'string' ? o.text : ''
  return item
}

/** 저장된 마크업을 읽는다. 깨진 항목은 버린다. 예전 파일의 ink(펜·형광펜·메모)는 마크업으로 옮겨 앞에 둔다. */
export function coerceMarkup(raw: unknown, legacyInk?: unknown): MarkupItem[] {
  const out: MarkupItem[] = []
  if (Array.isArray(legacyInk)) {
    for (const r of legacyInk) {
      const it = coerceMarkupItem(r, true)
      if (it) out.push(it)
    }
  }
  if (Array.isArray(raw)) {
    for (const r of raw) {
      const it = coerceMarkupItem(r)
      if (it) out.push(it)
    }
  }
  return out
}

/* ── 마크업 고치기 ───────────────────────────────────────────────────── */

export function addMarkup(doc: WaveDoc, ...items: MarkupItem[]): WaveDoc {
  return items.length ? { ...doc, markup: [...(doc.markup ?? []), ...items] } : doc
}

/** 같은 id 의 항목을 patch 로 바꾼다. 바뀐 게 없으면 doc 그대로. */
export function updateMarkup(doc: WaveDoc, id: string, patch: Partial<Omit<MarkupItem, 'id'>>): WaveDoc {
  if (!doc.markup) return doc
  let changed = false
  const markup = doc.markup.map((m) => {
    if (m.id !== id) return m
    const next = { ...m, ...patch }
    if (JSON.stringify(next) === JSON.stringify(m)) return m
    changed = true
    return next
  })
  return changed ? { ...doc, markup } : doc
}

/** 항목들을 통째로 바꾼다(같은 id). 제스처 하나가 여럿을 바꿀 때 쓴다. */
export function replaceMarkup(doc: WaveDoc, items: readonly MarkupItem[]): WaveDoc {
  if (!doc.markup || items.length === 0) return doc
  const by = new Map(items.map((i) => [i.id, i]))
  const markup = doc.markup.map((m) => by.get(m.id) ?? m)
  return markup.some((m, i) => m !== doc.markup![i]) ? { ...doc, markup } : doc
}

export function removeMarkup(doc: WaveDoc, ids: Iterable<string>): WaveDoc {
  const gone = new Set(ids)
  if (!doc.markup || gone.size === 0) return doc
  const markup = doc.markup.filter((i) => !gone.has(i.id))
  if (markup.length === doc.markup.length) return doc
  const { markup: _drop, ...rest } = doc
  return markup.length ? { ...rest, markup } : rest
}

export function clearMarkup(doc: WaveDoc): WaveDoc {
  if (!doc.markup?.length) return doc
  const { markup: _drop, ...rest } = doc
  return rest
}

/** 맨 앞으로 / 맨 뒤로. 고른 항목들의 상대 순서는 지킨다. */
export function reorderMarkup(doc: WaveDoc, ids: Iterable<string>, to: 'front' | 'back'): WaveDoc {
  if (!doc.markup) return doc
  const want = new Set(ids)
  const picked = doc.markup.filter((m) => want.has(m.id))
  if (picked.length === 0 || picked.length === doc.markup.length) return doc
  const rest = doc.markup.filter((m) => !want.has(m.id))
  const markup = to === 'front' ? [...rest, ...picked] : [...picked, ...rest]
  return markup.every((m, i) => m === doc.markup![i]) ? doc : { ...doc, markup }
}
