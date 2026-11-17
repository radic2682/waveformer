import { describe, expect, it } from 'vitest'
import { type SignalRow, type WaveDoc, addArrow, createDoc, insertRow, setRange, setRowKind, updateArrow, updateRow } from './model'
import { addDim } from './annotations'
import { applyFormat, applyRowStyle, copyFormat } from './painter'
import { setBusRadix } from './busvalue'
import { rowStyleOf, setRowStyle } from './rowstyle'

function rows(doc: WaveDoc): SignalRow[] {
  return doc.domains[0]!.rows
}

function styled(): { doc: WaveDoc; bus: string; bus2: string; bit: string; bit2: string; text: string } {
  let doc = createDoc()
  const [a, b, c, e] = rows(doc)
  doc = setRowKind(doc, a!.id, 'bus')
  doc = setRowKind(doc, b!.id, 'bus')
  doc = setRange(doc, a!.id, 0, 4, '0x10')
  doc = setRange(doc, b!.id, 0, 4, '7')
  doc = setBusRadix(doc, a!.id, 'hex')
  doc = updateRow(doc, a!.id, { color: '#e07a24' })
  doc = setRowStyle(doc, a!.id, { shape: 'round', radius: 6, fill: 'solid', border: false, align: 'left' })
  doc = updateRow(doc, c!.id, { color: '#1e9e69' })
  doc = insertRow(doc, doc.domains[0]!.id, 0, 'text', 'rt').doc
  return { doc, bus: a!.id, bus2: b!.id, bit: c!.id, bit2: e!.id, text: 'rt' }
}

describe('format painter', () => {
  it('copies colour, radix and the full row style, never the values', () => {
    const { doc, bus } = styled()
    const f = copyFormat(doc, { kind: 'row', rowId: bus })!
    expect(f).toMatchObject({ kind: 'row', from: 'bus', patch: { color: '#e07a24', radix: 'hex', style: { shape: 'round', radius: 6, fill: 'solid', border: false, align: 'left' } } })
    expect(JSON.stringify(f)).not.toContain('0x10')
  })

  it('applies a bus format to another bus row, keeping its own values', () => {
    const { doc, bus, bus2 } = styled()
    const out = applyFormat(doc, copyFormat(doc, { kind: 'row', rowId: bus })!, { kind: 'row', rowId: bus2 })
    const row = rows(out).find((r) => r.id === bus2)!
    expect(row.color).toBe('#e07a24')
    expect(row.radix).toBe('hex')
    expect(rowStyleOf(row)).toMatchObject({ shape: 'round', radius: 6, fill: 'solid', border: false, align: 'left' })
    expect(row.values[0]).not.toBe('0x10')
  })

  it('gives a bit row only the colour', () => {
    const { doc, bus, bit } = styled()
    const out = applyFormat(doc, copyFormat(doc, { kind: 'row', rowId: bus })!, { kind: 'row', rowId: bit })
    const row = rows(out).find((r) => r.id === bit)!
    expect(row.color).toBe('#e07a24')
    expect(row.style).toBeUndefined()
    expect(row.kind).toBe('bit')
  })

  it('copies only the colour from a bit row and leaves a bus shape alone', () => {
    const { doc, bit, bus } = styled()
    const out = applyFormat(doc, copyFormat(doc, { kind: 'row', rowId: bit })!, { kind: 'row', rowId: bus })
    const row = rows(out).find((r) => r.id === bus)!
    expect(row.color).toBe('#1e9e69')
    expect(rowStyleOf(row).shape).toBe('round')
    expect(row.radix).toBe('hex')
  })

  it('applies a bus style to a text row without a radix', () => {
    const { doc, bus, text } = styled()
    const out = applyFormat(doc, copyFormat(doc, { kind: 'row', rowId: bus })!, { kind: 'row', rowId: text })
    const row = out.domains[0]!.rows.find((r) => r.id === text)!
    expect(row.radix).toBeUndefined()
    expect(rowStyleOf(row)).toMatchObject({ fill: 'solid', border: false, align: 'left' })
  })

  it('copies arrow shape and dimension side', () => {
    let { doc, bit, bit2 } = styled()
    const a1 = addArrow(doc, { rowId: bit, b: 2 }, { rowId: bit2, b: 4 }, 'a1')
    const a2 = addArrow(a1.doc, { rowId: bit, b: 6 }, { rowId: bit2, b: 8 }, 'a2')
    doc = updateArrow(a2.doc, 'a1', { shape: 'straight' })
    const out = applyFormat(doc, copyFormat(doc, { kind: 'arrow', id: 'a1' })!, { kind: 'arrow', id: 'a2' })
    expect(out.arrows.find((x) => x.id === 'a2')!.shape).toBe('straight')
    expect(applyFormat(doc, copyFormat(doc, { kind: 'row', rowId: bit })!, { kind: 'arrow', id: 'a2' })).toBe(doc)
    let d2 = addDim(doc, { rowId: bit, b: 1 }, { rowId: bit2, b: 3 }, 'n1', 'below').doc
    d2 = addDim(d2, { rowId: bit, b: 5 }, { rowId: bit2, b: 7 }, 'n2', 'above').doc
    const dim = applyFormat(d2, copyFormat(d2, { kind: 'dimension', id: 'n1' })!, { kind: 'dimension', id: 'n2' })
    expect(dim.dims!.find((x) => x.id === 'n2')!.side).toBe('below')
  })

  it('returns the same document when nothing changes, and null for a missing source', () => {
    const { doc, bus } = styled()
    expect(applyFormat(doc, copyFormat(doc, { kind: 'row', rowId: bus })!, { kind: 'row', rowId: bus })).toBe(doc)
    expect(copyFormat(doc, { kind: 'row', rowId: 'nope' })).toBeNull()
    expect(applyRowStyle(doc, [bus], { color: '#e07a24' })).toBe(doc)
  })
})
