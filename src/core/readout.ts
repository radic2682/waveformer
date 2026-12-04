/**
 * What the hover readout shows for a point in the wave area: the time and cycle under the cursor and the
 * value of the row there (all radixes for a bus, the name from its map). Pure, so it is tested; the editor
 * writes the result into one small tooltip element without re-rendering.
 */
import { analogOf, numericOf } from './analog'
import { formatBusValue, parseBusValue } from './busvalue'
import { type Layout, bandOf, itemAtY, rowShiftPx } from './geometry'
import type { RowFeeds } from './feeds'
import { docSeries } from './rowseries'
import { formatTime } from './timefmt'
import { type WaveDoc, isClockRowId, valueAt } from './model'
import { mapById, nameFor } from './valuemap'
import { dutyOf } from './density'
import { formatNs } from './viewport'

export interface Readout {
  /** "480 ns" */
  time: string
  /** cycle number with a fraction when the cursor is in the second half ("12", "12.5") */
  cycle: string
  /** row name, null over a header or empty area */
  row: string | null
  /** the value as shown in the row (X and Z in capitals) */
  value: string | null
  /** the name from the row's value map */
  name: string | null
  /** a bus's value in every radix, plus the signed number when the row is a signed chart */
  radixes: { hex: string; dec: string; bin: string; signed?: string } | null
  /** value changes inside the pixel column under the cursor (zoomed far out this is more than 0) */
  changes: number
  /** 1-bit rows: the share of time high inside the column, only when the column holds several slots */
  duty: number | null
}

const shown = (v: string) => (v === 'x' ? 'X' : v === 'z' ? 'Z' : v)

export function readoutAt(doc: WaveDoc, layout: Layout, x: number, y: number, feeds?: RowFeeds): Readout | null {
  const it = itemAtY(layout, y)
  if (!it || x < 0 || x > layout.width + 1) return null
  const tNs = x / layout.pxPerNs
  const band = bandOf(layout, it.domain.id)
  if (!band) return null
  const slots = band.slots
  const slotFloat = x / band.slotW
  // 행 밀기: 이 행의 칸은 밀린 만큼 옆에서 시작한다
  const dx = it.kind === 'row' ? rowShiftPx(it.row, band.slotW) : 0
  const slot = Math.max(0, Math.min(slots - 1, Math.floor((x - dx) / band.slotW)))
  const cyc = slotFloat / 2
  const cycle = String(Math.round(Math.max(0, Math.floor(cyc * 2) / 2) * 10) / 10)
  // a dump shows the time of its file (ticks, in the file's unit), a diagram ns and the cycle
  const time = doc.dump ? formatTime(doc.dump.start + slotFloat, doc.dump.tick) : formatNs(tNs)
  const base = { time, cycle, row: null, value: null, name: null, radixes: null, changes: 0, duty: null } satisfies Readout
  if (it.kind === 'header' || it.kind === 'empty') return base
  if (it.kind === 'clock' || isClockRowId(it.id)) return { ...base, row: it.domain.name, value: null }
  if (it.kind === 'row' && it.row.kind === 'divider') return base
  const row = it.row
  const feed = row.src ? feeds?.(row, slots) : undefined
  // a dump row whose signal is still loading has no value yet
  if (row.src && !feed) return { ...base, row: row.name }
  const v = feed ? feed.ser.at(slot) : valueAt(row, slot)
  // the column under the cursor holds this many slots
  const colEnd = Math.min(slots, Math.max(slot + 1, Math.ceil((x - dx + 1) / band.slotW)))
  const colStart = Math.max(0, Math.min(slot, Math.floor((x - dx) / band.slotW)))
  let changes = 0
  let duty: number | null = null
  if (row.kind !== 'clock' && row.kind !== 'text') {
    const ser = feed?.ser ?? docSeries(row.values, slots, row.kind === 'bit', row.breaks)
    changes = Math.max(0, ser.tlower(colEnd) - ser.tlower(colStart + 1))
    if (row.kind === 'bit' && colEnd - colStart > 1) duty = dutyOf(ser, slots, colStart, colEnd)
  }
  if (row.kind === 'bus') {
    const map = mapById(doc, row.valueMap)
    const name = nameFor(map, v, row.radix) ?? null
    const n = v === 'x' || v === 'z' ? null : parseBusValue(v, row.radix)
    const spec = analogOf(row)
    let radixes: Readout['radixes'] = null
    if (n !== null) {
      radixes = { hex: `0x${formatBusValue(n, 'hex', row.width)}`, dec: formatBusValue(n, 'dec', row.width), bin: `0b${formatBusValue(n, 'bin', row.width)}` }
      if (spec?.signed) {
        const s = numericOf(v, row.radix, row.width, true)
        if (s !== null) radixes.signed = String(s)
      }
    }
    return { ...base, row: row.name, value: shown(v), name, radixes, changes, duty }
  }
  return { ...base, row: row.name, value: row.kind === 'text' ? v : shown(v), changes, duty }
}
