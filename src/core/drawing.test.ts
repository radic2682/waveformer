// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { insertCycle, deleteCycle } from './cycles'
import { addGap, domainGapBoundaries, nearestGapBoundary, removeGap, rowGapBoundaries } from './gaps'
import { busShape, gapGeom, layoutDoc, layoutGaps } from './geometry'
import { STYLE_DEFAULTS, applyStyleToKind, rowStyleOf, setRowStyle } from './rowstyle'
import { clockRowLabel } from './clocklabel'
import { DOC_VERSION, type WaveDoc, coerceDoc, createDoc, deleteRow, insertRow, mapRow, setRowKind, slotCount, trimDoc } from './model'
import { parseWaveFile, serializeDoc, toWaveJson } from './wavedrom'
import { DEFAULT_OPTIONS } from '../app/export/options'
import { estimateMeasure } from '../app/export/measure'
import { buildExportSvg } from '../app/export/svg'

/** one domain "clk", 12 cycles, rows sig0..sig2 with some activity */
function base(): WaveDoc {
  let doc = createDoc()
  doc = { ...doc, cycles: 12 }
  const d = doc.domains[0]!
  const n = slotCount(doc, d)
  return {
    ...doc,
    domains: [
      {
        ...d,
        rows: d.rows.slice(0, 3).map((r, i) => ({ ...r, values: Array.from({ length: n }, (_, k) => (i === 0 ? (k < 8 ? '0' : '1') : k < 14 ? '1' : '0')) })),
      },
    ],
  }
}

