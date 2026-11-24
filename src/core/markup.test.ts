import { describe, expect, it, vi } from 'vitest'
import { layoutDoc } from './geometry'
import { groupRows, setGroupCollapsed } from './groups'
import {
  boxOf,
  copyMarkupRange,
  distToSegment,
  dragHandle,
  duplicateMarkup,
  hitMarkup,
  makeMarkup,
  markupBounds,
  markupBox,
  markupHandles,
  markupHit,
  markupHits,
  markupInBox,
  markupLine,
  markupPrims,
  markupPx,
  markupReport,
  moveMarkup,
  pasteMarkup,
  pointToPx,
  pxToPoint,
  rowAtY,
  smoothPath,
  snapMoveDelta,
  snapPoint,
  thinPoints,
  textSize,
} from './markup'
import { DOC_VERSION, type MarkupItem, type MarkupKind, type WaveDoc, addMarkup, clearMarkup, coerceDoc, createDoc, insertRow, markupDefaults, removeMarkup, reorderMarkup, replaceMarkup, setRange, updateMarkup } from './model'
import { copyRows, copySelection, makeSelection, pasteClip, pasteRows } from './selection'
import { parseWaveFile, serializeDoc } from './wavedrom'
import { buildExportSvg } from '../app/export/svg'
import { DEFAULT_OPTIONS, loadExportOptions, saveExportOptions } from '../app/export/options'
import { STYLE_ORDER } from '../app/export/styles'
import { buildSvg } from '../app/exportImage'

const doc0 = (): WaveDoc => createDoc()
const rowTop = (lay: ReturnType<typeof layoutDoc>, id: string) => lay.items.find((i) => i.id === id)!.y
const ALL: MarkupKind[] = ['pen', 'highlighter', 'rect', 'round', 'ellipse', 'line', 'arrow', 'text', 'span']

/** one item of each kind on the first rows */
function sample(doc: WaveDoc, lay = layoutDoc(doc, 48)): MarkupItem[] {
  const y = rowTop(lay, doc.domains[0]!.rows[0]!.id)
  const mk = (kind: MarkupKind, pts: { x: number; y: number }[], text?: string, style = {}) => makeMarkup(lay, kind, style, pts, text, `m-${kind}`)!
  return [
    mk('pen', [{ x: 60, y: y + 10 }, { x: 90, y: y + 20 }, { x: 120, y: y + 10 }]),
    mk('highlighter', [{ x: 60, y: y + 30 }, { x: 140, y: y + 30 }], undefined, { color: '#e07a24' }),
    mk('rect', [{ x: 150, y: y + 4 }, { x: 230, y: y + 36 }]),
    mk('round', [{ x: 250, y: y + 4 }, { x: 330, y: y + 36 }], undefined, { fill: 'tint' }),
    mk('ellipse', [{ x: 350, y: y + 4 }, { x: 430, y: y + 36 }], undefined, { dash: 'dashed' }),
    mk('line', [{ x: 450, y: y + 6 }, { x: 520, y: y + 30 }]),
    mk('arrow', [{ x: 540, y: y + 6 }, { x: 610, y: y + 30 }], undefined, { head: 'both', dash: 'dotted' }),
    mk('text', [{ x: 630, y: y + 4 }, { x: 700, y: y + 60 }], 'why late?', { fill: 'solid' }),
    mk('span', [{ x: 720, y: y + 20 }, { x: 800, y: y + 20 }], 'tSU'),
  ]
}

