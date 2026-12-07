/**
 * Build the row indexes a zoomed-out view needs (transition list, prefix counts) while the editor is idle, so the first
 * zoom-out or fit of a long diagram does not pay for all of them at once. The indexes are the ones the drawing builds
 * on first use and caches per values array; nothing here changes what is drawn.
 */
import { type WaveDoc, slotCount } from './model'
import { bitPrefix, transitionList, xzPrefix } from './rowseries'

/** Only long rows are worth it, and the three prefix arrays of a row cost 12 bytes per slot, so the total is capped. */
const MIN_SLOTS = 4000
const MAX_TOTAL_SLOTS = 3_000_000
const SLICE_MS = 6

/** Start building. Returns the function that stops it. */
export function prewarmIndexes(doc: WaveDoc): () => void {
  const jobs: (() => void)[] = []
  let total = 0
  for (const d of doc.domains) {
    const n = slotCount(doc, d)
    if (n < MIN_SLOTS) continue
    for (const r of d.rows) {
      if (r.kind === 'clock' || r.kind === 'divider' || r.values.length < MIN_SLOTS) continue
      total += n
      if (total > MAX_TOTAL_SLOTS) return () => undefined
      const bit = r.kind === 'bit'
      jobs.push(() => {
        transitionList(r.values, n, r.breaks)
        if (bit) bitPrefix(r.values, n)
        xzPrefix(r.values, n, bit)
      })
    }
  }
  let timer: number | undefined
  const run = () => {
    const end = performance.now() + SLICE_MS
    while (jobs.length && performance.now() < end) jobs.shift()!()
    if (jobs.length) timer = window.setTimeout(run, 0)
  }
  if (jobs.length) timer = window.setTimeout(run, 400)
  return () => window.clearTimeout(timer)
}