describe('gaps', () => {
  it('adds, dedupes and removes row and domain gaps; the domain gap replaces row gaps at the same boundary', () => {
    let doc = base()
    const dom = doc.domains[0]!
    const row = dom.rows[0]!.id
    doc = addGap(doc, dom.id, 8, row)
    doc = addGap(doc, dom.id, 8, row)
    expect(doc.domains[0]!.gaps).toHaveLength(1)
    expect(rowGapBoundaries(doc.domains[0]!, row)).toEqual([8])
    expect(rowGapBoundaries(doc.domains[0]!, dom.rows[1]!.id)).toEqual([])
    doc = addGap(doc, dom.id, 8, null)
    expect(doc.domains[0]!.gaps).toEqual([expect.objectContaining({ b: 8, row: null })])
    // a row gap under an existing domain gap is a no-op
    expect(addGap(doc, dom.id, 8, row)).toBe(doc)
    expect(domainGapBoundaries(doc.domains[0]!)).toEqual([8])
    doc = removeGap(doc, dom.id, 8, null)
    expect(doc.domains[0]!.gaps).toBeUndefined()
  })

  it('refuses boundaries outside the diagram and unknown rows', () => {
    const doc = base()
    const dom = doc.domains[0]!
    expect(addGap(doc, dom.id, 0, null)).toBe(doc)
    expect(addGap(doc, dom.id, slotCount(doc, dom), null)).toBe(doc)
    expect(addGap(doc, dom.id, 3, 'nope')).toBe(doc)
  })

  it('snaps a click to a cycle boundary in 1T and a half-cycle boundary in half-cycle editing', () => {
    expect(nearestGapBoundary(5.4, 24, 'full')).toBe(6)
    expect(nearestGapBoundary(5.4, 24, 'half')).toBe(5)
    expect(nearestGapBoundary(0.2, 24, 'full')).toBe(2)
    expect(nearestGapBoundary(99, 24, 'full')).toBe(22)
  })

  it('moves with inserted and deleted cycles, and goes with a deleted row', () => {
    let doc = base()
    const dom = doc.domains[0]!
    doc = addGap(addGap(doc, dom.id, 8, dom.rows[0]!.id), dom.id, 4, null)
    const ins = insertCycle(doc, dom.id, 3)
    expect(ins.domains[0]!.gaps!.map((g) => g.b).sort((a, b) => a - b)).toEqual([4, 10])
    const del = deleteCycle(doc, dom.id, 1)
    expect(del.domains[0]!.gaps!.map((g) => g.b).sort((a, b) => a - b)).toEqual([2, 6])
    // a gap inside the deleted cycle (half-cycle boundary) disappears
    const half = addGap(base(), dom.id, 3, null)
    expect(deleteCycle(half, dom.id, 1).domains[0]!.gaps).toBeUndefined()
    expect(deleteRow(doc, dom.rows[0]!.id).domains[0]!.gaps!.map((g) => g.row)).toEqual([null])
  })

  it('trims gaps that fall past the end and survives coerceDoc', () => {
    let doc = base()
    const dom = doc.domains[0]!
    doc = addGap(doc, dom.id, 20, null)
    const shorter = trimDoc({ ...doc, cycles: 6 })
    expect(shorter.domains[0]!.gaps).toBeUndefined()
    const back = coerceDoc(JSON.parse(JSON.stringify(doc)))!
    expect(back.domains[0]!.gaps).toEqual(doc.domains[0]!.gaps)
    expect(back.version).toBe(DOC_VERSION)
    // junk is dropped
    const junk = coerceDoc({ ...JSON.parse(JSON.stringify(doc)), domains: [{ ...JSON.parse(JSON.stringify(doc.domains[0])), gaps: [{ b: -1, row: null }, { b: 2.5 }, { b: 3, row: 'ghost' }, { b: 4, row: null }] }] })!
    expect(junk.domains[0]!.gaps).toEqual([expect.objectContaining({ b: 4, row: null })])
  })

  it('draws two parallel wavy strokes with a closed paper-coloured shape between them', () => {
    const g = gapGeom(100, 10, 50)
    expect(g.strokes).toHaveLength(2)
    expect(g.knock.endsWith('Z')).toBe(true)
    // both strokes are cubic waves starting at the top and ending at the bottom
    for (const s of g.strokes) {
      expect(s.startsWith('M')).toBe(true)
      expect(s).toContain('C')
      const nums = s.match(/-?\d+(\.\d+)?/g)!.map(Number)
      expect(nums[1]).toBe(10)
      expect(nums[nums.length - 1]).toBe(50)
    }
    // strokes sit on either side of the centre
    const first = (s: string) => Number(/M(-?[\d.]+)/.exec(s)![1])
    expect(first(g.strokes[0])).toBeLessThan(100)
    expect(first(g.strokes[1])).toBeGreaterThan(100)
    // taller gaps get more waves
    const tall = gapGeom(100, 0, 240)
    expect((tall.strokes[0].match(/C/g) ?? []).length).toBeGreaterThan((g.strokes[0].match(/C/g) ?? []).length)
  })

  it('sizes a domain gap to the whole band plus the ruler and a row gap to its row', () => {
    let doc = base()
    const dom = doc.domains[0]!
    doc = addGap(addGap(doc, dom.id, 8, null), dom.id, 12, dom.rows[1]!.id)
    const layout = layoutDoc(doc, 48)
    const spans = layoutGaps(layout)
    const whole = spans.find((s) => s.rowId === null)!
    const band = layout.bands[0]!
    expect(whole.x).toBe(8 * band.slotW)
    expect(whole.body).toEqual({ y0: band.y0, y1: band.y1 })
    expect(whole.head).not.toBeNull()
    const one = spans.find((s) => s.rowId !== null)!
    const item = layout.items.find((i) => i.id === one.rowId)!
    expect(one.head).toBeNull()
    expect(one.body.y0).toBeGreaterThanOrEqual(item.y)
    expect(one.body.y1).toBeLessThanOrEqual(item.y + item.h)
  })
})

