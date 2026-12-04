import { describe, expect, it } from 'vitest'
import { addArrow, createDoc, setArrowEnds, updateArrow, type WaveDoc } from './model'
import { arrowGeom, arrowHandlePoint, chordVector, defaultBendVec, vectorToChord } from './geometry'
import { parseWaveFile, serializeDoc, toWaveJson } from './wavedrom'

function withArrow(): { doc: WaveDoc; id: string } {
  const base = createDoc()
  const rows = base.domains[0]!.rows
  // sig1 and sig2 need transitions to attach to
  const d = {
    ...base,
    domains: [{ ...base.domains[0]!, rows: rows.map((r, i) => (i < 3 ? { ...r, values: r.values.map((_, k) => (k >= 4 + i * 2 ? '1' : '0')) } : r)) }],
  }
  const r0 = d.domains[0]!.rows
  const a = addArrow(d, { rowId: r0[0]!.id, b: 4 }, { rowId: r0[1]!.id, b: 6 }, 'ar1')
  return { doc: updateArrow(a.doc, 'ar1', { label: 'tx' }), id: 'ar1' }
}

describe('arrow shape', () => {
  it('stores bend and label offset, and clears them again', () => {
    const { doc, id } = withArrow()
    const shaped = updateArrow(doc, id, { bend: { u: 0.1, v: -0.3 }, labelAt: { u: 0.2, v: 0.05 } })
    expect(shaped.arrows[0]).toMatchObject({ bend: { u: 0.1, v: -0.3 }, labelAt: { u: 0.2, v: 0.05 } })
    const cleared = updateArrow(shaped, id, { bend: null, labelAt: null })
    expect(cleared.arrows[0]).not.toHaveProperty('bend')
    expect(cleared.arrows[0]).not.toHaveProperty('labelAt')
    // the same patch twice is no change
    expect(updateArrow(shaped, id, { bend: { u: 0.1, v: -0.3 } })).toBe(shaped)
  })

  it('round-trips through the file and keeps the WaveDrom edge plain', () => {
    const { doc, id } = withArrow()
    const shaped = updateArrow(doc, id, { bend: { u: 0.05, v: 0.4 }, labelAt: { u: -0.1, v: 0.2 } })
    const back = parseWaveFile(serializeDoc(shaped))
    expect(back.arrows[0]).toMatchObject({ label: 'tx', bend: { u: 0.05, v: 0.4 }, labelAt: { u: -0.1, v: 0.2 } })
    const json = toWaveJson(shaped)
    expect(json.edge).toEqual(['a~>b tx'])
    expect(JSON.stringify(json.edge)).not.toContain('bend')
  })

  it('moves an end to another transition and refuses a degenerate or duplicate arrow', () => {
    const { doc, id } = withArrow()
    const r = doc.domains[0]!.rows
    const moved = setArrowEnds(doc, id, { to: { rowId: r[2]!.id, b: 8 } })
    expect(moved.arrows[0]!.to).toEqual({ rowId: r[2]!.id, b: 8 })
    expect(setArrowEnds(doc, id, { to: { rowId: r[0]!.id, b: 4 } })).toBe(doc)
  })

  it('places the curve through the dragged point and keeps it proportional to the chord', () => {
    const p1 = { x: 0, y: 0 }
    const p2 = { x: 200, y: 40 }
    const bend = { u: 0.05, v: 0.25 }
    const g = arrowGeom(p1, p2, true, { bend })
    const want = chordVector(p1, p2, bend)
    const cm = { x: 100, y: 20 }
    // the curve's middle is the chord middle plus the bend (the line is cut short at the arrowhead, so allow a little)
    expect(Math.hypot(g.mid.x - (cm.x + want.x), g.mid.y - (cm.y + want.y))).toBeLessThan(8)
    // stretch the picture sideways and down: the same stored bend bows to the same relative place
    const k = arrowGeom({ x: 0, y: 0 }, { x: 400, y: 80 }, true, { bend })
    const kv = chordVector({ x: 0, y: 0 }, { x: 400, y: 80 }, bend)
    expect(Math.hypot(k.mid.x - (200 + kv.x), k.mid.y - (40 + kv.y))).toBeLessThan(16)
    // drag math is the inverse of the display math
    const back = vectorToChord(p1, p2, want)!
    expect(back.u).toBeCloseTo(bend.u, 6)
    expect(back.v).toBeCloseTo(bend.v, 6)
  })

  it('moves the label along and off the arrow', () => {
    const p1 = { x: 0, y: 0 }
    const p2 = { x: 100, y: 0 }
    const plain = arrowGeom(p1, p2, false)
    expect(plain.label).toEqual(plain.mid)
    const moved = arrowGeom(p1, p2, false, { labelAt: { u: 0.25, v: 0.2 } })
    expect(moved.label.x).toBeCloseTo(plain.mid.x + 25, 6)
    expect(moved.label.y).toBeCloseTo(plain.mid.y + 20, 6)
  })

  it('bows an arrow between neighbouring rows by default, but not a long one', () => {
    // adjacent rows (40 px apart) and only a few px sideways: nearly straight without a default curve
    const p1 = { x: 100, y: 40 }
    const p2 = { x: 106, y: 80 }
    const bow = defaultBendVec(p1, p2)
    expect(bow).not.toBeNull()
    expect(Math.abs(bow!.x)).toBeGreaterThanOrEqual(14)
    const g = arrowGeom(p1, p2, true)
    expect(Math.abs(g.mid.x - (p1.x + p2.x) / 2)).toBeGreaterThanOrEqual(12)
    expect(Math.abs(g.mid.y - 60)).toBeLessThan(2)
    // straight arrows stay straight
    expect(arrowGeom(p1, p2, false).mid).toEqual({ x: 103, y: 60 })
    // a long sideways arrow keeps the usual S curve
    expect(defaultBendVec({ x: 0, y: 40 }, { x: 300, y: 80 })).toBeNull()
  })
})

describe('bend handle', () => {
  it('sits at the middle without a label and clear of the label box with one', () => {
    const p1 = { x: 0, y: 0 }
    const p2 = { x: 200, y: 60 }
    const g = arrowGeom(p1, p2, false)
    expect(arrowHandlePoint(g, p1, p2, null)).toEqual(g.mid)
    const w = 44
    const h = arrowHandlePoint(g, p1, p2, w)
    expect(h).not.toEqual(g.mid)
    expect(Math.abs(h.x - g.label.x) >= w / 2 + 9 || Math.abs(h.y - g.label.y) >= 17.5).toBe(true)
    // the handle stays on the arrow
    expect(Math.abs((h.y - p1.y) - (h.x - p1.x) * 0.3)).toBeLessThan(0.01)
    // a label moved far away leaves the handle at the middle
    const moved = arrowGeom(p1, p2, false, { labelAt: { u: 0, v: 0.5 } })
    expect(arrowHandlePoint(moved, p1, p2, w)).toEqual(moved.mid)
  })
  it('also works on a bent arrow', () => {
    const p1 = { x: 0, y: 0 }
    const p2 = { x: 120, y: 80 }
    const g = arrowGeom(p1, p2, true, { bend: { u: 0, v: 0.3 } })
    const h = arrowHandlePoint(g, p1, p2, 44)
    expect(Math.abs(h.x - g.label.x) >= 31 || Math.abs(h.y - g.label.y) >= 17.5).toBe(true)
  })
})
