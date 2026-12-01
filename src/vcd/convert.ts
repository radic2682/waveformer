/**
 * A dump document becomes an editable diagram: the shown rows sampled on a clock over a time window (the same
 * conversion the old "import" did, see toDoc.ts), with the view state carried along: row order, colours, radix per
 * row, chart view, value names, markers, markup. Regions become two markers each. Row and domain ids are kept, so
 * markup that is anchored to rows still finds them. Pure; the shell decides what to do with the result.
 */
import { setBusRadix } from '../core/busvalue'
import { MAX_MARKERS } from '../core/markers'
import { type Radix, type SignalRow, type WaveDoc, DOC_VERSION } from '../core/model'
import { niceStep } from '../core/timefmt'
import { t } from '../i18n'
import { nsToTick, tickNs } from './dumpDoc'
import { type ImportClock, type ImportResult, vcdToDoc } from './toDoc'
import type { TrackData, VcdHeader } from './types'

const CLOCK_NAME = /(^|[_.])(clk|clock|ck)([_\d]|$)/i

export interface ConvertInput {
  doc: WaveDoc
  header: VcdHeader
  /** the loaded track of a row (undefined while it is not loaded) */
  trackOf: (row: SignalRow) => TrackData | undefined
  /** the variable of a row in the file header */
  varOf: (row: SignalRow) => number | undefined
  /** window in ticks */
  view: { t0: number; t1: number }
  /** the clock: a shown row (its edges), or a fixed period in ns. Default: picked from the shown rows. */
  clock?: { row: SignalRow } | { periodNs: number }
  /** sample every half cycle (default one value per cycle) */
  half?: boolean
}

export interface ConvertResult {
  doc: WaveDoc | null
  /** name of the clock row that became the domain clock, or null when a period was guessed */
  clock: string | null
  /** shown in the UI language; null when there is nothing to say */
  message: string | null
  /** rows left out because their signal is not loaded */
  skipped: number
}

/** The clock: a shown 1-bit row named like a clock, else the first 1-bit row. */
export function pickClock(rows: readonly SignalRow[]): SignalRow | null {
  const bits = rows.filter((r) => r.kind === 'bit')
  return bits.find((r) => CLOCK_NAME.test(r.name)) ?? bits[0] ?? null
}

export function convertDump(input: ConvertInput): ConvertResult {
  const { doc, header, view } = input
  const info = doc.dump
  const d0 = doc.domains[0]
  if (!info || !d0) return { doc: null, clock: null, message: null, skipped: 0 }
  const rows = d0.rows.filter((r) => r.src)
  const usable = rows.filter((r) => input.trackOf(r) !== undefined && input.varOf(r) !== undefined)
  const skipped = rows.length - usable.length
  const stores = new Map<number, TrackData>()
  for (const r of usable) stores.set(header.vars[input.varOf(r)!]!.store, input.trackOf(r)!)

  const given = input.clock
  const clockRow = given ? ('row' in given ? given.row : null) : pickClock(usable)
  let clock: ImportClock
  let note: string | null = null
  if (given && 'periodNs' in given) clock = { kind: 'period', ns: given.periodNs }
  else if (clockRow) clock = { kind: 'signal', varIndex: input.varOf(clockRow)! }
  else {
    // no 1-bit signal to take edges from: sample on a period that gives a readable number of cycles
    const ns = Math.max(tickNs(info), niceStep(((view.t1 - view.t0) * tickNs(info)) / 40))
    clock = { kind: 'period', ns }
    note = t('vcd.convert.guessedPeriod', { ns })
  }
  const body = usable.filter((r) => r !== clockRow)
  if (body.length === 0) return { doc: null, clock: null, message: t('vcd.import.err.noRows'), skipped }

  const res: ImportResult = vcdToDoc(header, (store) => stores.get(store), {
    t0: view.t0,
    t1: view.t1,
    rows: body.map((r) => ({ varIndex: input.varOf(r)! })),
    radix: 'hex',
    clock,
    half: input.half === true,
    // regions become two markers each (the start and the end), after the markers
    markers: [...doc.markers.map((m) => nsToTick(info, m.t)), ...(doc.regions ?? []).flatMap((r) => [nsToTick(info, r.t0), nsToTick(info, r.t1)])].slice(0, MAX_MARKERS),
  })
  if (!res.doc) return { doc: null, clock: null, message: res.message, skipped }

  const d = res.doc.domains[0]!
  // the rows keep their ids, colours and chart settings; the domain keeps its id (markup is anchored to both)
  const carried: SignalRow[] = d.rows.map((row, i) => {
    const old = body[i]!
    const next: SignalRow = { ...row, id: old.id, color: old.color }
    if (old.analog && row.kind === 'bus') next.analog = old.analog
    if (old.colorByValue && row.kind === 'bus') next.colorByValue = true
    if (old.valueMap && row.kind === 'bus') next.valueMap = old.valueMap
    return next
  })
  let out: WaveDoc = { ...res.doc, version: DOC_VERSION, domains: [{ ...d, id: d0.id, rows: carried }] }
  // the values were sampled in hex: give every vector row its own radix
  carried.forEach((row, i) => {
    const want = body[i]!.radix as Radix | undefined
    if (row.kind === 'bus' && row.radix && want && want !== row.radix) out = setBusRadix(out, row.id, want)
  })
  if (doc.valueMaps?.length) out = { ...out, valueMaps: doc.valueMaps }
  if (doc.nameWidth !== undefined) out = { ...out, nameWidth: doc.nameWidth }
  // markup keeps its row anchors; its times move with the new start (the first sample of the window)
  if (doc.markup?.length) {
    const shift = (res.origin - info.start) * tickNs(info)
    out = { ...out, markup: doc.markup.map((m) => ({ ...m, points: m.points.map(([x, y]) => [x - shift, y] as [number, number]) })) }
  }
  return { doc: out, clock: clockRow?.name ?? null, message: note ?? res.message, skipped }
}