describe('markup storage', () => {
  it('add, update, remove, reorder and clear keep the rest of the document', () => {
    let doc = doc0()
    const items = sample(doc)
    doc = addMarkup(doc, ...items)
    expect(doc.markup).toHaveLength(9)
    expect(updateMarkup(doc, 'm-rect', { color: '#2f7be6' }).markup!.find((m) => m.id === 'm-rect')!.color).toBe('#2f7be6')
    expect(updateMarkup(doc, 'm-rect', { color: items[2]!.color })).toBe(doc)
    const less = removeMarkup(doc, ['m-pen'])
    expect(less.markup!.map((i) => i.id)).not.toContain('m-pen')
    expect(removeMarkup(removeMarkup(doc, doc.markup!.map((m) => m.id)), ['x']).markup).toBeUndefined()
    expect(clearMarkup(doc).markup).toBeUndefined()
    expect(removeMarkup(doc, ['nope'])).toBe(doc)
    expect(reorderMarkup(doc, ['m-pen'], 'front').markup!.at(-1)!.id).toBe('m-pen')
    expect(reorderMarkup(doc, ['m-span'], 'back').markup![0]!.id).toBe('m-span')
    const both = reorderMarkup(doc, ['m-pen', 'm-rect'], 'front').markup!
    expect(both.slice(-2).map((m) => m.id)).toEqual(['m-pen', 'm-rect'])
    const replaced = replaceMarkup(doc, [{ ...items[2]!, width: 5 }])
    expect(replaced.markup!.find((m) => m.id === 'm-rect')!.width).toBe(5)
    expect(replaced.markup![0]).toBe(doc.markup![0])
  })

  it('survives save and open in the waveformer block, every kind and style', () => {
    const base = doc0()
    const doc = addMarkup(base, ...sample(base))
    const text = serializeDoc(doc)
    expect(text).toContain('"markup"')
    expect(text).not.toContain('"ink"')
    const back = parseWaveFile(text)
    expect(back.markup).toEqual(doc.markup)
    expect(back.version).toBe(DOC_VERSION)
  })

  it('drops broken items and clamps styles when reading', () => {
    const doc = coerceDoc({
      ...doc0(),
      markup: [
        { id: 'a', kind: 'rect', points: [[1, 0.1], [5, 0.9]], width: 999, opacity: 7, size: 1, dash: 'wavy', fill: 'x', head: 'both' },
        { kind: 'laser', points: [[0, 0]] },
        { kind: 'rect', points: [[0, 0]] },
        { kind: 'pen', points: [['x', 1]] },
        7,
      ],
    })!
    expect(doc.markup!.map((i) => i.id)).toEqual(['a'])
    const a = doc.markup![0]!
    expect([a.width, a.opacity, a.size, a.dash, a.fill]).toEqual([40, 1, 8, 'solid', 'none'])
  })
})

describe('old ink files', () => {
  const base = doc0()
  const legacy = {
    ...base,
    version: 5,
    ink: [
      { id: 'i1', tool: 'pen', color: '#cf4a3c', width: 2, row: 'r1', points: [[0, 0.5], [10, 0.5]] },
      { id: 'i2', tool: 'highlighter', color: '#e07a24', width: 16, points: [[0, 1], [4, 1]] },
      { id: 'i3', tool: 'note', color: '#2f7be6', width: 2, points: [[20, 0.2]], text: 'check setup' },
    ],
  }

  it('become markup items: pen, highlighter and a text box', () => {
    const doc = coerceDoc(legacy)!
    expect(doc.version).toBe(DOC_VERSION)
    expect('ink' in doc).toBe(false)
    expect(doc.markup!.map((m) => [m.id, m.kind])).toEqual([['i1', 'pen'], ['i2', 'highlighter'], ['i3', 'text']])
    expect(doc.markup![1]).toMatchObject({ width: 16, opacity: 0.32 })
    expect(doc.markup![2]).toMatchObject({ text: 'check setup', fill: 'none', dash: 'solid' })
    expect(doc.markup![0]!.row).toBe('r1')
  })

  it('open through the file parser and save as markup', () => {
    const obj = JSON.parse(serializeDoc(base)) as { waveformer: { doc: unknown } }
    obj.waveformer.doc = legacy
    const doc = parseWaveFile(JSON.stringify(obj))
    expect(doc.markup).toHaveLength(3)
    expect(serializeDoc(doc)).toContain('"markup"')
  })

  it('keep existing markup after migrated ink', () => {
    const doc = coerceDoc({ ...legacy, markup: [{ id: 'k1', kind: 'ellipse', points: [[0, 0], [10, 1]] }] })!
    expect(doc.markup!.map((m) => m.id)).toEqual(['i1', 'i2', 'i3', 'k1'])
  })
})

