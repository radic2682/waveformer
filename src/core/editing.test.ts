import { describe, expect, it } from 'vitest'
import { DOC_VERSION, type WaveDoc, addArrow, createDoc, rowValues, setRange, setRowKind, slotCount } from './model'
import { deleteCycle, insertCycle } from './cycles'
import {
  autoIncrement,
  clampSelection,
  clearSelection,
  copySelection,
  extendSelection,
  fillSelection,
  invertSelection,
  makeSelection,
  pasteClip,
} from './selection'
import { displayBusValue, formatBusValue, incrementValue, parseBusValue, setBusRadix } from './busvalue'
import { addMarker, deleteMarker, formatDelta, markerDelta, markerSummary, moveMarker } from './markers'
import { parseWaveFile, serializeDoc, toWaveJson } from './wavedrom'

function base(): WaveDoc {
  return { ...createDoc(), cycles: 6 }
}
const rowsOf = (doc: WaveDoc) => doc.domains[0]!.rows
const vals = (doc: WaveDoc, i: number) => rowValues(rowsOf(doc)[i]!, slotCount(doc, doc.domains[0]!)).join('')
const did = (doc: WaveDoc) => doc.domains[0]!.id

describe('insert / delete cycle', () => {
  it('inserts a holding cycle and grows the document', () => {
    let doc = base()
    doc = setRange(doc, rowsOf(doc)[0]!.id, 4, 8, '1')
    expect(vals(doc, 0)).toBe('000011110000')
    const next = insertCycle(doc, did(doc), 2)
    expect(next.cycles).toBe(7)
    expect(vals(next, 0)).toBe('00000011110000')
  })

  it('deletes a cycle and shortens the document', () => {
    let doc = base()
    doc = setRange(doc, rowsOf(doc)[0]!.id, 4, 8, '1')
    const next = deleteCycle(doc, did(doc), 2)
    expect(next.cycles).toBe(5)
    expect(vals(next, 0)).toBe('0000110000')
  })

  it('shifts arrows and drops those inside a deleted cycle', () => {
    let doc = base()
    const [a, b] = rowsOf(doc)
    doc = setRange(doc, a!.id, 4, 8, '1')
    doc = setRange(doc, b!.id, 8, 12, '1')
    doc = addArrow(doc, { rowId: a!.id, b: 4 }, { rowId: b!.id, b: 8 }, 'ar1').doc
    const d = did(doc)
    const ins = insertCycle(doc, d, 1)
    expect(ins.arrows[0]!.from.b).toBe(6)
    expect(ins.arrows[0]!.to.b).toBe(10)
    const del = deleteCycle(doc, d, 0)
    expect(del.arrows[0]!.from.b).toBe(2)
    expect(del.arrows[0]!.to.b).toBe(6)
    expect(deleteCycle(doc, d, 2).arrows).toHaveLength(0)
  })

  it('keeps exported node positions consistent after an insert', () => {
    let doc = base()
    const [a, b] = rowsOf(doc)
    doc = setRange(doc, a!.id, 4, 12, '1')
    doc = setRange(doc, b!.id, 8, 12, '1')
    doc = addArrow(doc, { rowId: a!.id, b: 4 }, { rowId: b!.id, b: 8 }, 'ar1').doc
    const json = toWaveJson(insertCycle(doc, did(doc), 0))
    const g = json.signal[0] as unknown as [string, { node?: string }, { node?: string }, { node?: string }]
    expect(g[2].node?.indexOf('a')).toBe(3)
    expect(g[3].node?.indexOf('b')).toBe(5)
    expect(json.edge).toEqual(['a~>b'])
  })

  it('moves markers for the base domain and refuses to delete the last cycle', () => {
    const doc = addMarker(base(), 25, 'm1')
    const d = did(doc)
    expect(insertCycle(doc, d, 1).markers[0]!.t).toBe(35)
    expect(insertCycle(doc, d, 3).markers[0]!.t).toBe(25)
    expect(deleteCycle(doc, d, 1).markers[0]!.t).toBe(15)
    expect(deleteCycle(doc, d, 2).markers[0]!.t).toBe(20)
    const one = { ...doc, cycles: 1 }
    expect(deleteCycle(one, d, 0)).toBe(one)
  })

  it('leaves the document length alone for other domains', () => {
    let doc = base()
    doc = { ...doc, domains: [...doc.domains, { ...doc.domains[0]!, id: 'd2', period: 20, rows: [{ ...rowsOf(doc)[0]!, id: 'q' }] }] }
    const next = insertCycle(doc, 'd2', 0)
    expect(next.cycles).toBe(6)
    expect(next.markers).toEqual([])
    expect(next.domains[1]!.rows[0]!.values.length).toBeGreaterThanOrEqual(slotCount(next, next.domains[1]!))
  })
})

