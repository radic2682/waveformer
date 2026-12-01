import { describe, expect, it } from 'vitest'
import { setBusRadix } from '../core/busvalue'
import { addMarker } from '../core/markers'
import { type MarkupItem, coerceDoc, packDoc } from '../core/model'
import { addRegion, deleteRegion, updateRegion } from '../core/regions'
import { isViewOnlyChange } from '../core/viewedit'
import { convertDump } from './convert'
import { addDumpRows, createDumpDoc, cyclesFor, dumpPaths, dumpRowFor, nsToTick, removeDumpRows, setDumpRange, tickToNs } from './dumpDoc'
import { parseVcdBytes } from './parser'
import { type ViewerSession, deserializeSession } from './session'
import { docFromSession, sessionFromDoc } from './sessionDoc'

const enc = new TextEncoder()
const VCD = `$timescale 1ns $end
$scope module top $end
$var wire 1 ! clk $end
$var wire 8 " data [7:0] $end
$upscope $end
$enddefinitions $end
#0
0!
b00000001 "
#5
1!
#10
0!
b00000010 "
#15
1!
b00000011 "
#20
0!
#25
1!
#30
0!
`
const parsed = parseVcdBytes(enc.encode(VCD), { mode: 'load' })
const header = parsed.header!
const tracks = parsed.tracks()

const base = () => createDumpDoc({ name: 'run.vcd', start: 0, end: 30, tick: 1e-9 })
const withRows = () => addDumpRows(base(), [dumpRowFor(header, header.vars[0]!), dumpRowFor(header, header.vars[1]!)])

describe('dump document', () => {
  it('is a document whose rows point at signals: a slot is a tick, a cycle two ticks', () => {
    const doc = withRows()
    expect(doc.dump).toMatchObject({ name: 'run.vcd', start: 0, end: 30 })
    expect(doc.cycles).toBe(cyclesFor(0, 30))
    expect(doc.cycles).toBe(16)
    expect(doc.domains[0]!.period).toBeCloseTo(2, 9) // 2 ticks of 1 ns
    expect(dumpPaths(doc)).toEqual(['top.clk', 'top.data [7:0]'])
    expect(doc.domains[0]!.rows.map((r) => [r.kind, r.width, r.radix])).toEqual([['bit', 1, undefined], ['bus', 8, 'hex']])
    expect(doc.domains[0]!.rows.every((r) => r.values.length === 0)).toBe(true)
  })

  it('takes the tick length and range of the file, and stays the same object when nothing changes', () => {
    const doc = withRows()
    const next = setDumpRange(doc, 0, 3000, 1e-12)
    expect(next.dump).toMatchObject({ end: 3000, tick: 1e-12 })
    expect(next.domains[0]!.period).toBeCloseTo(0.002, 9)
    expect(setDumpRange(next, 0, 3000, 1e-12)).toBe(next)
  })

  it('does not add a signal twice', () => {
    const doc = withRows()
    expect(addDumpRows(doc, [dumpRowFor(header, header.vars[0]!)])).toBe(doc)
  })

  it('takes rows out by path and leaves the others', () => {
    const doc = withRows()
    const paths = dumpPaths(doc)
    const next = removeDumpRows(doc, [paths[0]!])
    expect(dumpPaths(next)).toEqual(paths.slice(1))
    expect(removeDumpRows(doc, ['nope'])).toBe(doc)
    expect(isViewOnlyChange(doc, next)).toBe(true)
  })

  it('converts between ticks and document ns', () => {
    const info = base().dump!
    expect(tickToNs(info, 12)).toBeCloseTo(12, 9)
    expect(nsToTick(info, 12)).toBeCloseTo(12, 9)
  })

  it('survives the saved session: rows, regions and range come back, a long range is not clamped', () => {
    let doc = setDumpRange(withRows(), 0, 5_000_000, 1e-12)
    doc = addRegion(doc, 10, 20, 'g1')
    const back = coerceDoc(JSON.parse(JSON.stringify(packDoc(doc))))!
    expect(back.dump).toMatchObject({ end: 5_000_000 })
    expect(back.cycles).toBe(2_500_001)
    expect(back.regions).toHaveLength(1)
    expect(dumpPaths(back)).toEqual(['top.clk', 'top.data [7:0]'])
  })
})

describe('view actions on a dump', () => {
  it('changing signals, order, radix, colour, regions and markers is view state; changing the file link is not', () => {
    const doc = withRows()
    const [clk, data] = doc.domains[0]!.rows
    expect(isViewOnlyChange(doc, setBusRadix(doc, data!.id, 'bin'))).toBe(true)
    expect(isViewOnlyChange(doc, addRegion(doc, 1, 5))).toBe(true)
    expect(isViewOnlyChange(doc, addMarker(doc, 4))).toBe(true)
    // taking a signal out and moving rows are view actions on a dump
    const gone = { ...doc, domains: [{ ...doc.domains[0]!, rows: [data!, clk!] }] }
    expect(isViewOnlyChange(doc, gone)).toBe(true)
    const diagram = { ...doc, dump: undefined }
    expect(isViewOnlyChange(doc, diagram)).toBe(false)
  })

  it('edits regions', () => {
    let doc = addRegion(base(), 5, 10, 'a')
    doc = addRegion(doc, 2, 4, 'b')
    expect(doc.regions!.map((r) => r.color)).toEqual(['yellow', 'green'])
    doc = updateRegion(doc, 'a', { label: 'burst', t1: 12 })
    expect(doc.regions![0]).toMatchObject({ label: 'burst', t0: 5, t1: 12 })
    expect(deleteRegion(deleteRegion(doc, 'a'), 'b').regions).toBeUndefined()
  })
})

