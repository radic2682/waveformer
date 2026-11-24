import { describe, expect, it } from 'vitest'
import { deleteCycle, insertCycle } from './cycles'
import {
  type SignalRow,
  type WaveDoc,
  clockChipText,
  clockValues,
  coerceDoc,
  createDoc,
  insertRow,
  normalizeClock,
  rowValues,
  setClockRow,
  setRange,
  setRowKind,
  trimDoc,
} from './model'
import { parseWaveFile, serializeDoc, toWaveJson } from './wavedrom'
import { cropDoc } from '../app/export/options'

const str = (v: string[]) => v.join('')

function withClock(patch: Parameters<typeof setClockRow>[2], cycles = 8): { doc: WaveDoc; id: string } {
  const base = { ...createDoc(), cycles }
  const ins = insertRow(base, base.domains[0]!.id, 0, 'clock')
  return { doc: setClockRow(ins.doc, ins.rowId, patch), id: ins.rowId }
}

const rowOf = (doc: WaveDoc, id: string): SignalRow => doc.domains[0]!.rows.find((r) => r.id === id)!

describe('derived clock values', () => {
  it('div 1 is the domain clock', () => {
    expect(str(clockValues({ div: 1, phase: 0, gates: [] }, 8))).toBe('10101010')
  })

  it('div 2, 4 and 16 hold levels for div cycles', () => {
    expect(str(clockValues({ div: 2, phase: 0, gates: [] }, 12))).toBe('110011001100')
    expect(str(clockValues({ div: 4, phase: 0, gates: [] }, 16))).toBe('1111000011110000')
    expect(str(clockValues({ div: 16, phase: 0, gates: [] }, 40))).toBe('1'.repeat(16) + '0'.repeat(16) + '1'.repeat(8))
  })

  it('phase delays by half cycles, mod the period', () => {
    expect(str(clockValues({ div: 1, phase: 0.5, gates: [] }, 8))).toBe('01010101')
    expect(str(clockValues({ div: 2, phase: 0.5, gates: [] }, 12))).toBe('011001100110')
    expect(normalizeClock({ div: 2, phase: 2.5, gates: [] }).phase).toBe(0.5)
  })

  it('gates hold the clock low over cycle ranges', () => {
    expect(str(clockValues({ div: 1, phase: 0, gates: [[1, 3]] }, 8))).toBe('10000010')
    expect(str(clockValues({ div: 2, phase: 0, gates: [[0.5, 1.5]] }, 8))).toBe('10001100'.slice(0, 8))
  })

  it('normalizes bad specs: ranges merged, sorted, clamped', () => {
    const c = normalizeClock({ div: 0, phase: 0, gates: [[4, 6], [1, 2], [5, 7], [3, 3]] })
    expect(c).toEqual({ div: 1, phase: 0, gates: [[1, 2], [4, 7]] })
    expect(normalizeClock({ div: 999 }).div).toBe(64)
  })

  it('chip text', () => {
    expect(clockChipText({ div: 2, phase: 0, gates: [] })).toBe('÷2')
    expect(clockChipText({ div: 4, phase: 0.5, gates: [] })).toBe('÷4+½')
    expect(clockChipText({ div: 1, phase: 0, gates: [[1, 2]] })).toBe('÷1·g')
  })
})

describe('clock rows in the model', () => {
  it('new clock rows are derived and ignore painting', () => {
    const { doc, id } = withClock({ div: 2 })
    const row = rowOf(doc, id)
    expect(row.kind).toBe('clock')
    expect(row.values).toEqual([])
    expect(str(rowValues(row, 8))).toBe('11001100')
    expect(setRange(doc, id, 0, 4, '1')).toBe(doc)
  })

  it('follows cycle changes: length is free, gates shift', () => {
    const { doc, id } = withClock({ div: 1, gates: [[2, 4]] }, 6)
    const longer = insertCycle(doc, doc.domains[0]!.id, 0)
    expect(rowOf(longer, id).clock!.gates).toEqual([[3, 5]])
    expect(rowValues(rowOf(longer, id), 14).length).toBe(14)
    const shorter = deleteCycle(longer, longer.domains[0]!.id, 0)
    expect(rowOf(shorter, id).clock!.gates).toEqual([[2, 4]])
  })

  it('converting to a signal freezes what was drawn', () => {
    const { doc, id } = withClock({ div: 2 }, 4)
    const bit = setRowKind(doc, id, 'bit')
    const row = rowOf(bit, id)
    expect(row.kind).toBe('bit')
    expect(row.clock).toBeUndefined()
    expect(str(rowValues(row, 8))).toBe('11001100')
  })

  it('crop moves phase and gates with the window', () => {
    const { doc, id } = withClock({ div: 2, gates: [[3, 5]] }, 8)
    const cropped = cropDoc(doc, { from: 2, to: 7 }, null).doc
    const spec = rowOf(cropped, id).clock!
    expect(str(clockValues(spec, 12))).toBe(str(clockValues(rowOf(doc, id).clock!, 16).slice(4, 16)))
  })

  it('trimDoc keeps clock rows value-free', () => {
    const { doc, id } = withClock({ div: 4 })
    expect(rowOf(trimDoc(doc), id).values).toEqual([])
  })
})

