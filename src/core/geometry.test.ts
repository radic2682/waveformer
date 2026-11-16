import { describe, expect, it } from 'vitest'
import { ROW_H, allAnchors, anchorPoint, bandOf, fitZoomFor, layoutDoc } from './geometry'
import { createDoc, deleteRow } from './model'
import { formatDelta } from './markers'

describe('layout of a domain with no rows', () => {
  it('reserves one placeholder row so the domain is not empty on screen', () => {
    let doc = createDoc()
    const ids = doc.domains[0]!.rows.map((r) => r.id)
    for (const id of ids) doc = deleteRow(doc, id)
    const layout = layoutDoc(doc, 48)
    const empty = layout.items.filter((it) => it.kind === 'empty')
    expect(empty).toHaveLength(1)
    const band = bandOf(layout, doc.domains[0]!.id)!
    expect(band.y1 - band.rowsY).toBe(ROW_H)
    expect(layout.height).toBe(band.y1)
    // the placeholder has no transitions to connect
    expect(allAnchors(layout).every((a) => !a.rowId.startsWith('empty:'))).toBe(true)
    expect(anchorPoint(layout, { rowId: empty[0]!.id, b: 0 })).toBeNull()
  })

  it('adds no placeholder when rows exist', () => {
    expect(layoutDoc(createDoc(), 48).items.some((it) => it.kind === 'empty')).toBe(false)
  })
})

describe('marker delta text', () => {
  it('reads ns and cycles in Korean without a separator dot', () => {
    expect(formatDelta({ ns: 50, cycles: 5 })).toBe('50 ns, 5사이클')
    expect(formatDelta({ ns: 12.5, cycles: 1.25 })).toBe('12.5 ns, 1.25사이클')
  })
})

describe('fitZoomFor', () => {
  it('returns a zoom whose layout fills the available width', () => {
    const doc = createDoc()
    const avail = 1200
    const reserved = 280
    const z = fitZoomFor(doc, avail, reserved)
    const w = layoutDoc(doc, z).width
    expect(Math.abs(w - (avail - reserved))).toBeLessThanOrEqual(1)
  })
})