describe('old sessions become the document', () => {
  const old = (over: Partial<ViewerSession> = {}): ViewerSession => ({
    version: 1,
    file: { name: 'run.vcd', size: 1, path: null },
    radix: 'dec',
    rows: [
      { path: 'top.clk', color: 'blue', radix: null },
      { path: 'top.data [7:0]', color: null, radix: null },
      { path: 'top.data [7:0]', color: null, radix: 'bin' },
      { path: 'top.gone', color: null, radix: null },
    ],
    regions: [{ t0: 5, t1: 25, color: 'green', label: 'burst' }],
    markers: [10],
    view: { t0: 0, t1: 30 },
    ...over,
  })

  it('copies the global radix into every row that had none (radix is per row now)', () => {
    const r = docFromSession(base(), header, old())
    expect(r.missing).toBe(1)
    const rows = r.doc.domains[0]!.rows
    expect(rows.map((x) => x.radix)).toEqual([undefined, 'dec', 'bin'])
    expect(rows[0]!.color).toBe('#2f7be6')
  })

  it('turns regions and markers into document time', () => {
    const r = docFromSession(base(), header, old())
    expect(r.doc.regions).toMatchObject([{ t0: 5, t1: 25, color: 'green', label: 'burst' }])
    expect(r.doc.markers.map((m) => m.t)).toEqual([10])
  })

  it('writes a session file back from the document and reads it again', () => {
    const doc = docFromSession(base(), header, old()).doc
    const s = sessionFromDoc(doc, { name: 'run.vcd', size: 1, path: null }, { t0: 0, t1: 30 })!
    expect(s.rows.map((x) => [x.path, x.radix])).toEqual([['top.clk', null], ['top.data [7:0]', 'dec'], ['top.data [7:0]', 'bin']])
    expect(s.regions).toEqual([{ t0: 5, t1: 25, color: 'green', label: 'burst' }])
    expect(s.markers).toEqual([10])
    expect(deserializeSession(JSON.stringify(s))!.rows[1]!.radix).toBe('dec')
  })
})

describe('dump to diagram', () => {
  const doc = () => {
    let d = withRows()
    d = setBusRadix(d, d.domains[0]!.rows[1]!.id, 'dec')
    const [clk, data] = d.domains[0]!.rows
    d = { ...d, domains: [{ ...d.domains[0]!, rows: [clk!, { ...data!, color: '#1e9e69' }] }], nameWidth: 300 }
    d = addMarker(addRegion(d, 5, 25, 'g1'), 12, 'm1')
    const note: MarkupItem = { id: 'k1', kind: 'rect', points: [[10, 0], [20, 1]], row: data!.id, row2: data!.id, color: '#cf4a3c', width: 2, dash: 'solid', fill: 'none', opacity: 1, size: 12, head: 'none' }
    return { ...d, markup: [note] }
  }
  const run = (d = doc()) =>
    convertDump({
      doc: d,
      header,
      trackOf: (r) => tracks.get(header.vars[r.src!.path === 'top.clk' ? 0 : 1]!.store),
      varOf: (r) => (r.src!.path === 'top.clk' ? 0 : 1),
      view: { t0: 0, t1: 30 },
    })

  it('samples the shown rows on the clock found among them and drops the dump link', () => {
    const r = run()
    expect(r.clock).toBe('clk')
    const out = r.doc!
    expect(out.dump).toBeUndefined()
    expect(out.domains[0]!.clock).toBe(true)
    expect(out.domains[0]!.rows).toHaveLength(1)
    expect(out.domains[0]!.rows[0]!.values.length).toBeGreaterThan(0)
    expect(out.domains[0]!.rows[0]!.src).toBeUndefined()
  })

  it('keeps row ids and domain id, colours, radix, name width, markers (regions as two markers) and markup', () => {
    const before = doc()
    const out = run(before).doc!
    const row = out.domains[0]!.rows[0]!
    expect(row.id).toBe(before.domains[0]!.rows[1]!.id)
    expect(out.domains[0]!.id).toBe(before.domains[0]!.id)
    expect(row.color).toBe('#1e9e69')
    expect(row.radix).toBe('dec')
    expect(out.nameWidth).toBe(300)
    expect(out.markers.length).toBe(3)
    expect(out.markup).toHaveLength(1)
    expect(out.markup![0]!.row).toBe(row.id)
  })

  it('says so when there is nothing to convert', () => {
    const d = createDumpDoc({ name: 'x.vcd', start: 0, end: 30, tick: 1e-9 })
    const r = convertDump({ doc: d, header, trackOf: () => undefined, varOf: () => undefined, view: { t0: 0, t1: 30 } })
    expect(r.doc).toBeNull()
    expect(r.message).toBeTruthy()
  })
})
