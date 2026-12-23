import { describe, expect, it } from 'vitest'
import { addGap } from '../../core/gaps'
import { groupRows, setGroupCollapsed } from '../../core/groups'
import { createDoc, markupDefaults } from '../../core/model'
import { addDumpRows, createDumpDoc } from '../../vcd/dumpDoc'
import { buildDumpSvg } from './dumpSvg'
import { estimateMeasure } from './measure'
import { DEFAULT_OPTIONS, cropDoc, normalizeOptions } from './options'
import { buildExportSvg } from './svg'

const item = (row: string) => ({ id: row, kind: 'rect' as const, ...markupDefaults('rect'), row, points: [[1, 0.1], [9, 0.9]] as [number, number][] })

describe('image export', () => {
  it('moves gaps into a cropped range and leaves the others out', () => {
    let doc = { ...createDoc(), cycles: 20 }
    const id = doc.domains[0]!.id
    doc = addGap(addGap(doc, id, 8, null, 'early'), id, 30, null, 'late')
    expect(cropDoc(doc, { from: 10, to: 19 }, null).doc.domains[0]!.gaps).toEqual([{ id: 'late', b: 10, row: null }])
  })

  it('keeps markup on a group line and on a row of a closed group', () => {
    const start = createDoc()
    let doc = groupRows(start, start.domains[0]!.id, 0, 1, 'g').doc
    const gid = doc.domains[0]!.groups![0]!.id
    doc = setGroupCollapsed(doc, gid, true)
    doc = { ...doc, markup: [item(`grp:${gid}`), item(doc.domains[0]!.rows[0]!.id)] }
    const svg = buildExportSvg(doc, normalizeOptions(DEFAULT_OPTIONS), { measure: estimateMeasure, edgeStyle: 'square', zoom: 1 }).svg
    expect(/<g class="markup">.*<\/g>/s.exec(svg)![0].match(/<rect/g)!.length).toBeGreaterThanOrEqual(2)
  })

  it('draws a dump picture with a transparent background and header markup', () => {
    const doc = addDumpRows(createDumpDoc({ name: 'a.vcd', start: 0, end: 99, tick: 1e-9 }), [
      { id: 'r1', name: 'req', kind: 'bit', width: 1, color: null, values: [], src: { path: 'top.req' } },
    ])
    const marked = { ...doc, markup: [item(`hdr:${doc.domains[0]!.id}`)] }
    const ctx = { visible: null, viewW: 800, edgeStyle: 'square' as const, measure: estimateMeasure, feeds: () => undefined }
    const opts = normalizeOptions({ ...DEFAULT_OPTIONS, span: 'all', transparent: true })
    const b = buildDumpSvg(marked, opts, ctx)
    expect(b.svg).not.toContain(`<rect width="${b.width}" height="${b.height}"`)
    expect(b.svg).toContain('class="markup"')
  })
})
