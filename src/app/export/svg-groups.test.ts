// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { createDoc, setRange, type WaveDoc } from '../../core/model'
import { groupRows, setGroupCollapsed } from '../../core/groups'
import { addDim, updateDim } from '../../core/annotations'
import { DEFAULT_OPTIONS } from './options'
import { estimateMeasure } from './measure'
import { buildExportSvg } from './svg'

const ctx = { zoom: 48, edgeStyle: 'square' as const, measure: estimateMeasure }
const build = (doc: WaveDoc) => buildExportSvg(doc, { ...DEFAULT_OPTIONS, format: 'svg' }, ctx)

function sample(): WaveDoc {
  let d = { ...createDoc(), cycles: 6 }
  const rows = d.domains[0]!.rows
  d = setRange(d, rows[1]!.id, 2, 6, '1')
  d = setRange(d, rows[2]!.id, 4, 8, '1')
  d = groupRows(d, d.domains[0]!.id, 1, 2, 'bus', 'g1').doc
  return d
}

describe('export of groups and dimensions', () => {
  it('draws group headers and adds a row of height', () => {
    const plain = build({ ...sample(), domains: sample().domains.map((x) => ({ ...x, groups: undefined, rows: x.rows.map((r) => ({ ...r, group: null })) })) })
    const grouped = build(sample())
    expect(grouped.svg).toContain('>bus<')
    expect(grouped.height).toBeGreaterThan(plain.height)
  })

  it('collapsed groups hide their rows and draw a summary', () => {
    const open = build(sample())
    const folded = build(setGroupCollapsed(sample(), 'g1', true))
    expect(folded.rows).toBeLessThan(open.rows)
    expect(folded.svg).toContain('>bus<')
  })

  it('draws a dimension with both heads and its text', () => {
    let d = sample()
    const rows = d.domains[0]!.rows
    d = addDim(d, { rowId: rows[1]!.id, b: 2 }, { rowId: rows[2]!.id, b: 4 }, 'n1').doc
    d = updateDim(d, 'n1', { name: 'tSU' })
    const svg = build(d).svg
    expect(svg).toContain('tSU 10 ns')
    expect(svg).toContain('stroke-dasharray="2 2"')
  })
})