describe('selection edits', () => {
  const grid = () => {
    let doc = base()
    const [a, b] = rowsOf(doc)
    doc = setRange(doc, a!.id, 0, 4, '1')
    doc = setRange(doc, b!.id, 2, 4, '1')
    return doc
  }

  it('makes grain-aligned selections and extends them', () => {
    const s = makeSelection('x', { row: 2, slot: 3 }, { row: 0, slot: 5 }, 'full', 12)
    expect(s).toEqual({ domainId: 'x', r0: 0, r1: 2, s0: 2, s1: 6 })
    const e = extendSelection(s, 'x', { row: 4, slot: 9 }, 'half', 12)
    expect(e).toEqual({ domainId: 'x', r0: 0, r1: 4, s0: 2, s1: 10 })
    expect(extendSelection(s, 'other', { row: 1, slot: 1 }, 'half', 12).domainId).toBe('other')
  })

  it('clears, fills and inverts', () => {
    const doc = grid()
    const sel = makeSelection(did(doc), { row: 0, slot: 0 }, { row: 1, slot: 3 }, 'half', 12)
    expect(vals(clearSelection(doc, sel), 0).slice(0, 6)).toBe('000000')
    expect(vals(fillSelection(doc, sel, 'x'), 1).slice(0, 6)).toBe('xxxx00')
    expect(vals(invertSelection(doc, sel), 0).slice(0, 6)).toBe('000000')
    expect(vals(invertSelection(doc, sel), 1).slice(0, 6)).toBe('110000')
  })

  it('returns the same doc for a no-op', () => {
    const doc = grid()
    const sel = makeSelection(did(doc), { row: 4, slot: 0 }, { row: 4, slot: 3 }, 'half', 12)
    expect(clearSelection(doc, sel)).toBe(doc)
  })

  it('copies and pastes a block, clipping at the row end and the last row', () => {
    const doc = grid()
    const d = did(doc)
    const clip = copySelection(doc, makeSelection(d, { row: 0, slot: 0 }, { row: 1, slot: 3 }, 'half', 12))!
    expect(clip.width).toBe(4)
    const total = slotCount(doc, doc.domains[0]!)
    const out = pasteClip(doc, d, 3, total - 2, clip)
    expect(out.sel).toEqual({ domainId: d, r0: 3, r1: 4, s0: total - 2, s1: total })
    expect(vals(out.doc, 3).slice(-2)).toBe('11')
    expect(vals(out.doc, 4).slice(-2)).toBe('00')
    expect(vals(out.doc, 3)).toHaveLength(total)
    expect(pasteClip(doc, d, 4, 0, clip).sel).toMatchObject({ r0: 4, r1: 4 })
    expect(pasteClip(doc, d, 0, total, clip).sel).toBeNull()
  })

  it('converts between bit and bus rows when pasting', () => {
    let doc = grid()
    const d = did(doc)
    const b = rowsOf(doc)[1]!
    doc = setRowKind(doc, b.id, 'bus')
    const bitClip = copySelection(doc, makeSelection(d, { row: 0, slot: 0 }, { row: 0, slot: 1 }, 'half', 12))!
    expect(vals(pasteClip(doc, d, 1, 6, bitClip).doc, 1).slice(6, 8)).toBe('11')
    doc = setRange(doc, b.id, 0, 2, 'A5')
    const busClip = copySelection(doc, makeSelection(d, { row: 1, slot: 0 }, { row: 1, slot: 1 }, 'half', 12))!
    expect(rowsOf(pasteClip(doc, d, 2, 0, busClip).doc)[2]!.values.slice(0, 2)).toEqual(['1', '1'])
  })

  it('clamps stale selections', () => {
    const doc = grid()
    const d = did(doc)
    expect(clampSelection(doc, { domainId: 'nope', r0: 0, r1: 1, s0: 0, s1: 2 })).toBeNull()
    expect(clampSelection(doc, { domainId: d, r0: 3, r1: 99, s0: 0, s1: 999 })).toEqual({ domainId: d, r0: 3, r1: 4, s0: 0, s1: 12 })
  })

  it('auto-increments bus values per editing unit', () => {
    let doc = base()
    const row = rowsOf(doc)[0]!
    doc = setRowKind(doc, row.id, 'bus')
    doc = setRange(doc, row.id, 0, 2, '7')
    const sel = makeSelection(did(doc), { row: 0, slot: 0 }, { row: 0, slot: 5 }, 'full', 12)
    expect(rowsOf(autoIncrement(doc, sel, 2))[0]!.values.slice(0, 6)).toEqual(['7', '7', '8', '8', '9', '9'])
    doc = setRange(doc, row.id, 0, 2, 'A0')
    expect(rowsOf(autoIncrement(doc, sel, 2))[0]!.values.slice(0, 6)).toEqual(['A0', 'A0', 'A1', 'A1', 'A2', 'A2'])
    doc = setRange(doc, row.id, 0, 2, 'x')
    expect(rowsOf(autoIncrement(doc, sel, 2))[0]!.values.slice(0, 4)).toEqual(['0', '0', '1', '1'])
  })
})

