import { describe, expect, it } from 'vitest'
import { addArrow, addDomain, createDoc, rowValues, setRange, setRowKind } from './model'
import { parseWaveFile, serializeDoc, toWaveJson } from './wavedrom'

type Sig = { name: string; wave: string; data?: string[]; node?: string; period?: number }
type Group = [string, ...Sig[]]

function sample() {
  let doc = createDoc()
  doc = { ...doc, cycles: 4 }
  const [a, b] = doc.domains[0]!.rows
  doc = setRange(doc, a!.id, 2, 6, '1')
  doc = setRowKind(doc, b!.id, 'bus')
  doc = setRange(doc, b!.id, 0, 8, 'x')
  doc = setRange(doc, b!.id, 2, 4, 'A5')
  doc = setRange(doc, b!.id, 4, 6, '3C')
  doc = addArrow(doc, { rowId: a!.id, b: 2 }, { rowId: b!.id, b: 4 }).doc
  return doc
}

describe('WaveJSON export', () => {
  it('uses one char per cycle when there are no half-cycle edges', () => {
    const json = toWaveJson(sample())
    const group = json.signal[0] as unknown as Group
    expect(group[0]).toBe('clk')
    expect(group[1]).toMatchObject({ name: 'clk', wave: 'p...' })
    expect(group[2]).toMatchObject({ name: 'sig0', wave: '01.0', node: '.a..' })
    expect(group[3]).toMatchObject({ name: 'sig1', wave: 'x==x', data: ['A5', '3C'], node: '..b.' })
    expect(json.edge).toEqual(['a~>b'])
  })

  it('switches to half-cycle chars when needed', () => {
    let doc = sample()
    doc = setRange(doc, doc.domains[0]!.rows[2]!.id, 3, 4, '1')
    const group = toWaveJson(doc).signal[0] as unknown as Group
    expect(group[1]).toMatchObject({ wave: 'p...', period: 2 })
    expect(group[4]!.wave).toBe('0..10...')
  })

  it('multi-clock domains get period factors', () => {
    const doc = addDomain(sample())
    const g2 = toWaveJson(doc).signal[1] as unknown as Group
    expect(g2[1]).toMatchObject({ wave: 'p.', period: 2 })
  })
})

describe('round trip', () => {
  it('restores the embedded doc exactly when untouched', () => {
    const doc = sample()
    const back = parseWaveFile(serializeDoc(doc))
    expect(back.domains[0]!.rows.map((r) => r.id)).toEqual(doc.domains[0]!.rows.map((r) => r.id))
    expect(back.arrows).toEqual(doc.arrows)
  })

  it('re-imports from WaveJSON when edited outside', () => {
    const text = serializeDoc(sample()).replace('"wave":"01.0"', '"wave":"0110"')
    const back = parseWaveFile(text)
    expect(rowValues(back.domains[0]!.rows[0]!, 8)).toEqual(['0', '0', '1', '1', '1', '1', '0', '0'])
    expect(back.arrows).toHaveLength(1)
  })

  it('async domains export without a clock and import back as async', () => {
    let doc = sample()
    doc = { ...doc, domains: doc.domains.map((d) => ({ ...d, clock: false })), arrows: [] }
    const group = toWaveJson(doc).signal[0] as unknown as Group
    expect(group[1]).toMatchObject({ name: 'sig0' })
    const back = parseWaveFile('{signal: [{name: "a", wave: "01.0"}, {name: "b", wave: "x=.x", data: ["D"]}]}')
    expect(back.domains[0]!.clock).toBe(false)
    expect(back.domains[0]!.rows).toHaveLength(2)
  })

  it('imports plain WaveDrom (JSON5) files', () => {
    const doc = parseWaveFile(`{signal: [
      {name: 'clk', wave: 'p.....'},
      {name: 'dat', wave: 'x.345x', data: 'head body tail', node: '..a...'},
      {name: 'req', wave: '0.1..0', node: '.....b'},
    ], edge: ['a~>b done']}`)
    expect(doc.domains).toHaveLength(1)
    expect(doc.cycles).toBe(6)
    const [dat, req] = doc.domains[0]!.rows
    expect(dat!.kind).toBe('bus')
    expect(rowValues(dat!, 12).filter((_, i) => i % 2 === 0)).toEqual(['x', 'x', 'head', 'body', 'tail', 'x'])
    expect(req!.kind).toBe('bit')
    expect(doc.arrows[0]).toMatchObject({ from: { rowId: dat!.id, b: 4 }, to: { rowId: req!.id, b: 10 }, label: 'done', shape: 'curve' })
  })
})
