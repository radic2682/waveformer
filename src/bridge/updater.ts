/**
 * 업데이트 확인과 설치. 플러그인은 쓸 때 동적으로 불러온다(window.ts 참고).
 * 릴리스 빌드가 아니면 endpoint 가 비어 있어 확인이 오류로 끝난다. 호출하는 쪽이 오류를 처리한다.
 */
import { isDesktop } from './window'

export interface InstallProgress {
  done: number
  /** 서버가 크기를 알려 주지 않으면 null */
  total: number | null
}

export interface AvailableUpdate {
  version: string
  notes: string
  install(onProgress: (p: InstallProgress) => void): Promise<void>
}

/** 새 버전이 있으면 돌려주고, 없으면 null. 브라우저에서는 항상 null. */
export async function checkForUpdate(): Promise<AvailableUpdate | null> {
  if (!isDesktop()) return null
  const { check } = await import('@tauri-apps/plugin-updater')
  const update = await check()
  if (!update) return null
  return {
    version: update.version,
    notes: (update.body ?? '').trim(),
    async install(onProgress) {
      let done = 0
      let total: number | null = null
      await update.downloadAndInstall((event) => {
        if (event.event === 'Started') {
          total = event.data.contentLength ?? null
          onProgress({ done, total })
        } else if (event.event === 'Progress') {
          done += event.data.chunkLength
          onProgress({ done, total })
        }
      })
    },
  }
}

export async function restartApp(): Promise<void> {
  if (!isDesktop()) return
  const { relaunch } = await import('@tauri-apps/plugin-process')
  await relaunch()
}
