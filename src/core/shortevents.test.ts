import { describe, expect, it } from 'vitest'
import { ACTIVITY_LEVELS, activityStep, densityLayers, shortEvents } from './density'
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

  it('marks nothing inside a burst of pulses, only the isolated ones', () => {
    // a burst of single-cycle pulses every 5 slots, plus one lone pulse far away; 0.5 px per slot
    const v = bitRow(4000, [1000, 1005, 1010, 1015, 1020, 1025, 3000])
    const ev = shortEvents(v, v.length, 0, v.length, 0.5, true)
    expect(ev).toHaveLength(1)
    expect(ev[0]!.cx).toBeCloseTo(3000.5 * 0.5, 3)
  })

  it('does not mark a pulse with another change within the neighbourhood', () => {
    const v = bitRow(4000, [1000, 1020])
    // 20 slots at 0.2 px = 4 px apart: neighbours
    expect(shortEvents(v, v.length, 0, v.length, 0.2, true)).toHaveLength(0)
    // 20 slots at 1 px = 20 px apart: both isolated, but each pulse is 1 px wide so both are marked
    expect(shortEvents(v, v.length, 0, v.length, 1, true)).toHaveLength(2)
    // 8 px apart (under the 12 px neighbourhood)
    const w = bitRow(4000, [1000, 1008])
    expect(shortEvents(w, w.length, 0, w.length, 1, true)).toHaveLength(0)
  })

  it('draws no marks at high zoom where a pulse is wider than a few pixels', () => {
    const v = bitRow(1000, [500])
    expect(shortEvents(v, v.length, 0, v.length, 8, true)).toHaveLength(0)
  })
})

describe('activity band', () => {
  const args = { slotA: 0, slotB: 4000, n: 4000, slotW: 0.5, cell: 4, top: 4, bottom: 20, density: true }
  it('gives a burst of single-cycle pulses a visible band although their duty is tiny', () => {
    const ones: number[] = []
    for (let i = 1000; i < 1400; i += 3) ones.push(i)
    const v = bitRow(4000, ones)
    const dens = densityLayers(v, args, true)
    expect(dens.busy.some((p) => p !== '')).toBe(true)
    // the band spans the whole swing between the levels
    expect(dens.busy.join('')).toContain('M')
    expect(dens.busy.join('')).toMatch(/V20/)
  })

  it('has no band in a quiet row and keeps the strength ordered', () => {
    expect(densityLayers(bitRow(4000, []), args, true).busy.every((p) => p === '')).toBe(true)
    expect(activityStep(0, 1)).toBe(-1)
    expect(activityStep(0.01, 2)).toBe(0)
    expect(activityStep(0.01, 40)).toBe(ACTIVITY_LEVELS.length - 1)
    expect(activityStep(0.9, 2)).toBeGreaterThan(activityStep(0.1, 2))
  })
})
