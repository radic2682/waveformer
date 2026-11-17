/** Where a Save goes: own path, the default save folder, or a dialog. Pure helpers, no file access. */

export type SaveRoute = 'path' | 'folder' | 'dialog'

export interface SaveRouteInput {
  /** The document's own file path, null if it was never saved. */
  path: string | null
  /** True for Save as. */
  saveAs: boolean
  /** The default save folder, null or empty when none is set. */
  folder: string | null
}

export function routeSave({ path, saveAs, folder }: SaveRouteInput): SaveRoute {
  if (saveAs) return 'dialog'
  if (path) return 'path'
  return folder && folder.trim() ? 'folder' : 'dialog'
}

const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i

/** A file name stem that is valid on Windows. Falls back when nothing usable is left. */
export function sanitizeFileName(name: string, fallback: string): string {
  // eslint-disable-next-line no-control-regex
  const clean = (s: string) => s.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '').replace(/\s+/g, ' ').replace(/^[\s.]+|[\s.]+$/g, '')
  let stem = clean(name.replace(/\.(json5?|wavejson)$/i, ''))
  if (!stem) stem = clean(fallback)
  if (!stem) stem = 'Untitled'
  if (RESERVED.test(stem)) stem = `${stem}_`
  return stem
}

/** "name.wavejson", "name 2.wavejson", "name 3.wavejson", ... */
export function numberedName(stem: string, ext: string, n: number): string {
  return n <= 1 ? `${stem}.${ext}` : `${stem} ${n}.${ext}`
}

/** The first file name in the series that does not exist yet. Never returns an existing name. */
export async function firstFreeName(stem: string, ext: string, exists: (fileName: string) => boolean | Promise<boolean>, limit = 999): Promise<string> {
  for (let n = 1; n <= limit; n += 1) {
    const candidate = numberedName(stem, ext, n)
    if (!(await exists(candidate))) return candidate
  }
  throw new Error(`Too many files named ${stem}.`)
}

/** Joins a folder and a file name with the folder's own separator. */
export function joinPath(folder: string, fileName: string): string {
  const sep = folder.includes('\\') || /^[A-Za-z]:$/.test(folder) ? '\\' : '/'
  return folder.replace(/[\\/]+$/, '') + sep + fileName
}
