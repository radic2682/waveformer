import { describe, expect, it } from 'vitest'
import { compressRepeats, describeRepeatError, expandRepeats, expandWaveData } from './repeat'

const ok = (text: string, opts?: Parameters<typeof expandRepeats>[1]) => {
  const r = expandRepeats(text, opts)
  if (!r.ok) throw new Error(`unexpected error ${r.error.code}`)
  return r.text
}
const err = (text: string, opts?: Parameters<typeof expandRepeats>[1]) => {
  const r = expandRepeats(text, opts)
  if (r.ok) throw new Error(`expected an error for ${text}`)
  return r.error
}

describe('expandRepeats', () => {
  it('leaves text without repeats untouched', () => {
    expect(expandRepeats('p...|x=.', {})).toEqual({ ok: true, text: 'p...|x=.', repeated: false })
  })

  it('repeats a single symbol', () => {
    expect(ok('0*3')).toBe('000')
    expect(ok('p*4')).toBe('pppp')
    expect(ok('10*2.')).toBe('1' + '00' + '.')
    expect(ok('0*1')).toBe('0')
  })

  it('repeats groups', () => {
    expect(ok('(01)*3')).toBe('010101')
    expect(ok('x(10)*2z')).toBe('x1010z')
    expect(ok('(=..)*2')).toBe('=..=..')
  })

  it('nests groups', () => {
    expect(ok('((01)*2 1)*2')).toBe('0101' + '1' + '0101' + '1')
    expect(ok('(0*2(1)*2)*2')).toBe('0011' + '0011')
  })

  it('skips whitespace everywhere and underscores on request', () => {
    expect(ok('0 *3 1')).toBe('0001')
    expect(ok('(0 1) * 2')).toBe('0101')
    expect(ok('0_*3', { skipUnderscore: true })).toBe('000')
  })

  it('expands very long runs', () => {
    expect(ok('p*4156').length).toBe(4156)
    expect(ok('0*100000', { maxLength: 200_000 }).length).toBe(100_000)
  })

  it('reports where things went wrong', () => {
    expect(err('*4')).toEqual({ code: 'noTarget', pos: 1 })
    expect(err('0*')).toEqual({ code: 'noCount', pos: 2 })
    expect(err('0*x')).toEqual({ code: 'noCount', pos: 2 })
    expect(err('0*0')).toEqual({ code: 'badCount', pos: 3 })
    expect(err('0*99999999999')).toMatchObject({ code: 'badCount' })
    expect(err('(01*2')).toEqual({ code: 'paren', pos: 1 })
    expect(err('01)*2')).toEqual({ code: 'paren', pos: 3 })
    expect(err('()*2')).toEqual({ code: 'emptyGroup', pos: 1 })
    expect(err('0*2*3')).toMatchObject({ code: 'noTarget' })
    expect(err('(*3)')).toMatchObject({ code: 'noTarget' })
    expect(err('('.repeat(9) + '0' + ')'.repeat(9))).toMatchObject({ code: 'depth' })
  })

  it('refuses a result longer than the limit before building it', () => {
    expect(err('(0*9999999)*9999999')).toMatchObject({ code: 'tooLong' })
    expect(err('0*300', { maxLength: 200 })).toMatchObject({ code: 'tooLong' })
    expect(ok('0*200', { maxLength: 200 }).length).toBe(200)
  })

  it('has a readable English description', () => {
    expect(describeRepeatError({ code: 'noCount', pos: 2 })).toContain('count')
  })
})

describe('expandWaveData', () => {
  const eq = (c: string) => c === '='

  it('passes plain waves through', () => {
    expect(expandWaveData('x=.=', ['A', 'B'], eq)).toEqual({ ok: true, wave: 'x=.=', data: ['A', 'B'], repeated: false })
  })

  it('reuses the written values for every repetition', () => {
    const r = expandWaveData('(=..)*3', ['A'], eq)
    expect(r).toEqual({ ok: true, wave: '=..=..=..', data: ['A', 'A', 'A'], repeated: true })
    const g = expandWaveData('x(=.=.)*2z', ['A', 'B'], eq)
    expect(g).toMatchObject({ ok: true, data: ['A', 'B', 'A', 'B'] })
  })

  it('takes the next values when the list covers the expanded wave', () => {
    const r = expandWaveData('(=..)*3', ['A', 'B', 'C'], eq)
    expect(r).toMatchObject({ ok: true, data: ['A', 'B', 'C'] })
  })

  it('handles a data symbol with a count', () => {
    expect(expandWaveData('x=*2x', ['Q'], eq)).toMatchObject({ ok: true, wave: 'x==x', data: ['Q', 'Q'] })
  })

  it('rejects a list that fits neither way', () => {
    const r = expandWaveData('(=.)*3', ['A', 'B'], eq)
    expect(r).toEqual({ ok: false, dataMismatch: { given: 2, written: 1, expanded: 3 } })
  })

  it('passes syntax errors through', () => {
    expect(expandWaveData('(=.', [], eq)).toMatchObject({ ok: false, error: { code: 'paren' } })
  })
})

describe('compressRepeats', () => {
  const cases = ['p...............', '0000000000000000', '0101010101010101', 'x=.=.=.=.=.=.', '1', '', 'pn', '0'.repeat(1000) + '1' + '0'.repeat(1000), '01201201201201201']
  for (const c of cases) {
    it(`round-trips ${c.slice(0, 20) || '(empty)'}`, () => {
      expect(ok(compressRepeats(c))).toBe(c)
    })
  }

  it('shortens long runs and periodic stretches', () => {
    expect(compressRepeats('p' + '.'.repeat(4155))).toBe('p.*4155')
    expect(compressRepeats('01'.repeat(50))).toBe('(01)*50')
    expect(compressRepeats('0011')).toBe('0011')
  })
})
