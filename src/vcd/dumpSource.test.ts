/**
 * The data source contract, for both sources: a diagram row answers from its own values (no feed), a dump row from its
 * track. The drawing code asks the same questions of both (RowSeries), so a dump track and a diagram row that hold the
 * same waveform must answer them identically.
 */
import { describe, expect, it } from 'vitest'
import { DOC_SOURCE } from '../core/feeds'
import { type SignalRow, newRow } from '../core/model'
import { bitSummary } from '../core/lod'
import { densityLayers, segmentsIn } from '../core/density'
import { docSeries } from '../core/rowseries'
import { trackFeed } from './trackSeries'
import type { TrackData } from './types'

const bitTrack = (times: number[], vals: number[]): TrackData => ({ kind: 'bit', width: 1, n: times.length, times: Float64Array.from(times), vals: Uint8Array.from(vals), nw: 1, min: 0, max: 1 })
const vecTrack = (times: number[], words: number[], xz?: number[]): TrackData => ({ kind: 'vec', width: 8, n: times.length, times: Float64Array.from(times), words: Uint32Array.from(words), xz: xz ? Uint32Array.from(xz) : null, nw: 1, min: 0, max: 0 })

/** The per-tick values a track holds over ticks 0..n-1 (the diagram twin of the track). */
const sample = (t: TrackData, n: number, text: (i: number) => string): string[] => {
  const out: string[] = []
  let c = -1
  for (let i = 0; i < n; i += 1) {
    while (c + 1 < t.n && t.times[c + 1]! <= i) c += 1
    out.push(c < 0 ? 'x' : text(c))
  }
  return out
}

describe('diagram source', () => {
  it('has no feed: every row carries its values and can be edited', () => {
    const row: SignalRow = newRow('bit', 'a', 8)
    expect(DOC_SOURCE.kind).toBe('doc')
    expect(DOC_SOURCE.canEditValues).toBe(true)
    expect(DOC_SOURCE.feedFor(row, 8)).toBeUndefined()
  })
})

describe('dump source (track series)', () => {
  const times = [0, 3, 4, 10, 11, 20]
  const vals = [0, 1, 0, 1, 2, 3] // 0 1 0 1 x z
  const track = bitTrack(times, vals)
  const n = 30
  const twin = sample(track, n, (c) => '01xz'[vals[c]!]!)

  it('answers value, changes and counts like the same waveform written out per tick', () => {
    const feed = trackFeed(track, { start: 0, n, radix: 'hex' })
    const doc = docSeries(twin, n, true)
    for (let i = 0; i < n; i += 1) expect(feed.ser.at(i)).toBe(doc.at(i))
    expect(feed.ser.tcount).toBe(doc.tcount)
    for (let j = 0; j < doc.tcount; j += 1) expect(feed.ser.tat(j)).toBe(doc.tat(j))
    for (const [s, e] of [[0, 30], [2, 12], [10, 25], [11, 12], [19, 30]] as const) {
      expect(feed.ser.ones(s, e)).toBe(doc.ones(s, e))
      expect(feed.ser.xs(s, e)).toBe(doc.xs(s, e))
      expect(feed.ser.zs(s, e)).toBe(doc.zs(s, e))
    }
  })

  it('draws the summary of a track the same as the summary of its diagram twin', () => {
    const feed = trackFeed(track, { start: 0, n, radix: 'hex' })
    const args = { slotA: 0, slotB: n, n, slotW: 1, cell: 3, top: 4, bottom: 20, density: true }
    expect(bitSummary(feed.ser, args)).toEqual(bitSummary(twin, args))
    expect(densityLayers(feed.ser, args, true)).toEqual(densityLayers(twin, args, true))
  })

  it('takes the slot of a tick from the start of the row', () => {
    const feed = trackFeed(bitTrack([100, 103], [0, 1]), { start: 100, n: 10, radix: 'hex' })
    expect(feed.ser.at(0)).toBe('0')
    expect(feed.ser.at(2)).toBe('0')
    expect(feed.ser.at(3)).toBe('1')
    expect(feed.ser.tat(0)).toBe(3)
  })

  it('writes bus values in the radix of the row and X or Z for masked values', () => {
    const t = vecTrack([0, 5, 9], [0x2a, 0xff, 0xff], [0, 0x0f, 0xff])
    const hex = trackFeed(t, { start: 0, n: 12, radix: 'hex' }).ser
    expect(hex.at(0)).toBe('2a')
    expect(trackFeed(t, { start: 0, n: 12, radix: 'dec' }).ser.at(0)).toBe('42')
    expect(trackFeed(t, { start: 0, n: 12, radix: 'bin' }).ser.at(0)).toBe('00101010')
    expect(hex.at(5)).toBe('x')
    expect(hex.at(9)).toBe('z')
    expect(hex.xs(0, 12)).toBe(4)
    expect(hex.zs(0, 12)).toBe(3)
  })

  it('lists the segments of a bus through the same contract', () => {
    const t = vecTrack([0, 5, 9], [1, 2, 3])
    const ser = trackFeed(t, { start: 0, n: 14, radix: 'hex' }).ser
    expect(segmentsIn(ser, 14, undefined, 0, 14)?.map((s) => [s.start, s.end, s.value])).toEqual([
      [0, 5, '01'],
      [5, 9, '02'],
      [9, 14, '03'],
    ])
  })

  it('counts the slots before the first change as unknown', () => {
    const ser = trackFeed(bitTrack([4], [1]), { start: 0, n: 8, radix: 'hex' }).ser
    expect(ser.at(0)).toBe('x')
    expect(ser.xs(0, 8)).toBe(4)
    expect(ser.ones(0, 8)).toBe(4)
  })

  it('builds a chart series from the numbers of the track', () => {
    const t = vecTrack([0, 5, 9], [10, 200, 3])
    const feed = trackFeed(t, { start: 0, n: 14, radix: 'hex', chart: true })
    expect(feed.num?.at(0)).toBe(10)
    expect(feed.num?.range(0, 14)).toEqual({ min: 3, max: 200 })
    expect(feed.num?.range(0, 4)).toEqual({ min: 10, max: 10 })
  })
})
