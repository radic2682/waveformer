/** Whether the overview strip is shown. "auto" shows it for long diagrams; the toolbar button sets "on" or "off" and it is remembered. */
export type OverviewPref = 'auto' | 'on' | 'off'

const KEY = 'waveformer.overview'

/** Diagrams with at least this many cycles get the overview by default. */
export const OVERVIEW_AUTO_CYCLES = 200

export function loadOverviewPref(): OverviewPref {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'on' || v === 'off' ? v : 'auto'
  } catch {
    return 'auto'
  }
}

export function saveOverviewPref(p: OverviewPref): void {
  try {
    localStorage.setItem(KEY, p)
  } catch {
    // storage may be blocked; the choice just is not remembered
  }
}

/** Height of the overview strip in px, set by dragging its top edge and remembered. */
export const OVERVIEW_H_MIN = 44
export const OVERVIEW_H_DEFAULT = OVERVIEW_H_MIN
const KEY_H = 'waveformer.overviewH'

export function loadOverviewH(): number {
  try {
    const n = Number(localStorage.getItem(KEY_H))
    return Number.isFinite(n) && n >= OVERVIEW_H_MIN && n <= 600 ? Math.round(n) : OVERVIEW_H_DEFAULT
  } catch {
    return OVERVIEW_H_DEFAULT
  }
}

export function saveOverviewH(h: number): void {
  try {
    localStorage.setItem(KEY_H, String(Math.round(h)))
  } catch {
    // storage may be blocked; the size just is not remembered
  }
}

export function overviewShown(pref: OverviewPref, cycles: number): boolean {
  return pref === 'on' || (pref === 'auto' && cycles >= OVERVIEW_AUTO_CYCLES)
}

/** Zoom as a percentage of the default, with decimals only where they matter ("100%", "8%", "0.35%"). */
export function zoomPercent(zoom: number, base = 48): string {
  const p = (zoom / base) * 100
  if (p >= 1e6) return `${p.toExponential(1).replace('e+', 'e')}%`
  if (p < 0.01) return `${Number(p.toPrecision(2))}%`
  if (p >= 10) return `${Math.round(p)}%`
  if (p >= 1) return `${Math.round(p * 10) / 10}%`
  return `${Math.round(p * 100) / 100}%`
}
