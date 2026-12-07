import { describe, expect, it } from 'vitest'
import { coerceDoc, createDoc, packDoc, updateDomain } from './model'
import { bestUnit, formatFrequency, formatPeriod, parsePeriod, periodArg, periodParts, roundNs, trimNumber } from './period'

describe('parsePeriod', () => {
  it('reads numbers with time units and keeps the model in ns', () => {
    expect(parsePeriod('500')).toBe(500)
    expect(parsePeriod('500 ns')).toBe(500)
    expect(parsePeriod('2.5us')).toBe(2500)
    expect(parsePeriod('2.5 µs')).toBe(2500)
    expect(parsePeriod('2.5 μs')).toBe(2500)
    expect(parsePeriod('1.5 MS')).toBe(1.5e6)
    expect(parsePeriod('0,5 s')).toBe(5e8)
    expect(parsePeriod('250 ps')).toBeCloseTo(0.25)
    expect(parsePeriod('1e3 ps')).toBeCloseTo(1)
  })

  it('reads frequencies as periods', () => {
    expect(parsePeriod('100 MHz')).toBeCloseTo(10)
    expect(parsePeriod('2mhz')).toBeCloseTo(500)
    expect(parsePeriod('1 GHz')).toBeCloseTo(1)
    expect(parsePeriod('50 kHz')).toBeCloseTo(20000)
    expect(parsePeriod('1 Hz')).toBeCloseTo(1e9)
  })

  it('reads a bare number in the unit it is given', () => {
    expect(parsePeriod('2', 'us')).toBe(2000)
    expect(parsePeriod('2', 'MHz')).toBeCloseTo(500)
    expect(parsePeriod('2', 'kHz')).toBeCloseTo(500000)
  })

  it('rejects text that is not a positive number with a known unit', () => {
    for (const bad of ['', 'abc', '0', '-5', '5 parsecs', '5 ns ns', '1..2', 'ns']) expect(parsePeriod(bad)).toBeNull()
  })
})

describe('formatting', () => {
  it('picks the unit that keeps the number between 1 and 999', () => {
    expect(bestUnit(500)).toBe('ns')
    expect(bestUnit(1000)).toBe('us')
    expect(bestUnit(2.5e6)).toBe('ms')
    expect(bestUnit(0.25)).toBe('ps')
    expect(bestUnit(3e9)).toBe('s')
    expect(formatPeriod(10)).toBe('10 ns')
    expect(formatPeriod(1000)).toBe('1 µs')
    expect(formatPeriod(2500)).toBe('2.5 µs')
  })

  it('remembers a preferred unit while the number stays readable', () => {
    expect(periodParts(1000, 'us')).toEqual({ value: '1', unit: 'us' })
    expect(periodParts(1000, 'ns')).toEqual({ value: '1000', unit: 'ns' })
    expect(periodParts(500, 'ps')).toEqual({ value: '500000', unit: 'ps' })
    // 1 s in ps would be a 13-digit number: fall back to the best unit
    expect(periodParts(1e9, 'ps').unit).toBe('s')
  })

  it('shows the frequency of a period and trims trailing zeros', () => {
    expect(formatFrequency(500)).toBe('2 MHz')
    expect(formatFrequency(10)).toBe('100 MHz')
    expect(formatFrequency(1)).toBe('1 GHz')
    expect(formatFrequency(20000)).toBe('50 kHz')
    expect(formatFrequency(30)).toBe('33.333 MHz')
    expect(formatFrequency(1e9)).toBe('1 Hz')
    expect(formatFrequency(4)).toBe('250 MHz')
  })

  it('goes from period to frequency and back', () => {
    for (const ns of [1, 2, 4, 8, 10, 20, 25, 500, 1000, 40000]) {
      const back = parsePeriod(formatFrequency(ns))
      expect(back).not.toBeNull()
      expect(Math.abs(back! - ns) / ns).toBeLessThan(1e-3)
    }
    for (const ns of [0.5, 2.5, 500, 2500, 7.25e6]) expect(parsePeriod(formatPeriod(ns))).toBeCloseTo(ns, 6)
  })

  it('trims numbers without exponents for ordinary sizes', () => {
    expect(trimNumber(2.5)).toBe('2.5')
    expect(trimNumber(100)).toBe('100')
    expect(trimNumber(0.001)).toBe('0.001')
    expect(trimNumber(33.3333333)).toBe('33.3333')
    expect(roundNs(0.1 + 0.2)).toBe(0.3)
  })
})

describe('MCP period argument', () => {
  it('takes a number as ns and a string with a unit', () => {
    expect(periodArg(40)).toBe(40)
    expect(periodArg('2.5us')).toBe(2500)
    expect(periodArg('100 MHz')).toBeCloseTo(10)
    expect(periodArg('fast')).toBeNull()
    expect(periodArg(-1)).toBeNull()
  })
})

describe('domain period unit', () => {
  it('remembers the unit per domain in the document, with the period still in ns', () => {
    const doc = createDoc()
    const id = doc.domains[0]!.id
    const next = updateDomain(doc, id, { period: 1000, periodUnit: 'us' })
    expect(next.domains[0]).toMatchObject({ period: 1000, periodUnit: 'us' })
    const back = coerceDoc(JSON.parse(JSON.stringify(packDoc(next))))!
    expect(back.domains[0]).toMatchObject({ period: 1000, periodUnit: 'us' })
    // an unknown unit in a file is ignored
    const bad = JSON.parse(JSON.stringify(packDoc(next)))
    bad.domains[0].periodUnit = 'years'
    expect(coerceDoc(bad)!.domains[0]!.periodUnit).toBeUndefined()
    expect(updateDomain(next, id, { periodUnit: 'us' })).toBe(next)
  })
})
