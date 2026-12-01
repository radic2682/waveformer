import { describe, expect, it } from 'vitest'
import { densityLayers, shortEvents } from './density'
import type { Value } from './model'

function bitRow(n: number, ones: number[]): Value[] {
  const v: Value[] = new Array(n).fill('0')
  for (const i of ones) v[i] = '1'
  return v
}

describe('short events', () => {
  it('marks a one-slot pulse that is far narrower than a pixel', () => {
    const v = bitRow(20000, [10000])
    const ev = shortEvents(v, v.length, 0, v.length, 0.01, true)
    expect(ev).toHaveLength(1)
    expect(ev[0]!.w).toBeGreaterThanOrEqual(3)
    expect(ev[0]!.cx).toBeCloseTo(10000.5 * 0.01, 3)
    expect(ev[0]!.count).toBe(2)
  })

  it('marks every pulse of a row with a few spikes and merges spikes that touch', () => {
    const v = bitRow(20000, [1000, 1003, 15000])
    const ev = shortEvents(v, v.length, 0, v.length, 0.01, true)
    // the first two pulses are a few hundredths of a pixel apart: one mark
    expect(ev).toHaveLength(2)
    expect(ev[0]!.count).toBe(4)
  })

  it('leaves a lone step, a wide pulse and a fast clock alone', () => {
    const step: Value[] = [...new Array(500).fill('0'), ...new Array(500).fill('1')]
    expect(shortEvents(step, 1000, 0, 1000, 0.01, true)).toHaveLength(0)
    const wide = bitRow(1000, [500, 501, 502, 503, 504, 505, 506, 507])
    expect(shortEvents(wide, 1000, 0, 1000, 5, true)).toHaveLength(0)
    const clock: Value[] = Array.from({ length: 4000 }, (_, i) => (i % 2 ? '1' : '0'))
    expect(shortEvents(clock, 4000, 0, 4000, 0.05, true)).toHaveLength(0)
  })

  it('marks a short value of a bus', () => {
    const v: Value[] = new Array(10000).fill('00')
    v[4000] = 'FF'
    const ev = shortEvents(v, v.length, 0, v.length, 0.01, false)
    expect(ev).toHaveLength(1)
  })

  it('only reports what is inside the window', () => {
    const v = bitRow(20000, [1000, 15000])
    const ev = shortEvents(v, v.length, 12000, 20000, 0.01, true)
    expect(ev).toHaveLength(1)
    expect(ev[0]!.cx).toBeCloseTo(15000.5 * 0.01, 3)
  })

  it('is part of the density layers as filled bars at least 3 px wide', () => {
    const v = bitRow(20000, [10000])
    const args = { slotA: 0, slotB: v.length, n: v.length, slotW: 0.01, cell: 200, top: 4, bottom: 20 }
    const dens = densityLayers(v, args, true)
    expect(dens.ticks).toMatch(/^M[\d.]+ 2h3V22h-3Z$/)
    // a row with no pulse has none
    expect(densityLayers(bitRow(20000, []), args, true).ticks).toBe('')
  })
})