describe('WaveJSON "|"', () => {
  it('exports gaps as "|" over a continued character and reads them back from the file', () => {
    let doc = base()
    const dom = doc.domains[0]!
    doc = addGap(addGap(doc, dom.id, 4, dom.rows[0]!.id), dom.id, 10, null)
    const json = toWaveJson(doc)
    const [, clk, a, b] = json.signal[0] as unknown as [string, { wave: string }, { wave: string }, { wave: string }]
    expect(clk.wave[5]).toBe('|')
    expect(b.wave[5]).toBe('|')
    expect(a.wave[2]).toBe('|')
    expect(a.wave[5]).toBe('|')
    const back = parseWaveFile(serializeDoc(doc))
    expect(back.domains[0]!.gaps!.map((g) => [g.b, g.row === null ? null : back.domains[0]!.rows.findIndex((r) => r.id === g.row)]).sort((p, q) => p[0]! - q[0]!)).toEqual([[4, 0], [10, null]])
    expect(back.version).toBe(DOC_VERSION)
  })

  it('reads "|" in plain WaveDrom as a row gap, and a clock "|" as a whole-domain gap', () => {
    const text = JSON.stringify({
      signal: [
        { name: 'clk', wave: 'p.....' },
        { name: 'a', wave: '0..|.1' },
        { name: 'b', wave: '1.....' },
      ],
    })
    const doc = parseWaveFile(text)
    const d = doc.domains[0]!
    expect(d.gaps).toHaveLength(1)
    expect(d.gaps![0]).toMatchObject({ b: 6, row: d.rows[0]!.id })
    const clocked = parseWaveFile(JSON.stringify({ signal: [{ name: 'clk', wave: 'p.|...' }, { name: 'a', wave: '0.....' }] }))
    expect(clocked.domains[0]!.gaps).toEqual([expect.objectContaining({ b: 4, row: null })])
    // every row carrying "|" at the same place is one whole-domain gap
    const all = parseWaveFile(JSON.stringify({ signal: [{ name: 'a', wave: '0..|..' }, { name: 'b', wave: '1..|..' }] }))
    expect(all.domains[0]!.gaps).toEqual([expect.objectContaining({ b: 6, row: null })])
  })

  it('an unedited file keeps its exact gaps (including the ones WaveDrom cannot show)', () => {
    let doc = base()
    const dom = doc.domains[0]!
    // boundary 9 is mid-cycle and lands on a changing value, so the wave string cannot carry it
    doc = addGap(addGap(doc, dom.id, 14, dom.rows[2]!.id), dom.id, 2, null)
    const back = parseWaveFile(serializeDoc(doc))
    expect(back.domains[0]!.gaps).toEqual(doc.domains[0]!.gaps)
  })
})