describe('anchoring to time and row', () => {
  it('stores ns and row units, and maps back at any zoom', () => {
    const doc = doc0()
    const lay = layoutDoc(doc, 48)
    const row = doc.domains[0]!.rows[1]!
    const y = rowTop(lay, row.id) + lay.rowH / 2
    const s = makeMarkup(lay, 'rect', {}, [{ x: 96, y }, { x: 192, y: y + 10 }])!
    expect(s.row).toBe(row.id)
    expect(s.points[0]![0]).toBeCloseTo(20, 3)
    expect(s.points[0]![1]).toBeCloseTo(0.5, 3)
    const z2 = layoutDoc(doc, 96)
    const p = markupPx(z2, s)
    expect(p[0]!.x).toBeCloseTo(192, 1)
    expect(p[1]!.x).toBeCloseTo(384, 1)
    expect(p[0]!.y).toBeCloseTo(rowTop(z2, row.id) + z2.rowH / 2, 1)
  })

  it('each corner follows its own row when a row is inserted above', () => {
    let doc = doc0()
    const lay = layoutDoc(doc, 48)
    const a = doc.domains[0]!.rows[0]!
    const b = doc.domains[0]!.rows[2]!
    const y0 = rowTop(lay, a.id) + 10
    const y1 = rowTop(lay, b.id) + 30
    const s = makeMarkup(lay, 'rect', {}, [{ x: 50, y: y0 }, { x: 150, y: y1 }])!
    expect(s.row).toBe(a.id)
    expect(s.row2).toBe(b.id)
    doc = insertRow(doc, doc.domains[0]!.id, 1, 'bit').doc
    const lay2 = layoutDoc(doc, 48)
    const p = markupPx(lay2, s)
    expect(p[0]!.y).toBeCloseTo(y0, 1)
    // the lower corner moved down with its row, so the box grew by one row
    expect(p[1]!.y).toBeCloseTo(y1 + lay2.rowH, 1)
  })

  it('follows the row height setting', () => {
    const doc = doc0()
    const lay = layoutDoc(doc, 48, 'square', 40)
    const row = doc.domains[0]!.rows[0]!
    const top = rowTop(lay, row.id)
    const s = makeMarkup(lay, 'pen', {}, [{ x: 10, y: top + 20 }, { x: 30, y: top + 20 }])!
    const roomy = layoutDoc(doc, 48, 'square', 48)
    expect(markupPx(roomy, s)[0]!.y).toBeCloseTo(rowTop(roomy, row.id) + 24, 1)
  })

  it('falls back to absolute y when the row is gone', () => {
    const lay = layoutDoc(doc0(), 48)
    expect(pointToPx(lay, 'missing', [10, 77])).toEqual({ x: 10 * lay.pxPerNs, y: 77 })
    expect(pxToPoint(lay, null, 48, 9)).toEqual([10, 9])
    expect(rowAtY(lay, -5)).toBeNull()
  })

  it('sticks to the group header when its row is hidden by a collapsed group', () => {
    let doc = doc0()
    const d = doc.domains[0]!.id
    const g = groupRows(doc, d, 1, 2, undefined, 'g1')
    doc = g.doc
    const lay = layoutDoc(doc, 48)
    const row = doc.domains[0]!.rows[1]!
    const item = makeMarkup(lay, 'rect', {}, [{ x: 40, y: rowTop(lay, row.id) + 5 }, { x: 90, y: rowTop(lay, row.id) + 30 }])!
    const folded = layoutDoc(setGroupCollapsed(doc, 'g1', true), 48)
    const head = folded.groups.find((x) => x.id === 'grp:g1')!
    expect(markupPx(folded, item)[0]!.y).toBeGreaterThanOrEqual(head.y)
    expect(markupPx(folded, item)[0]!.y).toBeLessThan(head.y + folded.rowH)
  })

  it('stays put in ns when the zoom changes (long document, far scroll)', () => {
    const doc = { ...createDoc(), cycles: 5000 }
    const lay = layoutDoc(doc, 48)
    const y = rowTop(lay, doc.domains[0]!.rows[0]!.id) + 20
    const s = makeMarkup(lay, 'ellipse', {}, [{ x: 200_000, y }, { x: 200_100, y: y + 20 }])!
    const lay2 = layoutDoc(doc, 12)
    expect(markupPx(lay2, s)[0]!.x).toBeCloseTo(50_000, 0)
  })
})

