import { describe, expect, it } from 'vitest'
import { trimDoc } from '../src/core/model'
import { parseWaveFile, serializeDoc } from '../src/core/wavedrom'
import { describeDoc, diffDocs, viewDoc } from './describe'
import { ToolError } from './errors'
import { type OpContext, OPS, applyOps, buildDoc } from './ops'
import { renderSvg } from './renderSvg'

const ctx = (): OpContext => ({ clipboard: null })
const run = (doc: ReturnType<typeof buildDoc>, ...ops: { op: string; [k: string]: unknown }[]) => applyOps(doc, ops, ctx()).doc
const base = () =>
  buildDoc(12, [
    { name: 'clk', period_ns: 10, signals: [{ name: 'req', wave: '0011100' }, { name: 'ack', wave: '000011' }] },
    { name: 'slow', period_ns: 20, signals: [{ name: 'q', wave: '01' }] },
  ])
const rowOf = (doc: ReturnType<typeof buildDoc>, name: string) => viewDoc(trimDoc(doc)).domains.flatMap((d) => d.rows).find((r) => r.name === name)!

const raw = (doc: ReturnType<typeof buildDoc>, name: string) => doc.domains.flatMap((d) => d.rows).find((r) => r.name === name)!

describe('gap ops', () => {
  it('adds, changes and removes dividers by position', () => {
    let doc = run(base(), { op: 'add_divider', domain: 'clk', style: 'title', label: 'Setup', index: 1 })
    expect(doc.domains[0]!.rows[1]).toMatchObject({ kind: 'divider', name: 'Setup', divider: { style: 'title', height: 'normal' } })
    doc = run(doc, { op: 'set_divider', domain: 'clk', index: 1, style: 'dashed', height: 'large', color: '#336699' })
    expect(doc.domains[0]!.rows[1]).toMatchObject({ color: '#336699', divider: { style: 'dashed', height: 'large' } })
    expect(() => run(doc, { op: 'set_divider', domain: 'clk', index: 0, style: 'solid' })).toThrow(/not a divider/)
    // the description and the picture cope with divider rows
    expect(() => describeDoc(doc)).not.toThrow()
    expect(() => renderSvg(doc, {} as never)).not.toThrow()
    doc = run(doc, { op: 'remove_divider', domain: 'clk', index: 1 })
    expect(doc.domains[0]!.rows.some((r) => r.kind === 'divider')).toBe(false)
  })

  it('shifts a row and refuses a clock row', () => {
    const doc = run(base(), { op: 'set_row_shift', row: 'req', shift: 0.25 })
    expect(raw(doc, 'req').shift).toBe(0.25)
    const more = run(doc, { op: 'set_row_shift', row: 'req', shift: -1, relative: true })
    expect(raw(more, 'req').shift).toBe(-0.75)
    expect(raw(run(more, { op: 'set_row_shift', row: 'req', shift: 0 }), 'req').shift).toBeUndefined()
    expect(() => run(doc, { op: 'set_row_shift', row: 'clock:clk', shift: 1 })).toThrow(ToolError)
  })

  it('moves a gap and refuses an occupied or missing one', () => {
    const doc = run(base(), { op: 'add_gap', row: 'req', cycle: 4 }, { op: 'add_gap', row: 'req', cycle: 8 })
    const moved = run(doc, { op: 'move_gap', row: 'req', from_cycle: 4, to_cycle: 6 })
    expect(moved.domains[0]!.gaps!.map((g) => g.b)).toEqual([12, 16])
    expect(() => run(doc, { op: 'move_gap', row: 'req', from_cycle: 4, to_cycle: 8 })).toThrow(/already a gap/)
    expect(() => run(doc, { op: 'move_gap', row: 'req', from_cycle: 5, to_cycle: 6 })).toThrow(/No gap/)
  })

  it('registers add_gap, remove_gap, set_row_style and add_text', () => {
    const names = OPS.map((o) => o.name)
    for (const n of ['set_row_shift', 'add_gap', 'move_gap', 'remove_gap', 'set_row_style', 'add_text']) expect(names).toContain(n)
  })

  it('adds a row gap and a whole-domain gap, and shows both in the description', () => {
    let doc = run(base(), { op: 'add_gap', row: 'req', cycle: 4 }, { op: 'add_gap', domain: 'clk', cycle: 6.5 })
    const v = viewDoc(doc).domains[0]!
    expect(v.gaps).toEqual([expect.objectContaining({ cycle: 4, row: 'req' }), expect.objectContaining({ cycle: 6.5, row: null })])
    const text = describeDoc(doc)
    expect(text).toContain('gaps (time breaks, cycle): 4 on req, 6.5 (whole domain)')
    // a clock row means the whole domain
    doc = run(doc, { op: 'add_gap', row: 'clock:clk', cycle: 9 })
    expect(viewDoc(doc).domains[0]!.gaps.map((g) => [g.cycle, g.row])).toContainEqual([9, null])
    expect(diffDocs(base(), doc).some((l) => l.includes('gap at cycle'))).toBe(true)
  })

  it('removes them and explains mistakes', () => {
    let doc = run(base(), { op: 'add_gap', row: 'req', cycle: 4 }, { op: 'add_gap', domain: 'clk', cycle: 8 })
    expect(() => run(doc, { op: 'add_gap', row: 'req', cycle: 0 })).toThrow(/valid gap position/)
    expect(() => run(doc, { op: 'add_gap', row: 'req', cycle: 12 })).toThrow(ToolError)
    expect(() => run(doc, { op: 'add_gap', row: 'req', cycle: 4.25 })).toThrow(/multiple of 0.5/)
    expect(() => run(doc, { op: 'add_gap', cycle: 4 })).toThrow(/domains; pass "domain"/)
    expect(() => run(doc, { op: 'remove_gap', row: 'req', cycle: 8 })).toThrow(/whole domain/)
    expect(() => run(doc, { op: 'remove_gap', row: 'ack', cycle: 3 })).toThrow(/No gap/)
    doc = run(doc, { op: 'remove_gap', row: 'req', cycle: 4 }, { op: 'remove_gap', domain: 'clk', cycle: 8 })
    expect(viewDoc(doc).domains[0]!.gaps).toEqual([])
  })

  it('round-trips through WaveJSON', () => {
    const doc = run(base(), { op: 'add_gap', row: 'req', cycle: 4 }, { op: 'add_gap', domain: 'clk', cycle: 8 })
    const back = parseWaveFile(serializeDoc(doc))
    expect(viewDoc(back).domains[0]!.gaps.map((g) => [g.cycle, g.row]).sort()).toEqual([[4, 'req'], [8, null]])
  })

  it('renders a diagram with gaps', () => {
    const doc = run(base(), { op: 'add_gap', domain: 'clk', cycle: 4 })
    for (const style of ['paper', 'screen', 'dark'] as const) expect(renderSvg(doc, { style })).toContain('<svg')
  })
})

