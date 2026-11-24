import { describe, expect, it } from 'vitest'
import { seriesRange } from '../core/analog'
import { insertIndexAt, rowAtY, rowMult, rowTops, visibleRows } from './rowlayout'
import { deserializeSession, resolveRows, serializeSession } from './session'
import { dutyBetween, highPrefix, highTimeAt, trackSeries, trackXz, vecKind, vecNumber } from './series'
import type { TrackData, VcdHeader } from './types'
import { fitView, viewOfSpan, xAtTime } from './view'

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

describe('row layout', () => {
  it('stacks taller chart rows and finds rows by y', () => {
    const tops = rowTops([40, 120, 40])
    expect(tops).toEqual([0, 40, 160, 200])
    expect(rowAtY(tops, 0)).toBe(0)
    expect(rowAtY(tops, 39.9)).toBe(0)
    expect(rowAtY(tops, 40)).toBe(1)
    expect(rowAtY(tops, 159)).toBe(1)
    expect(rowAtY(tops, 1000)).toBe(2)
    expect(rowAtY(rowTops([]), 5)).toBe(-1)
    expect(visibleRows(tops, 50, 170)).toEqual([1, 2])
    expect(visibleRows(tops, 0, 10)).toEqual([0, 0])
  })

  it('drop position follows row middles', () => {
    const tops = rowTops([40, 120, 40])
    expect(insertIndexAt(tops, 5)).toBe(0)
    expect(insertIndexAt(tops, 30)).toBe(1)
    expect(insertIndexAt(tops, 120)).toBe(2)
    expect(insertIndexAt(tops, 190)).toBe(3)
  })

  it('only vectors with a chart are taller', () => {
    const row = { analog: { mode: 'step' as const, scale: 'visible' as const, height: 3 as const } }
    expect(rowMult(row, 'vec')).toBe(3)
    expect(rowMult(row, 'bit')).toBe(1)
    expect(rowMult({ analog: null }, 'vec')).toBe(1)
    expect(rowMult({}, 'vec')).toBe(1)
  })
})

describe('session with charts and names', () => {
  const header: VcdHeader = {
    timescale: { magnitude: 1, unit: 'ns', seconds: 1e-9 },
    date: '',
    version: '',
    scopes: [{ name: 'top', kind: 'module', parent: -1 }],
    vars: [{ index: 0, type: 'wire', width: 8, store: 0, kind: 'vec', name: 'cnt', range: '[7:0]', scope: 0 }],
    storeCount: 1,
    storeFirstVar: [0],
  }

  it('round trips chart, color by value and the map assignment', () => {
    const maps = [{ id: 'vm1', name: 'state', entries: [{ value: '0', name: 'IDLE' }] }]
    const text = serializeSession({
      header,
      file: { name: 'a.vcd', size: 1, path: null },
      radix: 'hex',
      rows: [{ id: 'r1', varIndex: 0, color: null, radix: null, analog: { mode: 'interp', scale: 'all', height: 2, signed: true }, colorByValue: true, mapId: 'vm1' }],
      valueMaps: maps,
      regions: [],
      markers: [],
      view: null,
    })
    const s = deserializeSession(text)!
    expect(s.valueMaps).toEqual(maps)
    expect(s.rows[0]).toMatchObject({ analog: { mode: 'interp', scale: 'all', height: 2, signed: true }, colorByValue: true, map: 'vm1' })
    const r = resolveRows(header, s.rows, () => 'x').rows[0]!
    expect(r).toMatchObject({ analog: { height: 2 }, colorByValue: true, mapId: 'vm1' })
  })

  it('reads old sessions and drops a map the file does not have', () => {
    const old = JSON.stringify({ version: 1, file: { name: 'a.vcd', size: 1, path: null }, radix: 'hex', rows: [{ path: 'top.cnt [7:0]', color: null, radix: null }], regions: [], markers: [], view: null })
    const s = deserializeSession(old)!
    expect(s.rows[0]!.analog).toBeUndefined()
    expect(s.valueMaps).toBeUndefined()
    const dangling = JSON.stringify({ version: 1, file: {}, radix: 'hex', rows: [{ path: 'p', map: 'gone' }], regions: [], markers: [], view: null })
    expect(deserializeSession(dangling)!.rows[0]!.map).toBeUndefined()
  })
})

describe('wave starts at the column edge', () => {
  it('fit and span views have no side padding', () => {
    const v = fitView({ start: 0, end: 1000 }, 800)
    expect(xAtTime(v, 0)).toBe(0)
    expect(xAtTime(v, 1000)).toBeCloseTo(800, 6)
    const s = viewOfSpan(100, 200, 500)
    expect(xAtTime(s, 100)).toBeCloseTo(0, 6)
    expect(xAtTime(s, 200)).toBeCloseTo(500, 6)
  })
})