describe('radix', () => {
  it('parses and formats', () => {
    expect(parseBusValue('0x1F')).toBe(31n)
    expect(parseBusValue('1F', 'hex')).toBe(31n)
    expect(parseBusValue('1F')).toBeNull()
    expect(parseBusValue('0b101')).toBe(5n)
    expect(formatBusValue(31n, 'hex', 16)).toBe('001F')
    expect(formatBusValue(5n, 'bin', 4)).toBe('0101')
    expect(formatBusValue(300n, 'dec', 8)).toBe('44')
    expect(displayBusValue('x', 'hex', 8)).toBe('x')
    expect(displayBusValue('hello', 'hex', 8)).toBe('hello')
  })

  it('converts stored values when the radix changes', () => {
    let doc = base()
    const row = rowsOf(doc)[0]!
    doc = setRowKind(doc, row.id, 'bus')
    doc = setRange(doc, row.id, 0, 2, '10')
    doc = setRange(doc, row.id, 2, 4, 'x')
    doc = setRange(doc, row.id, 4, 6, 'idle')
    const hex = setBusRadix(doc, row.id, 'hex')
    expect(rowsOf(hex)[0]!.radix).toBe('hex')
    expect(rowsOf(hex)[0]!.values.slice(0, 6)).toEqual(['0A', '0A', 'x', 'x', 'idle', 'idle'])
    const dec = setBusRadix(hex, row.id, 'dec')
    expect(rowsOf(dec)[0]!.values[0]).toBe('10')
    expect(rowsOf(setBusRadix(dec, row.id, null))[0]!.radix).toBeUndefined()
  })

  it('increments in the shown style', () => {
    expect(incrementValue('0x0F', 1)).toBe('0x10')
    expect(incrementValue('007', 1)).toBe('008')
    expect(incrementValue('FF', 1, 'hex', 8)).toBe('00')
    expect(incrementValue('A9', 1)).toBe('A10')
    expect(incrementValue('abc', 1)).toBeNull()
  })

  it('persists in the file', () => {
    let doc = base()
    const row = rowsOf(doc)[0]!
    doc = setRowKind(doc, row.id, 'bus')
    doc = setBusRadix(doc, row.id, 'bin')
    expect(rowsOf(parseWaveFile(serializeDoc(doc)))[0]!.radix).toBe('bin')
  })
})

describe('markers', () => {
  it('adds, moves, deletes and reports the delta', () => {
    let doc = addMarker(base(), 20, 'a')
    expect(addMarker(doc, 20, 'z')).toBe(doc)
    expect(markerSummary(doc)).toBeNull()
    doc = addMarker(doc, 45, 'b')
    expect(markerSummary(doc)).toBe('A↔B 25 ns, 2.5사이클')
    expect(formatDelta(markerDelta(doc, doc.markers[0]!, doc.markers[1]!))).toBe('25 ns, 2.5사이클')
    expect(moveMarker(doc, 'b', 30).markers[1]!.t).toBe(30)
    expect(moveMarker(doc, 'b', 20)).toBe(doc)
    expect(addMarker(doc, 9999, 'c').markers[2]!.t).toBe(60)
    expect(deleteMarker(doc, 'a').markers).toHaveLength(1)
  })

  it('is saved in the doc part only, not in the signal data', () => {
    let doc = addMarker(base(), 20, 'a')
    doc = addMarker(doc, 40, 'b')
    const json = toWaveJson(doc)
    expect(JSON.stringify(json.signal)).not.toContain('"t"')
    expect(json.waveformer?.version).toBe(DOC_VERSION)
    expect(parseWaveFile(serializeDoc(doc)).markers.map((m) => m.t)).toEqual([20, 40])
  })

  it('keeps markers when a WaveDrom side edit forces a re-import', () => {
    const doc = addMarker(base(), 20, 'a')
    const json = JSON.parse(serializeDoc(doc))
    json.signal[0][2].wave = '1.0.1.'
    expect(parseWaveFile(JSON.stringify(json)).markers.map((m) => m.t)).toEqual([20])
  })

  it('loads version 1 files without markers', () => {
    const old = JSON.parse(serializeDoc(createDoc()))
    old.waveformer.version = 1
    old.waveformer.doc.version = 1
    delete old.waveformer.doc.markers
    const loaded = parseWaveFile(JSON.stringify(old))
    expect(loaded.markers).toEqual([])
    expect(loaded.domains[0]!.rows).toHaveLength(5)
    expect(parseWaveFile(JSON.stringify({ signal: [{ name: 'a', wave: '01' }] })).markers).toEqual([])
  })
})
