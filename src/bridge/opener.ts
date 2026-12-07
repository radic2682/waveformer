/**
 * 파일 연결로 들어온 경로. 앱을 파일로 열었을 때(시작 인자)와, 이미 떠 있는 앱에 다른 파일을
 * 열었을 때(두 번째 실행) 모두 Rust 쪽이 경로를 넘겨 준다. 브라우저에서는 아무 일도 없다.
 */
import { isDesktop } from './window'

export const OPEN_FILES_EVENT = 'open-files'

/** 시작할 때 받은 경로. 한 번 가져가면 비워진다. */
export async function takeLaunchFiles(): Promise<string[]> {
  if (!isDesktop()) return []
  const { invoke } = await import('@tauri-apps/api/core')
  return invoke<string[]>('take_launch_files')
}

/** 앱이 떠 있는 동안 다른 파일을 열어 달라는 요청을 지켜본다. */
export async function watchOpenFiles(onPaths: (paths: string[]) => void): Promise<() => void> {
  if (!isDesktop()) return () => undefined
  const { listen } = await import('@tauri-apps/api/event')
  return listen<string[]>(OPEN_FILES_EVENT, (e) => onPaths(e.payload))
}

/** Opens the user manual on GitHub in the default browser (the address is fixed on the Rust side). */
export async function openManual(lang: 'ko' | 'en'): Promise<void> {
  if (!isDesktop()) {
    window.open(`https://github.com/radic2682/waveformer/blob/main/docs/manual/${lang}.md`, '_blank', 'noreferrer')
    return
  }
  const { invoke } = await import('@tauri-apps/api/core')
  await invoke('open_manual', { lang })
}