describe('text rows and style ops', () => {
  it('adds a text row from a wave and values, and converts rows to text', () => {
    let doc = run(base(), { op: 'add_text', domain: 'clk', name: 'phase', wave: 'z=.=z', values: ['IDLE', 'ADDR'] })
    const row = rowOf(doc, 'phase')
    expect(row.kind).toBe('text')
    expect(row.wave).toBe('z=.=z.......')
    expect(row.values).toEqual(['IDLE', 'ADDR'])
    expect(describeDoc(doc)).toContain('text')
    doc = run(doc, { op: 'set_row_kind', row: 'req', kind: 'text' }, { op: 'set_wave', row: 'req', wave: '=z=', values: ['A', 'B'] })
    expect(rowOf(doc, 'req')).toMatchObject({ kind: 'text', wave: expect.stringMatching(/^=z=/) })
    expect(rowOf(doc, 'req').values).toEqual(expect.arrayContaining(['A', 'B']))
    expect(() => run(doc, { op: 'set_wave', row: 'phase', wave: '01' })).toThrow(/not valid on a text row/)
    expect(() => run(doc, { op: 'set_bus_radix', row: 'phase', radix: 'hex' })).toThrow(/text row/)
  })

  it('writes WaveJSON with "=" data for text rows and restores the kind', () => {
    const doc = run(base(), { op: 'add_text', domain: 'clk', name: 'phase', wave: 'z=.=z', values: ['IDLE', 'ADDR'] })
    const json = JSON.parse(serializeDoc(doc))
    const sig = json.signal[0].find((s: { name?: string }) => s?.name === 'phase')
    expect(sig.wave).toMatch(/=/)
    expect(sig.data).toEqual(['IDLE', 'ADDR'])
    expect(rowOf(parseWaveFile(serializeDoc(doc)), 'phase').kind).toBe('text')
  })

  it('sets row styles, reports them, and rejects bit rows and empty calls', () => {
    let doc = run(base(), { op: 'add_bus', domain: 'clk', name: 'data', wave: '=.=', values: ['1', '2'] })
    expect(() => run(doc, { op: 'set_row_style', row: 'data' })).toThrow(/at least one/)
    expect(() => run(doc, { op: 'set_row_style', row: 'req', shape: 'rect' })).toThrow(/bit row/)
    expect(() => run(doc, { op: 'set_row_style', row: 'data', shape: 'oval' })).toThrow(ToolError)
    doc = run(doc, { op: 'set_row_style', row: 'data', shape: 'round', radius: 6, fill: 'solid', border: false, align: 'left' })
    expect(rowOf(doc, 'data').style).toEqual({ shape: 'round', radius: 6, fill: 'solid', border: false, align: 'left' })
    expect(describeDoc(doc)).toContain('style shape=round')
    expect(parseWaveFile(serializeDoc(doc)).domains[0]!.rows.find((r) => r.name === 'data')!.style).toMatchObject({ shape: 'round', radius: 6 })
    const two = run(doc, { op: 'add_bus', domain: 'clk', name: 'addr' }, { op: 'set_row_style', row: 'data', apply_to_kind: true, shape: 'rect' })
    expect(rowOf(two, 'addr').style).toMatchObject({ shape: 'rect', fill: 'solid' })
    for (const style of ['paper', 'screen', 'dark'] as const) expect(renderSvg(two, { style })).toContain('<svg')
  })
})
