/**
 * Row feeds: where the wave drawing gets the data of a row that is not in the document. A diagram row carries its
 * values itself, so it has no feed. A dump row (`row.src`) is answered by the dump source: a RowSeries for the
 * summary/detail drawing and, for chart rows, a NumSeries. A feed is `null` while the signal still loads.
 */
import type { NumSeries } from './analog'
import type { SignalRow } from './model'
import type { RowSeries } from './rowseries'

export interface RowFeed {
  ser: RowSeries
  /** only for a row drawn as a chart */
  num?: NumSeries
}

/** undefined: the row has its own values; null: the data is not loaded yet. */
export type RowFeeds = (row: SignalRow, slots: number) => RowFeed | null | undefined

/** The kinds of data source a view can draw (see DumpSource in src/vcd/dumpSource.ts). */
export interface WaveSource {
  readonly kind: 'doc' | 'dump'
  /** diagram: values can be edited; dump: read only (convert the tab to edit) */
  readonly canEditValues: boolean
  /** data of rows that are not in the document (undefined: the row has its own values) */
  readonly feedFor: RowFeeds
  subscribe(fn: () => void): () => void
  getVersion(): number
}

/** The source of a plain diagram: every row carries its values, so there is nothing to feed. */
export const DOC_SOURCE: WaveSource = {
  kind: 'doc',
  canEditValues: true,
  feedFor: () => undefined,
  subscribe: () => () => undefined,
  getVersion: () => 0,
}
