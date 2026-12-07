import { describe, expect, it } from 'vitest'
import { type WaveDoc, createDoc, setRange, setRowKind, slotCount } from './model'
import { createSegment, moveSegments, nextBoundary, resizeSegment, segmentAt, segmentAtBy, segmentExists, segmentRuns } from './segments'

/** 버스 행 하나(id 'b') 두 개('b', 'c')와 신호 행이 든 문서. 칸 값은 문자로 쉽게 읽는다. */
function busDoc(): { doc: WaveDoc; d: string; b: string; c: string } {
  let doc = createDoc()
  const d = doc.domains[0]!.id
  const [r0, r1] = doc.domains[0]!.rows
  doc = setRowKind(doc, r0!.id, 'bus')
  doc = setRowKind(doc, r1!.id, 'bus')
  doc = setRange(doc, r0!.id, 2, 6, 'A')
  doc = setRange(doc, r0!.id, 6, 8, 'B')
  doc = setRange(doc, r0!.id, 12, 14, 'C')
  return { doc, d, b: r0!.id, c: r1!.id }
}
const text = (doc: WaveDoc, id: string, n = 20) =>
  doc.domains[0]!.rows
    .find((r) => r.id === id)!
    .values.slice(0, n)
    .map((v) => (v === 'x' ? '.' : v))
    .join('')

describe('segment runs', () => {
  it('lists non-empty runs and finds the one under a slot', () => {
    const { doc, b } = busDoc()
    const row = doc.domains[0]!.rows.find((r) => r.id === b)!
    expect(segmentRuns(row.values, 20)).toEqual([
      { start: 2, end: 6, value: 'A' },
      { start: 6, end: 8, value: 'B' },
      { start: 12, end: 14, value: 'C' },
    ])
    expect(segmentAt(row.values, 4)).toEqual({ start: 2, end: 6, value: 'A' })
    expect(segmentAt(row.values, 0)).toBeNull()
    expect(segmentExists(doc, { rowId: b, start: 2, end: 6 })).toBe(true)
    expect(segmentExists(doc, { rowId: b, start: 2, end: 7 })).toBe(false)
  })

  it('jumps to the next segment edge', () => {
    const { doc, b } = busDoc()
    const v = doc.domains[0]!.rows.find((r) => r.id === b)!.values
    expect(nextBoundary(v, 0, 1)).toBe(2)
    expect(nextBoundary(v, 2, 1)).toBe(6)
    expect(nextBoundary(v, 6, -1)).toBe(2)
  })
})

