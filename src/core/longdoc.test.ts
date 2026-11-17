import { describe, expect, it } from 'vitest'
import { stepLimit } from '../app/useHistory'
import { MAX_CYCLES, type WaveDoc, coerceDoc, createDoc, docWeight, packDoc, runsOf } from './model'
import { layoutDoc, allAnchors } from './geometry'
import { parseRepeat, patternRepeatError, patternValues } from './patterns'
import { parseSource, sourceText } from './source'
import { parseWaveFile, serializeDoc, toWaveJson } from './wavedrom'
import { serializeSession, parseSession } from './draft'

function longDoc(cycles = 20_000): WaveDoc {
  const doc = createDoc()
  const slots = cycles * 2
  const d = doc.domains[0]!
  d.rows[0]!.values = Array.from({ length: slots }, (_, i) => (Math.floor(i / 4) % 2 ? '1' : '0'))
  d.rows[1]!.values = new Array<string>(slots).fill('0')
  return { ...doc, cycles }
}

describe('limits', () => {
  it('allows 100,000 cycles', () => {
    expect(MAX_CYCLES).toBe(100_000)
    expect(coerceDoc({ ...createDoc(), cycles: 99_999 })!.cycles).toBe(99_999)
    expect(coerceDoc({ ...createDoc(), cycles: 5_000_000 })!.cycles).toBe(MAX_CYCLES)
  })
})

describe('repeats in WaveJSON', () => {
  const file = (wave: string, extra = '') => `{ signal: [ { name: 'clk', wave: 'p*5' }, { name: 'a', wave: '${wave}'${extra} } ] }`

  it('opens p*N and (..)*N', () => {
    const doc = parseWaveFile(file('0*3 1*2'))
    expect(doc.cycles).toBe(5)
    expect(doc.domains[0]!.rows[0]!.values.filter((v) => v === '1')).toHaveLength(4)
  })

  it('opens a bus with repeating data', () => {
    const doc = parseWaveFile(file('x(=.)*2', ", data: ['A']"))
    const row = doc.domains[0]!.rows[0]!
    expect(row.kind).toBe('bus')
    expect(row.values.filter((v) => v === 'A')).toHaveLength(8)
  })

  it('reports bad syntax with the signal name', () => {
    expect(() => parseWaveFile(file('0*'))).toThrow(/\ba\b/)
    expect(() => parseWaveFile(file('(01'))).toThrow()
  })

  it('rejects a wave longer than the limit', () => {
    expect(() => parseWaveFile(file(`0*${MAX_CYCLES + 5}`))).toThrow()
  })

  it('exports the plain WaveDrom form', () => {
    const doc = parseWaveFile(file('0*100'))
    const json = toWaveJson(doc)
    const wave = (json.signal[0] as unknown as [string, { wave: string }, { wave: string }])[2].wave
    expect(wave).toBe('0' + '.'.repeat(99))
    expect(JSON.stringify(json.signal)).not.toContain('*')
  })
})

describe('long documents in files, drafts and the source pane', () => {
  const doc = longDoc()

  it('stores long rows as runs', () => {
    const text = serializeDoc(doc)
    expect(text.length).toBeLessThan(400_000)
    const back = parseWaveFile(text)
    expect(back.domains[0]!.rows[0]!.values).toEqual(doc.domains[0]!.rows[0]!.values)
  })

  it('runsOf and packDoc round trip', () => {
    expect(runsOf(['0', '0', '1'])).toEqual([['0', 2], ['1', 1]])
    const back = coerceDoc(JSON.parse(JSON.stringify(packDoc(doc))))!
    expect(back.domains[0]!.rows[1]!.values).toHaveLength(doc.cycles * 2)
  })

  it('sessions stay small', () => {
    const text = serializeSession({ tabs: [{ id: 't', doc, file: { path: null, name: 'x' }, dirty: false, zoom: 48 }], activeId: 't' }, 1)
    expect(text.length).toBeLessThan(200_000)
    expect(parseSession(text)!.tabs[0]!.doc.cycles).toBe(doc.cycles)
  })

  it('the source pane shows long waves with repeats and reads them back', () => {
    const text = sourceText(doc, false)
    expect(text.length).toBeLessThan(20_000)
    expect(text).toContain('*')
    const r = parseSource(text, doc, false)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.doc).toBe(doc)
  })

  it('weighs a document by its longest row', () => {
    expect(docWeight(doc)).toBe(doc.cycles * 2)
  })
})

describe('undo steps for long documents', () => {
  it('keeps fewer steps when rows are very long', () => {
    expect(stepLimit(100)).toBe(300)
    expect(stepLimit(20_000)).toBe(300)
    expect(stepLimit(200_000)).toBe(60)
    expect(stepLimit(100_000_000)).toBe(20)
  })
})

describe('patterns with repeats', () => {
  it('repeats symbols in bit patterns', () => {
    expect(parseRepeat('0*3 1', 'bit')).toEqual(['0', '0', '0', '1'])
    expect(parseRepeat('(01)*2', 'bit')).toEqual(['0', '1', '0', '1'])
  })

  it('repeats tokens in bus patterns', () => {
    expect(parseRepeat('A*2 B', 'bus')).toEqual(['A', 'A', 'B'])
    expect(parseRepeat('(A B)*2', 'bus')).toEqual(['A', 'B', 'A', 'B'])
  })

  it('reports bad syntax', () => {
    expect(patternRepeatError('0*')).not.toBeNull()
    expect(patternRepeatError('0110')).toBeNull()
    expect(parseRepeat('0*', 'bit')).toBeNull()
  })

  it('fills a range with a repeated pattern', () => {
    expect(patternValues({ kind: 'repeat', text: '1*3 0' }, { kind: 'bit', radix: undefined, width: 1 }, 8, 1)).toEqual(['1', '1', '1', '0', '1', '1', '1', '0'])
  })
})

describe('anchors in a window', () => {
  it('only creates the ones inside the range', () => {
    const doc = longDoc(5000)
    const layout = layoutDoc(doc, 48)
    const all = allAnchors(layout)
    const part = allAnchors(layout, { x0: 1000, x1: 1500 })
    expect(part.length).toBeGreaterThan(0)
    expect(part.length).toBeLessThan(all.length / 20)
    for (const a of part) expect(a.x).toBeGreaterThan(900)
  })
})
