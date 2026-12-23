/**
 * 탭 목록 상태. 순수 함수만 둔다 — 화면(App)은 지금 편집 중인 탭의 살아 있는 상태를
 * update 로 여기에 맡기고, 탭을 바꿀 때 목표 탭의 기록을 다시 꺼내 간다.
 */
import type { WaveDoc } from '../../core/model'
import type { SessionTab } from '../../core/draft'
import { isUntitledName } from '../../core/untitled'

export interface TabFile {
  path: string | null
  name: string
}

/** 탭의 종류. 다이어그램 탭은 문서를 편집하고, VCD 탭은 큰 덤프 파일을 보기만 한다. */
export type TabKind = 'diagram' | 'vcd'

/** VCD 탭이 다시 열릴 때 필요한 것: 파일과, 직렬화한 보기 세션(신호·구간·표지·진법·확대) */
export interface VcdTabInfo {
  name: string
  size: number
  path: string | null
  /** 보기 세션 JSON(session.ts). 아직 없으면 null */
  session: string | null
  /** the first signals were chosen already (a new tab picks the ones that stand out, once) */
  seeded?: boolean
}

export interface TabState {
  id: string
  /** 없으면 diagram */
  kind?: TabKind
  /** 보기 모드. 켜면 문서를 고칠 수 없다. VCD 탭은 이 값과 상관없이 늘 보기 모드다. */
  viewMode?: boolean
  vcd?: VcdTabInfo
  doc: WaveDoc
  /** 마지막으로 저장한 문서. doc 와 다른 객체이면 저장 안 한 변경이 있는 것이다. */
  saved: WaveDoc
  past: WaveDoc[]
  future: WaveDoc[]
  file: TabFile
  zoom: number
  scroll: { left: number; top: number }
}

export interface TabsState {
  tabs: TabState[]
  activeId: string | null
}

export type TabsAction =
  | { type: 'open'; tab: TabState; replaceId?: string }
  | { type: 'close'; id: string }
  | { type: 'closeMany'; ids: readonly string[] }
  | { type: 'focus'; id: string }
  | { type: 'reorder'; from: number; to: number }
  | { type: 'update'; id: string; patch: Partial<Omit<TabState, 'id'>> }

export const EMPTY_TABS: TabsState = { tabs: [], activeId: null }



let counter = 0
export function newTabId(): string {
  counter += 1
  return `tab-${Date.now().toString(36)}-${counter}`
}

export function isDirty(tab: Pick<TabState, 'doc' | 'saved' | 'kind'>): boolean {
  // a dump document has no values to save (its view state is not a file); a converted tab is a diagram again
  return tab.doc.dump === undefined && tab.doc !== tab.saved
}

/** 빈 새 문서를 아직 건드리지 않은 탭. 파일이나 예제를 열 때 이 탭은 쌓지 않고 바꿔 쓴다. */
export function isPristine(tab: TabState): boolean {
  return tab.kind !== 'vcd' && tab.file.path === null && isUntitledName(tab.file.name) && !isDirty(tab) && tab.past.length === 0 && tab.future.length === 0
}

/** 같은 파일인지 비교하는 키. 드라이브 글자가 있는 Windows 경로는 대소문자와 구분자를 무시한다. */
export function pathKey(path: string): string {
  const slashed = path.replaceAll('\\', '/')
  return /^[a-z]:\//i.test(slashed) ? slashed.toLowerCase() : slashed
}

export function findByPath(tabs: readonly TabState[], path: string): TabState | undefined {
  const key = pathKey(path)
  return tabs.find((t) => t.file.path !== null && pathKey(t.file.path) === key)
}

