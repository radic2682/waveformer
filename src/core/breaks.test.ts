import { describe, expect, it } from 'vitest'
import { deleteCycle, insertCycle } from './cycles'
import { busShape, segments } from './geometry'
import { activityBins, busSummary, transitionList } from './lod'
import { type SignalRow, type WaveDoc, coerceDoc, createDoc, normalizeBreaks, packDoc, setRange, setRowKind, shiftBreaks, transitions, trimDoc } from './model'
import { STYLE_DEFAULTS } from './rowstyle'
import { applyPattern } from './patterns'
import { copySelection, fillSelection, pasteClip } from './selection'
import {
  canMergeSegments,
  createSegment,
  mergeSegments,
  moveSegments,
  nextBoundary,
  resizeSegment,
  segmentAt,
  segmentExists,
  segmentRuns,
  setSegmentValue,
  splitSegment,
} from './segments'
import { parseWaveFile, serializeDoc, toWaveJson } from './wavedrom'

/** One bus row with A A A A A A x x on a 4-cycle document. */
function busDoc(): { doc: WaveDoc; id: string } {
  let doc = { ...createDoc(), cycles: 4 }
  const id = doc.domains[0]!.rows[0]!.id
  doc = setRowKind(doc, id, 'bus')
  doc = setRange(doc, id, 0, 8, 'x')
  doc = setRange(doc, id, 0, 6, 'A')
  return { doc, id }
}
const row = (doc: WaveDoc, id: string): SignalRow => doc.domains[0]!.rows.find((r) => r.id === id)!
const runs = (doc: WaveDoc, id: string) => {
  const r = row(doc, id)
  return segmentRuns(r.values, r.values.length, 'x', r.breaks).map((s) => [s.start, s.end])
}

describe('normalizeBreaks', () => {
  it('keeps only sorted, unique breaks where the value equals the previous cell', () => {
    const v = ['A', 'A', 'B', 'B', 'B', 'A']
    expect(normalizeBreaks(v, [4, 1, 1, 2, 5, 0, 9, 2.5])).toEqual([1, 4])
    expect(normalizeBreaks(v, [])).toBeUndefined()
    expect(normalizeBreaks(v, undefined)).toBeUndefined()
  })

  it('shifts and drops breaks around inserted and removed cells', () => {
    expect(shiftBreaks([2, 5], 4, 2)).toEqual([2, 7])
    expect(shiftBreaks([2, 5, 8], 4, -2)).toEqual([2, 6])
    expect(shiftBreaks([2, 5, 6], 4, -2)).toEqual([2, 4])
    expect(shiftBreaks([5], 4, -2)).toEqual([])
  })
})

describe('segments with breaks', () => {
  it('splits equal neighbours into separate runs and finds the one under a slot', () => {
    const v = ['A', 'A', 'A', 'A', 'x', 'B']
    expect(segmentRuns(v, 6, 'x', [2])).toEqual([
      { start: 0, end: 2, value: 'A' },
      { start: 2, end: 4, value: 'A' },
      { start: 5, end: 6, value: 'B' },
    ])
    expect(segmentAt(v, 3, 'x', [2])).toEqual({ start: 2, end: 4, value: 'A' })
    expect(segmentAt(v, 1, 'x', [2])).toEqual({ start: 0, end: 2, value: 'A' })
    expect(segmentAt(v, 1, 'x')).toEqual({ start: 0, end: 4, value: 'A' })
    expect(nextBoundary(v, 0, 1, [2])).toBe(2)
    expect(segments(v.slice(0, 4), [2]).map((s) => [s.start, s.end])).toEqual([
      [0, 2],
      [2, 4],
    ])
  })

  it('transitions and the level-of-detail index count a break as a transition', () => {
    const v = ['A', 'A', 'A', 'B']
    expect(transitions(v, [2])).toEqual([2, 3])
    expect([...transitionList(v, 4, [2])]).toEqual([2, 3])
    expect([...transitionList(v, 4)]).toEqual([3])
    const bins = activityBins(['A', 'A', 'A', 'A'], 4, 4, [1, 2, 3])
    expect([...bins].some((b) => b > 0)).toBe(true)
    expect([...activityBins(['A', 'A', 'A', 'A'], 4, 4)].every((b) => b === 0)).toBe(true)
    const a = { slotA: 0, slotB: 4, n: 4, slotW: 1, cell: 2, top: 0, bottom: 10 }
    expect(busSummary(['A', 'A', 'A', 'A'], a, [2]).d).toContain('V')
    expect(busSummary(['A', 'A', 'A', 'A'], a).d).not.toContain('V')
  })
})