describe('shapes and styles', () => {
  it('every kind makes pieces; style shows in the attributes', () => {
    const doc = doc0()
    const lay = layoutDoc(doc, 48)
    const paint = { color: '#cf4a3c', paper: '#fff', ink: '#111', solidText: '#fff' }
    for (const it of sample(doc, lay)) {
      const prims = markupPrims(it, markupPx(lay, it), paint)
      expect(prims.length, it.kind).toBeGreaterThan(0)
    }
    const items = sample(doc, lay)
    const get = (k: MarkupKind) => markupPrims(items.find((i) => i.kind === k)!, markupPx(lay, items.find((i) => i.kind === k)!), paint)
    expect(get('ellipse')[0]!.a['stroke-dasharray']).toBeTruthy()
    expect(get('round')[0]!.a.rx).toBeGreaterThan(0)
    expect(get('round')[0]!.a['fill-opacity']).toBeCloseTo(0.16)
    expect(get('rect')[0]!.a.rx).toBeUndefined()
    expect(get('arrow').filter((p) => p.tag === 'polygon')).toHaveLength(2)
    expect(get('span').some((p) => p.tag === 'text' && p.text === 'tSU')).toBe(true)
    expect(get('text').some((p) => p.tag === 'text' && p.text === 'why late?')).toBe(true)
    // a solid text box turns its text to the contrast color
    expect(get('text').find((p) => p.tag === 'text')!.a.fill).toBe('#fff')
  })

  it('defaults per kind', () => {
    expect(markupDefaults('arrow').head).toBe('end')
    expect(markupDefaults('highlighter')).toMatchObject({ width: 16, opacity: 0.32 })
    expect(markupDefaults('rect').fill).toBe('none')
  })

  it('a text callout keeps its pointer and a text box measures its text', () => {
    const lay = layoutDoc(doc0(), 48)
    const t = makeMarkup(lay, 'text', {}, [{ x: 100, y: 50 }, { x: 160, y: 90 }], 'ab')!
    expect(t.points).toHaveLength(2)
    expect(makeMarkup(lay, 'text', {}, [{ x: 100, y: 50 }], 'ab')!.points).toHaveLength(1)
    expect(textSize('abcdef', 13).w).toBeGreaterThan(textSize('ab', 13).w)
    expect(textSize('a\nb', 13).h).toBeGreaterThan(textSize('a', 13).h)
  })

  it('a span keeps both ends on one height', () => {
    const lay = layoutDoc(doc0(), 48)
    const s = makeMarkup(lay, 'span', {}, [{ x: 100, y: 60 }, { x: 220, y: 90 }], 'x')!
    expect(s.points[0]![1]).toBe(s.points[1]![1])
  })
})

describe('thinning and curves', () => {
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
    expect(smoothPath([{ x: 1, y: 2 }, { x: 3, y: 4 }])).toBe('M1 2L3 4')
    expect(distToSegment(5, 5, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(5)
  })
})