describe('text rows', () => {
  function withText(): { doc: WaveDoc; id: string } {
    let doc = base()
    const r = insertRow(doc, doc.domains[0]!.id, 3, 'text')
    doc = r.doc
    const n = slotCount(doc, doc.domains[0]!)
    doc = mapRow(doc, r.rowId, (row) => ({ ...row, name: 'phase', values: Array.from({ length: n }, (_, i) => (i < 4 ? '' : i < 12 ? 'ADDR' : i < 18 ? 'DATA' : '')) }))
    return { doc, id: r.rowId }
  }

  it('starts empty, has no width and converts to and from other kinds', () => {
    const { doc, id } = withText()
    const row = doc.domains[0]!.rows.find((r) => r.id === id)!
    expect(row.kind).toBe('text')
    expect(row.width).toBe(1)
    const plain = base()
    const fresh = insertRow(plain, plain.domains[0]!.id, 0, 'text')
    expect(fresh.doc.domains[0]!.rows[0]!.values.every((v) => v === '')).toBe(true)
    const asBus = setRowKind(doc, id, 'bus').domains[0]!.rows.find((r) => r.id === id)!
    expect(asBus.kind).toBe('bus')
    expect(asBus.values[0]).toBe('x')
    expect(asBus.values[6]).toBe('ADDR')
    const asBit = setRowKind(doc, id, 'bit').domains[0]!.rows.find((r) => r.id === id)!
    expect(asBit.values[0]).toBe('0')
    expect(asBit.values[6]).toBe('1')
    const back = setRowKind(setRowKind(doc, id, 'bus'), id, 'text').domains[0]!.rows.find((r) => r.id === id)!
    expect(back.values[0]).toBe('')
    expect(back.values[6]).toBe('ADDR')
  })

  it('draws no box for empty values and one box per text span', () => {
    const { doc, id } = withText()
    const row = doc.domains[0]!.rows.find((r) => r.id === id)!
    const segs = busShape(row.values, 12, 10, 30, 'square', { style: STYLE_DEFAULTS.text, text: true })
    expect(segs.map((s) => s.kind)).toEqual(['empty', 'data', 'data', 'empty'])
    expect(segs[0]!.d).toBe('')
    expect(segs[1]!.text).toBe('ADDR')
    // 'x' and 'z' are plain text on a text row
    const lit = busShape(['x', 'z'], 12, 10, 30, 'square', { style: STYLE_DEFAULTS.text, text: true })
    expect(lit.map((s) => s.kind)).toEqual(['data', 'data'])
  })

  it('exports a bus-like "=" row with data, keeps the kind in the block and restores it from the file', () => {
    const { doc, id } = withText()
    const json = toWaveJson(doc)
    const sig = (json.signal[0] as unknown as [string, ...{ name: string; wave: string; data?: string[] }[]]).slice(1).find((s) => (s as { name: string }).name === 'phase') as { wave: string; data: string[] }
    expect(sig.wave).toMatch(/^z.*=.*=.*z/)
    expect(sig.data).toEqual(['ADDR', 'DATA'])
    expect(json.waveformer!.doc.domains[0]!.rows.find((r) => r.id === id)!.kind).toBe('text')
    const back = parseWaveFile(serializeDoc(doc))
    const row = back.domains[0]!.rows.find((r) => r.name === 'phase')!
    expect(row.kind).toBe('text')
    expect(row.values).toEqual(doc.domains[0]!.rows.find((r) => r.id === id)!.values)
  })

  it('stays a text row when the WaveJSON side was edited in WaveDrom', () => {
    const { doc } = withText()
    const json = JSON.parse(serializeDoc(doc))
    json.signal[0][1].wave = json.signal[0][1].wave // untouched clock
    json.signal[0][2].name = 'renamed'
    const back = parseWaveFile(JSON.stringify(json))
    expect(back.domains[0]!.rows[0]!.name).toBe('renamed')
    const text = parseWaveFile(JSON.stringify({ ...json, signal: json.signal.map((g: unknown[]) => g.map((s) => ((s as { name?: string }).name === 'phase' ? { ...(s as object), data: ['ADDR', 'DATA'] } : s))) }))
    expect(text.domains[0]!.rows.find((r) => r.name === 'phase')!.kind).toBe('text')
  })

  it('old (v3) files and files without style or gaps still open', () => {
    const old = JSON.parse(JSON.stringify(base()))
    old.version = 3
    const doc = coerceDoc(old)!
    expect(doc.domains[0]!.gaps).toBeUndefined()
    expect(doc.domains[0]!.rows[0]!.style).toBeUndefined()
  })
})

