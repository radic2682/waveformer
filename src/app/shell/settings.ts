/** 앱 설정. 이 컴퓨터(localStorage)에 기억한다. 테마·전이 모양은 core/theme.ts 의 키를 그대로 쓴다. */
import { useSyncExternalStore } from 'react'
import { MAX_CYCLES, MIN_CYCLES, NAME_WIDTH_DEFAULT, type WaveDoc, clampNameWidth, createDoc, setCycles, setNameWidth, updateDomain } from '../../core/model'
import { ROW_HEIGHTS, type RowDensity } from '../../core/geometry'
import { type ExportStyleId, isStyleId } from '../export/styles'
import { setLangSetting } from '../../i18n'
import { reloadShortcuts } from '../shortcuts'

export interface DocDefaults {
  cycles: number
  /** 기준 클럭 주기(ns) */
  period: number
  /** 이름 열 너비(px) */
  nameWidth: number
}

const KEY = 'waveformer.defaults'
export const FALLBACK_DEFAULTS: DocDefaults = { cycles: 24, period: 10, nameWidth: NAME_WIDTH_DEFAULT }
export const PERIOD_MIN = 0.1
export const PERIOD_MAX = 100000

export function clampCycles(n: number): number {
  return Math.max(MIN_CYCLES, Math.min(MAX_CYCLES, Math.round(n)))
}

export function loadDefaults(): DocDefaults {
  try {
    const o = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<DocDefaults>
    const cycles = typeof o.cycles === 'number' && Number.isFinite(o.cycles) ? clampCycles(o.cycles) : FALLBACK_DEFAULTS.cycles
    const period =
      typeof o.period === 'number' && Number.isFinite(o.period) && o.period >= PERIOD_MIN && o.period <= PERIOD_MAX
        ? o.period
        : FALLBACK_DEFAULTS.period
    const nameWidth = typeof o.nameWidth === 'number' && Number.isFinite(o.nameWidth) ? clampNameWidth(o.nameWidth) : FALLBACK_DEFAULTS.nameWidth
    return { cycles, period, nameWidth }
  } catch {
    return { ...FALLBACK_DEFAULTS }
  }
}

export function saveDefaults(d: DocDefaults): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(d))
  } catch {}
}

/** 설정의 기본값을 적용한 새 문서 */
export function createDocWithDefaults(d: DocDefaults = loadDefaults()): WaveDoc {
  const doc = createDoc()
  const base = doc.domains[0]
  const withPeriod = base ? updateDomain(doc, base.id, { period: d.period }) : doc
  return setNameWidth(setCycles(withPeriod, d.cycles), d.nameWidth)
}

/* ── 행 높이 ── 화면 설정이라 문서에 저장하지 않는다. 바뀌면 보고 있는 화면이 바로 따라온다. */
const DENSITY_KEY = 'waveformer.rowDensity'
const densityListeners = new Set<() => void>()

export function loadRowDensity(): RowDensity {
  try {
    const v = localStorage.getItem(DENSITY_KEY)
    return v === 'compact' || v === 'roomy' ? v : 'normal'
  } catch {
    return 'normal'
  }
}

/** 슬라이더로 정한 행 높이(px). 없으면 고른 기본 높이(좁게·보통·넓게)를 쓴다. */
const ROW_PX_KEY = 'waveformer.rowHeightPx'
export const ROW_PX_MIN = ROW_HEIGHTS.compact
export const ROW_PX_MAX = ROW_HEIGHTS.roomy

function loadRowPx(): number | null {
  try {
    const n = Number(localStorage.getItem(ROW_PX_KEY))
    return Number.isFinite(n) && n >= ROW_PX_MIN && n <= ROW_PX_MAX ? Math.round(n) : null
  } catch {
    return null
  }
}

export function saveRowHeightPx(px: number): void {
  try {
    localStorage.setItem(ROW_PX_KEY, String(Math.max(ROW_PX_MIN, Math.min(ROW_PX_MAX, Math.round(px)))))
  } catch {}
  densityListeners.forEach((fn) => fn())
}