describe('hit testing', () => {
  const doc = doc0()
  const lay = layoutDoc(doc, 48)
  const items = sample(doc, lay)
  const by = (k: MarkupKind) => items.find((i) => i.kind === k)!
  const y = rowTop(lay, doc.domains[0]!.rows[0]!.id)

  it('an empty rectangle hits on its outline only, a filled one inside too', () => {
    const rect = by('rect')
    expect(markupHit(lay, rect, 190, y + 4, 3)).toBe(true) // top edge
    expect(markupHit(lay, rect, 190, y + 20, 3)).toBe(false) // inside, empty
    expect(markupHit(lay, by('round'), 290, y + 20, 3)).toBe(true) // tint fill
    expect(markupHit(lay, rect, 500, y + 20, 3)).toBe(false)
  })

  it('ellipse, line, arrow, span, text and strokes', () => {
    expect(markupHit(lay, by('ellipse'), 350, y + 20, 3)).toBe(true) // left tip
    expect(markupHit(lay, by('ellipse'), 390, y + 20, 3)).toBe(false) // centre, empty
    expect(markupHit(lay, by('line'), 485, y + 18, 3)).toBe(true)
    expect(markupHit(lay, by('line'), 485, y + 40, 3)).toBe(false)
    expect(markupHit(lay, by('arrow'), 575, y + 18, 3)).toBe(true)
    expect(markupHit(lay, by('span'), 760, y + 20, 3)).toBe(true)
    expect(markupHit(lay, by('span'), 720, y + 24, 3)).toBe(true) // end tick
    expect(markupHit(lay, by('text'), 640, y + 14, 3)).toBe(true)
    expect(markupHit(lay, by('pen'), 90, y + 20, 3)).toBe(true)
    expect(markupHit(lay, by('pen'), 90, y + 50, 3)).toBe(false)
  })

  it('finds the top-most item, the eraser finds every item under the cursor', () => {
    const a = makeMarkup(lay, 'rect', { fill: 'solid' }, [{ x: 10, y: 400 }, { x: 100, y: 440 }], undefined, 'a')!
    const b = makeMarkup(lay, 'rect', { fill: 'solid' }, [{ x: 20, y: 400 }, { x: 110, y: 440 }], undefined, 'b')!
    expect(hitMarkup(lay, [a, b], 50, 420)!.id).toBe('b')
    expect(markupHits(lay, [a, b], 50, 420).sort()).toEqual(['a', 'b'])
    expect(hitMarkup(lay, [a, b], 5, 5)).toBeNull()
  })

  it('a marquee picks the items it touches', () => {
    expect(markupInBox(lay, items, boxOf({ x: 160, y }, { x: 340, y: y + 50 })).sort()).toEqual(['m-rect', 'm-round'])
  })
})

