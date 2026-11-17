import { describe, expect, it } from 'vitest'
import { gapsOf } from '../../core/gaps'
import { type WaveDoc, addArrow, createDoc, insertRow } from '../../core/model'
import { deriveSelectionInfo } from './selectionAdapter'
import { clockOf, formatGates, formatMode, gapAtCells, parseGates, resolveFormat } from './formatMode'
import type { SelectionInfo } from './selectionInfo'

function sample(): { doc: WaveDoc; bit: string; bus: string; text: string; domain: string } {
  let doc = createDoc()
  const domain = doc.domains[0]!.id
  const a = insertRow(doc, domain, 0, 'bit', 'rb')
  const b = insertRow(a.doc, domain, 1, 'bus', 'rd')
  const c = insertRow(b.doc, domain, 2, 'text', 'rt')
  doc = c.doc
  return { doc, bit: 'rb', bus: 'rd', text: 'rt', domain }
}

describe('formatMode', () => {
  it('maps each selection kind to one bar mode', () => {
    const cases: [SelectionInfo, string][] = [
      [{ kind: 'none', domainId: null }, 'none'],
      [{ kind: 'cells', domainId: 'd', rowIds: [], s0: 0, s1: 1, rowKinds: ['bit'] }, 'cells'],
      [{ kind: 'segments', domainId: 'd', items: [], rowKind: 'bus' }, 'bus'],
      [{ kind: 'segments', domainId: 'd', items: [], rowKind: 'text' }, 'text'],
      [{ kind: 'rows', rowIds: [] }, 'rows'],
      [{ kind: 'arrow', id: 'a' }, 'arrow'],
      [{ kind: 'dimension', id: 'n' }, 'dimension'],
      [{ kind: 'clockRow', rowId: 'r' }, 'clock'],
    ]
    for (const [info, mode] of cases) expect(formatMode(info)).toBe(mode)
  })
})

describe('resolveFormat', () => {
  it('falls back to nothing when the selection points at missing things', () => {
    const { doc } = sample()
    expect(resolveFormat(doc, { kind: 'rows', rowIds: ['gone'] }).mode).toBe('none')
    expect(resolveFormat(doc, { kind: 'arrow', id: 'gone' }).mode).toBe('none')
    expect(resolveFormat(doc, { kind: 'dimension', id: 'gone' }).mode).toBe('none')
    expect(resolveFormat(doc, { kind: 'clockRow', rowId: 'gone' }).mode).toBe('none')
    expect(resolveFormat(doc, { kind: 'cells', domainId: 'gone', rowIds: ['rb'], s0: 0, s1: 2, rowKinds: ['bit'] }).mode).toBe('none')
  })

  it('uses the first domain when nothing is selected', () => {
    const { doc, domain } = sample()
    const t = resolveFormat(doc, { kind: 'none', domainId: null })
    expect(t.mode === 'none' && t.domain?.id).toBe(domain)
  })

  it('resolves cells, segments and rows', () => {
    const { doc, domain } = sample()
    const cells = resolveFormat(doc, { kind: 'cells', domainId: domain, rowIds: ['rb', 'rd'], s0: 0, s1: 4, rowKinds: ['bit', 'bus'] })
    expect(cells.mode === 'cells' && cells.rows.map((r) => r.id)).toEqual(['rb', 'rd'])
    const seg = resolveFormat(doc, { kind: 'segments', domainId: domain, items: [{ rowId: 'rd', start: 0, end: 2 }], rowKind: 'bus' })
    expect(seg.mode).toBe('bus')
    const rows = resolveFormat(doc, { kind: 'rows', rowIds: ['rb', 'rt'] })
    expect(rows.mode === 'rows' && rows.rows.length).toBe(2)
  })

  it('resolves an arrow', () => {
    const { doc } = sample()
    const made = addArrow(doc, { rowId: 'rb', b: 1 }, { rowId: 'rd', b: 3 }, 'a1')
    expect(resolveFormat(made.doc, { kind: 'arrow', id: 'a1' }).mode).toBe('arrow')
  })
})

describe('deriveSelectionInfo', () => {
  it('gives nothing without a selection', () => {
    const { doc } = sample()
    expect(deriveSelectionInfo(doc, { sel: null, rowIds: [], arrowId: null, dimId: null })).toEqual({ kind: 'none', domainId: null })
  })

  it('reports cells for bit rows and segments for bus-only or text-only ranges', () => {
    const { doc, domain } = sample()
    const sel = (r0: number, r1: number) => ({ domainId: domain, r0, r1, s0: 0, s1: 4 })
    expect(deriveSelectionInfo(doc, { sel: sel(0, 0), rowIds: [], arrowId: null, dimId: null }).kind).toBe('cells')
    expect(deriveSelectionInfo(doc, { sel: sel(0, 1), rowIds: [], arrowId: null, dimId: null }).kind).toBe('cells')
    const bus = deriveSelectionInfo(doc, { sel: sel(1, 1), rowIds: [], arrowId: null, dimId: null })
    expect(bus).toMatchObject({ kind: 'segments', rowKind: 'bus' })
    const text = deriveSelectionInfo(doc, { sel: sel(2, 2), rowIds: [], arrowId: null, dimId: null })
    expect(text).toMatchObject({ kind: 'segments', rowKind: 'text' })
  })

  it('prefers arrow, then rows, over a cell range', () => {
    const { doc, domain } = sample()
    const made = addArrow(doc, { rowId: 'rb', b: 1 }, { rowId: 'rd', b: 3 }, 'a1')
    const sel = { domainId: domain, r0: 0, r1: 0, s0: 0, s1: 2 }
    expect(deriveSelectionInfo(made.doc, { sel, rowIds: ['rb'], arrowId: 'a1', dimId: null }).kind).toBe('arrow')
    expect(deriveSelectionInfo(made.doc, { sel, rowIds: ['rb'], arrowId: null, dimId: null }).kind).toBe('rows')
  })
})

describe('gapAtCells', () => {
  it('puts a row break on a partial pick and a domain break on a full pick', () => {
    const { doc, domain } = sample()
    const d = doc.domains[0]!
    const one = gapAtCells(doc, d, [d.rows[0]!], 4, 8)
    expect(gapsOf(one.domains[0]!)).toEqual([expect.objectContaining({ b: 4, row: 'rb' })])
    const all = gapAtCells(doc, d, d.rows, 4, 8)
    expect(gapsOf(all.domains[0]!)).toEqual([expect.objectContaining({ b: 4, row: null })])
    expect(domain).toBe(d.id)
  })
})

describe('gates', () => {
  it('parses and formats cycle ranges', () => {
    expect(parseGates('2-4, 8-10')).toEqual([[2, 4], [8, 10]])
    expect(parseGates('')).toEqual([])
    expect(parseGates('4-2')).toBeNull()
    expect(parseGates('x')).toBeNull()
    expect(formatGates([[2, 4], [8, 10]])).toBe('2-4, 8-10')
  })

  it('reads clock fields with defaults', () => {
    const { doc } = sample()
    expect(clockOf(doc.domains[0]!.rows[0]!)).toEqual({ div: 1, phase: 0, gates: [] })
  })
})