export function saveRowDensity(d: RowDensity): void {
  try {
    localStorage.setItem(DENSITY_KEY, d)
    // 기본 높이를 고르면 슬라이더로 정한 값은 버린다
    localStorage.removeItem(ROW_PX_KEY)
  } catch {}
  densityListeners.forEach((fn) => fn())
}

function subscribeDensity(fn: () => void): () => void {
  densityListeners.add(fn)
  return () => densityListeners.delete(fn)
}

export function useRowDensity(): RowDensity {
  return useSyncExternalStore(subscribeDensity, loadRowDensity, () => 'normal')
}

/** 설정한 행 높이(px) */
export function useRowHeight(): number {
  const density = useRowDensity()
  return useSyncExternalStore(subscribeDensity, () => loadRowPx() ?? ROW_HEIGHTS[density], () => ROW_HEIGHTS.normal)
}

/* ── Image theme ── the theme Copy and Export start with. Stored on this computer (the old key name stays so saved choices carry over). */
const COPY_THEME_KEY = 'waveformer.copyTheme'
const imageThemeListeners = new Set<() => void>()

export function loadImageTheme(): ExportStyleId {
  try {
    const v = localStorage.getItem(COPY_THEME_KEY)
    return isStyleId(v) ? v : 'paper'
  } catch {
    return 'paper'
  }
}

export function saveImageTheme(id: ExportStyleId): void {
  try {
    localStorage.setItem(COPY_THEME_KEY, id)
  } catch {}
  imageThemeListeners.forEach((fn) => fn())
}

function subscribeImageTheme(fn: () => void): () => void {
  imageThemeListeners.add(fn)
  return () => imageThemeListeners.delete(fn)
}

export function useImageTheme(): ExportStyleId {
  return useSyncExternalStore(subscribeImageTheme, loadImageTheme, () => 'paper')
}

/* ── 기본 저장 폴더 ── 정하면 저장 대화상자 없이 이 폴더에 바로 저장한다. 이 컴퓨터에 기억한다. */
const SAVE_FOLDER_KEY = 'waveformer.saveFolder'
const saveFolderListeners = new Set<() => void>()

export function loadSaveFolder(): string | null {
  try {
    const v = localStorage.getItem(SAVE_FOLDER_KEY)
    return v && v.trim() ? v : null
  } catch {
    return null
  }
}

export function saveSaveFolder(path: string | null): void {
  try {
    if (path) localStorage.setItem(SAVE_FOLDER_KEY, path)
    else localStorage.removeItem(SAVE_FOLDER_KEY)
  } catch {}
  saveFolderListeners.forEach((fn) => fn())
}

function subscribeSaveFolder(fn: () => void): () => void {
  saveFolderListeners.add(fn)
  return () => saveFolderListeners.delete(fn)
}

export function useSaveFolder(): string | null {
  return useSyncExternalStore(subscribeSaveFolder, loadSaveFolder, () => null)
}

/* ── 모든 설정 되돌리기 ── 문서, 임시 저장, 최근 파일은 건드리지 않는다. */
const SETTING_KEYS = [
  'waveformer.theme',
  'waveformer.edgeStyle',
  'waveformer.language',
  KEY,
  DENSITY_KEY,
  ROW_PX_KEY,
  COPY_THEME_KEY,
  SAVE_FOLDER_KEY,
  'waveformer.overview',
  'waveformer.overviewH',
  'waveformer.update',
  'waveformer.shortcuts',
  'waveformer.sourcePane',
  'waveformer.export',
]

/** Removes every stored setting and tells the live hooks. The caller reloads the settings it keeps in React state. */
export function resetStoredSettings(): void {
  try {
    for (const k of SETTING_KEYS) localStorage.removeItem(k)
  } catch {}
  densityListeners.forEach((fn) => fn())
  imageThemeListeners.forEach((fn) => fn())
  saveFolderListeners.forEach((fn) => fn())
  setLangSetting('system')
  reloadShortcuts()
}
