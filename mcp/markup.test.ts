import { describe, expect, it } from 'vitest'
import { markupReport } from '../src/core/markup'
import { parseWaveFile, serializeDoc } from '../src/core/wavedrom'
import { describeDoc, diffDocs, viewDoc } from './describe'
import { ToolError } from './errors'
import { type OpContext, OPS, applyOps, buildDoc } from './ops'
import { renderSvg } from './renderSvg'

const ctx = (): OpContext => ({ clipboard: null })
const doc0 = () =>
  buildDoc(12, [
    {
      name: 'clk',
      period_ns: 10,
      signals: [
        { name: 'req', wave: '0011100' },
        { name: 'ack', wave: '000011' },
        { name: 'data', kind: 'bus', wave: 'x==.x', values: ['A5', '3C'] },
      ],
    },
  ])
const run = (doc: ReturnType<typeof doc0>, ...ops: { op: string; [k: string]: unknown }[]) => applyOps(doc, ops, ctx()).doc

describe('markup ops', () => {
  it('adds every kind with its anchors and styles', () => {
    const doc = run(
      doc0(),
      { op: 'add_markup', kind: 'rectangle', from: { cycle: 2, row: 'req' }, to: { cycle: 4, row: 'ack' }, color: 'red', fill: 'tint' },
      { op: 'add_markup', kind: 'rounded_rectangle', from: { cycle: 2, row: 'req' }, to: { cycle: 4, row: 'req' }, dash: 'dashed', width: 3 },
      { op: 'add_markup', kind: 'ellipse', from: { cycle: 4, row: 'ack' }, to: { cycle: 6, row: 'ack' }, color: '#112233', opacity: 0.5 },
      { op: 'add_markup', kind: 'line', from: { cycle: 1, row: 'req' }, to: { cycle: 3, row: 'ack' }, head: 'both' },
      { op: 'add_markup', kind: 'arrow', from: { cycle: 6, row: 'req', at: 'top' }, to: { cycle: 4.5, row: 'ack', at: 0.2 } },
      { op: 'add_markup', kind: 'text', from: { cycle: 7, row: 'req' }, text: 'late by 1T', font_size: 16, fill: 'solid' },
      { op: 'add_markup', kind: 'text', from: { cycle: 7, row: 'ack' }, to: { cycle: 5, row: 'ack' }, text: 'why?' },
      { op: 'add_markup', kind: 'span', from: { cycle: 2, row: 'data', at: 'top' }, to: { cycle: 5, row: 'data' }, text: 'tSU' },
      { op: 'add_markup', kind: 'pen', points: [{ cycle: 1, row: 'req' }, { cycle: 2, row: 'ack' }, { cycle: 3, row: 'data' }] },
      { op: 'add_markup', kind: 'highlighter', points: [{ cycle: 1, row: 'req' }, { cycle: 3, row: 'req' }], color: 'orange' },
    )
    const m = doc.markup!
    expect(m.map((i) => i.kind)).toEqual(['rect', 'round', 'ellipse', 'line', 'arrow', 'text', 'text', 'span', 'pen', 'highlighter'])
    const rows = doc.domains[0]!.rows
    // anchors: cycle -> ns with the row's own domain period, top / bottom defaults for boxes
    expect(m[0]).toMatchObject({ row: rows[0]!.id, row2: rows[1]!.id, color: '#cf4a3c', fill: 'tint' })
    expect(m[0]!.points).toEqual([[20, 0], [40, 1]])
    expect(m[1]).toMatchObject({ dash: 'dashed', width: 3 })
    expect(m[2]).toMatchObject({ color: '#112233', opacity: 0.5 })
    expect(m[3]).toMatchObject({ head: 'both' })
    expect(m[4]).toMatchObject({ head: 'end' }) // arrows default to a head
    expect(m[4]!.points).toEqual([[60, 0], [45, 0.2]])
    expect(m[5]).toMatchObject({ text: 'late by 1T', size: 16, fill: 'solid' })
    expect(m[5]!.points).toHaveLength(1)
    expect(m[6]!.points).toHaveLength(2) // callout pointer
    expect(m[7]).toMatchObject({ text: 'tSU' })
    expect(m[7]!.points[0]![1]).toBe(m[7]!.points[1]![1]) // a span keeps one height
    expect(m[8]!.points).toHaveLength(3)
    expect(m[8]!.points[1]![1]).toBeGreaterThan(0.9) // one row further down, relative to the first row
    expect(m[9]).toMatchObject({ color: '#e07a24', width: 16, opacity: 0.32 })
  })

  it('explains what is missing or wrong', () => {
    const d = doc0()
    const one = (a: Record<string, unknown>) => () => run(d, { op: 'add_markup', ...a })
    expect(one({ kind: 'rectangle', from: { cycle: 1, row: 'req' } })).toThrow(/needs "to"/)
    expect(one({ kind: 'text', from: { cycle: 1, row: 'req' } })).toThrow(/needs "text"/)
    expect(one({ kind: 'rectangle', from: { cycle: 1, row: 'nope' }, to: { cycle: 2, row: 'req' } })).toThrow(/No row named "nope"/)
    expect(one({ kind: 'rectangle', from: { cycle: 1, row: 'req' }, to: { cycle: 999, row: 'req' } })).toThrow(/past the end/)
    expect(one({ kind: 'pen', from: { cycle: 1, row: 'req' } })).toThrow(/needs points/)
    expect(one({ kind: 'span', from: { cycle: 1, row: 'req' }, to: { cycle: 1, row: 'req' } })).toThrow(/two different cycles/)
    expect(one({ kind: 'line', from: { cycle: 1, row: 'req' }, to: { cycle: 2, row: 'req' }, color: 'not a color!' })).toThrow(/Invalid color/)
    expect(one({ kind: 'blob' })).toThrow(ToolError)
  })

  it('updates position, text and style; removes by id or #n; clears with confirm', () => {
    let doc = run(doc0(), { op: 'add_markup', kind: 'rectangle', from: { cycle: 2, row: 'req' }, to: { cycle: 4, row: 'ack' } }, { op: 'add_markup', kind: 'text', from: { cycle: 7, row: 'req' }, text: 'a' })
    const id = doc.markup![0]!.id
    doc = run(doc, { op: 'update_markup', id: '#1', color: 'blue', dash: 'dotted', to: { cycle: 6, row: 'data' } })
    expect(doc.markup![0]).toMatchObject({ id, color: '#2f7be6', dash: 'dotted', row: doc.domains[0]!.rows[0]!.id, row2: doc.domains[0]!.rows[2]!.id })
    expect(doc.markup![0]!.points).toEqual([[20, 0], [60, 1]]) // from unchanged
    doc = run(doc, { op: 'update_markup', id: '#2', text: 'changed' })
    expect(doc.markup![1]!.text).toBe('changed')
    expect(() => run(doc, { op: 'update_markup', id: '#1', text: 'x' })).toThrow(/no text/)
    expect(() => run(doc, { op: 'update_markup', id: '#1' })).toThrow(/at least one/)
    expect(() => run(doc, { op: 'update_markup', id: '#9', color: 'red' })).toThrow(/No markup item "#9"/)
    expect(() => run(doc, { op: 'clear_markup', confirm: false })).toThrow(/confirm true/)
    expect(run(doc, { op: 'remove_markup', id: id }).markup).toHaveLength(1)
    expect(run(doc, { op: 'remove_markup', id: ['#1', '#2'] }).markup).toBeUndefined()
    expect(run(doc, { op: 'clear_markup', confirm: true }).markup).toBeUndefined()
    // the old name still works
    expect(run(doc, { op: 'clear_ink', confirm: true }).markup).toBeUndefined()
  })

  it('shows up in the op list, the description, the diff and the saved file', () => {
    expect(OPS.map((o) => o.name)).toEqual(expect.arrayContaining(['add_markup', 'update_markup', 'remove_markup', 'clear_markup', 'clear_ink']))
    const before = doc0()
    const doc = run(before, { op: 'add_markup', kind: 'span', from: { cycle: 2, row: 'req' }, to: { cycle: 4, row: 'req' }, text: 'tSU' })
    const text = describeDoc(doc, 'x')
    expect(text).toContain('markup (shapes over the waveform')
    expect(text).toMatch(/#1 span req@2 -> req@4 "tSU"/)
    expect(viewDoc(doc).markup[0]).toMatchObject({ kind: 'span', text: 'tSU', from: { cycle: 2, row: 'req' } })
    expect(diffDocs(before, doc).some((l) => l.startsWith('+ markup '))).toBe(true)
    expect(describeDoc(before, 'x')).toContain('markup: none')
    const back = parseWaveFile(serializeDoc(doc))
    expect(back.markup).toEqual(doc.markup)
    expect(markupReport(back).texts[0]).toMatchObject({ text: 'tSU', row: 'req' })
  })

  it('works inside batch_edit like the other ops, with later ops using earlier ones', () => {
    const r = applyOps(
      doc0(),
      [
        { op: 'add_signal', name: 'irq', wave: '0001' },
        { op: 'add_markup', kind: 'ellipse', from: { cycle: 3, row: 'irq' }, to: { cycle: 5, row: 'irq' } },
        { op: 'update_markup', id: '#1', color: 'green' },
      ],
      ctx(),
    )
    expect(r.doc.markup).toHaveLength(1)
    expect(r.doc.markup![0]!.color).toBe('#1e9e69')
  })
})

describe('markup in rendered images', () => {
  const doc = run(doc0(), { op: 'add_markup', kind: 'text', from: { cycle: 3, row: 'req' }, text: 'look here', color: 'red' })

  it('render includes markup by default and can hide it', () => {
    expect(renderSvg(doc)).toContain('look here')
    expect(renderSvg(doc, { markup: false })).not.toContain('look here')
    expect(renderSvg(doc, { ink: false })).not.toContain('look here') // old name
    expect(renderSvg(doc, { style: 'dark' })).toContain('#f2776b')
  })
})
