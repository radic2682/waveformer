export type ThemePreference = 'system' | 'light' | 'dark'
export type ResolvedTheme = 'light' | 'dark'

const KEY = 'waveformer.theme'

export function loadThemePreference(): ThemePreference {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'light' || v === 'dark' || v === 'system' ? v : 'system'
  } catch {
    return 'system'
  }
}

export function saveThemePreference(pref: ThemePreference): void {
  try {
    localStorage.setItem(KEY, pref)
  } catch {}
}

export function resolveTheme(pref: ThemePreference, systemDark: boolean): ResolvedTheme {
  return pref === 'system' ? (systemDark ? 'dark' : 'light') : pref
}

const EDGE_KEY = 'waveformer.edgeStyle'

/** 전이 모양(직각/사선)은 보기 설정이라 문서가 아니라 이 컴퓨터에 기억한다. */
export function loadEdgeStyle(): 'square' | 'slope' {
  try {
    return localStorage.getItem(EDGE_KEY) === 'slope' ? 'slope' : 'square'
  } catch {
    return 'square'
  }
}

export function saveEdgeStyle(style: 'square' | 'slope'): void {
  try {
    localStorage.setItem(EDGE_KEY, style)
  } catch {}
}

export function nextThemePreference(pref: ThemePreference): ThemePreference {
  return pref === 'system' ? 'light' : pref === 'light' ? 'dark' : 'system'
}
