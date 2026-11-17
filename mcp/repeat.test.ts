import { describe, expect, it } from 'vitest'
import { MAX_CYCLES, trimDoc } from '../src/core/model'
import { describeDoc, viewDoc } from './describe'
import { parseWave } from './dsl'
import { type OpContext, applyOps, buildDoc } from './ops'

const ctx = (): OpContext => ({ clipboard: null })
const run = (doc: ReturnType<typeof buildDoc>, ...ops: { op: string; [k: string]: unknown }[]) => applyOps(doc, ops, ctx()).doc

describe('wave DSL repeats', () => {
  it('expands a symbol and a group', () => {
    const p = parseWave('0*3 1', { kind: 'bit' })
    expect(p.units).toBe(4)
    expect(p.repeated).toBe(true)
    expect(parseWave('(01)*2', { kind: 'bit', unit: 'half' }).slots).toEqual(['0', '1', '0', '1'])
  })

  it('repeats a clock pulse and keeps data values sensible', () => {
    expect(parseWave('p*5', { kind: 'bit' }).slots).toHaveLength(10)
    const bus = parseWave('x(=..)*2', { kind: 'bus', values: ['A'] })
    expect(bus.slots.filter((v) => v === 'A')).toHaveLength(12)
    const seq = parseWave('(=.)*2', { kind: 'bus', values: ['A', 'B'] })
    expect(seq.slots).toEqual(['A', 'A', 'A', 'A', 'B', 'B', 'B', 'B'].slice(0, 0).concat(['A', 'A', 'A', 'A', 'B', 'B', 'B', 'B']))
  })

  it('says what is wrong', () => {
    expect(() => parseWave('p*', { kind: 'bit' })).toThrow(/needs a count/)
    expect(() => parseWave('(01', { kind: 'bit' })).toThrow(/parenthesis/)
    expect(() => parseWave('0*999999', { kind: 'bit' })).toThrow(/too long/)
    expect(() => parseWave('(=.)*3', { kind: 'bus', values: ['A', 'B'] })).toThrow(/needs 1 .* or 3/)
  })
})

describe('repeats in tools', () => {
  it('new diagrams grow to fit a repeated wave', () => {
    const doc = buildDoc(16, [{ signals: [{ name: 'busy', wave: '0*5000 1*10' }] }])
    expect(doc.cycles).toBe(5010)
    const row = viewDoc(trimDoc(doc)).domains[0]!.rows[0]!
    expect(row.wave).toBe('0*5000 1*10')
  })

  it('without a repeat a too long wave is still an error', () => {
    expect(() => buildDoc(2, [{ signals: [{ name: 'a', wave: '01010' }] }])).toThrow(/set_cycles/)
  })

  it('set_wave grows the diagram only for repeats', () => {
    const doc = buildDoc(8, [{ signals: [{ name: 'a', wave: '0' }] }])
    const grown = run(doc, { op: 'set_wave', row: 'a', from_cycle: 4, wave: '1*100' })
    expect(grown.cycles).toBe(104)
    expect(() => run(doc, { op: 'set_wave', row: 'a', from_cycle: 4, wave: '1111111111' })).toThrow(/set_cycles/)
  })

  it('refuses to grow beyond the maximum', () => {
    const doc = buildDoc(8, [{ signals: [{ name: 'a', wave: '0' }] }])
    expect(() => run(doc, { op: 'set_wave', row: 'a', wave: `1*${MAX_CYCLES + 1}` })).toThrow(/maximum/)
  })

  it('accepts the new maximum for cycles', () => {
    expect(buildDoc(MAX_CYCLES).cycles).toBe(MAX_CYCLES)
    expect(() => buildDoc(MAX_CYCLES + 1)).toThrow()
  })
})

describe('describing long diagrams', () => {
  const long = buildDoc(100_000, [
    {
      signals: [
        { name: 'idle', wave: '0' },
        { name: 'busy', wave: '(01)*50000' },
        { name: 'bus', kind: 'bus', wave: '=.*500 =.*500', values: ['A', 'B'] },
      ],
    },
  ])

  it('stays short', () => {
    const text = describeDoc(trimDoc(long))
    expect(text.length).toBeLessThan(4000)
    expect(text).toContain('(01)*50000')
    expect(text).toContain('p*100000')
    expect(text).toContain('long diagram')
  })

  it('can describe just a part', () => {
    const text = describeDoc(trimDoc(long), undefined, { from: 10, to: 14 })
    expect(text).toContain('showing cycles 10..14')
    expect(text).toContain('0101')
  })

  it('json waves are compact too', () => {
    const v = viewDoc(trimDoc(long))
    expect(JSON.stringify(v).length).toBeLessThan(4000)
  })
})
