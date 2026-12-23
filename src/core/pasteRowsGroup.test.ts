import { describe, expect, it } from 'vitest'
import { validateGroups } from './groups'
import { type SignalRow, type WaveDoc, createDoc, newRow } from './model'
import { copyRows, pasteRows } from './selection'

function nested(): WaveDoc {
  const doc = createDoc()
  const row = (id: string, group: string | null): SignalRow => ({ ...newRow('bit', id, 20), id, group })
  const rows = [row('a', 'outer'), row('b', 'inner'), row('c', 'outer'), row('d', null)]
  const groups = [
    { id: 'outer', name: 'Outer', collapsed: false, parent: null },
    { id: 'inner', name: 'Inner', collapsed: false, parent: 'outer' },
  ]
  return { ...doc, domains: [{ ...doc.domains[0]!, rows, groups }] }
}

describe('pasting whole rows next to groups', () => {
  const doc = nested()
  const clip = copyRows(doc, ['d'])!
  const cases: [number, string | null][] = [
    [0, null],
    [1, 'outer'],
    [2, 'outer'],
    [3, null],
    [4, null],
  ]
  it.each(cases)('at row %i the new row joins %s', (index, group) => {
    const out = pasteRows(doc, doc.domains[0]!.id, index, clip, ['new']).doc.domains[0]!
    expect(out.rows[index]!.id).toBe('new')
    expect(out.rows[index]!.group ?? null).toBe(group)
    expect(validateGroups(out)).toBe(true)
  })
})
