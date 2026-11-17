import { describe, expect, it } from 'vitest'
import { layoutDoc } from './geometry'
import {
  inkBounds,
  inkHit,
  inkHits,
  inkPointToPx,
  inkReport,
  inkToPx,
  makeNote,
  makeStroke,
  pxToInkPoint,
  rowAtY,
  smoothPath,
  thinPoints,
} from './ink'
import { type WaveDoc, addInk, clearInk, coerceDoc, createDoc, insertRow, removeInk } from './model'
import { parseWaveFile, serializeDoc } from './wavedrom'
import { buildExportSvg } from '../app/export/svg'
import { DEFAULT_OPTIONS } from '../app/export/options'

const doc0 = (): WaveDoc => createDoc()

describe('ink storage', () => {
  const stroke = (doc: WaveDoc) => makeStroke(layoutDoc(doc, 48), 'pen', '#cf4a3c', 2, [{ x: 100, y: 70 }, { x: 140, y: 80 }, { x: 180, y: 70 }], 's1')!

  it('add, remove and clear keep the rest of the document', () => {
    let doc = doc0()
    doc = addInk(doc, stroke(doc))
    doc = addInk(doc, { ...stroke(doc), id: 's2' })
    expect(doc.ink).toHaveLength(2)
    const less = removeInk(doc, ['s1'])
    expect(less.ink!.map((i) => i.id)).toEqual(['s2'])
    expect(removeInk(less, ['s2']).ink).toBeUndefined()
    expect(clearInk(doc).ink).toBeUndefined()
    expect(removeInk(doc, ['nope'])).toBe(doc)
  })

  it('survives save and open, in the waveformer block', () => {
    let doc = doc0()
    const lay = layoutDoc(doc, 48)
    doc = addInk(doc, stroke(doc))
    doc = addInk(doc, makeNote(lay, '#2f7be6', 60, 50, 'check setup', 'n1')!)
    const text = serializeDoc(doc)
    expect(text).toContain('"ink"')
    const back = parseWaveFile(text)
    expect(back.ink).toEqual(doc.ink)
  })

  it('drops broken items when reading', () => {
    const doc = coerceDoc({
      ...doc0(),
      ink: [{ id: 'a', tool: 'pen', color: '#fff', width: 2, points: [[1, 0.5]] }, { tool: 'laser', points: [[0, 0]] }, { tool: 'pen', points: [['x', 1]] }, 7],
    })!
    expect(doc.ink!.map((i) => i.id)).toEqual(['a'])
  })

  it('reports counts, bounds and note text for MCP', () => {
    let doc = doc0()
    const lay = layoutDoc(doc, 48)
    doc = addInk(doc, stroke(doc))
    doc = addInk(doc, makeNote(lay, '#2f7be6', 240, 60, 'why late?', 'n1')!)
    const r = inkReport(doc)
    expect(r).toMatchObject({ strokes: 1, highlights: 0, notes: 1 })
    expect(r.notes_text[0]!.text).toBe('why late?')
    expect(inkBounds(doc)).not.toBeNull()
    expect(inkReport(doc0())).toMatchObject({ strokes: 0, bounds_ns: null })
  })
})

describe('anchoring to time and row', () => {
  it('stores ns and row units, and maps back at any zoom', () => {
    const doc = doc0()
    const lay = layoutDoc(doc, 48)
    const row = doc.domains[0]!.rows[1]!
    const item = lay.items.find((i) => i.id === row.id)!
    const x = 96 // two cycles at 48 px, 10 ns period
    const y = item.y + lay.rowH / 2
    const s = makeStroke(lay, 'pen', '#cf4a3c', 2, [{ x, y }, { x: x + 20, y }])!
    expect(s.row).toBe(row.id)
    expect(s.points[0]![0]).toBeCloseTo(20, 3)
    expect(s.points[0]![1]).toBeCloseTo(0.5, 3)
    const z2 = layoutDoc(doc, 96)
    const p = inkToPx(z2, s)[0]!
    expect(p.x).toBeCloseTo(192, 1)
    expect(p.y).toBeCloseTo(item.y + z2.rowH / 2, 1)
  })

  it('follows its row when a row is inserted above', () => {
    let doc = doc0()
    const lay = layoutDoc(doc, 48)
    const row = doc.domains[0]!.rows[2]!
    const y = lay.items.find((i) => i.id === row.id)!.y + 10
    const s = makeStroke(lay, 'pen', '#cf4a3c', 2, [{ x: 50, y }, { x: 80, y }])!
    doc = insertRow(doc, doc.domains[0]!.id, 0, 'bit').doc
    const lay2 = layoutDoc(doc, 48)
    expect(inkToPx(lay2, s)[0]!.y).toBeCloseTo(y + lay2.rowH, 1)
  })

  it('follows the row height setting', () => {
    const doc = doc0()
    const lay = layoutDoc(doc, 48, 'square', 40)
    const row = doc.domains[0]!.rows[0]!
    const top = lay.items.find((i) => i.id === row.id)!.y
    const s = makeStroke(lay, 'pen', '#cf4a3c', 2, [{ x: 10, y: top + 20 }, { x: 30, y: top + 20 }])!
    const roomy = layoutDoc(doc, 48, 'square', 48)
    const top2 = roomy.items.find((i) => i.id === row.id)!.y
    expect(inkToPx(roomy, s)[0]!.y).toBeCloseTo(top2 + 24, 1)
  })

  it('falls back to absolute y when the row is gone', () => {
    const lay = layoutDoc(doc0(), 48)
    expect(inkPointToPx(lay, 'missing', [10, 77])).toEqual({ x: 10 * lay.pxPerNs, y: 77 })
    expect(pxToInkPoint(lay, null, 48, 9)).toEqual([10, 9])
    expect(rowAtY(lay, -5)).toBeNull()
  })
})

