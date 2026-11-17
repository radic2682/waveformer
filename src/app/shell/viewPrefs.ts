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

export function overviewShown(pref: OverviewPref, cycles: number): boolean {
  return pref === 'on' || (pref === 'auto' && cycles >= OVERVIEW_AUTO_CYCLES)
}

/** Zoom as a percentage of the default, with decimals only where they matter ("100%", "8%", "0.35%"). */
export function zoomPercent(zoom: number, base = 48): string {
  const p = (zoom / base) * 100
  if (p >= 10) return `${Math.round(p)}%`
  if (p >= 1) return `${Math.round(p * 10) / 10}%`
  return `${Math.round(p * 100) / 100}%`
}
