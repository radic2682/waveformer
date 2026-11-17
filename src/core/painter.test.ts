import { describe, expect, it } from 'vitest'
import { type SignalRow, type WaveDoc, addArrow, createDoc, setRange, setRowKind, updateArrow, updateRow } from './model'
import { addDim } from './annotations'
import { applyFormat, applyRowStyle, copyFormat, rowStyleOf } from './painter'
import { setBusRadix } from './busvalue'

function rows(doc: WaveDoc): SignalRow[] {
  return doc.domains[0]!.rows
}

function styled(): { doc: WaveDoc; bus: string; bus2: string; bit: string; bit2: string } {
  let doc = createDoc()
  const [a, b, c, e] = rows(doc)
  doc = setRowKind(doc, a!.id, 'bus')
  doc = setRowKind(doc, b!.id, 'bus')
  doc = setRange(doc, a!.id, 0, 4, '0x10')
  doc = setRange(doc, b!.id, 0, 4, '7')
  doc = setBusRadix(doc, a!.id, 'hex')
  doc = updateRow(doc, a!.id, { color: '#e07a24' })
  // shape fields live on the row as optional extras
  doc = { ...doc, domains: doc.domains.map((d) => ({ ...d, rows: d.rows.map((r) => (r.id === a!.id ? ({ ...r, shape: 'round', radius: 6, fill: '#fde68a', border: '#b45309', align: 'left' } as SignalRow) : r)) })) }
  doc = updateRow(doc, c!.id, { color: '#1e9e69' })
  return { doc, bus: a!.id, bus2: b!.id, bit: c!.id, bit2: e!.id }
}

describe('format painter', () => {
  it('copies style fields and never the values', () => {
    const { doc, bus } = styled()
    const f = copyFormat(doc, { kind: 'row', rowId: bus })!
    expect(f).toEqual({ kind: 'row', from: 'bus', style: { color: '#e07a24', radix: 'hex', shape: 'round', radius: 6, fill: '#fde68a', border: '#b45309', align: 'left' } })
    expect(JSON.stringify(f)).not.toContain('0x10')
    expect(Object.keys(rowStyleOf(rows(doc)[1]!))).toEqual(['color', 'radix'])
  })

  it('applies a bus format to another bus row, keeping its own values', () => {
    const { doc, bus, bus2 } = styled()
    const f = copyFormat(doc, { kind: 'row', rowId: bus })!
    const out = applyFormat(doc, f, { kind: 'row', rowId: bus2 })
    const row = rows(out).find((r) => r.id === bus2)! as SignalRow & Record<string, unknown>
    expect(row.color).toBe('#e07a24')
    expect(row.radix).toBe('hex')
    expect(row.shape).toBe('round')
    expect(row.radius).toBe(6)
    expect(row.fill).toBe('#fde68a')
    expect(row.align).toBe('left')
    // the value is the same number, now shown in the copied radix
    expect(row.values[0]).not.toBe('0x10')
  })

  it('gives a bit row only the colour', () => {
    const { doc, bus, bit } = styled()
    const out = applyFormat(doc, copyFormat(doc, { kind: 'row', rowId: bus })!, { kind: 'row', rowId: bit })
    const row = rows(out).find((r) => r.id === bit)! as SignalRow & Record<string, unknown>
    expect(row.color).toBe('#e07a24')
    expect(row.shape).toBeUndefined()
    expect(row.kind).toBe('bit')
  })

  it('copies only the colour from a bit row and leaves a bus shape alone', () => {
    const { doc, bit, bus } = styled()
    const out = applyFormat(doc, copyFormat(doc, { kind: 'row', rowId: bit })!, { kind: 'row', rowId: bus })
    const row = rows(out).find((r) => r.id === bus)! as SignalRow & Record<string, unknown>
    expect(row.color).toBe('#1e9e69')
    expect(row.shape).toBe('round')
    expect(row.radix).toBe('hex')
  })

  it('copies arrow shape and dimension side', () => {
    let { doc, bit, bit2 } = styled()
    const a1 = addArrow(doc, { rowId: bit, b: 2 }, { rowId: bit2, b: 4 }, 'a1')
    const a2 = addArrow(a1.doc, { rowId: bit, b: 6 }, { rowId: bit2, b: 8 }, 'a2')
    doc = updateArrow(a2.doc, 'a1', { shape: 'straight' })
    const out = applyFormat(doc, copyFormat(doc, { kind: 'arrow', id: 'a1' })!, { kind: 'arrow', id: 'a2' })
    expect(out.arrows.find((x) => x.id === 'a2')!.shape).toBe('straight')
    // a row format does nothing to an arrow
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