describe('stroke shaping', () => {
  it('thins close points and keeps the ends', () => {
    const pts = Array.from({ length: 50 }, (_, i) => ({ x: i * 0.2, y: 0 }))
    const t = thinPoints(pts)
    expect(t.length).toBeLessThan(15)
    expect(t[0]).toEqual(pts[0])
    expect(t[t.length - 1]).toEqual(pts[49])
  })

  it('draws a quadratic curve through midpoints', () => {
    const d = smoothPath([{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 20, y: 0 }, { x: 30, y: 10 }])
    expect(d.startsWith('M0 0Q10 10 15 5')).toBe(true)
    expect(d).toContain('Q')
    expect(smoothPath([{ x: 1, y: 2 }, { x: 3, y: 4 }])).toBe('M1 2L3 4')
  })
})

describe('eraser hit test', () => {
  const doc = doc0()
  const lay = layoutDoc(doc, 48)
  const row = doc.domains[0]!.rows[0]!
  const top = lay.items.find((i) => i.id === row.id)!.y
  const y = top + 20
  const line = makeStroke(lay, 'pen', '#cf4a3c', 2, [{ x: 100, y }, { x: 200, y }], 'line')!
  const note = makeNote(lay, '#2f7be6', 300, y, 'hi', 'note')!

  it('hits within the reach of a stroke, not beyond', () => {
    expect(inkHit(lay, line, 150, y + 4, 4)).toBe(true)
    expect(inkHit(lay, line, 150, y + 20, 4)).toBe(false)
    expect(inkHit(lay, line, 230, y, 4)).toBe(false)
  })

  it('hits notes by their box and returns every id under the cursor', () => {
    expect(inkHit(lay, note, 310, y + 8, 4)).toBe(true)
    expect(inkHits(lay, [line, note], 150, y)).toEqual(['line'])
    expect(inkHits(lay, [line, note], 310, y + 8)).toEqual(['note'])
    expect(inkHits(lay, [line, note], 5, 5)).toEqual([])
  })

  it('a click on a dot stroke hits it', () => {
    const dot = makeStroke(lay, 'pen', '#cf4a3c', 4, [{ x: 400, y }], 'dot')!
    expect(inkHit(lay, dot, 402, y, 4)).toBe(true)
  })
})

describe('ink in the image export', () => {
  const doc = (() => {
    const d = doc0()
    const lay = layoutDoc(d, 48)
    const row = d.domains[0]!.rows[0]!
    const y = lay.items.find((i) => i.id === row.id)!.y + 20
    return addInk(d, makeStroke(lay, 'highlighter', '#e07a24', 16, [{ x: 100, y }, { x: 220, y }], 'h')!)
  })()

  it('is left out by default and drawn when asked', () => {
    const off = buildExportSvg(doc, { ...DEFAULT_OPTIONS }, { zoom: 48, edgeStyle: 'square' })
    const on = buildExportSvg(doc, { ...DEFAULT_OPTIONS, ink: true }, { zoom: 48, edgeStyle: 'square' })
    expect(off.svg).not.toContain('class="ink"')
    expect(on.svg).toContain('class="ink"')
    expect(on.svg).toContain('stroke-opacity="0.32"')
  })
})