describe('move, resize and snap', () => {
  const doc = doc0()
  const lay = layoutDoc(doc, 48)
  const y = rowTop(lay, doc.domains[0]!.rows[0]!.id)

  it('moves several items together and keeps ids', () => {
    const [a, b] = [makeMarkup(lay, 'rect', {}, [{ x: 100, y: y + 4 }, { x: 150, y: y + 30 }], undefined, 'a')!, makeMarkup(lay, 'line', {}, [{ x: 200, y: y + 4 }, { x: 260, y: y + 30 }], undefined, 'b')!]
    const out = moveMarkup(lay, [a, b], 48, 0)
    expect(out.map((i) => i.id)).toEqual(['a', 'b'])
    expect(markupPx(lay, out[0]!)[0]!.x).toBeCloseTo(148, 1)
    expect(markupPx(lay, out[1]!)[1]!.x).toBeCloseTo(308, 1)
  })

  it('moving down into the next row re-anchors to that row', () => {
    const a = makeMarkup(lay, 'rect', {}, [{ x: 100, y: y + 4 }, { x: 150, y: y + 30 }], undefined, 'a')!
    const [m] = moveMarkup(lay, [a], 0, lay.rowH)
    expect(m!.row).toBe(doc.domains[0]!.rows[1]!.id)
  })

  it('resizes a rectangle by a corner and an edge, and an arrow by its ends', () => {
    const r = makeMarkup(lay, 'rect', {}, [{ x: 100, y: y + 4 }, { x: 160, y: y + 30 }], undefined, 'r')!
    expect(markupHandles(lay, r).map((h) => h.id)).toEqual(['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'])
    const se = dragHandle(lay, r, 'se', 200, y + 36)
    const p = markupPx(lay, se)
    expect([p[0]!.x, p[1]!.x]).toEqual([expect.closeTo(100, 1), expect.closeTo(200, 1)])
    expect(p[1]!.y).toBeCloseTo(y + 36, 1)
    const w = dragHandle(lay, r, 'w', 60, 0)
    expect(markupPx(lay, w)[0]!.x).toBeCloseTo(60, 1)
    // dragging the left handle past the right edge flips instead of going negative
    const flip = markupPx(lay, dragHandle(lay, r, 'w', 220, 0))
    expect(flip[0]!.x).toBeLessThan(flip[1]!.x)
    const arrow = makeMarkup(lay, 'arrow', {}, [{ x: 100, y: y + 10 }, { x: 200, y: y + 10 }], undefined, 'ar')!
    expect(markupHandles(lay, arrow).map((h) => h.id)).toEqual(['p0', 'p1'])
    expect(markupPx(lay, dragHandle(lay, arrow, 'p1', 260, y + 30))[1]!.x).toBeCloseTo(260, 1)
    // shift keeps a square
    const sq = markupPx(lay, dragHandle(lay, r, 'se', 220, y + 36, true))
    expect(sq[1]!.x - sq[0]!.x).toBeCloseTo(sq[1]!.y - sq[0]!.y, 1)
    // pen strokes have no handles
    expect(markupHandles(lay, makeMarkup(lay, 'pen', {}, [{ x: 1, y: 1 }, { x: 30, y: 30 }])!)).toEqual([])
  })

  it('snaps points to cycle edges and row centres, and moves by edges', () => {
    const cyc = lay.bands[0]!.slotW * 2
    const row = lay.items.find((i) => i.id === doc.domains[0]!.rows[0]!.id)!
    const s = snapPoint(lay, { x: cyc * 3 + 3, y: row.y + row.h / 2 + 4 })
    expect(s.x).toBeCloseTo(cyc * 3, 3)
    expect(s.y).toBeCloseTo(row.y + row.h / 2, 3)
    // too far from anything: unchanged in x
    expect(snapPoint(lay, { x: cyc * 3 + cyc / 2, y: row.y + 12 }).x).toBeCloseTo(cyc * 3 + cyc / 2, 3)
    const d = snapMoveDelta(lay, { x: cyc * 2 + 2, y: row.y + 3, w: 60, h: 20 }, 3, 0)
    expect(cyc * 2 + 2 + d.dx).toBeCloseTo(cyc * 2, 3)
  })

  it('duplicates with new ids at an offset', () => {
    const a = makeMarkup(lay, 'rect', {}, [{ x: 100, y: y + 4 }, { x: 150, y: y + 30 }], undefined, 'a')!
    const [c] = duplicateMarkup(lay, [a], 20, 0)
    expect(c!.id).not.toBe('a')
    expect(markupPx(lay, c!)[0]!.x).toBeCloseTo(120, 1)
  })
})

