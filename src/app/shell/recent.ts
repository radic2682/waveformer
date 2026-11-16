/**
 * 최근 파일. 데스크톱에서는 경로를 기억해 다시 연다. 브라우저 미리보기는 경로를 알 수 없어
 * 작은 문서에 한해 내용을 같이 기억한다.
 */
export interface RecentFile {
  path: string | null
  name: string
  at: number
  /** 브라우저에서만 */
  text?: string
}

const KEY = 'waveformer.recent'
const MAX = 8
const MAX_TEXT = 200_000

export function loadRecent(): RecentFile[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown
    if (!Array.isArray(raw)) return []
    return raw
      .filter((r): r is RecentFile => !!r && typeof r.name === 'string' && typeof r.at === 'number')
      .map((r) => ({ path: typeof r.path === 'string' ? r.path : null, name: r.name, at: r.at, text: typeof r.text === 'string' ? r.text : undefined }))
      .slice(0, MAX)
  } catch {
    return []
  }
}

function store(list: RecentFile[]): RecentFile[] {
  try {
    localStorage.setItem(KEY, JSON.stringify(list))
  } catch {}
  return list
}

export function rememberRecent(file: { path: string | null; name: string }, text?: string): RecentFile[] {
  const entry: RecentFile = {
    path: file.path,
    name: file.name,
    at: Date.now(),
    text: file.path === null && text !== undefined && text.length <= MAX_TEXT ? text : undefined,
  }
  const same = (r: RecentFile) => (entry.path !== null ? r.path === entry.path : r.path === null && r.name === entry.name)
  return store([entry, ...loadRecent().filter((r) => !same(r))].slice(0, MAX))
}

export function forgetRecent(entry: RecentFile): RecentFile[] {
  return store(loadRecent().filter((r) => !(r.path === entry.path && r.name === entry.name && r.at === entry.at)))
}

export function clearRecent(): RecentFile[] {
  return store([])
}

export function isWaveFileName(name: string): boolean {
  return /\.(json5?|wavejson)$/i.test(name)
}
