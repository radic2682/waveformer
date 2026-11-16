/** Name of a document that has never been saved. Stored in the language of the moment, recognised in any language. */
import { tIn, t } from '../i18n'

export interface FileRef {
  path: string | null
  name: string
}

export function untitledFile(): FileRef {
  return { path: null, name: t('untitled') }
}

export function isUntitledName(name: string): boolean {
  return name === tIn('ko', 'untitled') || name === tIn('en', 'untitled')
}

/** What to show for a file: untitled documents follow the current language. */
export function displayName(file: FileRef): string {
  return file.path === null && isUntitledName(file.name) ? t('untitled') : file.name
}
