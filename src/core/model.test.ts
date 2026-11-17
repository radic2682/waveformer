import { describe, expect, it } from 'vitest'
import {
  addArrow,
  addDomain,
  clockRowId,
  createDoc,
  deleteDomain,
  deleteRow,
  grainRange,
  moveRow,
  rowValues,
  setDomainClock,
  setRange,
  setRowKind,
  slotCount,
  transitions,
} from './model'
import { allAnchors, bitShape, busShape, busSlopeOf, clockPath, layoutDoc } from './geometry'

describe('model', () => {
  it('starts with one domain and 5 rows', () => {
    const doc = createDoc()
    expect(doc.domains).toHaveLength(1)
    expect(doc.domains[0]!.rows).toHaveLength(5)
    expect(slotCount(doc, doc.domains[0]!)).toBe(doc.cycles * 2)
  })

  it('grainRange covers a full cycle in 1T mode', () => {
    expect(grainRange(5, 'full')).toEqual([4, 6])
    expect(grainRange(5, 'half')).toEqual([5, 6])
  })

  it('setRange is immutable and returns same doc for no-op', () => {
    const doc = createDoc()
    const row = doc.domains[0]!.rows[0]!
    expect(setRange(doc, row.id, 0, 2, '0')).toBe(doc)
    const next = setRange(doc, row.id, 2, 4, '1')
    expect(next).not.toBe(doc)
    expect(row.values[2]).toBe('0')
    expect(rowValues(next.domains[0]!.rows[0]!, 6)).toEqual(['0', '0', '1', '1', '0', '0'])
    expect(transitions(rowValues(next.domains[0]!.rows[0]!, 6))).toEqual([2, 4])
  })

  it('values beyond stored length continue the last value', () => {
    const doc = createDoc()
    const row = { ...doc.domains[0]!.rows[0]!, values: ['1'] }
    expect(rowValues(row, 3)).toEqual(['1', '1', '1'])
  })

  it('moveRow reorders within a domain', () => {
    const doc = createDoc()
    const ids = doc.domains[0]!.rows.map((r) => r.id)
    const next = moveRow(doc, ids[0]!, 3)
    expect(next.domains[0]!.rows.map((r) => r.id)).toEqual([ids[1], ids[2], ids[0], ids[3], ids[4]])
  })

  it('deleting a row drops its arrows', () => {
    let doc = createDoc()
    const [a, b] = doc.domains[0]!.rows
    doc = addArrow(doc, { rowId: a!.id, b: 2 }, { rowId: b!.id, b: 4 }).doc
    expect(deleteRow(doc, a!.id).arrows).toHaveLength(0)
  })

  it('addDomain / deleteDomain keep duration', () => {
    let doc = addDomain(createDoc())
    expect(doc.domains).toHaveLength(2)
    const second = doc.domains[1]!
    expect(slotCount(doc, second)).toBe(doc.cycles) // 두 배 주기 → 반주기 칸 수가 절반
    doc = deleteDomain(doc, doc.domains[0]!.id)
    expect(doc.domains).toHaveLength(1)
    expect(doc.cycles).toBe(12)
  })

  it('async domain has no clock row and drops clock arrows', () => {
    let doc = createDoc()
    const d = doc.domains[0]!
    const row = d.rows[0]!
    doc = addArrow(doc, { rowId: clockRowId(d.id), b: 2 }, { rowId: row.id, b: 2 }).doc
    doc = setDomainClock(doc, d.id, false)
    expect(doc.arrows).toHaveLength(0)
    const layout = layoutDoc(doc, 40)
    expect(layout.items.some((it) => it.kind === 'clock')).toBe(false)
    expect(layout.bands[0]!.rowsY).toBe(layout.bands[0]!.y0)
    expect(setDomainClock(doc, d.id, true).domains[0]!.clock).toBe(true)
  })

  it('bit ↔ bus conversion keeps meaning', () => {
    let doc = createDoc()
    const id = doc.domains[0]!.rows[0]!.id
    doc = setRange(doc, id, 0, 2, '1')
    doc = setRowKind(doc, id, 'bus')
    doc = setRange(doc, id, 2, 4, 'A5')
    doc = setRange(doc, id, 4, 6, '00')
    doc = setRowKind(doc, id, 'bit')
    expect(rowValues(doc.domains[0]!.rows[0]!, 7)).toEqual(['1', '1', '1', '1', '0', '0', '0'])
  })
})

describe('geometry', () => {
  it('draws a bit wave with transitions and hatches for X', () => {
    const s = bitShape(['0', '0', '1', 'x'], 20, 10, 30, 'slope')
    expect(s.d).toContain('M0 30H42.4')
    expect(s.hatches).toHaveLength(1)
  })

  it('keeps data stable through the clock edge (transition starts after it)', () => {
    const slotW = 24
    const s = bitShape(['0', '0', '1', '1'], slotW, 10, 30, 'slope')
    // 경계 b=2 의 rising edge 는 x=48. 전이(대각선)는 그 뒤에서 시작해야 한다.
    const m = /M([\d.]+) 30L([\d.]+) 10/.exec(s.d)!
    expect(Number(m[1])).toBeGreaterThan(2 * slotW)
    const bus = busShape(['A', 'A', 'B', 'B'], slotW, 10, 30, 'slope')
    expect(bus[0]!.d).not.toContain(`H${2 * slotW}L`)
    expect(Number(/L([\d.]+) 20/.exec(bus[0]!.d)![1])).toBeGreaterThan(2 * slotW + busSlopeOf(slotW) - 0.01)
  })

  it('square style switches exactly on the clock edge', () => {
    const s = bitShape(['0', '0', '1', '1'], 24, 10, 30)
    expect(s.d).toBe('M0 30H48M48 30L48 10M48 10H96')
    const bus = busShape(['A', 'A', 'B', 'B'], 24, 10, 30)
    // Buses are pointed hexagons in square style too; the point sits on the clock edge.
    expect(bus[0]!.d).toBe('M0 10L44 10L48 20L44 30L0 30Z')
    let doc = createDoc()
    const id = doc.domains[0]!.rows[0]!.id
    doc = setRange(doc, id, 4, 6, '1')
    expect(allAnchors(layoutDoc(doc, 40)).filter((a) => a.rowId === id).map((a) => a.x)).toEqual([80, 120])
  })

  it('bus segments merge equal values', () => {
    const segs = busShape(['A5', 'A5', 'z', '3C'], 20, 10, 30)
    expect(segs.map((s) => s.kind)).toEqual(['data', 'z', 'data'])
    expect(segs[0]!.text).toBe('A5')
  })

  it('clock path alternates', () => {
    expect(clockPath(3, 10, 0, 20)).toBe('M0 20V0H10V20H20V0H30')
  })

  it('anchors include every clock boundary and signal transitions', () => {
    let doc = createDoc()
    const id = doc.domains[0]!.rows[0]!.id
    doc = setRange(doc, id, 4, 6, '1')
    const anchors = allAnchors(layoutDoc(doc, 40))
    expect(anchors.filter((a) => a.rowId === id).map((a) => a.b)).toEqual([4, 6])
    expect(anchors.filter((a) => a.rowId.startsWith('clk:'))).toHaveLength(doc.cycles * 2)
  })
})