describe('segment shapes', () => {
  const values = ['x', 'A', 'A', 'B', 'z', 'B', 'C']
  const seg = (shape: 'hex' | 'rect' | 'round', extra = {}) =>
    busShape(values, 12, 10, 30, 'square', { style: { ...STYLE_DEFAULTS.bus, shape, ...extra } })

  it('hex has pointed ends, rect has only vertical and horizontal edges, round has arcs', () => {
    const hex = seg('hex').find((s) => s.text === 'A')!
    const rect = seg('rect').find((s) => s.text === 'A')!
    const round = seg('round').find((s) => s.text === 'A')!
    expect(hex.d).toMatch(/L/)
    expect(hex.pts.length).toBe(6)
    expect(rect.d).toMatch(/^M[\d. ]+H[\d. ]+V[\d. ]+H[\d. ]+Z$/)
    expect(rect.pts).toHaveLength(4)
    expect(round.d).toContain('A')
    // the default (no style) is the same hexagon as before
    expect(busShape(values, 12, 10, 30, 'square').find((s) => s.text === 'A')!.d).toBe(hex.d)
  })

  it('leaves a small gap between neighbouring rect and round boxes but none at the diagram edge', () => {
    for (const shape of ['rect', 'round'] as const) {
      const s = seg(shape)
      const a = s.find((x) => x.text === 'A')!
      const b = s.find((x) => x.text === 'B')!
      expect(a.R).toBeLessThan(a.x1)
      expect(b.L).toBeGreaterThan(b.x0)
      expect(s[0]!.L).toBe(0)
      expect(s[s.length - 1]!.R).toBe(7 * 12)
    }
  })

  it('clamps the corner radius to half the box and honours the radius setting', () => {
    const small = busShape(['A'], 6, 10, 30, 'square', { style: { ...STYLE_DEFAULTS.bus, shape: 'round', radius: 12 } })[0]!
    const r = Number(/A([\d.]+) /.exec(small.d)![1])
    expect(r).toBeLessThanOrEqual(3)
    const a = busShape(['A'], 48, 10, 30, 'square', { style: { ...STYLE_DEFAULTS.bus, shape: 'round', radius: 2 } })[0]!
    const b = busShape(['A'], 48, 10, 30, 'square', { style: { ...STYLE_DEFAULTS.bus, shape: 'round', radius: 8 } })[0]!
    expect(a.d).not.toBe(b.d)
    expect(busShape(['A'], 48, 10, 30, 'square', { style: { ...STYLE_DEFAULTS.bus, shape: 'round', radius: 0 } })[0]!.d).toMatch(/^M[\d. ]+H[\d. ]+V/)
  })

  it('aligns text to the centre or the left edge of the box', () => {
    const centre = busShape(['A'], 48, 10, 30, 'square', { style: { ...STYLE_DEFAULTS.bus, shape: 'rect' } })[0]!
    const left = busShape(['A'], 48, 10, 30, 'square', { style: { ...STYLE_DEFAULTS.bus, shape: 'rect', align: 'left' } })[0]!
    expect(centre.anchor).toBe('middle')
    expect(centre.tx).toBe((centre.L + centre.R) / 2)
    expect(left.anchor).toBe('start')
    expect(left.tx).toBeLessThan(centre.tx)
    expect(left.tx).toBeGreaterThan(left.L)
  })

  it('stores only what differs from the default for the kind and can apply to every row of the kind', () => {
    let doc = base()
    const dom = doc.domains[0]!
    const a = insertRow(doc, dom.id, 0, 'bus')
    const b = insertRow(a.doc, dom.id, 0, 'bus')
    doc = b.doc
    expect(rowStyleOf(doc.domains[0]!.rows[0]!)).toEqual(STYLE_DEFAULTS.bus)
    doc = setRowStyle(doc, a.rowId, { shape: 'round', radius: 7, border: false })
    const row = doc.domains[0]!.rows.find((r) => r.id === a.rowId)!
    expect(row.style).toEqual({ shape: 'round', radius: 7, border: false })
    // back to defaults clears the style
    expect(setRowStyle(doc, a.rowId, { shape: 'hex', border: true }).domains[0]!.rows.find((r) => r.id === a.rowId)!.style).toBeUndefined()
    const all = applyStyleToKind(doc, a.rowId)
    expect(rowStyleOf(all.domains[0]!.rows.find((r) => r.id === b.rowId)!)).toMatchObject({ shape: 'round', radius: 7, border: false })
    // bit rows take no style
    const bit = all.domains[0]!.rows.find((r) => r.kind === 'bit')!
    expect(setRowStyle(all, bit.id, { shape: 'rect' })).toBe(all)
    // style survives save and load
    const reread = parseWaveFile(serializeDoc(all))
    expect(rowStyleOf(reread.domains[0]!.rows.find((r) => r.id === a.rowId)!)).toMatchObject({ shape: 'round', radius: 7, border: false })
  })

  it('text rows default to round boxes', () => {
    expect(rowStyleOf({ kind: 'text' }).shape).toBe('round')
    expect(rowStyleOf({ kind: 'bus' }).shape).toBe('hex')
  })
})

