import { describe, expect, it } from 'vitest'
import { type WaveDoc, addDomain, createDoc, setRange, setRowKind, slotCount } from './model'
import { copyRows, copySelection, makeSelection, pasteClip, pasteRows, setSelectionValue } from './selection'

function base(): { doc: WaveDoc; d: string; ids: string[] } {
  let doc = createDoc()
  const d = doc.domains[0]!.id
  const ids = doc.domains[0]!.rows.map((r) => r.id)
  doc = setRange(doc, ids[0]!, 0, 4, '1')
  doc = setRowKind(doc, ids[1]!, 'bus')
  doc = setRange(doc, ids[1]!, 0, 4, 'A5')
  return { doc, d, ids }
}
const vals = (doc: WaveDoc, i: number, n = 12) => doc.domains[0]!.rows[i]!.values.slice(0, n).join(',')

describe('paste placement', () => {
  it('overwrites from the cursor cell', () => {
    const { doc, d } = base()
    const clip = copySelection(doc, makeSelection(d, { row: 0, slot: 0 }, { row: 0, slot: 3 }, 'half', 48))!
    const out = pasteClip(doc, d, 2, 6, clip)
    expect(out.sel).toEqual({ domainId: d, r0: 2, r1: 2, s0: 6, s1: 10 })
    expect(vals(out.doc, 2, 12)).toBe('0,0,0,0,0,0,1,1,1,1,0,0')
  })

  it('goes down as many rows as the clip has', () => {
    const { doc, d } = base()
    const clip = copySelection(doc, makeSelection(d, { row: 0, slot: 0 }, { row: 0, slot: 1 }, 'half', 48))!
    const two = { ...clip, rows: [clip.rows[0]!, clip.rows[0]!] }
    const out = pasteClip(doc, d, 2, 0, two)
    expect(out.sel).toMatchObject({ r0: 2, r1: 3 })
    expect(vals(out.doc, 3, 3)).toBe('1,1,0')
  })

  it('inserts and shifts later cells right, keeping the row length', () => {
    let { doc, d, ids } = base()
    doc = setRange(doc, ids[2]!, 4, 6, '1')
    const clip = copySelection(doc, makeSelection(d, { row: 0, slot: 0 }, { row: 0, slot: 1 }, 'half', 48))!
    const out = pasteClip(doc, d, 2, 2, clip, 'insert')
    expect(vals(out.doc, 2, 10)).toBe('0,0,1,1,0,0,1,1,0,0')
    expect(out.doc.domains[0]!.rows[2]!.values).toHaveLength(doc.domains[0]!.rows[2]!.values.length)
    // later cells pushed past the end are cut
    const last = pasteClip(doc, d, 2, 46, clip, 'insert')
    expect(last.doc.domains[0]!.rows[2]!.values).toHaveLength(48)
  })
})

describe('paste conversion', () => {
  it('lets bit values into a bus row as 0/1 values', () => {
    const { doc, d } = base()
    const clip = copySelection(doc, makeSelection(d, { row: 0, slot: 0 }, { row: 0, slot: 1 }, 'half', 48))!
    const out = pasteClip(doc, d, 1, 8, clip)
    expect(out.refused).toBeUndefined()
    expect(vals(out.doc, 1, 10).split(',').slice(8)).toEqual(['1', '1'])
  })

  it('refuses a bus value into a bit row and leaves the document alone', () => {
    const { doc, d } = base()
    const clip = copySelection(doc, makeSelection(d, { row: 1, slot: 0 }, { row: 1, slot: 1 }, 'half', 48))!
    const out = pasteClip(doc, d, 2, 0, clip)
    expect(out.refused).toBe('busToBit')
    expect(out.sel).toBeNull()
    expect(out.doc).toBe(doc)
    // bus into bus is fine
    expect(pasteClip(doc, d, 1, 10, clip).refused).toBeUndefined()
  })

  it('pastes by cycle into another clock domain', () => {
    let { doc, d } = base()
    doc = addDomain(doc)
    const other = doc.domains[1]!
    const clip = copySelection(doc, makeSelection(d, { row: 0, slot: 0 }, { row: 0, slot: 3 }, 'half', 48))!
    expect(clip.width).toBe(4)
    const out = pasteClip(doc, other.id, 0, 2, clip)
    expect(out.sel).toEqual({ domainId: other.id, r0: 0, r1: 0, s0: 2, s1: 2 + Math.min(4, slotCount(doc, other) - 2) })
    expect(out.doc.domains[1]!.rows[0]!.values.slice(2, 6).join('')).toBe('1111')
  })
})

describe('whole-row clips', () => {
  it('copies rows with their names and pastes them as new rows below', () => {
    const { doc, d, ids } = base()
    const clip = copyRows(doc, [ids[1]!, ids[0]!])!
    expect(clip.whole!.map((r) => r.name)).toEqual(['sig0', 'sig1'])
    const out = pasteRows(doc, d, 3, clip, ['n1', 'n2'])
    const rows = out.doc.domains[0]!.rows
    expect(rows).toHaveLength(7)
    expect(out.ids).toEqual(['n1', 'n2'])
    expect(rows[3]!.id).toBe('n1')
    expect(rows[3]!.name).toBe('sig0_2')
    expect(rows[4]!.kind).toBe('bus')
    expect(rows[4]!.values.slice(0, 4)).toEqual(['A5', 'A5', 'A5', 'A5'])
    expect(rows[5]!.name).toBe('sig3')
  })

  it('resizes values to the destination domain', () => {
    let { doc, ids } = base()
    doc = addDomain(doc)
    const clip = copyRows(doc, [ids[0]!])!
    const dest = doc.domains[1]!
    const out = pasteRows(doc, dest.id, dest.rows.length, clip, ['z'])
    expect(out.doc.domains[1]!.rows.at(-1)!.values).toHaveLength(slotCount(doc, dest))
  })
})

describe('setting values on cells', () => {
  it('sets bit rows to 0/1/x/z and bus rows to text', () => {
    const { doc, d } = base()
    const sel = makeSelection(d, { row: 0, slot: 0 }, { row: 1, slot: 1 }, 'half', 48)
    const out = setSelectionValue(doc, sel, 'z')
    expect(vals(out, 0, 3)).toBe('z,z,1')
    expect(vals(out, 1, 3)).toBe('z,z,A5')
    const text = setSelectionValue(doc, sel, '7F')
    expect(vals(text, 0, 3)).toBe('1,1,1')
    expect(vals(text, 1, 3)).toBe('7F,7F,A5')
  })
})
