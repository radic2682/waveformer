/**
 * VCD 파일 고르기와 세션 파일 읽고 쓰기. 파일 객체(File)는 브라우저와 데스크톱 웹뷰에서 모두
 * 스트림으로 읽을 수 있어 고르기는 <input type=file> 로 한다(경로 권한이 필요 없다).
 * 끌어다 놓은 파일 경로(데스크톱)만 fs 플러그인으로 덩어리씩 읽는다.
 */
import { isDesktop } from '../bridge/window'
import { allowUserPath } from '../bridge/files'
import type { VcdSource } from './client'

export function isVcdFileName(name: string): boolean {
  return /\.vcd$/i.test(name)
}

export function sourceFromFile(file: File): VcdSource {
  return { name: file.name, size: file.size, path: null, file }
}

const CHUNK = 4 << 20

/** 데스크톱에서 경로로 읽는다. 덩어리를 메인이 읽어 Worker 로 보낸다. */
export async function sourceFromPath(path: string): Promise<VcdSource> {
  await allowUserPath(path)
  const { stat } = await import('@tauri-apps/plugin-fs')
  const info = await stat(path)
  return {
    name: path.split(/[\\/]/).pop() ?? path,
    size: info.size,
    path,
    chunks: async function* () {
      const { open } = await import('@tauri-apps/plugin-fs')
      const handle = await open(path, { read: true })
      try {
        for (;;) {
          const buf = new Uint8Array(CHUNK)
          const n = await handle.read(buf)
          if (!n) break
          yield n === CHUNK ? buf : buf.slice(0, n)
        }
      } finally {
        await handle.close()
      }
    },
  }
}

function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.onchange = () => resolve(input.files?.[0] ?? null)
    input.oncancel = () => resolve(null)
    input.click()
  })
}

export async function pickVcd(): Promise<VcdSource | null> {
  const file = await pickFile('.vcd')
  return file ? sourceFromFile(file) : null
}

export async function pickSessionText(): Promise<string | null> {
  const file = await pickFile('.json,.wfview')
  return file ? file.text() : null
}

/** 세션을 저장한다. 데스크톱은 저장 대화상자, 브라우저는 내려받기. 취소하면 false. */
export async function saveSessionText(text: string, name: string): Promise<boolean> {
  if (!isDesktop()) {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download = name
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    return true
  }
  const { save } = await import('@tauri-apps/plugin-dialog')
  const path = await save({ defaultPath: name, filters: [{ name: 'Waveformer view', extensions: ['json'] }] })
  if (!path) return false
  await allowUserPath(path)
  const { writeTextFile } = await import('@tauri-apps/plugin-fs')
  await writeTextFile(path, text)
  return true
}
