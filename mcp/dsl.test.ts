import { describe, expect, it } from 'vitest'
import { formatWave, parseWave } from './dsl'
import { ToolError } from './errors'

describe('wave DSL', () => {
  it('expands one character per cycle into half-cycle slots', () => {
    expect(parseWave('01x z', { kind: 'bit' }).slots).toEqual(['0', '0', '1', '1', 'x', 'x', 'z', 'z'])
  })

  it('supports half-cycle units', () => {
    expect(parseWave('0110', { kind: 'bit', unit: 'half' }).slots).toEqual(['0', '1', '1', '0'])
  })

  it('holds the previous value with "."', () => {
    expect(parseWave('1..0', { kind: 'bit', unit: 'half' }).slots).toEqual(['1', '1', '1', '0'])
  })

  it('uses prev for a leading "."', () => {
    expect(parseWave('.1', { kind: 'bit', unit: 'half', prev: '0' }).slots).toEqual(['0', '1'])
    expect(() => parseWave('.1', { kind: 'bit' })).toThrow(ToolError)
  })

  it('expands clock pulses', () => {
    expect(parseWave('pn', { kind: 'bit' }).slots).toEqual(['1', '0', '0', '1'])
    expect(parseWave('p..', { kind: 'bit' }).slots).toEqual(['1', '0', '1', '0', '1', '0'])
  })

  it('takes bus values in order from the values list', () => {
    const r = parseWave('x==.x', { kind: 'bus', values: ['A5', '3C'] })
    expect(r.slots).toEqual(['x', 'x', 'A5', 'A5', '3C', '3C', '3C', '3C', 'x', 'x'])
    expect(r.units).toBe(5)
  })

  it('explains how to fix common mistakes', () => {
    expect(() => parseWave('=', { kind: 'bit' })).toThrow(/add_bus/)
    expect(() => parseWave('01', { kind: 'bus' })).toThrow(/values/)
    expect(() => parseWave('==', { kind: 'bus', values: ['1'] })).toThrow(/only 1 entry/)
    expect(() => parseWave('=', { kind: 'bus', values: ['1', '2'] })).toThrow(/extra values/)
    expect(() => parseWave('01q', { kind: 'bit' })).toThrow(/unknown character "q"/)
    expect(() => parseWave('  ', { kind: 'bit' })).toThrow(/empty/)
    expect(() => parseWave('p', { kind: 'bit', unit: 'half' })).toThrow(/unit "cycle"/)
  })

  it('round-trips through formatWave', () => {
    const slots = parseWave('x==.x', { kind: 'bus', values: ['A5', '3C'] }).slots
    const f = formatWave(slots, 'bus', 'cycle')
    expect(f).toEqual({ wave: 'x==.x', values: ['A5', '3C'] })
    expect(parseWave(f.wave, { kind: 'bus', values: f.values }).slots).toEqual(slots)
    expect(formatWave(['0', '1', '1', '0'], 'bit', 'half').wave).toBe('0110')
  })
})
