import { describe, expect, it } from 'vitest'
import { createDoc, setRowKind } from '../../core/model'
import { deriveSelectionInfo, sameSelectionInfo } from './selectionInfo'

function setup() {
  let doc = createDoc()
  const rows = doc.domains[0]!.rows
  doc = setRowKind(doc, rows[1]!.id, 'bus')
  const d = doc.domains[0]!.id
  return { doc, d, ids: doc.domains[0]!.rows.map((r) => r.id) }
}
const none = { cursorDomainId: null, sel: null, segs: null, rowIds: [], arrowId: null, dimId: null }

describe('selection info', () => {
  it('is none, carrying the cursor domain', () => {
    const { doc, d } = setup()
    expect(deriveSelectionInfo({ doc, ...none })).toEqual({ kind: 'none', domainId: null })
    expect(deriveSelectionInfo({ doc, ...none, cursorDomainId: d })).toEqual({ kind: 'none', domainId: d })
  })

  it('describes cell ranges with their row kinds', () => {
    const { doc, d, ids } = setup()
    const info = deriveSelectionInfo({ doc, ...none, sel: { domainId: d, r0: 0, r1: 2, s0: 4, s1: 8 } })
    expect(info).toEqual({ kind: 'cells', domainId: d, rowIds: ids.slice(0, 3), s0: 4, s1: 8, rowKinds: ['bit', 'bus', 'bit'] })
  })

  it('describes segments, and segments win over cells and rows', () => {
    const { doc, d, ids } = setup()
    const info = deriveSelectionInfo({
      doc,
      ...none,
      sel: { domainId: d, r0: 0, r1: 0, s0: 0, s1: 2 },
      rowIds: [ids[0]!],
      segs: { domainId: d, items: [{ rowId: ids[1]!, start: 2, end: 6 }] },
    })
    expect(info).toEqual({ kind: 'segments', domainId: d, items: [{ rowId: ids[1], start: 2, end: 6 }], rowKind: 'bus' })
  })

  it('falls through rows, arrow, dimension in that order and drops deleted rows', () => {
    const { doc, ids } = setup()
    expect(deriveSelectionInfo({ doc, ...none, rowIds: [ids[0]!, 'gone'], arrowId: 'a', dimId: 'n' })).toEqual({ kind: 'rows', rowIds: [ids[0]] })
    expect(deriveSelectionInfo({ doc, ...none, rowIds: ['gone'], arrowId: 'a', dimId: 'n' })).toEqual({ kind: 'arrow', id: 'a' })
    expect(deriveSelectionInfo({ doc, ...none, dimId: 'n' })).toEqual({ kind: 'dimension', id: 'n' })
  })

  it('compares infos by value', () => {
    expect(sameSelectionInfo({ kind: 'arrow', id: 'a' }, { kind: 'arrow', id: 'a' })).toBe(true)
    expect(sameSelectionInfo({ kind: 'arrow', id: 'a' }, { kind: 'arrow', id: 'b' })).toBe(false)
  })
})
