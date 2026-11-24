// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { trimDoc } from '../src/core/model'
import { parseWaveFile, serializeDoc } from '../src/core/wavedrom'
import { describeDoc, diffDocs, viewDoc } from './describe'
import { ToolError } from './errors'
import { type OpContext, applyOps, buildDoc } from './ops'
import { renderSvg } from './render'

const ctx = (): OpContext => ({ clipboard: null })
const run = (doc: ReturnType<typeof buildDoc>, ...ops: { op: string; [k: string]: unknown }[]) => applyOps(doc, ops, ctx()).doc

function base() {
  return buildDoc(12, [
    {
      name: 'clk',
      period_ns: 10,
      signals: [
        { name: 'req', wave: '0011100' },
        { name: 'state', kind: 'bus', wave: '=.=.=.x.=...', values: ['0', '1', '2', '3'], radix: 'dec' },
      ],
    },
  ])
}

describe('chart, value map and color tools', () => {
  it('draws a bus as a chart and reports it', () => {
    const doc = run(base(), { op: 'set_row_chart', rows: 'state', mode: 'interp', height: 3, scale: 'all', signed: true })
    const row = doc.domains[0]!.rows.find((r) => r.name === 'state')!
    expect(row.analog).toEqual({ mode: 'interp', scale: 'all', height: 3, signed: true })
    expect(viewDoc(trimDoc(doc)).domains[0]!.rows[1]!.chart).toMatchObject({ mode: 'interp', height: 3 })
    expect(describeDoc(trimDoc(doc))).toContain('chart interp x3 scale all signed')
    const off = run(doc, { op: 'set_row_chart', rows: ['state'], mode: 'off' })
    expect(off.domains[0]!.rows[1]!.analog).toBeUndefined()
    expect(() => run(base(), { op: 'set_row_chart', rows: 'req', mode: 'step' })).toThrow(ToolError)
  })

  it('creates, assigns, changes and removes a value map', () => {
    let doc = run(base(), { op: 'add_value_map', name: 'fsm', list: '0 IDLE\n1 ADDR\n2 DATA', rows: 'state' })
    expect(doc.valueMaps).toHaveLength(1)
    expect(doc.domains[0]!.rows[1]!.valueMap).toBe(doc.valueMaps![0]!.id)
    const text = describeDoc(trimDoc(doc))
    expect(text).toContain('names "fsm"')
    expect(text).toContain('0=IDLE, 1=ADDR, 2=DATA')
    doc = run(doc, { op: 'set_value_map', map: 'fsm', entries: [{ value: '3', name: 'ACK' }] })
    expect(doc.valueMaps![0]!.entries).toEqual([{ value: '3', name: 'ACK' }])
    doc = run(doc, { op: 'assign_value_map', rows: 'state', map: 'none' })
    expect(doc.domains[0]!.rows[1]!.valueMap).toBeUndefined()
    doc = run(doc, { op: 'assign_value_map', rows: 'state', map: 'fsm' })
    doc = run(doc, { op: 'remove_value_map', map: 'fsm' })
    expect(doc.valueMaps).toBeUndefined()
    expect(doc.domains[0]!.rows[1]!.valueMap).toBeUndefined()
    expect(() => run(base(), { op: 'add_value_map', name: 'x' })).toThrow(/entries/)
    expect(() => run(base(), { op: 'assign_value_map', rows: 'state', map: 'nope' })).toThrow(/No value map/)
  })

  it('survives a file round trip and shows in the diff', () => {
    const before = base()
    const after = run(before, { op: 'add_value_map', name: 'fsm', list: '0 IDLE', rows: 'state' }, { op: 'set_row_color_by_value', rows: 'state', on: true }, { op: 'set_row_chart', rows: 'state', mode: 'step' })
    const diff = diffDocs(trimDoc(before), trimDoc(after)).join('\n')
    expect(diff).toContain('value map "fsm"')
    expect(diff).toContain('colored by value')
    const back = parseWaveFile(serializeDoc(after))
    expect(back.valueMaps).toEqual(after.valueMaps)
    expect(back.domains[0]!.rows[1]).toMatchObject({ analog: { mode: 'step' }, colorByValue: true })
  })

  it('renders the chart, names and colors through the MCP renderer', () => {
    const doc = run(base(), { op: 'add_value_map', name: 'fsm', list: '0 IDLE\n1 ADDR\n2 DATA', rows: 'state' }, { op: 'set_row_color_by_value', rows: 'state', on: true })
    const named = renderSvg(doc, { cycleW: 60 })
    expect(named).toContain('IDLE')
    const chart = run(doc, { op: 'set_row_chart', rows: 'state', mode: 'step', height: 2 })
    const a = renderSvg(doc)
    const b = renderSvg(chart)
    expect(b).not.toBe(a)
    expect(b).toMatch(/height="(\d+)"/)
  })
})
