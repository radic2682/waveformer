/**
 * Keeping small flags (marker badges, region names) fully inside the visible range of the wave area.
 * The line a flag belongs to stays at its true time; only the flag moves, so it extends to the right when it is
 * held at the left edge and to the left when it is held at the right edge.
 */

/**
 * Left edge of a flag of width `w` centred on `cx`, kept inside [lo, hi].
 * A flag whose line is outside the range is not moved (it is not on screen to be cut).
 */
export function clampFlagLeft(cx: number, w: number, lo: number, hi: number): number {
  const natural = cx - w / 2
  if (cx < lo || cx > hi) return natural
  if (hi - lo <= w) return lo
  return Math.min(Math.max(natural, lo), hi - w)
}

/** How far the flag is shifted from its natural place (0 when nothing is cut). */
export function flagShift(cx: number, w: number, lo: number, hi: number): number {
  return clampFlagLeft(cx, w, lo, hi) - (cx - w / 2)
}

/**
 * Left edge of a region's name: it follows the left edge of the visible range while the region's own start is
 * scrolled out, and never leaves the region.
 */
export function clampRegionLabelX(start: number, end: number, textW: number, lo: number, pad = 6): number {
  const wanted = Math.max(start, lo) + pad
  const latest = end - pad - textW
  return Math.max(start + pad, Math.min(wanted, latest))
}

/** True when a ruler label drawn from `x` for `w` px runs into a flag spanning [x0, x1]. */
export function labelHitsFlag(x: number, w: number, x0: number, x1: number): boolean {
  return x < x1 && x + w > x0
}