describe('busShape at a break', () => {
  const vals = ['A', 'A', 'A', 'A', 'B', 'B']
  it('hex draws a pointed end and start where the break is', () => {
    const merged = busShape(vals, 12, 10, 30, 'square')
    const split = busShape(vals, 12, 10, 30, 'square', { breaks: [2] })
    expect(merged).toHaveLength(2)
    expect(split).toHaveLength(3)
    expect(split[0]!.text).toBe('A')
    expect(split[1]!.text).toBe('A')
    // the first box ends in a point (a vertex at the middle height) and the second starts with one
    expect(split[0]!.pts.some(([x, y]) => x === split[0]!.x1 && y === 20)).toBe(true)
    expect(split[1]!.pts.some(([x, y]) => x === split[1]!.x0 && y === 20)).toBe(true)
  })

  it('rect and round leave a gap between the two equal boxes', () => {
    for (const shape of ['rect', 'round'] as const) {
      const segs = busShape(vals, 12, 10, 30, 'square', { style: { ...STYLE_DEFAULTS.bus, shape, radius: 4 }, breaks: [2] })
      expect(segs).toHaveLength(3)
      expect(segs[1]!.L - segs[0]!.R).toBeGreaterThan(0)
    }
  })

  it('a break between different values changes nothing', () => {
    expect(busShape(vals, 12, 10, 30, 'square', { breaks: [4] })).toEqual(busShape(vals, 12, 10, 30, 'square'))
  })
})

describe('model: row values and breaks', () => {
  it('setRange drops breaks inside the range and any that no longer join equal cells', () => {
    const { doc, id } = busDoc()
    let d = splitSegment(doc, id, 3)
    expect(row(d, id).breaks).toEqual([3])
    d = setRange(d, id, 2, 5, 'A')
    expect(row(d, id).breaks).toBeUndefined()
    d = splitSegment(d, id, 3)
    d = setRange(d, id, 3, 4, 'B')
    expect(row(d, id).breaks).toBeUndefined()
  })

  it('survives run-length packing and a reload, and junk is dropped', () => {
    const { doc, id } = busDoc()
    const long = splitSegment({ ...doc, cycles: 40 }, id, 3)
    expect(row(trimDoc(long), id).values.length).toBe(80)
    const packed = packDoc(trimDoc(long))
    const pr = packed.domains[0]!.rows[0] as unknown as { runs?: unknown; breaks?: number[] }
    expect(pr.runs).toBeDefined()
    expect(pr.breaks).toEqual([3])
    const back = coerceDoc(JSON.parse(JSON.stringify(packed)))!
    expect(back.domains[0]!.rows[0]!.breaks).toEqual([3])
    const dirty = JSON.parse(JSON.stringify(splitSegment(doc, id, 3)))
    dirty.domains[0].rows[0].breaks = [3, 3, 'x', 0, 99, 5.5, 1]
    expect(coerceDoc(dirty)!.domains[0]!.rows[0]!.breaks).toEqual([1, 3])
  })

  it('conversion to a bit row drops breaks, to a text row keeps them', () => {
    const { doc, id } = busDoc()
    const split = splitSegment(doc, id, 3)
    expect(row(setRowKind(split, id, 'bit'), id).breaks).toBeUndefined()
    expect(row(setRowKind(split, id, 'text'), id).breaks).toEqual([3])
  })

  it('files without breaks open as before', () => {
    const { doc } = busDoc()
    expect(coerceDoc(JSON.parse(JSON.stringify(doc)))!.domains[0]!.rows[0]!.breaks).toBeUndefined()
  })
})

