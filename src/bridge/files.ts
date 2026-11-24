/**
 * 파일 열기·저장. Tauri 안에서는 대화상자 + fs 플러그인, 브라우저 미리보기에서는
 * <input type=file> 과 다운로드로 대신한다. Tauri 모듈은 쓸 때 동적으로 불러온다(window.ts 참고).
 */
import { t } from '../i18n'
import { isDesktop } from './window'
import { firstFreeName, joinPath, routeSave, sanitizeFileName } from '../core/saveTarget'
import { mcpAllowPath } from './mcp'

/**
 * The fs scope only covers files the app was given this run (dialogs, drops, launch arguments).
 * Paths remembered from an earlier run (restored tabs, recent files, the default folder) must be allowed
 * again before any read or write, or the plugin refuses them with "forbidden path".
 */
export async function allowUserPath(path: string): Promise<void> {
  if (!isDesktop()) return
  await mcpAllowPath(path).catch(() => undefined)
}

export interface FileRef {
  /** 브라우저에서는 경로를 알 수 없어 null */
  path: string | null
  name: string
}

const waveFilters = () => [{ name: t('file.waveFilter'), extensions: ['json', 'json5', 'wavejson'] }]

export function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path
}

/** VCD 는 커서 글로 읽지 않는다. 부르는 쪽이 vcd 가 있으면 보기 화면으로 넘긴다. */
export type OpenedFile = FileRef & { text: string; vcd?: { file?: File; path?: string } }

export async function openWaveFile(folder?: string | null): Promise<OpenedFile | null> {
  if (!isDesktop()) return browserPick('.json,.json5,.wavejson,.vcd')
  const { open } = await import('@tauri-apps/plugin-dialog')
  const path = await open({ multiple: false, directory: false, ...(folder ? { defaultPath: folder } : {}), filters: [{ name: 'Waveform (WaveJSON, VCD)', extensions: ['json', 'json5', 'wavejson', 'vcd'] }] })
  if (typeof path !== 'string') return null
  if (/\.vcd$/i.test(path)) return { path, name: baseName(path), text: '', vcd: { path } }
  const { readTextFile } = await import('@tauri-apps/plugin-fs')
  return { path, name: baseName(path), text: await readTextFile(path) }
}

/** 기본 저장 폴더를 고르는 대화상자. 데스크톱 전용. 취소하면 null. */
export async function pickFolder(current?: string | null): Promise<string | null> {
  if (!isDesktop()) return null
  const { open } = await import('@tauri-apps/plugin-dialog')
  const path = await open({ directory: true, multiple: false, ...(current ? { defaultPath: current } : {}) })
  return typeof path === 'string' ? path : null
}

/** 폴더 안에서 아직 없는 파일 경로. 있으면 "이름 2", "이름 3" 으로 번호를 붙인다. 덮어쓰지 않는다. */
export async function freePathInFolder(folder: string, name: string, fallback: string): Promise<string> {
  const stem = sanitizeFileName(name, fallback)
  const fileName = await firstFreeName(stem, 'wavejson', async (n) => {
    const p = joinPath(folder, n)
    await mcpAllowPath(p) // 폴더 선택 권한은 이번 실행에서만 유효하므로 이 파일만 다시 허용한다
    return pathExists(p)
  })
  return joinPath(folder, fileName)
}

export interface SaveOptions {
  /** 다른 이름으로 저장 */
  saveAs?: boolean
  /** 기본 저장 폴더 */
  folder?: string | null
}

/** 경로가 있으면 그대로, 없으면 기본 저장 폴더에, 폴더도 없으면 저장 대화상자를 띄운다. 취소하면 null. */
export async function saveWaveFile(text: string, target: FileRef, opts: SaveOptions = {}): Promise<FileRef | null> {
  if (!isDesktop()) {
    download(new Blob([text], { type: 'application/json' }), withExt(target.name, 'json'))
    return { path: null, name: withExt(target.name, 'json') }
  }
  const route = routeSave({ path: opts.saveAs ? null : target.path, saveAs: !!opts.saveAs, folder: opts.folder ?? null })
  let path = opts.saveAs ? null : target.path
  if (route === 'folder' && opts.folder) {
    path = await freePathInFolder(opts.folder, target.name, t('untitled'))
  } else if (!path) {
    const { save } = await import('@tauri-apps/plugin-dialog')
    const name = withExt(target.name, 'json')
    path = await save({ defaultPath: opts.folder ? joinPath(opts.folder, name) : name, filters: waveFilters() })
    if (!path) return null
  }
  await allowUserPath(path)
  const { writeTextFile } = await import('@tauri-apps/plugin-fs')
  await writeTextFile(path, text)
  return { path, name: baseName(path) }
}

