import { describe, expect, it } from 'vitest'
import { seriesRange } from '../core/analog'
import { dutyBetween, highPrefix, highTimeAt, trackSeries, trackXz, vecKind, vecNumber } from './series'
import type { TrackData } from './types'

const bit = (times: number[], vals: number[]): TrackData => ({ kind: 'bit', width: 1, n: times.length, times: Float64Array.from(times), vals: Uint8Array.from(vals), nw: 1, min: 0, max: 1 })
const vec = (width: number, words: number[], xz?: number[], times?: number[]): TrackData => ({
  kind: 'vec',
  width,
  n: words.length,
  times: Float64Array.from(times ?? words.map((_, i) => i * 10)),
  words: Uint32Array.from(words),
  xz: xz ? Uint32Array.from(xz) : null,
  nw: 1,
  min: 0,
  max: 0,
})

describe('vector numbers', () => {
  it('reads unsigned and signed values, X and Z', () => {
    const t = vec(8, [1, 0xff, 0x80, 0, 0xff], [0, 0, 0, 0x0f, 0xff])
    expect(vecNumber(t, 0, false)).toBe(1)
    expect(vecNumber(t, 1, false)).toBe(255)
    expect(vecNumber(t, 1, true)).toBe(-1)
    expect(vecNumber(t, 2, true)).toBe(-128)
    expect(vecKind(t, 3)).toBe(1)
    expect(vecKind(t, 4)).toBe(2)
    expect(vecNumber(t, 3, false)).toBeNaN()
    expect(vecNumber(t, 4, false)).toBeNaN()
  })

  it('reads wide vectors', () => {
    const t: TrackData = { kind: 'vec', width: 40, n: 1, times: Float64Array.of(0), words: Uint32Array.of(5, 3), xz: null, nw: 2, min: 0, max: 0 }
    expect(vecNumber(t, 0, false)).toBe(3 * 4294967296 + 5)
    const s: TrackData = { kind: 'vec', width: 40, n: 1, times: Float64Array.of(0), words: Uint32Array.of(0, 0xff), xz: null, nw: 2, min: 0, max: 0 }
    expect(vecNumber(s, 0, true)).toBe(-(2 ** 40) + 0xff * 4294967296)
  })

  it('builds a series with a min/max pyramid and kinds', () => {
    const t = vec(8, [3, 200, 7, 0, 0xff], [0, 0, 0, 0x0f, 0xff])
    const s = trackSeries(t, false)
    expect(Array.from(s.nk)).toEqual([0, 0, 0, 1, 2])
    expect(seriesRange(s, 0, 5)).toEqual({ min: 3, max: 200 })
    expect(seriesRange(s, 2, 5)).toEqual({ min: 7, max: 7 })
    expect(trackSeries(t, false)).toBe(s)
    expect(trackSeries(t, true)).not.toBe(s)
  })
})

describe('X and Z prefixes, duty', () => {
  it('counts X and Z changes', () => {
    const t = bit([0, 1, 2, 3, 4], [0, 2, 1, 3, 3])
    const p = trackXz(t)
    expect(Array.from(p.cx)).toEqual([0, 0, 1, 1, 1, 1])
    expect(Array.from(p.cz)).toEqual([0, 0, 0, 0, 1, 2])
  })

  it('computes the share of time high', () => {
    // high 10..30 and 40..45 of a signal that is low before and ends at 50
    const t = bit([0, 10, 30, 40, 45, 50], [0, 1, 0, 1, 0, 0])
    const hp = highPrefix(t)
    expect(highTimeAt(t, hp, 5)).toBe(0)
    expect(highTimeAt(t, hp, 20)).toBe(10)
    expect(highTimeAt(t, hp, 50)).toBe(25)
    expect(dutyBetween(t, 0, 50)).toBeCloseTo(0.5, 6)
    expect(dutyBetween(t, 10, 30)).toBe(1)
    expect(dutyBetween(t, 30, 40)).toBe(0)
    expect(dutyBetween(t, 35, 35)).toBe(0)
  })
})
