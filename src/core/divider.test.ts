// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { DIVIDER_STYLES, type WaveDoc, coerceDoc, createDoc, deleteRow, insertDivider, setDivider, setRange } from './model'
import { layoutDoc } from './geometry'
import { parseWaveFile, serializeDoc, toWaveJson } from './wavedrom'
import { DEFAULT_OPTIONS } from '../app/export/options'
import { estimateMeasure } from '../app/export/measure'
import { buildExportSvg } from '../app/export/svg'

function withDivider(style = 'dashed' as (typeof DIVIDER_STYLES)[number]): { doc: WaveDoc; id: string } {
  const base = createDoc()
  const dom = base.domains[0]!
  const r = insertDivider(base, dom.id, 2, style, 'dv')
  return { doc: r.doc, id: r.rowId }
}

describe('dividers', () => {
  it('inserts, edits and deletes a divider row without cells', () => {
    const { doc, id } = withDivider('double')
    const row = doc.domains[0]!.rows[2]!
    expect(row.kind).toBe('divider')
    expect(row.values).toEqual([])
    expect(row.divider).toEqual({ style: 'double', height: 'normal' })
    const edited = setDivider(doc, id, { style: 'title', height: 'large', label: 'Setup', color: '#336699' })
    expect(edited.domains[0]!.rows[2]).toMatchObject({ name: 'Setup', color: '#336699', divider: { style: 'title', height: 'large' } })
    // painting a divider changes nothing
    expect(setRange(edited, id, 0, 4, '1')).toBe(edited)
    expect(deleteRow(edited, id).domains[0]!.rows).toHaveLength(5)
  })

  it('takes less room than a signal row and grows with its height', () => {
    const { doc, id } = withDivider()
    const h = (d: WaveDoc) => layoutDoc(d, 48, 'square').items.find((i) => i.id === id)!.h
    const small = h(setDivider(doc, id, { height: 'small' }))
    const normal = h(doc)
    const large = h(setDivider(doc, id, { height: 'large' }))
    expect(small).toBeLessThan(normal)
    expect(normal).toBeLessThan(large)
    expect(large).toBeLessThanOrEqual(40)
  })

  it('round-trips through the document and keeps every style', () => {
    for (const style of DIVIDER_STYLES) {
      const { doc, id } = withDivider(style)
      const back = coerceDoc(JSON.parse(JSON.stringify(doc)))!
      expect(back.domains[0]!.rows.find((r) => r.id === id)!.divider!.style).toBe(style)
    }
  })

  it('writes a spacer {} to WaveJSON and restores the full divider from the file', () => {
    const { doc, id } = withDivider('dotted')
    const edited = setDivider(doc, id, { label: 'Phase', height: 'small' })
    const json = toWaveJson(edited)
    const group = json.signal[0] as unknown as unknown[]
    expect(group.filter((x) => x && typeof x === 'object' && !Array.isArray(x) && Object.keys(x as object).length === 0)).toHaveLength(1)
    const back = parseWaveFile(serializeDoc(edited))
    const row = back.domains[0]!.rows.find((r) => r.kind === 'divider')!
    expect(row.divider).toEqual({ style: 'dotted', height: 'small' })
    expect(row.name).toBe('Phase')
    expect(back.domains[0]!.rows).toHaveLength(6)
  })

  it('reads a plain WaveDrom {} as a blank-looking divider', () => {
    const doc = parseWaveFile(JSON.stringify({ signal: [{ name: 'clk', wave: 'p...' }, { name: 'a', wave: '01..' }, {}, { name: 'b', wave: '10..' }] }))
    const rows = doc.domains[0]!.rows
    expect(rows.map((r) => r.kind)).toEqual(['bit', 'divider', 'bit'])
    expect(rows[1]!.divider!.style).toBe('blank')
  })

  it('draws dividers in the SVG export', () => {
    const { doc, id } = withDivider('thick')
    const svg = (d: WaveDoc) => buildExportSvg(d, { ...DEFAULT_OPTIONS, format: 'svg' }, { zoom: 48, edgeStyle: 'square', measure: estimateMeasure }).svg
    expect(svg(doc)).toContain('stroke-width="3.2"')
    expect(svg(setDivider(doc, id, { style: 'blank' }))).not.toContain('stroke-width="3.2"')
  })
})
