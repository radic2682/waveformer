import { describe, expect, it } from 'vitest'
import { busShape } from '../src/core/geometry'
import { trimDoc } from '../src/core/model'
import { segmentRuns } from '../src/core/segments'
import { describeDoc, viewDoc } from './describe'
import { parseWave } from './dsl'
import { type OpContext, applyOps, buildDoc } from './ops'
import { renderSvg } from './renderSvg'

const ctx = (): OpContext => ({ clipboard: null })
const run = (doc: ReturnType<typeof buildDoc>, ...ops: { op: string; [k: string]: unknown }[]) => applyOps(doc, ops, ctx()).doc
const rowOf = (doc: ReturnType<typeof buildDoc>, name: string) => trimDoc(doc).domains[0]!.rows.find((r) => r.name === name)!
const view = (doc: ReturnType<typeof buildDoc>, name: string) => viewDoc(trimDoc(doc)).domains[0]!.rows.find((r) => r.name === name)!

describe('wave DSL: each "=" starts a segment', () => {
  it('records where each "=" begins', () => {
    expect(parseWave('=.==', { kind: 'bus', values: ['A', 'A', 'A'] }).starts).toEqual([0, 4, 6])
  })

  it('draws "===" with equal values as separate segments (the reporter case)', () => {
    const n = 12
    const doc = buildDoc(n, [{ name: 'clk', signals: [{ name: 'cnt', kind: 'bus', wave: '='.repeat(n), values: Array.from({ length: n }, () => '0') }] }])
    const row = rowOf(doc, 'cnt')
    expect(segmentRuns(row.values, row.values.length, 'x', row.breaks)).toHaveLength(n)
    const shapes = busShape(row.values, 12, 10, 30, 'square', { breaks: row.breaks })
    expect(shapes).toHaveLength(n)
    expect(shapes.every((s) => s.text === '0')).toBe(true)
    // describe shows "=" at every break and keeps every value
    const v = view(doc, 'cnt')
    expect(v.wave).toBe('='.repeat(n))
    expect(v.values).toHaveLength(n)
  })

  it('renders each box in the MCP image', () => {
    const doc = buildDoc(4, [{ name: 'clk', signals: [{ name: 'cnt', kind: 'bus', wave: '====', values: ['0', '0', '0', '0'] }] }])
    const split = renderSvg(trimDoc(doc))
    const merged = renderSvg(trimDoc(run(doc, { op: 'merge_segments', row: 'cnt', from_cycle: 0 })))
    expect(split).not.toBe(merged)
    expect(split.split('>0</text>').length).toBeGreaterThan(merged.split('>0</text>').length)
  })

  it('round trips through describe: the printed wave and values rebuild the same row', () => {
    const doc = buildDoc(8, [{ name: 'clk', signals: [{ name: 'd', kind: 'bus', wave: '=.=.x=.=', values: ['A', 'A', 'B', 'B'] }] }])
    const v = view(doc, 'd')
    expect(v.wave).toBe('=.=.x=.=')
    const again = buildDoc(8, [{ name: 'clk', signals: [{ name: 'd', kind: 'bus', wave: v.wave, values: v.values }] }])
    expect(rowOf(again, 'd').breaks).toEqual(rowOf(doc, 'd').breaks)
    expect(rowOf(doc, 'd').breaks).toEqual([4, 14])
    expect(describeDoc(trimDoc(doc))).toContain('=.=.x=.=')
  })

  it('set_wave replaces the breaks inside the range it writes', () => {
    let doc = buildDoc(8, [{ name: 'clk', signals: [{ name: 'd', kind: 'bus', wave: '=.......', values: ['A'] }] }])
    expect(rowOf(doc, 'd').breaks).toBeUndefined()
    doc = run(doc, { op: 'set_wave', row: 'd', from_cycle: 2, wave: '=.=', values: ['A', 'A'] })
    expect(rowOf(doc, 'd').breaks).toEqual([4, 8])
    doc = run(doc, { op: 'set_wave', row: 'd', from_cycle: 1, wave: '...' })
    // the break at the end of the written range (cycle 4) stays; the ones inside are gone
    expect(rowOf(doc, 'd').breaks).toEqual([8])
  })

  it('text rows too', () => {
    const doc = buildDoc(4, [{ name: 'clk', signals: [{ name: 't', kind: 'text', wave: '==z=', values: ['GO', 'GO', 'GO'] }] }])
    expect(rowOf(doc, 't').breaks).toEqual([2])
  })
})

describe('split_segment and merge_segments', () => {
  const base = () => buildDoc(8, [{ name: 'clk', signals: [{ name: 'd', kind: 'bus', wave: '=.......', values: ['A'] }, { name: 'q', wave: '0101' }] }])

  it('splits a segment at a cycle and merges it again', () => {
    let doc = run(base(), { op: 'split_segment', row: 'd', cycle: 3 })
    expect(rowOf(doc, 'd').breaks).toEqual([6])
    expect(view(doc, 'd').wave).toBe('=..=....')
    expect(view(doc, 'd').values).toEqual(['A', 'A'])
    doc = run(doc, { op: 'merge_segments', row: 'd', from_cycle: 0 })
    expect(rowOf(doc, 'd').breaks).toBeUndefined()
    expect(view(doc, 'd').wave).toBe('=.......')
  })

  it('reports no-ops and rejects bit rows', () => {
    expect(applyOps(base(), [{ op: 'split_segment', row: 'd', cycle: 0 }], ctx()).notes.join()).toMatch(/already starts/)
    expect(applyOps(base(), [{ op: 'merge_segments', row: 'd', from_cycle: 0 }], ctx()).notes.join()).toMatch(/Nothing to merge/)
    expect(() => run(base(), { op: 'split_segment', row: 'q', cycle: 1 })).toThrow(/only bus and text/)
  })

  it('merge never joins different values', () => {
    const doc = buildDoc(4, [{ name: 'clk', signals: [{ name: 'd', kind: 'bus', wave: '==', values: ['A', 'B'] }] }])
    expect(applyOps(doc, [{ op: 'merge_segments', row: 'd', from_cycle: 0, to_cycle: 4 }], ctx()).notes.join()).toMatch(/Nothing to merge/)
  })
})
