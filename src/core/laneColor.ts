/**
 * Row colors are stored as plain hex in the document. The built-in palette colors are the light
 * lane hexes from tokens.css; on screen they resolve to the theme's lane variable (a lighter tint
 * in dark mode), and a dark image export swaps in the dark tint. Any other hex is used as is.
 */
const LANES: Record<string, { name: string; dark: string }> = {
  '#2f7be6': { name: 'blue', dark: '#6aa6ff' },
  '#1293a8': { name: 'teal', dark: '#56cfe1' },
  '#1e9e69': { name: 'green', dark: '#4cc89a' },
  '#e07a24': { name: 'orange', dark: '#ffa95c' },
  '#d6487f': { name: 'pink', dark: '#ff7aa8' },
  '#7a5cd6': { name: 'violet', dark: '#b48cff' },
  '#cf4a3c': { name: 'red', dark: '#f2776b' },
  '#5f9a1e': { name: 'olive', dark: '#9bcf5a' },
  '#757575': { name: 'grey', dark: '#a8a8a8' },
}

/** Color to paint a row with on screen. */
export function screenRowColor(color: string | null | undefined): string | null {
  if (!color) return null
  const l = LANES[color.toLowerCase()]
  return l ? `var(--lane-${l.name})` : color
}

/** Color to paint a row with in an exported image. */
export function exportRowColor(color: string | null | undefined, dark: boolean): string | null {
  if (!color) return null
  const l = LANES[color.toLowerCase()]
  return l && dark ? l.dark : color
}

/** The built-in lane names. Grey stays for documents that already use it; the picker offers the other eight. */
export const LANE_NAMES = ['blue', 'teal', 'green', 'orange', 'pink', 'violet', 'olive', 'red', 'grey'] as const
export type LaneName = (typeof LANE_NAMES)[number]
/** A theme's colors for the built-in lanes. `'ink'` paints every row with the wave color (monochrome print). */
export type LaneSet = Record<LaneName, string> | 'ink'

/** Dark tints, the lane set of the built-in dark export style. */
export const DARK_LANES: Record<LaneName, string> = Object.fromEntries(Object.values(LANES).map((l) => [l.name, l.dark])) as Record<LaneName, string>

/**
 * Color to paint a row with for an export theme. `null` keeps the stored colors (light themes).
 * Only the eight built-in lane hexes are remapped; any other hex is used as is, except in `'ink'`
 * sets where every colored row becomes null so the caller falls back to the wave color.
 */
export function themedRowColor(color: string | null | undefined, lanes: LaneSet | null): string | null {
  if (!color) return null
  if (lanes === 'ink') return null
  if (!lanes) return color
  const l = LANES[color.toLowerCase()]
  return l ? lanes[l.name as LaneName] : color
}

/** Light hex of every built-in lane, by lane name. */
export const LANE_HEX: Record<LaneName, string> = Object.fromEntries(Object.entries(LANES).map(([hex, l]) => [l.name, hex])) as Record<LaneName, string>
