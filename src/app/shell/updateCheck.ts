/**
 * 업데이트 확인 설정과 확인 주기. 자동 확인은 시작하고 잠시 뒤 하루에 한 번만 한다.
 * 이 파일은 순수 로직이고, 실제 확인은 bridge/updater.ts 가 한다.
 */
export const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000
/** 시작 직후의 화면 그리기와 겹치지 않게 기다리는 시간 */
export const STARTUP_DELAY_MS = 8000

export interface UpdatePrefs {
  /** 자동으로 확인하는가 */
  auto: boolean
  /** 마지막으로 확인에 성공한 시각(ms) */
  lastCheck: number | null
}

const KEY = 'waveformer.update'
export const DEFAULT_UPDATE_PREFS: UpdatePrefs = { auto: true, lastCheck: null }

export interface PrefsStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

function storage(): PrefsStorage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage
  } catch {
    return undefined
  }
}

export function loadUpdatePrefs(store: PrefsStorage | undefined = storage()): UpdatePrefs {
  try {
    const o = JSON.parse(store?.getItem(KEY) ?? '{}') as Partial<UpdatePrefs>
    return {
      auto: o.auto !== false,
      lastCheck: typeof o.lastCheck === 'number' && Number.isFinite(o.lastCheck) ? o.lastCheck : null,
    }
  } catch {
    return { ...DEFAULT_UPDATE_PREFS }
  }
}

export function saveUpdatePrefs(prefs: UpdatePrefs, store: PrefsStorage | undefined = storage()): void {
  try {
    store?.setItem(KEY, JSON.stringify(prefs))
  } catch {
    // 저장하지 못해도 다음 실행에서 한 번 더 확인할 뿐이다
  }
}

/** 지금 자동으로 확인할 때인가. 시계가 뒤로 갔으면(마지막 확인이 미래) 확인한다. */
export function shouldAutoCheck(o: { desktop: boolean; auto: boolean; lastCheck: number | null; now: number }): boolean {
  if (!o.desktop || !o.auto) return false
  if (o.lastCheck === null) return true
  if (o.lastCheck > o.now) return true
  return o.now - o.lastCheck >= CHECK_INTERVAL_MS
}
