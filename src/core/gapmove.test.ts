import { describe, expect, it } from 'vitest'
import { addGap, moveGap, removeGapById } from './gaps'
import { type WaveDoc, createDoc } from './model'

function base(): WaveDoc {
  return { ...createDoc(), cycles: 12 }
}

describe('moving and deleting gaps', () => {
  it('moves a row gap to another boundary and keeps its id', () => {
    let doc = base()
    const dom = doc.domains[0]!
    const row = dom.rows[0]!.id
    doc = addGap(doc, dom.id, 8, row, 'g1')
    const moved = moveGap(doc, dom.id, 'g1', 12)
    expect(moved.domains[0]!.gaps).toEqual([{ id: 'g1', b: 12, row }])
    // the original document is untouched
    expect(doc.domains[0]!.gaps![0]!.b).toBe(8)
  })

  it('refuses invalid or occupied targets', () => {
    let doc = base()
    const dom = doc.domains[0]!
    const row = dom.rows[0]!.id
    doc = addGap(doc, dom.id, 8, row, 'g1')
    doc = addGap(doc, dom.id, 12, row, 'g2')
    expect(moveGap(doc, dom.id, 'g1', 12)).toBe(doc)
    expect(moveGap(doc, dom.id, 'g1', 0)).toBe(doc)
    expect(moveGap(doc, dom.id, 'g1', 999)).toBe(doc)
    expect(moveGap(doc, dom.id, 'g1', 8)).toBe(doc)
    expect(moveGap(doc, dom.id, 'nope', 4)).toBe(doc)
  })

  it('moves a whole-domain gap over a row gap and the domain gap wins', () => {
    let doc = base()
    const dom = doc.domains[0]!
    doc = addGap(doc, dom.id, 8, dom.rows[0]!.id, 'row')
    doc = addGap(doc, dom.id, 4, null, 'dom')
    const moved = moveGap(doc, dom.id, 'dom', 8)
    expect(moved.domains[0]!.gaps).toEqual([{ id: 'dom', b: 8, row: null }])
  })

  it('deletes a gap by id and drops the empty list', () => {
    let doc = base()
    const dom = doc.domains[0]!
    doc = addGap(doc, dom.id, 8, null, 'g1')
    doc = addGap(doc, dom.id, 4, dom.rows[0]!.id, 'g2')
    const one = removeGapById(doc, dom.id, 'g1')
    expect(one.domains[0]!.gaps).toEqual([{ id: 'g2', b: 4, row: dom.rows[0]!.id }])
    expect(removeGapById(one, dom.id, 'g2').domains[0]!.gaps).toBeUndefined()
    expect(removeGapById(doc, dom.id, 'missing')).toBe(doc)
  })
})
