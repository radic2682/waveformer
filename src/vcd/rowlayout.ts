/** Row positions of the VCD viewer. Chart rows are taller, so tops are prefix sums of the row heights. */
import type { VarKind } from './types'
import type { ShownRow } from './session'

/** Height multiple of a row: only vectors can be charts. */
export function rowMult(row: Pick<ShownRow, 'analog'>, kind: VarKind | undefined): number {
  return kind === 'vec' && row.analog ? row.analog.height : 1
}

export interface RowTops {
  /** tops[i] is the y of row i; tops[n] is the content height */
  tops: number[]
}

export function rowTops(heights: readonly number[]): number[] {
  const tops = new Array<number>(heights.length + 1)
  let y = 0
  for (let i = 0; i < heights.length; i += 1) {
    tops[i] = y
    y += heights[i]!
  }
  tops[heights.length] = y
  return tops
}

/** Index of the row that holds y (clamped to the first or last row; -1 with no rows). */
export function rowAtY(tops: readonly number[], y: number): number {
  const n = tops.length - 1
  if (n <= 0) return -1
  let lo = 0
  let hi = n - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (tops[mid]! <= y) lo = mid
    else hi = mid - 1
  }
  return lo
}

/** Where a dragged row would be inserted for y: the number of rows whose middle is above y. */
export function insertIndexAt(tops: readonly number[], y: number): number {
  const n = tops.length - 1
  let c = 0
  for (let i = 0; i < n; i += 1) if ((tops[i]! + tops[i + 1]!) / 2 < y) c += 1
  return c
}

/** First and last rows that touch [y0, y1]. */
export function visibleRows(tops: readonly number[], y0: number, y1: number): [number, number] {
  const n = tops.length - 1
  if (n <= 0) return [0, -1]
  return [rowAtY(tops, y0), Math.min(n - 1, rowAtY(tops, y1))]
}
