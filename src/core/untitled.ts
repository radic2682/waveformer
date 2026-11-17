/** Name of a document that has never been saved. Stored in the language of the moment, recognised in any language. */
import { tIn, t } from '../i18n'

export interface FileRef {
  path: string | null
  name: string
}

/** Number of an untitled name ("제목 없음" → 1, "Untitled 3" → 3), or null if the name is not an untitled name. */
export function untitledNumber(name: string): number | null {
  for (const base of [tIn('ko', 'untitled'), tIn('en', 'untitled')]) {
    if (name === base) return 1
    if (name.startsWith(base + ' ')) {
      const rest = name.slice(base.length + 1)
      if (/^[1-9]\d*$/.test(rest)) return Number(rest)
    }
  }
  return null
}

function untitledName(n: number): string {
  return n <= 1 ? t('untitled') : `${t('untitled')} ${n}`
}

/** A new untitled file. Pass the files already open so the name gets the lowest free number. */
export function untitledFile(open: readonly FileRef[] = []): FileRef {
  const taken = new Set(open.filter((f) => f.path === null).map((f) => untitledNumber(f.name)))
  let n = 1
  while (taken.has(n)) n += 1
  return { path: null, name: untitledName(n) }
}

export function isUntitledName(name: string): boolean {
  return untitledNumber(name) !== null
}

/** What to show for a file: untitled documents follow the current language. */
export function displayName(file: FileRef): string {
  if (file.path !== null) return file.name
  const n = untitledNumber(file.name)
  return n === null ? file.name : untitledName(n)
}
