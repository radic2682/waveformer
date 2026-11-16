/**
 * 임시 저장. 고칠 때마다(잠깐 쉬었다가) 지금 문서를 이 컴퓨터(localStorage)에 남겨,
 * 앱을 다시 열거나 화면이 새로 고쳐져도 하던 작업이 돌아오게 한다.
 * 파일 저장을 대신하지 않는다 — 저장하지 않은 변경인지(dirty)도 같이 기억한다.
 */
import { type WaveDoc, coerceDoc } from './model'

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
    const file = o.file && typeof o.file.name === 'string' ? { path: typeof o.file.path === 'string' ? o.file.path : null, name: o.file.name } : { path: null, name: '제목 없음' }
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
    store.setItem(KEY, JSON.stringify({ ...draft, at }))
    return at
  } catch {
    return null
  }
}
