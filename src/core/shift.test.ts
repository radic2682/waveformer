// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { allAnchors, anchorPoint, layoutDoc, layoutGaps, rowShiftPx } from './geometry'
import { addGap } from './gaps'
import { shiftView } from './rowshift'
import { type WaveDoc, coerceDoc, createDoc, normalizeShift, rowShift, setRange, setRowShift, shiftRowsBy, slotCount } from './model'
import { readoutAt } from './readout'
import { parseWaveFile, serializeDoc, toWaveJson } from './wavedrom'
import { DEFAULT_OPTIONS } from '../app/export/options'
import { estimateMeasure } from '../app/export/measure'
import { buildExportSvg } from '../app/export/svg'

function base(): WaveDoc {
  let doc = { ...createDoc(), cycles: 8 }
  const row = doc.domains[0]!.rows[0]!
  doc = setRange(doc, row.id, 4, 8, '1')
  return doc
}

describe('row shift', () => {
  it('sets, steps and clears the shift of rows, never on clock rows', () => {
    let doc = base()
    const ids = doc.domains[0]!.rows.slice(0, 2).map((r) => r.id)
    doc = setRowShift(doc, ids, 0.5)
    expect(doc.domains[0]!.rows.slice(0, 2).map(rowShift)).toEqual([0.5, 0.5])
    doc = shiftRowsBy(doc, [ids[0]!], -1.25)
    expect(rowShift(doc.domains[0]!.rows[0]!)).toBe(-0.75)
    expect(rowShift(doc.domains[0]!.rows[1]!)).toBe(0.5)
    doc = setRowShift(doc, ids, 0)
    expect(doc.domains[0]!.rows[0]!.shift).toBeUndefined()
    expect(normalizeShift(Number.NaN)).toBe(0)
    expect(normalizeShift(0.12345)).toBe(0.123)
  })

  it('survives the document round trip', () => {
    const b = base()
    const id = b.domains[0]!.rows[0]!.id
    const doc = setRowShift(b, [id], 0.25)
    const back = coerceDoc(JSON.parse(JSON.stringify(doc)))!
    expect(rowShift(back.domains[0]!.rows.find((r) => r.id === id)!)).toBe(0.25)
  })

  it('writes WaveDrom phase with the opposite sign and reads it back', () => {
    const b = base()
    const id = b.domains[0]!.rows[0]!.id
    const doc = setRowShift(b, [id], 0.5)
    const json = toWaveJson(doc)
    const sigs = (json.signal[0] as unknown as [string, ...{ name: string; phase?: number }[]]).slice(1) as { name: string; phase?: number }[]
    expect(sigs.find((s) => s.name === doc.domains[0]!.rows[0]!.name)!.phase).toBe(-0.5)
    expect(sigs.filter((s) => s.phase !== undefined)).toHaveLength(1)
    const back = parseWaveFile(serializeDoc(doc))
    expect(rowShift(back.domains[0]!.rows[0]!)).toBe(0.5)
    // the wave itself is untouched
    expect(back.domains[0]!.rows[0]!.values.slice(0, slotCount(back, back.domains[0]!))).toEqual(b.domains[0]!.rows[0]!.values.slice(0, slotCount(b, b.domains[0]!)))
  })

  it('reads a WaveDrom positive phase as a shift to the left', () => {
    const doc = parseWaveFile(JSON.stringify({ signal: [{ name: 'clk', wave: 'p...' }, { name: 'a', wave: '0.1.', phase: 0.5 }] }))
    expect(rowShift(doc.domains[0]!.rows[0]!)).toBe(-0.5)
  })

  it('moves anchors, hit positions and readouts with the row', () => {
    const b = base()
    const id = b.domains[0]!.rows[0]!.id
    const plain = layoutDoc(b, 40, 'square')
    const doc = setRowShift(b, [id], 0.5)
    const lay = layoutDoc(doc, 40, 'square')
    const slotW = lay.bands[0]!.slotW
    expect(rowShiftPx(doc.domains[0]!.rows[0]!, slotW)).toBe(0.5 * 2 * slotW)
    const a0 = allAnchors(plain).find((a) => a.rowId === id)!
    const a1 = allAnchors(lay).find((a) => a.rowId === id)!
    expect(a1.x - a0.x).toBeCloseTo(slotW, 6)
    expect(anchorPoint(lay, { rowId: id, b: a0.b })!.x - anchorPoint(plain, { rowId: id, b: a0.b })!.x).toBeCloseTo(slotW, 6)
    const it = lay.items.find((i) => i.kind === 'row' && i.id === id)!
    const r0 = readoutAt(b, plain, 4 * slotW + 2, it.y + it.h / 2)
    const r1 = readoutAt(doc, lay, 5 * slotW + 2, it.y + it.h / 2)
    expect(r1!.value).toBe(r0!.value)
  })
})

describe('shifted row ends', () => {
  const rowWith = (values: string[], shift: number) => ({ ...base().domains[0]!.rows[0]!, values, shift })

  it('extends the first value back to 0 when shifted right', () => {
    const v = shiftView(rowWith(['0', '0', '1', '1'], 0.5), 4)!
    // one slot of padding, and nothing left over to move
    expect(v.slots).toBe(5)
    expect(v.row.values).toEqual(['0', '0', '0', '1', '1'])
    expect(v.dxSlots).toBe(0)
    const half = shiftView(rowWith(['0', '1', '1', '1'], 0.25), 4)!
    expect(half.dxSlots).toBeCloseTo(-0.5, 9)
    expect(half.row.values[0]).toBe('0')
  })

  it('extends the last value to the end when shifted left', () => {
    const v = shiftView(rowWith(['0', '0', '1', '1'], -0.5), 4)!
    expect(v.row.values).toEqual(['0', '0', '1', '1', '1'])
    expect(v.dxSlots).toBe(-1)
  })

  it('turns into one flat value when shifted out of the diagram, and ignores unshifted rows', () => {
    const out = shiftView(rowWith(['0', '1', '1', '1'], 10), 4)!
    expect(out.row.values).toEqual(['0', '0', '0', '0'])
    expect(out.dxSlots).toBe(0)
    expect(shiftView(rowWith(['0'], 0), 4)).toBeNull()
  })

  it('moves a row gap with its row and hides it when it leaves the diagram', () => {
    let doc = base()
    const dom = doc.domains[0]!
    const id = dom.rows[0]!.id
    doc = addGap(doc, dom.id, 8, id, 'g')
    const at = (d: WaveDoc) => layoutGaps(layoutDoc(d, 40, 'square')).map((s) => s.x)
    const x0 = at(doc)[0]!
    const slotW = layoutDoc(doc, 40, 'square').bands[0]!.slotW
    expect(at(setRowShift(doc, [id], 1))[0]).toBeCloseTo(x0 + 2 * slotW, 6)
    expect(at(setRowShift(doc, [id], 50))).toEqual([])
  })
})

describe('shifted rows in the SVG export', () => {
  const ctx = { zoom: 48, edgeStyle: 'square' as const, measure: estimateMeasure }
  it('clips a shifted row at the diagram ends and leaves other rows alone', () => {
    const b = base()
    const plain = buildExportSvg(b, { ...DEFAULT_OPTIONS, format: 'svg' }, ctx).svg
    const shifted = buildExportSvg(setRowShift(b, [b.domains[0]!.rows[0]!.id], 1.5), { ...DEFAULT_OPTIONS, format: 'svg' }, ctx).svg
    expect(plain).not.toContain('overflow="hidden"')
    expect(shifted.match(/overflow="hidden"/g)!.length).toBeGreaterThanOrEqual(1)
  })
})
