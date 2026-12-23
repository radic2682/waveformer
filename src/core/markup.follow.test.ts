import { describe, expect, it } from 'vitest'
import { measureDim } from './annotations'
import { deleteCycle, insertCycle } from './cycles'
import { addGap } from './gaps'
import { groupRows, ungroup } from './groups'
import { type MarkupItem, type WaveDoc, addArrow, addDomain, createDoc, deleteDomain, deleteRow, markupDefaults, setDomainClock, setRowShift } from './model'
import { addRegion } from './regions'
import { resizeSegment, createSegment, splitSegment } from './segments'

const item = (id: string, row: string | null, t: number, row2?: string): MarkupItem => ({
  id,
  kind: 'arrow',
  ...markupDefaults('arrow'),
  row,
  ...(row2 ? { row2 } : {}),
  points: [
    [t, 0.5],
    [t + 10, 0.5],
  ],
})
const d0 = (doc: WaveDoc) => doc.domains[0]!
const base = (): WaveDoc => ({ ...createDoc(), cycles: 8 })

describe('markup when its lines go away', () => {
  it('goes with its only row, and stays on the surviving one of two', () => {
    let doc = base()
    const [a, b, c] = d0(doc).rows.map((r) => r.id)
    doc = { ...doc, markup: [item('one', c!, 10), item('two', a!, 10, c)] }
    const next = deleteRow(doc, c!)
    expect(next.markup!.map((m) => [m.id, m.row, m.row2])).toEqual([['two', a, a]])
    expect(next.markup![0]!.points[1]![1]).toBe(2.5)
    expect(deleteRow(next, b!).markup).toHaveLength(1)
  })

  it('follows a deleted domain and a removed clock lane', () => {
    let doc = addDomain(base())
    const second = doc.domains[1]!
    doc = { ...doc, markup: [item('m', `clk:${second.id}`, 0), item('n', second.rows[0]!.id, 0)] }
    expect(setDomainClock(doc, second.id, false).markup!.map((m) => m.id)).toEqual(['n'])
    expect(deleteDomain(doc, second.id).markup).toBeUndefined()
  })

  it('moves to the first row when a group is dissolved', () => {
    const doc = base()
    const g = groupRows(doc, d0(doc).id, 1, 2, 'g')
    const id = d0(g.doc).groups![0]!.id
    const next = ungroup({ ...g.doc, markup: [item('m', `grp:${id}`, 0)] }, id)
    expect(next.markup![0]!.row).toBe(d0(doc).rows[1]!.id)
  })
})

describe('cycle edits carry markup and regions', () => {
  it('shifts at and after an inserted cycle', () => {
    let doc = addRegion(base(), 40, 60, 'r')
    doc = { ...doc, markup: [item('m', d0(doc).rows[0]!.id, 15), item('free', null, 40)] }
    const next = insertCycle(doc, d0(doc).id, 2)
    expect(next.regions![0]).toMatchObject({ t0: 50, t1: 70 })
    expect(next.markup!.map((m) => m.points.map((p) => p[0]))).toEqual([[15, 35], [50, 60]])
  })

  it('collapses into a deleted cycle and removes a region inside it', () => {
    let doc = addRegion(base(), 20, 30, 'in')
    doc = addRegion(doc, 40, 60, 'after')
    doc = { ...doc, markup: [item('m', null, 25)] }
    const next = deleteCycle(doc, d0(doc).id, 2)
    expect(next.regions!.map((r) => [r.id, r.t0, r.t1])).toEqual([['after', 30, 50]])
    expect(next.markup![0]!.points.map((p) => p[0])).toEqual([20, 25])
  })

  it('moves only the rows of a second domain, and drops what it pushes past the end', () => {
    let doc = addDomain(base())
    const second = doc.domains[1]!
    const row = second.rows[0]!.id
    doc = addRegion(doc, 40, 60, 'r')
    doc = { ...doc, markup: [item('mine', row, 40), item('base', d0(doc).rows[0]!.id, 40)] }
    doc = addGap(doc, second.id, 7, null, 'g')
    doc = addArrow(doc, { rowId: row, b: 1 }, { rowId: row, b: 7 }, 'a').doc
    const next = insertCycle(doc, second.id, 0)
    expect(next.markup!.map((m) => m.points[0]![0])).toEqual([60, 40])
    expect(next.regions![0]).toMatchObject({ t0: 40, t1: 60 })
    expect(next.domains[1]!.gaps).toBeUndefined()
    expect(next.arrows).toEqual([])
  })

  it('keeps one gap where two meet after a delete', () => {
    let doc = base()
    const id = d0(doc).id
    doc = addGap(doc, id, 4, d0(doc).rows[0]!.id, 'row')
    doc = addGap(doc, id, 6, null, 'whole')
    expect(d0(deleteCycle(doc, id, 2)).gaps!.map((g) => [g.id, g.b])).toEqual([['whole', 4]])
  })
})

describe('row shift and segment breaks', () => {
  it('measures a dimension with the row shift', () => {
    let doc = base()
    const [a, b] = d0(doc).rows.map((r) => r.id)
    doc = setRowShift(doc, [b!], 0.5)
    expect(measureDim(doc, { from: { rowId: a!, b: 4 }, to: { rowId: b!, b: 4 } })).toBe(5)
  })

  it('removes the break when a segment grows over its equal neighbour', () => {
    let doc = base()
    doc = { ...doc, domains: [{ ...d0(doc), rows: [{ id: 'bus', name: 'data', kind: 'bus', width: 8, color: null, values: new Array(16).fill('x') }] }] }
    doc = createSegment(doc, 'bus', 0, 4, 'A').doc
    doc = splitSegment(doc, 'bus', 2)
    expect(d0(doc).rows[0]!.breaks).toEqual([2])
    const right = resizeSegment(doc, { rowId: 'bus', start: 0, end: 2 }, 'end', 4)
    expect(d0(right.doc).rows[0]!.breaks).toBeUndefined()
    const left = resizeSegment(doc, { rowId: 'bus', start: 2, end: 4 }, 'start', 0)
    expect(d0(left.doc).rows[0]!.breaks).toBeUndefined()
  })
})
