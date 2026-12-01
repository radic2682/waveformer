import { describe, expect, it } from 'vitest'
import { activityBins, bitPrefix, bitSummary, busSummary, classifySeries, clockPathRange, lowerBound, transitionList } from './lod'
import { changesInside, docSeries, hasChangeAt } from './rowseries'

const zeros = (n: number) => new Array<string>(n).fill('0')

describe('indexes', () => {
  it('lists value changes', () => {
    const v = ['0', '0', '1', '1', '0']
    expect(Array.from(transitionList(v, 5))).toEqual([2, 4])
    expect(hasChangeAt(docSeries(v, 5, true), 2)).toBe(true)
    expect(hasChangeAt(docSeries(v, 5, true), 3)).toBe(false)
    expect(changesInside(docSeries(v, 5, true), 0, 5)).toBe(2)
    expect(changesInside(docSeries(v, 5, true), 2, 5)).toBe(1) // the change at 2 is the cell border, not inside
  })

  it('treats a short array as continuing its last value', () => {
    expect(Array.from(transitionList(['0', '1'], 10))).toEqual([1])
    const p = bitPrefix(['0', '1'], 10)
    expect(p.ones[10]).toBe(9)
  })

  it('is cached per values array', () => {
    const v = zeros(100)
    expect(transitionList(v, 100)).toBe(transitionList(v, 100))
    expect(bitPrefix(v, 100)).toBe(bitPrefix(v, 100))
  })

  it('binary search', () => {
    const a = Int32Array.from([2, 4, 8])
    expect(lowerBound(a, 0)).toBe(0)
    expect(lowerBound(a, 4)).toBe(1)
    expect(lowerBound(a, 5)).toBe(2)
    expect(lowerBound(a, 9)).toBe(3)
  })
})

describe('bit summary', () => {
  const args = (n: number, cell = 1, slotW = 2) => ({ slotA: 0, slotB: n, n, slotW, cell, top: 4, bottom: 20 })

  it('draws a long low run as one line', () => {
    const s = bitSummary(zeros(100_000), { ...args(100_000, 1000, 0.002) })
    expect(s.runs).toBe(1)
    expect(s.d).toBe('M0 20H200')
    expect(s.fill).toBe('')
  })

  it('draws a one-slot glitch as a busy cell, never losing it', () => {
    const v = zeros(1000)
    v[500] = '1'
    const s = bitSummary(v, args(1000, 4, 0.5))
    expect(s.fill).not.toBe('')
    expect(s.runs).toBe(3)
  })

  it('marks a step between two levels with a vertical edge', () => {
    const v = [...zeros(50), ...new Array<string>(50).fill('1')]
    const s = bitSummary(v, args(100, 10, 0.5))
    expect(s.d).toContain('V20')
    expect(s.runs).toBe(2)
  })

  it('shows X as hatch and Z as a dashed middle line', () => {
    const v = [...new Array<string>(20).fill('x'), ...new Array<string>(20).fill('z')]
    const s = bitSummary(v, args(40, 2, 1))
    expect(s.hatch).not.toBe('')
    expect(s.zd).toBe('M20 12H40')
  })

  it('classifies cells', () => {
    const v = ['1', '1', '0', '0', 'x', 'z']
    const ser = docSeries(v, 6, true)
    expect(classifySeries(ser, 0, 2)).toBe('H')
    expect(classifySeries(ser, 2, 4)).toBe('L')
    expect(classifySeries(ser, 1, 3)).toBe('M')
    expect(classifySeries(ser, 4, 5)).toBe('X')
    expect(classifySeries(ser, 5, 6)).toBe('Z')
  })

  it('output size follows the number of cells, not the number of slots', () => {
    const n = 200_000
    const v = Array.from({ length: n }, (_, i) => (i % 2 === 0 ? '0' : '1'))
    const s = bitSummary(v, { slotA: 0, slotB: n, n, slotW: 0.01, cell: 200, top: 0, bottom: 10 })
    expect(s.runs).toBe(1)
    expect(s.d.length + s.fill.length).toBeLessThan(200)
  })
})

describe('bus summary', () => {
  const args = (n: number, cell: number, slotW: number) => ({ slotA: 0, slotB: n, n, slotW, cell, top: 4, bottom: 20 })

  it('is one bar for a bus that never changes', () => {
    const s = busSummary(new Array<string>(10_000).fill('A5'), args(10_000, 100, 0.02))
    expect(s.d).toBe('M0 4H200M0 20H200')
  })

  it('ticks where the value changes', () => {
    const v = [...new Array<string>(40).fill('A'), ...new Array<string>(40).fill('B')]
    const s = busSummary(v, args(80, 4, 0.5))
    expect(s.d).toContain('V20')
    expect(s.d.match(/V20/g)!.length).toBe(1)
  })

  it('fills a band where it changes more than once per cell', () => {
    const v = Array.from({ length: 400 }, (_, i) => String(i))
    const s = busSummary(v, args(400, 20, 0.1))
    expect(s.fill).not.toBe('')
  })

  it('shows x as hatch and z as a middle line', () => {
    const v = [...new Array<string>(10).fill('x'), ...new Array<string>(10).fill('z')]
    const s = busSummary(v, args(20, 2, 1))
    expect(s.hatch).not.toBe('')
    expect(s.zd).not.toBe('')
  })
})

describe('clock path', () => {
  it('starts at the right level when the window starts mid-diagram', () => {
    expect(clockPathRange(0, 2, 10, 5, 25)).toBe('M0 25V5H10V25H20')
    expect(clockPathRange(3, 5, 10, 5, 25)).toBe('M0 25H10V5H20')
    expect(clockPathRange(4, 4, 10, 5, 25)).toBe('')
  })
})

describe('overview bins', () => {
  it('reports activity per part', () => {
    const v = zeros(1000)
    for (let i = 500; i < 520; i += 2) v[i] = '1'
    const bins = activityBins(v, 1000, 10)
    expect(bins[0]).toBe(0)
    expect(bins[5]).toBeGreaterThan(0)
    expect(bins[9]).toBe(0)
  })
})