export function tabsReducer(state: TabsState, action: TabsAction): TabsState {
  switch (action.type) {
    case 'open': {
      const at = action.replaceId ? state.tabs.findIndex((t) => t.id === action.replaceId) : -1
      if (at >= 0) {
        const tabs = state.tabs.slice()
        tabs[at] = action.tab
        return { tabs, activeId: action.tab.id }
      }
      // 새 탭은 지금 탭 오른쪽에 붙는다
      const cur = state.tabs.findIndex((t) => t.id === state.activeId)
      const tabs = state.tabs.slice()
      tabs.splice(cur >= 0 ? cur + 1 : tabs.length, 0, action.tab)
      return { tabs, activeId: action.tab.id }
    }
    case 'close': {
      const at = state.tabs.findIndex((t) => t.id === action.id)
      if (at < 0) return state
      const tabs = state.tabs.filter((t) => t.id !== action.id)
      if (state.activeId !== action.id) return { tabs, activeId: state.activeId }
      // 닫은 자리를 오른쪽 탭이 이어받고, 맨 끝이었으면 왼쪽 탭
      const next = tabs[at] ?? tabs[at - 1] ?? null
      return { tabs, activeId: next ? next.id : null }
    }
    case 'closeMany':
      return withoutTabs(state, action.ids)
    case 'focus':
      return state.activeId === action.id || !state.tabs.some((t) => t.id === action.id) ? state : { ...state, activeId: action.id }
    case 'reorder': {
      const { from, to } = action
      const n = state.tabs.length
      if (from === to || from < 0 || from >= n || to < 0 || to >= n) return state
      const tabs = state.tabs.slice()
      const [moved] = tabs.splice(from, 1)
      tabs.splice(to, 0, moved!)
      return { ...state, tabs }
    }
    case 'update': {
      const at = state.tabs.findIndex((t) => t.id === action.id)
      if (at < 0) return state
      const tabs = state.tabs.slice()
      tabs[at] = { ...tabs[at]!, ...action.patch }
      return { ...state, tabs }
    }
  }
}

/** Ctrl+Tab 으로 delta 만큼 옮겨 간 탭의 아이디. 끝에서 처음으로 돌아간다. */
export function cycleTabId(state: TabsState, delta: number): string | null {
  const n = state.tabs.length
  if (n === 0) return null
  const cur = Math.max(0, state.tabs.findIndex((t) => t.id === state.activeId))
  return state.tabs[(((cur + delta) % n) + n) % n]!.id
}

/** 끌고 있는 탭의 가운데가 지나간 다른 탭의 수 = 놓을 자리 */
export function dropIndex(rects: { left: number; width: number }[], from: number, dx: number): number {
  const me = rects[from]
  if (!me) return from
  const center = me.left + me.width / 2 + dx
  let target = 0
  rects.forEach((r, i) => {
    if (i !== from && r.left + r.width / 2 < center) target += 1
  })
  return target
}

/**
 * A restored dump tab that needs a fresh placeholder document. A dump tab converted to a diagram is also kind 'vcd'
 * and has no `dump`, but it was renamed (name.json), while sessions from before dump documents kept the .vcd name.
 */
export function needsDumpPlaceholder(t: Pick<SessionTab, 'kind' | 'vcd' | 'doc' | 'file'>): boolean {
  return t.kind === 'vcd' && !!t.vcd && !t.doc.dump && t.file.name === t.vcd.name
}

/** 저장 안 한 변경이 있는 탭. 주어진 아이디만 보고 싶으면 ids 로 좁힌다. */
export function dirtyTabs(state: TabsState, ids?: readonly string[]): TabState[] {
  return state.tabs.filter((t) => isDirty(t) && (!ids || ids.includes(t.id)))
}

/**
 * 탭 여러 개를 한꺼번에 닫은 뒤의 상태. 보고 있던 탭이 닫히면 그 자리를 오른쪽 탭이, 없으면 왼쪽 탭이 이어받는다.
 */
export function withoutTabs(state: TabsState, ids: readonly string[]): TabsState {
  const drop = new Set(ids)
  if (!state.tabs.some((t) => drop.has(t.id))) return state
  const tabs = state.tabs.filter((t) => !drop.has(t.id))
  if (state.activeId === null || !drop.has(state.activeId)) return { tabs, activeId: state.activeId }
  const at = state.tabs.findIndex((t) => t.id === state.activeId)
  const right = state.tabs.slice(at + 1).find((t) => !drop.has(t.id))
  const left = state.tabs.slice(0, at).reverse().find((t) => !drop.has(t.id))
  const next = right ?? left ?? null
  return { tabs, activeId: next ? next.id : null }
}

/**
 * 다시 열 때 되살릴 세션 내용. 탭 목록에 적힌 값 그대로 쓴다(지금 탭은 먼저 stashActive 로 적어 둔다).
 * exclude 에 든 탭은 버리기로 한 것이라 빼고, 보던 탭이 빠지면 이웃 탭으로 옮긴다.
 */
export function sessionInput(state: TabsState, exclude: readonly string[] = []): { tabs: SessionTab[]; activeId: string | null } {
  const kept = withoutTabs(state, exclude)
  return {
    tabs: kept.tabs.map((t) => ({
      id: t.id,
      doc: t.doc,
      file: t.file,
      dirty: isDirty(t),
      zoom: t.zoom,
      ...(t.kind === 'vcd' ? { kind: 'vcd' as const, vcd: t.vcd } : {}),
      ...(t.viewMode ? { viewMode: true } : {}),
    })),
    activeId: kept.activeId,
  }
}