export async function saveImageFile(data: Blob, kind: 'png' | 'svg', suggested: string, folder?: string | null): Promise<string | null> {
  const name = withExt(suggested, kind)
  if (!isDesktop()) {
    download(data, name)
    return name
  }
  const { save } = await import('@tauri-apps/plugin-dialog')
  const path = await save({ defaultPath: folder ? joinPath(folder, name) : name, filters: [{ name: kind.toUpperCase(), extensions: [kind] }] })
  if (!path) return null
  const { writeFile } = await import('@tauri-apps/plugin-fs')
  await writeFile(path, new Uint8Array(await data.arrayBuffer()))
  return path
}

/** 저장하지 않은 변경을 버려도 되는지 묻는다. */
export async function confirmDiscard(message: string): Promise<boolean> {
  if (!isDesktop()) return window.confirm(message)
  const { ask } = await import('@tauri-apps/plugin-dialog')
  return ask(message, { title: 'Waveformer', kind: 'warning', okLabel: t('dialog.discard'), cancelLabel: t('common.cancel') })
}

export async function showError(message: string): Promise<void> {
  if (!isDesktop()) {
    window.alert(message)
    return
  }
  const { message: show } = await import('@tauri-apps/plugin-dialog')
  await show(message, { title: 'Waveformer', kind: 'error' })
}

function withExt(name: string, ext: string): string {
  const stem = name.replace(/\.(json5?|wavejson|png|svg)$/i, '')
  return `${stem}.${ext}`
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function browserPick(accept: string): Promise<OpenedFile | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.onchange = () => {
      const file = input.files?.[0]
      if (!file) return resolve(null)
      if (/\.vcd$/i.test(file.name)) return resolve({ path: null, name: file.name, text: '', vcd: { file } })
      void file.text().then((text) => resolve({ path: null, name: file.name, text }))
    }
    input.oncancel = () => resolve(null)
    input.click()
  })
}

/** PNG 를 클립보드에 넣는다 — PPT·Confluence 에 바로 붙여넣기용. */
export async function copyImageToClipboard(png: Blob): Promise<void> {
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })])
}

/** 경로로 파일을 읽는다(최근 파일·끌어다 놓기). 데스크톱 전용 */
export async function readWaveFile(path: string): Promise<FileRef & { text: string }> {
  await allowUserPath(path)
  const { readTextFile } = await import('@tauri-apps/plugin-fs')
  return { path, name: baseName(path), text: await readTextFile(path) }
}

/** 끌어다 놓은 브라우저 File 을 읽는다 */
export async function readDroppedFile(file: File): Promise<FileRef & { text: string }> {
  return { path: null, name: file.name, text: await file.text() }
}

/* ── used by the built-in MCP server: plain path access, no dialogs ── */

export async function pathExists(path: string): Promise<boolean> {
  await allowUserPath(path)
  const { exists } = await import('@tauri-apps/plugin-fs')
  return exists(path)
}

export async function writeTextAt(path: string, text: string): Promise<void> {
  await allowUserPath(path)
  const { writeTextFile } = await import('@tauri-apps/plugin-fs')
  await writeTextFile(path, text)
}

export async function writeBytesAt(path: string, bytes: Uint8Array): Promise<void> {
  await allowUserPath(path)
  const { writeFile } = await import('@tauri-apps/plugin-fs')
  await writeFile(path, bytes)
}

export async function readTextAt(path: string): Promise<string> {
  await allowUserPath(path)
  const { readTextFile } = await import('@tauri-apps/plugin-fs')
  return readTextFile(path)
}