describe('clock rows in files', () => {
  it('round trips through the file, with the exact document inside', () => {
    const { doc, id } = withClock({ div: 4, phase: 0.5, gates: [[2, 3]] })
    const back = parseWaveFile(serializeDoc(doc))
    const row = rowOf(back, id)
    expect(row.kind).toBe('clock')
    expect(row.clock).toEqual({ div: 4, phase: 0.5, gates: [[2, 3]] })
  })

  it('writes plain divided clocks as p with a longer period', () => {
    const { doc } = withClock({ div: 4 }, 8)
    const sig = toWaveJson(doc).signal[0] as unknown as [string, { wave: string }, { name: string; wave: string; period?: number }]
    expect(sig[2]).toMatchObject({ wave: 'p.', period: 4 })
    const n = toWaveJson(withClock({ div: 2, phase: 1 }, 8).doc).signal[0] as unknown as [string, unknown, { wave: string; period?: number }]
    expect(n[2]).toMatchObject({ wave: 'n...', period: 2 })
  })

  it('writes whole-cycle gates on a div 1 clock as p and l', () => {
    const { doc } = withClock({ div: 1, gates: [[2, 4]] }, 6)
    const sig = toWaveJson(doc).signal[0] as unknown as [string, unknown, { wave: string }]
    expect(sig[2].wave).toBe('p.l.p.')
  })

  it('falls back to expanded bits when no clock letter fits', () => {
    const { doc } = withClock({ div: 2, phase: 0.5 }, 4)
    const sig = toWaveJson(doc).signal[0] as unknown as [string, unknown, { wave: string }]
    expect(sig[2].wave).toBe('01.0.1.0')
  })

  it('imports WaveDrom p and n rows with a longer period as clock rows', () => {
    const text = JSON.stringify({
      signal: [
        { name: 'clk', wave: 'p.......' },
        { name: 'div4', wave: 'p.', period: 4 },
        { name: 'half', wave: 'n.', period: 4 },
        { name: 'gate', wave: 'pp.lp.p' },
        { name: 'data', wave: '01010101' },
      ],
    })
    const doc = parseWaveFile(text)
    const rows = doc.domains[0]!.rows
    expect(rows.map((r) => r.kind)).toEqual(['clock', 'clock', 'clock', 'bit'])
    expect(rows[0]!.clock).toEqual({ div: 4, phase: 0, gates: [] })
    expect(rows[1]!.clock).toEqual({ div: 4, phase: 2, gates: [] })
    expect(rows[2]!.clock).toEqual({ div: 1, phase: 0, gates: [[3, 4]] })
  })

  it('opens old files (version 3, painted clock, no ink)', () => {
    const old = coerceDoc({
      version: 3,
      cycles: 4,
      domains: [{ id: 'd1', name: 'clk', period: 10, clock: true, rows: [{ id: 'r1', name: 'gclk', kind: 'bit', width: 1, color: null, values: ['1', '0', '1', '0'] }] }],
      arrows: [],
      markers: [],
    })!
    expect(old.version).toBe(6)
    expect(old.domains[0]!.rows[0]!.kind).toBe('bit')
    expect(old.markup).toBeUndefined()
  })
})

describe('document version 5', () => {
  const base = { cycles: 4, domains: [{ id: 'd', name: 'clk', period: 10, rows: [{ id: 'r1', name: 'a', kind: 'bit', width: 1, color: null, values: ['0', '1', '0', '1'] }] }], arrows: [], markers: [] }
  it('opens version 3 and both kinds of version 4 files and stamps the current version', () => {
    const v3 = coerceDoc({ version: 3, ...base })!
    const gapsAndText = coerceDoc({
      version: 4,
      ...base,
      domains: [{ ...base.domains[0]!, gaps: [{ id: 'p1', b: 2, row: null }], rows: [{ id: 't', name: 'ph', kind: 'text', width: 1, color: null, values: ['', 'go', 'go', ''], style: { shape: 'rect' } }] }],
    })!
    const clockAndInk = coerceDoc({
      version: 4,
      ...base,
      domains: [{ ...base.domains[0]!, rows: [{ id: 'c', name: 'c', kind: 'clock', width: 1, color: null, values: [], clock: { div: 2, phase: 0, gates: [] } }] }],
      ink: [{ id: 'i1', tool: 'pen', color: '#cf4a3c', width: 2, points: [[0, 0.5], [10, 0.5]] }],
    })!
    expect([v3.version, gapsAndText.version, clockAndInk.version]).toEqual([6, 6, 6])
    expect(gapsAndText.domains[0]!.gaps).toHaveLength(1)
    expect(gapsAndText.domains[0]!.rows[0]!.kind).toBe('text')
    expect(clockAndInk.domains[0]!.rows[0]!.kind).toBe('clock')
    expect(clockAndInk.markup).toHaveLength(1)
  })
})