describe('copy and paste with markup', () => {
  function withMarkup() {
    let doc = doc0()
    const d = doc.domains[0]!.id
    const ids = doc.domains[0]!.rows.map((r) => r.id)
    doc = setRange(doc, ids[0]!, 0, 8, '1')
    const lay = layoutDoc(doc, 48)
    const cyc = lay.bands[0]!.slotW * 2
    const top0 = rowTop(lay, ids[0]!)
    const top1 = rowTop(lay, ids[1]!)
    // inside cycles 1..3 of rows 0..1
    const inside = makeMarkup(lay, 'rect', {}, [{ x: cyc * 1.5, y: top0 + 6 }, { x: cyc * 2.5, y: top1 + 30 }], undefined, 'in')!
    // far right, outside the range
    const outside = makeMarkup(lay, 'ellipse', {}, [{ x: cyc * 9, y: top0 + 6 }, { x: cyc * 10, y: top0 + 30 }], undefined, 'out')!
    // below the range (row 2)
    const below = makeMarkup(lay, 'line', {}, [{ x: cyc * 2, y: rowTop(lay, ids[2]!) + 6 }, { x: cyc * 2.5, y: rowTop(lay, ids[2]!) + 30 }], undefined, 'below')!
    doc = addMarkup(doc, inside, outside, below)
    return { doc, d, ids, lay, cyc }
  }

  it('Ctrl+C of a range takes only the markup inside it', () => {
    const { doc, d } = withMarkup()
    const sel = makeSelection(d, { row: 0, slot: 2 }, { row: 1, slot: 7 }, 'half', 48)
    const clip = copySelection(doc, sel)!
    expect(clip.markup?.mode).toBe('range')
    expect(clip.markup!.marks.map((m) => m.item.id)).toEqual(['in'])
    // relative to the range start
    expect(clip.markup!.marks[0]!.item.points[0]![0]).toBeCloseTo(5, 3) // 1.5 cycles = 15 ns, minus 10 ns
  })

  it('pastes the markup relative to the paste position, once, as new items', () => {
    const { doc, d, ids } = withMarkup()
    const sel = makeSelection(d, { row: 0, slot: 2 }, { row: 1, slot: 7 }, 'half', 48)
    const clip = copySelection(doc, sel)!
    // paste at cycle 4 (slot 8), row 1
    const out = pasteClip(doc, d, 1, 8, clip)
    const added = out.doc.markup!.filter((m) => !doc.markup!.some((o) => o.id === m.id))
    expect(added).toHaveLength(1)
    const m = added[0]!
    expect(m.kind).toBe('rect')
    expect(m.row).toBe(ids[1])
    // original at 15 ns minus 10 ns start = 5 ns, pasted at 40 ns
    expect(m.points[0]![0]).toBeCloseTo(45, 3)
    expect(m.points[1]![0]).toBeCloseTo(55, 3)
    expect(m.row2).toBe(ids[2]) // the lower corner lands one row further down
    // the original is untouched
    expect(out.doc.markup!.find((x) => x.id === 'in')).toEqual(doc.markup!.find((x) => x.id === 'in'))
  })

  it('drops items that would land below the last row', () => {
    const { doc, d, ids } = withMarkup()
    const sel = makeSelection(d, { row: 0, slot: 2 }, { row: 1, slot: 7 }, 'half', 48)
    const clip = copySelection(doc, sel)!
    const last = doc.domains[0]!.rows.length - 1
    const res = pasteMarkup(doc, d, last, 8, clip.markup!)
    expect(res.ids).toHaveLength(0)
    void ids
  })

  it('copies the markup of whole rows and pastes it onto the new rows', () => {
    const { doc, ids, d } = withMarkup()
    const clip = copyRows(doc, [ids[0]!])!
    expect(clip.markup?.mode).toBe('rows')
    const out = pasteRows(doc, d, 1, clip, ['nr'])
    const added = out.doc.markup!.filter((m) => !doc.markup!.some((o) => o.id === m.id))
    // the ellipse is anchored to row 0 only; the rect starts in row 0 and ends in row 1, its end falls back to the new row
    expect(added.map((m) => m.kind).sort()).toEqual(['ellipse', 'rect'])
    expect(added.every((m) => m.row === 'nr')).toBe(true)
  })

  it('a clip without markup pastes as before', () => {
    const doc = doc0()
    const d = doc.domains[0]!.id
    const clip = copySelection(doc, makeSelection(d, { row: 0, slot: 0 }, { row: 0, slot: 3 }, 'half', 48))!
    expect(clip.markup).toBeUndefined()
    expect(pasteClip(doc, d, 1, 2, clip).doc.markup).toBeUndefined()
  })

  it('copying a range with no markup inside leaves the clip without it', () => {
    const { doc, d } = withMarkup()
    expect(copyMarkupRange(doc, d, 3, 3, 0, 4)).toBeNull()
  })
})

