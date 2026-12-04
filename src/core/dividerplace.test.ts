import { describe, expect, it } from 'vitest'
import { createDoc, insertDivider, type WaveDoc } from './model'
import { groupRows } from './groups'
import { chipInsertSlot, slotAroundRows } from './rowops'

/** sig0..sig4 with sig1+sig2 grouped as g1 */
function grouped(): WaveDoc {
  const d0: WaveDoc = { ...createDoc(), cycles: 4 }
  return groupRows(d0, d0.domains[0]!.id, 1, 2, 'G', 'g1').doc
}
const dom = (d: WaveDoc) => d.domains[0]!
const idOf = (d: WaveDoc, name: string) => dom(d).rows.find((r) => r.name === name)!.id
const kinds = (d: WaveDoc) => dom(d).rows.map((r) => (r.kind === 'divider' ? '|' : r.name))

describe('where a divider goes', () => {
  it('inserts at the index it is given, including the end of the domain', () => {
    const doc = grouped()
    const end = insertDivider(doc, dom(doc).id, dom(doc).rows.length, 'solid', 'dv')
    expect(kinds(end.doc)).toEqual(['sig0', 'sig1', 'sig2', 'sig3', 'sig4', '|'])
    const top = insertDivider(doc, dom(doc).id, 0, 'solid', 'dv')
    expect(kinds(top.doc)[0]).toBe('|')
  })

  it('stays in a group only when placed between its rows', () => {
    const doc = grouped()
    const inside = insertDivider(doc, dom(doc).id, 2, 'solid', 'dv').doc
    expect(dom(inside).rows[2]!.group).toBe('g1')
    const after = insertDivider(doc, dom(doc).id, 3, 'solid', 'dv', null).doc
    expect(dom(after).rows[3]!.group ?? null).toBe(null)
  })

  it('puts the chip divider after the lowest picked row, whatever the pick order', () => {
    const doc = grouped()
    const slot = chipInsertSlot(doc, [idOf(doc, 'sig3'), idOf(doc, 'sig1')], null)!
    expect(slot.index).toBe(4)
    expect(chipInsertSlot(doc, [], null)!.index).toBe(dom(doc).rows.length)
    expect(chipInsertSlot(doc, [], { domainId: dom(doc).id, r0: 3, r1: 1 })!.index).toBe(4)
  })

  it('numbers above and below from the top and bottom of the picked rows', () => {
    const doc = grouped()
    const ids = [idOf(doc, 'sig4'), idOf(doc, 'sig0')]
    expect(slotAroundRows(doc, ids, 'above')).toMatchObject({ index: 0 })
    expect(slotAroundRows(doc, ids, 'below')).toMatchObject({ index: 5 })
    expect(slotAroundRows(doc, [idOf(doc, 'sig2')], 'below')).toMatchObject({ index: 3, group: 'g1' })
  })
})