describe('cycle insert and delete', () => {
  it('shifts breaks with the cells and drops those inside a deleted cycle', () => {
    const { doc, id } = busDoc()
    let d = setRange(doc, id, 0, 8, 'A')
    d = splitSegment(splitSegment(splitSegment(d, id, 2), id, 4), id, 5)
    expect(row(d, id).breaks).toEqual([2, 4, 5])
    const dom = d.domains[0]!.id
    expect(row(insertCycle(d, dom, 1), id).breaks).toEqual([4, 6, 7])
    expect(row(deleteCycle(d, dom, 2), id).breaks).toEqual([2, 4])
    expect(row(deleteCycle(d, dom, 0), id).breaks).toEqual([2, 3])
  })
})

describe('segment edits keep equal neighbours apart', () => {
  it('create next to an equal value keeps both boxes', () => {
    const { doc, id } = busDoc()
    const made = createSegment(doc, id, 6, 8, 'A')
    expect(row(made.doc, id).breaks).toEqual([6])
    expect(runs(made.doc, id)).toEqual([
      [0, 6],
      [6, 8],
    ])
    expect(segmentExists(made.doc, { rowId: id, start: 0, end: 8 })).toBe(false)
  })

  it('typing the same value into the next segment does not merge it', () => {
    let { doc } = busDoc()
    const id = doc.domains[0]!.rows[0]!.id
    doc = setSegmentValue(doc, id, 6, 8, 'B')
    doc = setSegmentValue(doc, id, 6, 8, 'A')
    expect(row(doc, id).breaks).toEqual([6])
    // clearing removes the boundary breaks as well
    doc = setSegmentValue(doc, id, 6, 8, 'x')
    expect(row(doc, id).breaks).toBeUndefined()
  })

  it('moving one of two equal segments leaves the other and separates again where it lands', () => {
    let { doc, id } = busDoc()
    doc = createSegment(doc, id, 6, 8, 'A').doc
    const dom = doc.domains[0]!.id
    const moved = moveSegments(doc, dom, [{ rowId: id, start: 6, end: 8 }], -2, 0).doc
    expect(runs(moved, id)).toEqual([
      [0, 4],
      [4, 6],
    ])
    expect(row(moved, id).breaks).toEqual([4])
    // the first of the two moves alone, too
    const first = moveSegments(doc, dom, [{ rowId: id, start: 0, end: 6 }], 0, 0).doc
    expect(first).toBe(doc)
  })

  it('resizing a segment onto an equal neighbour does not merge them', () => {
    let { doc, id } = busDoc()
    doc = setSegmentValue(doc, id, 6, 8, 'A')
    doc = splitSegment(doc, id, 6)
    doc = resizeSegment(doc, { rowId: id, start: 0, end: 6 }, 'end', 4).doc
    expect(runs(doc, id)).toEqual([
      [0, 4],
      [6, 8],
    ])
    const grown = resizeSegment(doc, { rowId: id, start: 0, end: 4 }, 'end', 6).doc
    expect(row(grown, id).breaks).toEqual([6])
    expect(runs(grown, id)).toEqual([
      [0, 6],
      [6, 8],
    ])
  })

  it('Alt insert shifts the segments after it and keeps their breaks', () => {
    let { doc, id } = busDoc()
    doc = splitSegment(doc, id, 3)
    const ins = createSegment(doc, id, 0, 2, 'B', 'insert').doc
    expect(row(ins, id).values.slice(0, 8).join('')).toBe('BBAAAAAA')
    expect(row(ins, id).breaks).toEqual([5])
  })

  it('split and merge', () => {
    const { doc, id } = busDoc()
    expect(splitSegment(doc, id, 0)).toBe(doc)
    expect(splitSegment(doc, id, 7)).toBe(doc)
    const s = splitSegment(doc, id, 2)
    expect(canMergeSegments(row(s, id), 0, 6)).toBe(true)
    expect(canMergeSegments(row(s, id), 0, 2)).toBe(false)
    expect(row(mergeSegments(s, id, 0, 6), id).breaks).toBeUndefined()
    expect(mergeSegments(s, id, 0, 2)).toBe(s)
  })
})

