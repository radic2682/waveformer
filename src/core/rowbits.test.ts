import { describe, expect, it } from 'vitest'
import { createDoc, setRange, setRowKind } from './model'
import { clampBits, setRowBits } from './rowbits'

describe('bit count', () => {
  it('1 is a signal and 2 or more is a bus, converting both ways', () => {
    let doc = createDoc()
    const id = doc.domains[0]!.rows[0]!.id
    doc = setRange(doc, id, 0, 2, '1')
    const bus = setRowBits(doc, id, 16)
    const row = bus.domains[0]!.rows[0]!
    expect(row.kind).toBe('bus')
    expect(row.width).toBe(16)
    // drawn bits stay as 0/1 values
    expect(row.values.slice(0, 3)).toEqual(['1', '1', '0'])
    const wider = setRowBits(bus, id, 32)
    expect(wider.domains[0]!.rows[0]!.width).toBe(32)
    expect(wider.domains[0]!.rows[0]!.values).toEqual(row.values)
    const back = setRowBits(wider, id, 1)
    expect(back.domains[0]!.rows[0]).toMatchObject({ kind: 'bit', width: 1 })
  })

  it('starts an untouched signal as an empty bus and maps bus values back to 0/1', () => {
    let doc = createDoc()
    const id = doc.domains[0]!.rows[0]!.id
    const bus = setRowBits(doc, id, 8)
    expect(bus.domains[0]!.rows[0]!.values.every((v) => v === 'x')).toBe(true)
    doc = setRowKind(doc, id, 'bus')
    doc = setRange(doc, id, 0, 2, '0')
    doc = setRange(doc, id, 2, 4, '5A')
    const bit = setRowBits(doc, id, 1).domains[0]!.rows[0]!
    expect(bit.values.slice(0, 5)).toEqual(['0', '0', '1', '1', 'x'])
  })

  it('clamps the count', () => {
    expect(clampBits(0)).toBe(1)
    expect(clampBits(5000)).toBe(1024)
    expect(clampBits(Number.NaN)).toBe(1)
  })
})