describe('moving segments', () => {
  it('overwrites only the covered part and keeps the trimmed remainder of the other segment', () => {
    const { doc, d, b } = busDoc()
    // C (12..14) moves left by 3 onto the tail of B (6..8)... use A: move A(2..6) right by 4 onto B(6..8)
    const r = moveSegments(doc, d, [{ rowId: b, start: 2, end: 6 }], 4, 0)
    // A now covers 6..10 and B (6..8) is fully covered; the source 2..6 is empty
    expect(text(r.doc, b)).toBe('......AAAA..CC......')
    expect(r.items).toEqual([{ rowId: b, start: 6, end: 10 }])
  })

  it('trims the other segment when only partly covered', () => {
    const { doc, d, b } = busDoc()
    // B (6..8) moves left by 1 over the tail of A (2..6): covers slot 5 only
    const r = moveSegments(doc, d, [{ rowId: b, start: 6, end: 8 }], -1, 0)
    expect(text(r.doc, b)).toBe('..AAABB...' + '..CC......')
    expect(segmentRuns(r.doc.domains[0]!.rows.find((x) => x.id === b)!.values, 20).map((s) => [s.start, s.end, s.value])).toEqual([
      [2, 5, 'A'],
      [5, 7, 'B'],
      [12, 14, 'C'],
    ])
  })

  it('inserts instead of overwriting and shifts later cells right (Alt on drop)', () => {
    const { doc, d, b } = busDoc()
    const r = moveSegments(doc, d, [{ rowId: b, start: 12, end: 14 }], -10, 0, 'insert')
    // C leaves 12..14, then is inserted at 2: A and B shift right by 2, the old gap stays
    expect(text(r.doc, b)).toBe('..CCAAAABB......' + '....')
    expect(r.items).toEqual([{ rowId: b, start: 2, end: 4 }])
    expect(r.doc.domains[0]!.rows.find((x) => x.id === b)!.values).toHaveLength(slotCount(doc, doc.domains[0]!))
  })

  it('clamps at the document edges and is a no-op without movement', () => {
    const { doc, d, b } = busDoc()
    expect(moveSegments(doc, d, [{ rowId: b, start: 2, end: 6 }], 0, 0).doc).toBe(doc)
    const r = moveSegments(doc, d, [{ rowId: b, start: 2, end: 6 }], -50, 0)
    expect(r.items[0]).toEqual({ rowId: b, start: 0, end: 4 })
  })

  it('moves a segment to another bus row, and keeps the row for a signal row', () => {
    const { doc, d, b, c } = busDoc()
    const down = moveSegments(doc, d, [{ rowId: b, start: 2, end: 6 }], 0, 1)
    expect(text(down.doc, c)).toBe('..AAAA..............')
    expect(text(down.doc, b)).toBe('......BB....CC......')
    // row 2 is a signal row: the segment stays in its row
    const toBit = moveSegments(doc, d, [{ rowId: c, start: 2, end: 2 + 1 }], 0, 1)
    expect(toBit.doc).toBe(doc)
  })

  it('moves several segments together', () => {
    const { doc, d, b } = busDoc()
    const r = moveSegments(doc, d, [{ rowId: b, start: 2, end: 6 }, { rowId: b, start: 12, end: 14 }], 2, 0)
    expect(text(r.doc, b)).toBe('....AAAA......CC....')
    expect(r.items.map((i) => [i.start, i.end])).toEqual([[4, 8], [14, 16]])
  })
})

describe('resizing and creating segments', () => {
  it('grows over a neighbour (overwrite) and shrinks leaving empty cells', () => {
    const { doc, b } = busDoc()
    const grow = resizeSegment(doc, { rowId: b, start: 2, end: 6 }, 'end', 7)
    expect(text(grow.doc, b)).toBe('..AAAAAB..' + '..CC......')
    expect(grow.item).toEqual({ rowId: b, start: 2, end: 7 })
    const shrink = resizeSegment(doc, { rowId: b, start: 2, end: 6 }, 'start', 4)
    expect(text(shrink.doc, b)).toBe('....AABB..' + '..CC......')
    expect(resizeSegment(doc, { rowId: b, start: 2, end: 6 }, 'end', 2).item.end).toBe(3)
  })

  it('inserts when growing the right end with Alt', () => {
    const { doc, b } = busDoc()
    const r = resizeSegment(doc, { rowId: b, start: 2, end: 6 }, 'end', 8, 'insert')
    expect(text(r.doc, b)).toBe('..AAAAAABB....CC....')
  })

  it('creates a segment on empty cells and respects bounds', () => {
    const { doc, b } = busDoc()
    const r = createSegment(doc, b, 8, 11, 'D')
    expect(text(r.doc, b)).toBe('..AAAABBDDD.CC......')
    expect(r.item).toEqual({ rowId: b, start: 8, end: 11 })
    const over = createSegment(doc, b, 3, 7, 'E')
    expect(text(over.doc, b)).toBe('..AEEEEB..' + '..CC......')
    const ins = createSegment(doc, b, 8, 10, 'F', 'insert')
    expect(text(ins.doc, b)).toBe('..AAAABBFF' + '....CC....')
    expect(createSegment(doc, b, 5, 5, 'Z').item).toBeNull()
  })
})

describe('segmentAtBy', () => {
  it('finds the same run as segmentAt without an expanded array', () => {
    const values = ['', '', 'A', 'A', 'A', 'A', '', 'B']
    for (let slot = -1; slot <= 9; slot += 1) {
      expect(segmentAtBy((i) => values[i], values.length, slot, '', [4])).toEqual(segmentAt(values, slot, '', [4]))
    }
  })
})
