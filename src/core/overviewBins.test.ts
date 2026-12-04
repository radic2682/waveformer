import { describe, expect, it } from 'vitest'
import type { Value } from './model'
import { aggregateBins, computeRowBins, rowBinsFor } from './overviewBins'
import { docSeries } from './rowseries'

const ser = (v: Value[], bit = true) => docSeries(v, v.length, bit)
const zeros = (n: number): Value[] => new Array(n).fill('0')

describe('overview bins', () => {
  it('counts the changes of each part', () => {
    const v = zeros(1000)
    // changes only inside the first tenth
    for (let i = 10; i < 20; i += 1) v[i] = i % 2 ? '1' : '0'
    v[19] = '1'
    const b = computeRowBins(ser(v), 1000, 10)
    expect(b.counts[0]).toBeGreaterThan(5)
    expect([...b.counts].slice(1).reduce((a, c) => a + c, 0)).toBe(0)
    expect(b.level[0]).toBe(1)
  })

  it('finds an isolated short pulse and ignores a lone step and a burst', () => {
    const v = zeros(100000)
    v[40000] = '1'
    const b = computeRowBins(ser(v), v.length, 500)
    const at = b.ev.findIndex((e) => e > 0)
    expect(at).toBe(Math.floor(40000 / 200))
    expect([...b.ev].filter((e) => e > 0)).toHaveLength(1)

    const step = [...zeros(500), ...new Array<Value>(500).fill('1')]
    expect([...computeRowBins(ser(step), 1000, 100).ev].every((e) => e === 0)).toBe(true)

    const burst = zeros(100000)
    for (let i = 50000; i < 50400; i += 2) burst[i] = '1'
    expect([...computeRowBins(ser(burst), burst.length, 500).ev].every((e) => e === 0)).toBe(true)
  })

  it('keeps a pulse that straddles two parts as one event', () => {
    const v = zeros(1000)
    v[99] = '1'
    v[100] = '1'
    const b = computeRowBins(ser(v), 1000, 10)
    expect(b.ev[0]).toBe(2)
  })

  it('marks X and Z parts', () => {
    const v = zeros(1000)
    for (let i = 300; i < 400; i += 1) v[i] = 'x'
    for (let i = 800; i < 850; i += 1) v[i] = 'z'
    const b = computeRowBins(ser(v), 1000, 10)
    expect(b.xz[3]).toBe(1)
    expect(b.xz[8]).toBe(2)
    expect(b.xz[0]).toBe(0)
  })

  it('adds rows up and scales the heat by log so a sparse part still shows', () => {
    const busy = zeros(10000)
    for (let i = 0; i < 5000; i += 1) busy[i] = i % 2 ? '1' : '0'
    const quiet = zeros(10000)
    quiet[9000] = '1'
    quiet[9001] = '0'
    const agg = aggregateBins([computeRowBins(ser(busy), 10000, 20), computeRowBins(ser(quiet), 10000, 20), null], 20)
    expect(agg.max).toBeGreaterThan(100)
    expect(agg.heat[0]).toBeCloseTo(1, 1)
    expect(agg.heat[18]).toBeGreaterThan(0.05)
    expect(agg.heat[18]).toBeLessThan(0.5)
    expect(agg.heat[12]).toBe(0)
    expect(agg.events[18]).toBe(1)
  })

  it('keeps a clock from turning the whole heat full', () => {
    const clock: Value[] = Array.from({ length: 20000 }, (_, i) => (i % 2 ? '1' : '0'))
    const quiet = zeros(20000)
    quiet[5000] = '1'
    quiet[5001] = '0'
    const c = computeRowBins(ser(clock), 20000, 40)
    expect(c.dense).toBe(true)
    const agg = aggregateBins([c, computeRowBins(ser(quiet), 20000, 40)], 40)
    expect(agg.heat[10]).toBeGreaterThan(0.9)
    expect(agg.heat[30]).toBe(0)
    // the hover still counts the clock
    expect(agg.total[30]).toBeGreaterThan(400)
    // with only a clock the heat falls back to it
    expect(aggregateBins([c], 40).heat[3]).toBeGreaterThan(0.9)
  })

  it('keeps a row result until its data, size or bin count changes', () => {
    const v = zeros(1000)
    const a = rowBinsFor(v, v, 1000, 100, true)
    expect(rowBinsFor(v, v, 1000, 100, true)).toBe(a)
    expect(rowBinsFor(v, v, 1000, 120, true)).not.toBe(a)
    const w = [...v]
    expect(rowBinsFor(w, w, 1000, 120, true)).not.toBe(a)
  })
})

describe('bit level per part', () => {
  it('marks parts as low, mixed or high', () => {
    const values = ['0', '0', '0', '0', '1', '1', '1', '1', '0', '1', '0', '0']
    const b = computeRowBins(ser(values), 12, 3)
    expect(Array.from(b.hi)).toEqual([0, 2, 1])
  })
})
