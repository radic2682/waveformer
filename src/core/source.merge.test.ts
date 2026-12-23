import { describe, expect, it } from 'vitest'
import { addDim } from './annotations'
import { addGap } from './gaps'
import { groupRows } from './groups'
import { type WaveDoc, addArrow, createDoc, insertDivider, insertRow, setClockRow, setDivider, setRange, setRowShift } from './model'
import { parseSource, sourceText } from './source'

function sample(): WaveDoc {
  let doc: WaveDoc = { ...createDoc(), cycles: 8 }
  const [a, b] = doc.domains[0]!.rows
  doc = setRange(doc, a!.id, 4, 8, '1')
  doc = setRange(doc, b!.id, 6, 10, '1')
  return doc
}
const d0 = (doc: WaveDoc) => doc.domains[0]!
const edit = (doc: WaveDoc, showExt: boolean, fn: (text: string) => string) => {
  const before = sourceText(doc, showExt)
  const after = fn(before)
  expect(after).not.toBe(before)
  const r = parseSource(after, doc, showExt)
  if (!r.ok) throw new Error(r.message)
  return r.doc
}
/** change the wave of sig4 */
const touch = (text: string) => text.replace(/("name":"sig4","wave":")0/, '$11')

describe('editing the source text keeps what the text cannot express', () => {
  it('keeps divider titles, styles and height', () => {
    let doc = sample()
    const made = insertDivider(doc, d0(doc).id, 1, 'title')
    doc = setDivider(made.doc, made.rowId, { label: 'Handshake', height: 'large' })
    const next = edit(doc, false, touch)
    expect(d0(next).rows[1]).toEqual(d0(doc).rows[1])
  })

  it('drops the row shift when phase is removed', () => {
    const base = sample()
    const shifted = setRowShift(base, [d0(base).rows[0]!.id], 1)
    const next = edit(shifted, false, (t) => t.replace(/,"phase":-1/, ''))
    expect(d0(next).rows[0]!.shift).toBeUndefined()
  })

  it('ungroups when the last group array is removed, and keeps the group id while it stays', () => {
    const base = sample()
    const doc = groupRows(base, d0(base).id, 0, 1, 'bus side').doc
    const kept = edit(doc, false, touch)
    expect(d0(kept).groups).toEqual(d0(doc).groups)
    const next = edit(doc, false, (t) => t.replace(/\["bus side",\s*/, '').replace(/(\{"name":"sig1"[^}]*\})\s*\]/, '$1'))
    expect(d0(next).groups).toBeUndefined()
    expect(d0(next).rows.every((r) => !r.group)).toBe(true)
  })

  it('keeps arrow bends, a falling-edge end, dimension names and a gap the text cannot write', () => {
    let doc = sample()
    const [a, b] = d0(doc).rows
    doc = addArrow(doc, { rowId: `clk:${d0(doc).id}`, b: 3 }, { rowId: b!.id, b: 6 }, 'a1').doc
    doc = { ...doc, arrows: doc.arrows.map((x) => ({ ...x, bend: { u: 0.1, v: 0.2 } })) }
    doc = addDim(doc, { rowId: a!.id, b: 4 }, { rowId: b!.id, b: 6 }, 'n1', 'below').doc
    doc = { ...doc, dims: doc.dims!.map((x) => ({ ...x, name: 'setup' })) }
    doc = addGap(doc, d0(doc).id, 8, a!.id, 'g1') // boundary 8 is a changing character of sig0
    const next = edit(doc, false, touch)
    expect(next.arrows).toEqual(doc.arrows)
    expect(next.dims).toEqual(doc.dims)
    expect(d0(next).gaps).toEqual(d0(doc).gaps)
  })

  it('keeps a clock row that is written out as values', () => {
    let doc = sample()
    const made = insertRow(doc, d0(doc).id, 5, 'clock')
    doc = setClockRow(made.doc, made.rowId, { div: 2, gates: [[2, 4]] })
    const next = edit(doc, false, touch)
    expect(d0(next).rows[5]).toEqual(d0(doc).rows[5])
  })
})

describe('editing the source text follows what it can express', () => {
  const withDim = () => {
    const doc = sample()
    const [a, b] = d0(doc).rows
    return addDim(doc, { rowId: a!.id, b: 4 }, { rowId: b!.id, b: 6 }, 'n1').doc
  }

  it('renames and deletes a timing dimension', () => {
    const renamed = edit(withDim(), false, (t) => t.replace('<->b 10 ns', '<->b hold 10 ns'))
    expect(renamed.dims).toEqual([{ ...withDim().dims![0]!, id: 'n1', from: renamed.dims![0]!.from, to: renamed.dims![0]!.to, name: 'hold' }])
    const gone = edit(withDim(), false, (t) => t.replace(/"edge": \[[^\]]*\],\n/, ''))
    expect(gone.dims).toBeUndefined()
  })

  it('takes edits of the visible waveformer block', () => {
    const next = edit(withDim(), true, (t) => t.replace('"name":"","override":null', '"name":"hold","override":null'))
    expect(next.dims![0]!.name).toBe('hold')
    const wide = edit(sample(), true, (t) => t.replace('"cycles":8', '"cycles":8,"nameWidth":300'))
    expect(wide.nameWidth).toBe(300)
  })
})
