/**
 * "Colour by value": a stable hash of the value text picks one of the lane colors, so the same value always
 * has the same color in every row, theme and export. The color only tints the cell; the text stays in the
 * normal text color, so it reads in light and dark.
 */
import { LANE_NAMES } from './laneColor'
import type { Radix } from './model'
import { valueKey } from './valuemap'

/** Lanes used for values: the built-in lanes minus grey (grey reads as "no color"). */
export const VALUE_LANES = LANE_NAMES.filter((n) => n !== 'grey')

/** FNV-1a over the canonical key, so 1, 0x1 and 0b1 share a color. */
export function valueHash(text: string, radix?: Radix): number {
  const key = valueKey(text, radix)
  let h = 2166136261
  for (let i = 0; i < key.length; i += 1) {
    h ^= key.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

export function valueLaneIndex(text: string, radix?: Radix): number {
  return valueHash(text, radix) % VALUE_LANES.length
}

/** Screen color of a value (a CSS variable that follows the theme). */
export function valueScreenColor(text: string, radix?: Radix): string {
  return `var(--lane-${VALUE_LANES[valueLaneIndex(text, radix)]})`
}
