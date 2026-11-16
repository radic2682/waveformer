import { describe, expect, it } from 'vitest'
import { createDoc, type WaveDoc } from './model'
import { groupRows, groupSpan, validateGroups } from './groups'
import { deleteRows, duplicateRows, moveRowsBy } from './rowops'

/** sig0..sig4 with sig1+sig2 grouped as g1 */
function grouped(): WaveDoc {
  const d0: WaveDoc = { ...createDoc(), cycles: 4 }
  return groupRows(d0, d0.domains[0]!.id, 1, 2, 'G', 'g1').doc
}
const dom = (d: WaveDoc) => d.domains[0]!
const names = (d: WaveDoc) => dom(d).rows.map((r) => r.name)
const idOf = (d: WaveDoc, name: string) => dom(d).rows.find((r) => r.name === name)!.id
const groupOf = (d: WaveDoc, name: string) => dom(d).rows.find((r) => r.name === name)!.group ?? null

describe('row operations keep groups valid', () => {
  it('duplicates a grouped row into the same group', () => {
    const doc = grouped()
    const { doc: out } = duplicateRows(doc, [idOf(doc, 'sig2')], ['n1'])
    expect(names(out)).toEqual(['sig0', 'sig1', 'sig2', 'sig2_2', 'sig3', 'sig4'])
    expect(groupOf(out, 'sig2_2')).toBe('g1')
    expect(validateGroups(dom(out))).toBe(true)
    expect(groupSpan(dom(out), 'g1')).toEqual({ first: 1, last: 3 })
  })

  it('duplicating rows from different groups never splits a group', () => {
    const doc = grouped()
    // sig1 is in g1, sig4 is outside: the copies land after sig4, outside the group
    const { doc: out } = duplicateRows(doc, [idOf(doc, 'sig1'), idOf(doc, 'sig4')], ['a', 'b'])
    expect(validateGroups(dom(out))).toBe(true)
    expect(groupSpan(dom(out), 'g1')).toEqual({ first: 1, last: 2 })
    expect(groupOf(out, 'sig1_2')).toBeNull()
  })

  it('removes a group when all of its rows are deleted, and keeps it when some remain', () => {
    const doc = grouped()
    const some = deleteRows(doc, [idOf(doc, 'sig1')])
    expect(dom(some).groups).toHaveLength(1)
    expect(groupSpan(dom(some), 'g1')).toEqual({ first: 1, last: 1 })
    const all = deleteRows(doc, [idOf(doc, 'sig1'), idOf(doc, 'sig2')])
    expect(dom(all).groups ?? []).toHaveLength(0)
    expect(names(all)).toEqual(['sig0', 'sig3', 'sig4'])
  })

  it('deleting rows also deletes the dimensions on them', () => {
    const doc = grouped()
    const a = idOf(doc, 'sig0')
    const b = idOf(doc, 'sig3')
    const withDims: WaveDoc = {
      ...doc,
      dims: [
        { id: 'd1', from: { rowId: a, b: 0 }, to: { rowId: b, b: 2 }, name: '', override: null, side: 'above' },
        { id: 'd2', from: { rowId: b, b: 0 }, to: { rowId: b, b: 2 }, name: '', override: null, side: 'above' },
      ],
    }
    expect(deleteRows(withDims, [a]).dims?.map((d) => d.id)).toEqual(['d2'])
  })

  it('moves a row out of a group at the group edge and into it from outside', () => {
    const doc = grouped()
    // sig1 is the first row of the group; moving it up leaves the group
    const up = moveRowsBy(doc, [idOf(doc, 'sig1')], -1)
    expect(names(up)).toEqual(['sig1', 'sig0', 'sig2', 'sig3', 'sig4'])
    expect(validateGroups(dom(up))).toBe(true)
    expect(groupOf(up, 'sig1')).toBeNull()
    expect(groupSpan(dom(up), 'g1')).toEqual({ first: 2, last: 2 })
    // sig0 moving down lands between two rows of the group, so it joins it
    const down = moveRowsBy(doc, [idOf(doc, 'sig0')], 1)
    expect(names(down)).toEqual(['sig1', 'sig0', 'sig2', 'sig3', 'sig4'])
    expect(groupOf(down, 'sig0')).toBe('g1')
    expect(validateGroups(dom(down))).toBe(true)
  })

  it('moving a block of rows inside a group keeps the group intact', () => {
    const doc = grouped()
    const out = moveRowsBy(doc, [idOf(doc, 'sig2')], -1)
    expect(names(out)).toEqual(['sig0', 'sig2', 'sig1', 'sig3', 'sig4'])
    expect(groupSpan(dom(out), 'g1')).toEqual({ first: 1, last: 2 })
    expect(groupOf(out, 'sig2')).toBe('g1')
  })

  it('stacked picked rows still stop at the edges, groups or not', () => {
    const doc = grouped()
    const top = [idOf(doc, 'sig0'), idOf(doc, 'sig1')]
    expect(moveRowsBy(doc, top, -1)).toBe(doc)
  })
})
