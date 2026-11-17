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
