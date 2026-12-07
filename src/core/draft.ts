/**
 * 임시 저장. 고칠 때마다(잠깐 쉬었다가) 지금 문서를 이 컴퓨터(localStorage)에 남겨,
 * 앱을 다시 열거나 화면이 새로 고쳐져도 하던 작업이 돌아오게 한다.
 * 파일 저장을 대신하지 않는다 — 저장하지 않은 변경인지(dirty)도 같이 기억한다.
 */
import { type WaveDoc, coerceDoc, createDoc, packDoc } from './model'
import { untitledFile } from './untitled'

export interface Draft {
  doc: WaveDoc
  file: { path: string | null; name: string }
  /** 파일에 저장하지 않은 변경이 있었는가 */
  dirty: boolean
  /** 임시 저장한 시각(ms) */
  at: number
}

const KEY = 'waveformer.draft.v1'

export interface DraftStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

function storage(): DraftStorage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage
  } catch {
    return undefined
  }
}

export function loadDraft(store: DraftStorage | undefined = storage()): Draft | null {
  if (!store) return null
  try {
    const raw = store.getItem(KEY)
    if (!raw) return null
    const o = JSON.parse(raw) as Partial<Draft>
    const doc = coerceDoc(o.doc)
    if (!doc) return null
    const file = o.file && typeof o.file.name === 'string' ? { path: typeof o.file.path === 'string' ? o.file.path : null, name: o.file.name } : untitledFile()
    return { doc, file, dirty: o.dirty === true, at: typeof o.at === 'number' ? o.at : 0 }
  } catch {
    return null
  }
}

/** 성공하면 저장한 시각, 실패하면(용량·사생활 모드 등) null */
export function saveDraft(draft: Omit<Draft, 'at'>, store: DraftStorage | undefined = storage()): number | null {
  if (!store) return null
  try {
    const at = Date.now()
    store.setItem(KEY, JSON.stringify({ ...draft, doc: packDoc(draft.doc), at }))
    return at
  } catch {
    return null
  }
}

/* ── 탭 세션 ─────────────────────────────────────────────────────────── */

/** 다시 열 때 되살리는 탭 하나. 되돌리기 기록은 남기지 않는다. */
export interface SessionTab {
  id: string
  doc: WaveDoc
  file: { path: string | null; name: string }
  /** 파일에 저장하지 않은 변경이 있었는가 */
  dirty: boolean
  zoom: number | null
  /** 없으면 diagram. VCD 탭의 doc 는 자리표시 문서다. */
  kind?: 'diagram' | 'vcd'
  viewMode?: boolean
  vcd?: { name: string; size: number; path: string | null; session: string | null; seeded?: boolean }
}

export interface Session {
  tabs: SessionTab[]
  /** 열려 있던 탭. 탭이 하나도 없으면 null */
  activeId: string | null
  at: number
}

const SESSION_KEY = 'waveformer.session.v1'
export const MAX_SESSION_TABS = 24

/** The packed JSON of a document, kept per document object: autosave runs after every zoom and scroll too, and the document did not change then. */
const DOC_JSON = new WeakMap<WaveDoc, string>()
function docJson(doc: WaveDoc): string {
  let j = DOC_JSON.get(doc)
  if (j === undefined) {
    j = JSON.stringify(packDoc(doc))
    DOC_JSON.set(doc, j)
  }
  return j
}

export function serializeSession(s: Omit<Session, 'at'>, at: number): string {
  const tabs = s.tabs.map((t) => {
    const head = JSON.stringify({ ...t, doc: undefined })
    return `${head.slice(0, -1)},"doc":${docJson(t.doc)}}`
  })
  return `{"tabs":[${tabs.join(',')}],"activeId":${JSON.stringify(s.activeId)},"at":${at}}`
}

function coerceFile(raw: unknown): { path: string | null; name: string } {
  const f = raw as { path?: unknown; name?: unknown } | null | undefined
  if (f && typeof f.name === 'string') return { path: typeof f.path === 'string' ? f.path : null, name: f.name }
  return untitledFile()
}

function coerceVcd(raw: unknown): SessionTab['vcd'] | undefined {
  const v = raw as { name?: unknown; size?: unknown; path?: unknown; session?: unknown; seeded?: unknown } | null | undefined
  if (!v || typeof v.name !== 'string') return undefined
  return {
    name: v.name,
    size: typeof v.size === 'number' && Number.isFinite(v.size) ? v.size : 0,
    path: typeof v.path === 'string' ? v.path : null,
    session: typeof v.session === 'string' ? v.session : null,
    ...(v.seeded === true ? { seeded: true } : {}),
  }
}

/** 깨진 탭은 건너뛰고, 아이디가 겹치면 뒤쪽을 버린다. 읽을 수 있는 탭이 없으면 빈 세션. */
export function parseSession(raw: string | null): Session | null {
  if (!raw) return null
  try {
    const o = JSON.parse(raw) as { tabs?: unknown; activeId?: unknown; at?: unknown }
    if (!Array.isArray(o.tabs)) return null
    const seen = new Set<string>()
    const tabs: SessionTab[] = []
    for (const t of o.tabs.slice(0, MAX_SESSION_TABS)) {
      const r = t as Partial<SessionTab> | null
      if (!r || typeof r.id !== 'string' || seen.has(r.id)) continue
      const vcd = coerceVcd(r.kind === 'vcd' ? r.vcd : undefined)
      const doc = coerceDoc(r.doc) ?? (vcd ? createDoc() : null)
      if (!doc) continue
      if (r.kind === 'vcd' && !vcd) continue
      seen.add(r.id)
      tabs.push({
        id: r.id,
        doc,
        file: coerceFile(r.file),
        dirty: r.dirty === true,
        zoom: typeof r.zoom === 'number' && Number.isFinite(r.zoom) && r.zoom > 0 ? r.zoom : null,
        ...(vcd ? { kind: 'vcd' as const, vcd } : {}),
        ...(r.viewMode === true ? { viewMode: true } : {}),
      })
    }
    const activeId = typeof o.activeId === 'string' && seen.has(o.activeId) ? o.activeId : (tabs[0]?.id ?? null)
    return { tabs, activeId, at: typeof o.at === 'number' ? o.at : 0 }
  } catch {
    return null
  }
}

/** 저장된 세션. 예전 한 문서짜리 임시 저장본만 있으면 탭 하나로 바꿔 돌려준다. */
export function loadSession(store: DraftStorage | undefined = storage()): Session | null {
  if (!store) return null
  try {
    const session = parseSession(store.getItem(SESSION_KEY))
    if (session) return session
  } catch {
    // 아래에서 예전 임시 저장본을 본다
  }
  const legacy = loadDraft(store)
  if (!legacy) return null
  const id = 'tab-restored'
  return { tabs: [{ id, doc: legacy.doc, file: legacy.file, dirty: legacy.dirty, zoom: null }], activeId: id, at: legacy.at }
}

/** 성공하면 저장한 시각, 실패하면 null */
export function saveSession(session: Omit<Session, 'at'>, store: DraftStorage | undefined = storage()): number | null {
  if (!store) return null
  try {
    const at = Date.now()
    store.setItem(SESSION_KEY, serializeSession(session, at))
    return at
  } catch {
    return null
  }
}