describe('clock row label', () => {
  it('drops the name when the domain header is shown and keeps it when there is none', () => {
    expect(clockRowLabel({ name: 'clk_a', period: 10 }, true)).toEqual({ name: null, freq: '100 MHz' })
    expect(clockRowLabel({ name: 'clk_a', period: 10 }, false)).toEqual({ name: 'clk_a', freq: '100 MHz' })
  })

  const ctx = { zoom: 48, edgeStyle: 'slope' as const, measure: estimateMeasure }
  const build = (doc: WaveDoc, o = {}) => buildExportSvg(doc, { ...DEFAULT_OPTIONS, format: 'svg', names: true, ...o }, ctx).svg
  const nameCount = (svg: string, name: string) => (svg.match(new RegExp(`>${name}<`, 'g')) ?? []).length

  it('prints the domain name once in exports, in all three styles', () => {
    const doc = base()
    const named = { ...doc, domains: [{ ...doc.domains[0]!, name: 'clkx' }] }
    for (const style of ['paper', 'screen', 'dark'] as const) {
      const svg = build(named, { style, ruler: 'cycle' })
      expect(nameCount(svg, 'clkx')).toBe(1)
      expect(svg).toContain('100 MHz')
    }
  })

  it('keeps the name in the clock row when no header row is drawn (single domain, ruler off)', () => {
    const doc = base()
    const named = { ...doc, domains: [{ ...doc.domains[0]!, name: 'clkx' }] }
    const svg = build(named, { ruler: 'off' })
    expect(svg).toContain('clkx 100 MHz')
  })

  it('does not break async domains', () => {
    const doc = base()
    const asyncDoc = { ...doc, domains: [{ ...doc.domains[0]!, name: 'grid', clock: false }] }
    const svg = build(asyncDoc, { ruler: 'cycle' })
    expect(nameCount(svg, 'grid')).toBe(1)
    expect(svg).not.toContain('MHz')
  })
})

describe('export drawing', () => {
  const ctx = { zoom: 48, edgeStyle: 'slope' as const, measure: estimateMeasure }
  it('draws gaps in every style and keeps the svg well-formed', () => {
    let doc = base()
    const dom = doc.domains[0]!
    doc = addGap(addGap(doc, dom.id, 8, dom.rows[0]!.id), dom.id, 14, null)
    for (const style of ['paper', 'screen', 'dark'] as const) {
      const svg = buildExportSvg(doc, { ...DEFAULT_OPTIONS, format: 'svg', style }, ctx).svg
      expect(new DOMParser().parseFromString(svg, 'image/svg+xml').querySelector('parsererror')).toBeNull()
      // knock-out shape plus two strokes per piece: one row piece, domain body and ruler pieces
      expect((svg.match(/stroke="none"\/><path d="M[^"]*C[^"]*" stroke=/g) ?? []).length).toBeGreaterThanOrEqual(3)
    }
  })

  it('draws text rows without a name suffix and bus style options', () => {
    let doc = base()
    const r = insertRow(doc, doc.domains[0]!.id, 0, 'text')
    doc = mapRow(r.doc, r.rowId, (row) => ({ ...row, name: 'phase', values: row.values.map((_, i) => (i < 6 ? '' : 'IDLE')) }))
    doc = setRowStyle(doc, r.rowId, { shape: 'round', fill: 'solid', border: false, align: 'left' })
    const svg = buildExportSvg(doc, { ...DEFAULT_OPTIONS, format: 'svg' }, ctx).svg
    expect(svg).toContain('>IDLE<')
    expect(svg).toContain('text-anchor="start"')
    expect(svg).not.toContain('[0:0]')
  })
})
