/** Which chips the status bar shows for a tab: a diagram counts cycles and arrows, a dump spans time and counts signals. */
import type { WaveDoc } from '../../core/model'
import { formatTime } from '../../core/timefmt'

export type StatusChipId = 'cycles' | 'domains' | 'arrows' | 'span' | 'shown'

export function statusChipIds(doc: Pick<WaveDoc, 'dump' | 'domains'>): StatusChipId[] {
  // the time range already stands on the ruler and the overview
  if (doc.dump) return ['shown']
  return doc.domains.length > 1 ? ['cycles', 'domains', 'arrows'] : ['cycles', 'arrows']
}

/** The time range of a dump document, e.g. `12.5 µs`. */
export function dumpSpanText(doc: Pick<WaveDoc, 'dump'>): string {
  const d = doc.dump
  return d ? formatTime(Math.max(0, d.end - d.start), d.tick) : ''
}

/** Rows on screen (a dump row is one signal). */
export function shownSignals(doc: Pick<WaveDoc, 'domains'>): number {
  return doc.domains.reduce((n, d) => n + d.rows.length, 0)
}