describe('reports', () => {
  it('counts kinds, bounds and texts for MCP and describe lines', () => {
    const base = doc0()
    const doc = addMarkup(base, ...sample(base))
    const r = markupReport(doc)
    expect(r.count).toBe(9)
    expect(r.by_kind).toMatchObject({ pen: 1, rect: 1, text: 1, span: 1 })
    expect(r.texts.map((t) => t.text).sort()).toEqual(['tSU', 'why late?'])
    expect(r.items[2]).toMatchObject({ kind: 'rect', from: { row: doc.domains[0]!.rows[0]!.name } })
    expect(markupBounds(doc)).not.toBeNull()
    expect(markupReport(doc0())).toMatchObject({ count: 0, bounds_ns: null })
    expect(markupLine(doc, doc.markup![2]!, 3)).toMatch(/^ {2}#3 rectangle /)
    expect(markupBox(layoutDoc(doc, 48), doc.markup![2]!).w).toBeGreaterThan(80)
  })
})

describe('markup in the image export', () => {
  const base = doc0()
  const doc = addMarkup(base, ...sample(base))

  it('is drawn by default, with every kind, and left out when turned off', () => {
    const on = buildExportSvg(doc, { ...DEFAULT_OPTIONS }, { zoom: 48, edgeStyle: 'square' })
    const off = buildExportSvg(doc, { ...DEFAULT_OPTIONS, markup: false }, { zoom: 48, edgeStyle: 'square' })
    expect(DEFAULT_OPTIONS.markup).toBe(true)
    expect(on.svg).toContain('class="markup"')
    expect(on.svg).toContain('why late?')
    expect(on.svg).toContain('<ellipse')
    expect(on.svg).toContain('stroke-dasharray')
    expect(on.svg).toContain('opacity="0.32"')
    expect(off.svg).not.toContain('class="markup"')
  })

  it('uses theme colors: dark swaps the lane tints, text color follows the theme', () => {
    const d = addMarkup(base, ...sample(base).slice(2, 3), { ...sample(base)[3]!, id: 't', color: 'text' })
    const light = buildExportSvg(d, { ...DEFAULT_OPTIONS, style: 'paper' }, { zoom: 48, edgeStyle: 'square' }).svg
    const dark = buildExportSvg(d, { ...DEFAULT_OPTIONS, style: 'dark' }, { zoom: 48, edgeStyle: 'square' }).svg
    expect(light).toContain('#cf4a3c')
    expect(dark).toContain('#f2776b')
    expect(dark).not.toContain('#cf4a3c')
  })

  it('skips items in a cropped-out range', () => {
    const far = (() => {
      const d = { ...createDoc(), cycles: 40 }
      const lay = layoutDoc(d, 48)
      const y = rowTop(lay, d.domains[0]!.rows[0]!.id) + 10
      return addMarkup(d, makeMarkup(lay, 'rect', {}, [{ x: 48 * 30, y }, { x: 48 * 32, y: y + 20 }], undefined, 'far')!)
    })()
    const crop = buildExportSvg(far, { ...DEFAULT_OPTIONS, from: 0, to: 9 }, { zoom: 48, edgeStyle: 'square' })
    expect(crop.svg).not.toContain('class="markup"')
    const all = buildExportSvg(far, { ...DEFAULT_OPTIONS }, { zoom: 48, edgeStyle: 'square' })
    expect(all.svg).toContain('class="markup"')
  })
})

describe('toolbar copy and quick export', () => {
  const base = doc0()
  const doc = addMarkup(base, ...sample(base))
  const store = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
  })

  it('carry markup in every theme by default', () => {
    localStorage.clear()
    for (const style of STYLE_ORDER) {
      const svg = buildSvg(doc, 48, 'square', { options: { style } })
      expect(svg, style).toContain('class="markup"')
    }
  })

  it('remember the choice made in the export window', () => {
    saveExportOptions({ ...DEFAULT_OPTIONS, markup: false })
    expect(loadExportOptions().markup).toBe(false)
    expect(buildSvg(doc, 48, 'square')).not.toContain('class="markup"')
    saveExportOptions({ ...DEFAULT_OPTIONS, markup: true })
    expect(buildSvg(doc, 48, 'square')).toContain('class="markup"')
    localStorage.clear()
  })
})