describe('range edits', () => {
  it('fill clears breaks inside, copy carries them and paste puts them back', () => {
    let { doc, id } = busDoc()
    doc = setRange(doc, id, 0, 8, 'A')
    doc = splitSegment(splitSegment(doc, id, 2), id, 5)
    const dom = doc.domains[0]!.id
    const sel = { domainId: dom, r0: 0, r1: 0, s0: 1, s1: 6 }
    const clip = copySelection(doc, sel)!
    expect(clip.rows[0]!.breaks).toEqual([1, 4])
    expect(row(fillSelection(doc, sel, 'z'), id).breaks).toBeUndefined()
    const plain = setRange(doc, id, 0, 8, 'A')
    expect(row(pasteClip(plain, dom, 0, 0, clip).doc, id).breaks).toEqual([1, 4])
    expect(row(pasteClip(doc, dom, 0, 0, clip, 'insert').doc, id).breaks).toEqual([1, 4, 7, 10])
  })

  it('applying a pattern clears the breaks it covers', () => {
    let { doc, id } = busDoc()
    doc = splitSegment(doc, id, 2)
    const spec = { kind: 'counter', start: '1', step: 0, every: 6, radix: 'dec' } as unknown as Parameters<typeof applyPattern>[2]
    const out = applyPattern(doc, { domainId: doc.domains[0]!.id, r0: 0, r1: 0, s0: 0, s1: 6 }, spec, 1)
    expect(row(out, id).breaks).toBeUndefined()
  })
})

describe('WaveJSON round trip', () => {
  type Sig = { name: string; wave: string; data?: string[] }
  const sigOf = (json: { signal: unknown[] }, name: string) => (json.signal[0] as unknown[]).find((x) => typeof x === 'object' && (x as Sig).name === name) as Sig

  it('exports "=" at each break with its own data entry', () => {
    let { doc, id } = busDoc()
    doc = splitSegment(doc, id, 4)
    const sig = sigOf(toWaveJson(doc), row(doc, id).name)
    expect(sig.wave.startsWith('=.=')).toBe(true)
    expect(sig.data).toEqual(['A', 'A'])
  })

  it('imports === with equal data as three boxes and writes it back unchanged', () => {
    const src = JSON.stringify({ signal: [{ name: 'clk', wave: 'p...' }, { name: 'cnt', wave: '===.', data: ['0', '0', '0'] }] })
    const doc = parseWaveFile(src)
    const cnt = doc.domains[0]!.rows.find((r) => r.name === 'cnt')!
    expect(cnt.kind).toBe('bus')
    expect(cnt.breaks).toEqual([2, 4])
    const sig = sigOf(JSON.parse(serializeDoc(doc)), 'cnt')
    expect(sig.wave).toBe('===.')
    expect(sig.data).toEqual(['0', '0', '0'])
    // a dot still continues one segment
    const dots = parseWaveFile(JSON.stringify({ signal: [{ name: 'clk', wave: 'p..' }, { name: 'a', wave: '=..', data: ['7'] }] }))
    expect(dots.domains[0]!.rows.find((r) => r.name === 'a')!.breaks).toBeUndefined()
  })

  it('keeps breaks through the embedded document', () => {
    let { doc, id } = busDoc()
    doc = splitSegment(doc, id, 4)
    expect(row(parseWaveFile(serializeDoc(doc)), id).breaks).toEqual([4])
  })

  it('the repeat syntax (=)*N with one value per "=" gives N boxes', () => {
    const doc = parseWaveFile(JSON.stringify({ signal: [{ name: 'clk', wave: 'p....' }, { name: 'v', wave: '(=)*4.', data: ['9'] }] }))
    const v = doc.domains[0]!.rows.find((r) => r.name === 'v')!
    expect(segmentRuns(v.values, v.values.length, 'x', v.breaks).filter((r) => r.value === '9')).toHaveLength(4)
  })
})
