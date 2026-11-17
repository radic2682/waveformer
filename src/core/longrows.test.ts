import { describe, expect, it } from 'vitest'
import { type SignalRow, type WaveDoc, coerceDoc, createDoc, newId, packDoc, rowValues } from './model'
import { addGap, gapsOf } from './gaps'
import { parseSource, sourceText } from './source'
import { parseWaveFile, serializeDoc } from './wavedrom'

/** A long doc with a text row, styled buses, a row gap and a domain gap. */
function mixed(cycles = 3000): WaveDoc {
  const doc = createDoc()
  const slots = cycles * 2
  const d = doc.domains[0]!
  const text: SignalRow = {
    id: newId('r'),
    name: 'note',
    kind: 'text',
    width: 1,
    color: null,
    values: Array.from({ length: slots }, (_, i) => (i < 40 ? '' : i < 400 ? 'burst' : i < 420 ? '' : i < 2000 ? 'idle' : '')),
    style: { shape: 'rect', align: 'left' },
  }
  const bus: SignalRow = {
    id: newId('r'),
    name: 'data',
    kind: 'bus',
    width: 8,
    color: null,
    values: Array.from({ length: slots }, (_, i) => (i < 600 ? 'x' : i < 1200 ? 'A' : 'B')),
    style: { shape: 'round', radius: 8, fill: 'none', border: false },
  }
  d.rows.push(text, bus)
  d.rows[0]!.values = Array.from({ length: slots }, (_, i) => (Math.floor(i / 6) % 2 ? '1' : '0'))
  d.rows[1]!.values = new Array<string>(slots).fill('0')
  let out: WaveDoc = { ...doc, cycles }
  out = addGap(out, d.id, 1000, bus.id)
  out = addGap(out, d.id, 2000, null)
  return out
}

const strip = (doc: WaveDoc) => doc.domains.map((d) => ({ gaps: gapsOf(d).map((g) => [g.b, g.row === null ? null : d.rows.findIndex((r) => r.id === g.row)]), rows: d.rows.map((r) => [r.name, r.kind, r.style ?? null, rowValues(r, doc.cycles * 2)]) }))

describe('long rows with text, styles and gaps', () => {
  it('survives pack and coerce', () => {
    const doc = mixed()
    const back = coerceDoc(JSON.parse(JSON.stringify(packDoc(doc))))!
    expect(strip(back)).toEqual(strip(doc))
  })

  it('survives save and open', () => {
    const doc = mixed()
    expect(strip(parseWaveFile(serializeDoc(doc)))).toEqual(strip(doc))
  })

  it('round-trips through the source pane with repeats', () => {
    const doc = mixed()
    const text = sourceText(doc, false)
    expect(text).toContain('*')
    expect(text).toContain('|')
    const r = parseSource(text, doc, false)
    expect(r.ok).toBe(true)
    if (r.ok) expect(strip(r.doc)).toEqual(strip(doc))
  })

  it('opens the source pane text without the extension block (plain WaveJSON, no style)', () => {
    const doc = mixed()
    const plain = parseWaveFile(sourceText(doc, false))
    const d = plain.domains[0]!
    expect(gapsOf(d).map((g) => g.b)).toEqual([1000, 2000])
    expect(d.rows).toHaveLength(doc.domains[0]!.rows.length)
  })

  it('opens older document versions', () => {
    const v3 = JSON.stringify({ version: 3, cycles: 4, domains: [{ id: 'd', name: 'clk', period: 10, rows: [{ id: 'r1', name: 'a', kind: 'bit', width: 1, color: null, values: ['0', '0', '1', '1', '0', '0', '1', '1'] }] }], arrows: [], markers: [] })
    const doc = coerceDoc(JSON.parse(v3))!
    expect(doc.domains[0]!.rows[0]!.values).toHaveLength(8)
    expect(gapsOf(doc.domains[0]!)).toEqual([])
    const v4 = coerceDoc(JSON.parse(JSON.stringify({ ...JSON.parse(v3), version: 4 })))!
    expect(v4.cycles).toBe(4)
  })
})
