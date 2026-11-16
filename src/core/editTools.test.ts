import { describe, expect, it } from 'vitest'
import {
  type WaveDoc,
  clampNameWidth,
  coerceDoc,
  createDoc,
  nameWidthOf,
  newRow,
  rowValues,
  setNameWidth,
  setRange,
  setRowKind,
  slotCount,
} from './model'
import { applyPattern, parseRepeat, patternApplies, patternError, patternValues } from './patterns'
import type { Selection } from './selection'
import {
  canMoveRows,
  copyName,
  deleteRows,
  duplicateRows,
  moveRowsBy,
  orderedRowIds,
  pickRow,
  pruneRowPick,
  rowRange,
  setRowsColor,
  setRowsKind,
} from './rowops'
import { mapCursor, parseSource, sameDoc, sourceText } from './source'
import { parseWaveFile, serializeDoc } from './wavedrom'
import { layoutDoc, ROW_HEIGHTS } from './geometry'
import { findRows, stepIndex } from '../app/edit/find'

function base(): WaveDoc {
  return { ...createDoc(), cycles: 4 }
}
const rows = (doc: WaveDoc) => doc.domains[0]!.rows
const ids = (doc: WaveDoc) => rows(doc).map((r) => r.id)
const names = (doc: WaveDoc) => rows(doc).map((r) => r.name)
const vals = (doc: WaveDoc, i: number) => rowValues(rows(doc)[i]!, slotCount(doc, doc.domains[0]!)).join('')
const sel = (doc: WaveDoc, r0: number, r1: number, s0: number, s1: number): Selection => ({ domainId: doc.domains[0]!.id, r0, r1, s0, s1 })

/** 버스 행이 하나 섞인 문서: sig0 sig1 sig2 data0(bus) sig3 sig4 */
function withBus(): WaveDoc {
  const doc = base()
  const d = doc.domains[0]!
  const bus = { ...newRow('bus', 'data0', slotCount(doc, d)), width: 8 }
  return { ...doc, domains: [{ ...d, rows: [...d.rows.slice(0, 3), bus, ...d.rows.slice(3)] }] }
}

describe('pattern values', () => {
  const bit = { kind: 'bit' as const, width: 1 }
  const bus = { kind: 'bus' as const, width: 8 }

  it('repeats a bit pattern with 1T units', () => {
    expect(patternValues({ kind: 'repeat', text: '0110' }, bit, 8, 2)?.join('')).toBe('0011110000111100'.slice(0, 8))
    expect(patternValues({ kind: 'repeat', text: '10' }, bit, 6, 1)?.join('')).toBe('101010')
  })

  it('ignores spaces and rejects bad bit characters', () => {
    expect(parseRepeat('0 1, 1', 'bit')).toEqual(['0', '1', '1'])
    expect(parseRepeat('012', 'bit')).toBeNull()
    expect(parseRepeat('', 'bit')).toBeNull()
    expect(patternValues({ kind: 'repeat', text: 'ab' }, bit, 4, 1)).toBeNull()
  })

  it('repeats bus values split by spaces', () => {
    expect(patternValues({ kind: 'repeat', text: 'A B x' }, bus, 6, 1)).toEqual(['A', 'B', 'x', 'A', 'B', 'x'])
  })

  it('toggles every N cells from the chosen start', () => {
    expect(patternValues({ kind: 'toggle', every: 2, start: '0' }, bit, 8, 1)?.join('')).toBe('00110011')
    expect(patternValues({ kind: 'toggle', every: 1, start: '1' }, bit, 4, 2)?.join('')).toBe('1100')
    expect(patternValues({ kind: 'toggle', every: 1, start: '0' }, bus, 4, 1)).toBeNull()
  })

  it('makes a one-time pulse of width N', () => {
    expect(patternValues({ kind: 'pulse', width: 2, level: '1' }, bit, 8, 1)?.join('')).toBe('11000000')
    expect(patternValues({ kind: 'pulse', width: 1, level: '0' }, bit, 6, 2)?.join('')).toBe('001111')
  })

  it('counts on bus rows in the chosen radix', () => {
    const out = patternValues({ kind: 'counter', start: '0', step: 1, every: 1, radix: 'hex' }, bus, 6, 2)
    expect(out).toEqual(['00', '00', '01', '01', '02', '02'])
    const dec = patternValues({ kind: 'counter', start: '10', step: 5, every: 2, radix: 'dec' }, bus, 4, 1)
    expect(dec).toEqual(['10', '10', '15', '15'])
    expect(patternValues({ kind: 'counter', start: '0', step: 1, every: 1, radix: 'hex' }, bit, 4, 1)).toBeNull()
  })

  it('wraps the counter at the bus width', () => {
    const out = patternValues({ kind: 'counter', start: 'E', step: 1, every: 1, radix: 'hex' }, { kind: 'bus', width: 4 }, 3, 1)
    expect(out).toEqual(['E', 'F', '0'])
  })

  it('reports an unreadable counter start', () => {
    expect(patternError({ kind: 'counter', start: 'zz', step: 1, every: 1, radix: 'dec' })).not.toBeNull()
    expect(patternError({ kind: 'counter', start: '3', step: 1, every: 1, radix: 'dec' })).toBeNull()
    expect(patternError({ kind: 'repeat', text: '' })).not.toBeNull()
  })
})

describe('apply pattern', () => {
  it('fills only the selected cells and rows, leaving the rest', () => {
    let doc = withBus()
    doc = setRange(doc, rows(doc)[1]!.id, 0, 8, '1')
    const out = applyPattern(doc, sel(doc, 0, 1, 2, 6), { kind: 'repeat', text: '10' }, 2)
    expect(vals(out, 0)).toBe('00' + '1100' + '00')
    expect(vals(out, 1)).toBe('11' + '1100' + '11')
    expect(vals(out, 2)).toBe(vals(doc, 2))
  })

  it('skips rows the pattern does not fit and returns the same doc if nothing changes', () => {
    const doc = withBus()
    const busOnlyToggle = applyPattern(doc, sel(doc, 3, 3, 0, 4), { kind: 'toggle', every: 1, start: '1' }, 1)
    expect(busOnlyToggle).toBe(doc)
    expect(patternApplies(doc, sel(doc, 3, 3, 0, 4), { kind: 'toggle', every: 1, start: '1' })).toBe(false)
    const again = applyPattern(doc, sel(doc, 0, 0, 0, 8), { kind: 'repeat', text: '0' }, 1)
    expect(again).toBe(doc)
  })

  it('applies a counter to bus rows in a mixed selection and leaves bit rows', () => {
    const doc = withBus()
    const out = applyPattern(doc, sel(doc, 2, 4, 0, 8), { kind: 'counter', start: '1', step: 1, every: 1, radix: 'dec' }, 2)
    expect(vals(out, 2)).toBe(vals(doc, 2))
    expect(rowValues(rows(out)[3]!, 8)).toEqual(['1', '1', '2', '2', '3', '3', '4', '4'])
    expect(vals(out, 4)).toBe(vals(doc, 4))
  })

  it('is one new document, so a single undo step restores the old one', () => {
    const doc = base()
    const out = applyPattern(doc, sel(doc, 0, 2, 0, 8), { kind: 'pulse', width: 1, level: '1' }, 2)
    expect(out).not.toBe(doc)
    expect(doc.domains[0]!.rows[0]!.values.every((v) => v === '0')).toBe(true)
    expect(vals(out, 0)).toBe('11000000')
  })
})

describe('duplicate and multi-row operations', () => {
  it('duplicates a row right after the last picked row with a new name and id', () => {
    const doc = base()
    const fresh = ['n1']
    const { doc: out, ids: made } = duplicateRows(doc, [rows(doc)[1]!.id], fresh)
    expect(names(out)).toEqual(['sig0', 'sig1', 'sig1_2', 'sig2', 'sig3', 'sig4'])
    expect(made).toEqual(['n1'])
    expect(rows(out)[2]!.id).toBe('n1')
    expect(rows(out)[2]!.values).not.toBe(rows(out)[1]!.values)
  })

  it('duplicates several rows together, keeping order, after the last one', () => {
    const doc = base()
    const pick = [rows(doc)[3]!.id, rows(doc)[1]!.id]
    const { doc: out } = duplicateRows(doc, pick, ['a', 'b'])
    expect(names(out)).toEqual(['sig0', 'sig1', 'sig2', 'sig3', 'sig1_2', 'sig3_2', 'sig4'])
    expect(rows(out)[4]!.id).toBe('a')
    expect(rows(out)[5]!.id).toBe('b')
  })

  it('copies values and color, not arrows', () => {
    let doc = base()
    const r0 = rows(doc)[0]!.id
    doc = setRange(doc, r0, 0, 4, '1')
    doc = setRowsColor(doc, [r0], '#123456')
    doc = { ...doc, arrows: [{ id: 'a1', from: { rowId: r0, b: 0 }, to: { rowId: r0, b: 4 }, label: '', shape: 'curve' }] }
    const { doc: out } = duplicateRows(doc, [r0], ['c0'])
    expect(rows(out)[1]!.color).toBe('#123456')
    expect(vals(out, 1)).toBe(vals(out, 0))
    expect(out.arrows).toHaveLength(1)
  })

  it('numbers copy names without clashing', () => {
    expect(copyName('sig', new Set(['sig']))).toBe('sig_2')
    expect(copyName('sig_2', new Set(['sig', 'sig_2']))).toBe('sig_3')
    expect(copyName('sig', new Set(['sig', 'sig_2', 'sig_3']))).toBe('sig_4')
  })

  it('sets color and kind for many rows', () => {
    const doc = base()
    const pick = [rows(doc)[0]!.id, rows(doc)[2]!.id]
    const colored = setRowsColor(doc, pick, '#abcdef')
    expect(rows(colored).map((r) => r.color)).toEqual(['#abcdef', null, '#abcdef', null, null])
    const bus = setRowsKind(doc, pick, 'bus')
    expect(rows(bus).map((r) => r.kind)).toEqual(['bus', 'bit', 'bus', 'bit', 'bit'])
  })

  it('deletes many rows and the arrows that touch them', () => {
    let doc = base()
    const [a, b, c] = ids(doc)
    doc = { ...doc, arrows: [{ id: 'x', from: { rowId: a!, b: 0 }, to: { rowId: c!, b: 2 }, label: '', shape: 'curve' }] }
    const out = deleteRows(doc, [a!, b!])
    expect(names(out)).toEqual(['sig2', 'sig3', 'sig4'])
    expect(out.arrows).toHaveLength(0)
  })

  it('moves picked rows up and down as a block and stops at the edges', () => {
    const doc = base()
    const [r0, r1, r2, r3] = ids(doc)
    expect(names(moveRowsBy(doc, [r2!, r3!], -1))).toEqual(['sig0', 'sig2', 'sig3', 'sig1', 'sig4'])
    expect(names(moveRowsBy(doc, [r0!, r2!], -1))).toEqual(['sig0', 'sig2', 'sig1', 'sig3', 'sig4'])
    expect(canMoveRows(doc, [r0!], -1)).toBe(false)
    expect(moveRowsBy(doc, [r0!, r1!], -1)).toBe(doc)
    expect(names(moveRowsBy(doc, [r1!, r3!], 1))).toEqual(['sig0', 'sig2', 'sig1', 'sig4', 'sig3'])
  })

  it('orders ids by document order and drops unknown ids', () => {
    const doc = base()
    expect(orderedRowIds(doc, [ids(doc)[3]!, 'nope', ids(doc)[0]!])).toEqual([ids(doc)[0], ids(doc)[3]])
  })

  it('picks rows with ctrl and shift clicks', () => {
    const doc = base()
    const [r0, r1, r2, r3] = ids(doc)
    let pick = pickRow(doc, { ids: [], anchor: null }, r1!, { ctrl: false, shift: false })
    expect(pick.ids).toEqual([r1])
    pick = pickRow(doc, pick, r3!, { ctrl: true, shift: false })
    expect(pick.ids).toEqual([r1, r3])
    pick = pickRow(doc, pick, r1!, { ctrl: true, shift: false })
    expect(pick.ids).toEqual([r3])
    pick = pickRow(doc, { ids: [r0!], anchor: r0! }, r2!, { ctrl: false, shift: true })
    expect(pick.ids).toEqual([r0, r1, r2])
    expect(rowRange(doc, r3!, r1!)).toEqual([r1, r2, r3])
  })

  it('prunes deleted rows from the pick', () => {
    const doc = base()
    const pick = { ids: [ids(doc)[0]!, 'gone'], anchor: 'gone' }
    expect(pruneRowPick(doc, pick)).toEqual({ ids: [ids(doc)[0]], anchor: null })
    const same = { ids: [ids(doc)[0]!], anchor: ids(doc)[0]! }
    expect(pruneRowPick(doc, same)).toBe(same)
  })
})

describe('source pane', () => {
  it('hides the waveformer block by default and shows it on request', () => {
    const doc = base()
    const hidden = sourceText(doc, false)
    const shown = sourceText(doc, true)
    expect(hidden).not.toContain('waveformer')
    expect(shown).toContain('"waveformer"')
    expect(() => JSON.parse(hidden)).not.toThrow()
    expect(JSON.parse(hidden).signal).toBeInstanceOf(Array)
  })

  it('reads its own text back as the same document', () => {
    const doc = withBus()
    for (const ext of [false, true]) {
      const res = parseSource(sourceText(doc, ext), doc, ext)
      expect(res.ok && res.doc === doc).toBe(true)
    }
  })

  it('applies a text edit and keeps colors, radix and row ids', () => {
    let doc = withBus()
    doc = setRowsColor(doc, [rows(doc)[0]!.id], '#ff0000')
    const busRow = rows(doc)[3]!
    doc = { ...doc, domains: [{ ...doc.domains[0]!, rows: rows(doc).map((r) => (r.id === busRow.id ? { ...r, radix: 'hex' as const } : r)) }] }
    const edited = sourceText(doc, false).replace(/"name":"sig1","wave":"[^"]*"/, '"name":"sig1","wave":"1.0.1.0."')
    const res = parseSource(edited, doc, false)
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(rows(res.doc).map((r) => r.id)).toEqual(ids(doc))
    expect(rows(res.doc)[0]!.color).toBe('#ff0000')
    expect(rows(res.doc)[3]!.radix).toBe('hex')
    expect(vals(res.doc, 1)).not.toBe(vals(doc, 1))
  })

  it('keeps a renamed row identity and color by position', () => {
    let doc = base()
    doc = setRowsColor(doc, [rows(doc)[2]!.id], '#00aa00')
    const edited = sourceText(doc, false).replace('"name":"sig2"', '"name":"renamed"')
    const res = parseSource(edited, doc, false)
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(names(res.doc)[2]).toBe('renamed')
    expect(rows(res.doc)[2]!.id).toBe(rows(doc)[2]!.id)
    expect(rows(res.doc)[2]!.color).toBe('#00aa00')
  })

  it('adds and removes rows through the text', () => {
    const doc = base()
    const removed = sourceText(doc, false).replace(/\s*\{"name":"sig4"[^\n]*\n/, '\n').replace(/,(\s*\])/, '$1')
    const res = parseSource(removed, doc, false)
    expect(res.ok).toBe(true)
    if (res.ok) expect(names(res.doc)).toEqual(['sig0', 'sig1', 'sig2', 'sig3'])
  })

  it('reports invalid JSON with the line number and leaves the document alone', () => {
    const doc = base()
    const res = parseSource('{\n  "signal": [\n    {"name": "a", "wave": "01"\n  ]\n}', doc, false)
    expect(res.ok).toBe(false)
    if (!res.ok) {
      expect(res.line).toBeGreaterThan(0)
      expect(res.message).toContain('줄')
    }
    const noSignal = parseSource('{"a": 1}', doc, false)
    expect(noSignal.ok).toBe(false)
  })

  it('accepts JSON5 shorthand like WaveDrom users write', () => {
    const doc = base()
    const res = parseSource("{ signal: [ { name: 'clk2', wave: 'p...' }, { name: 'q', wave: '01.0' } ] }", doc, false)
    expect(res.ok).toBe(true)
    if (res.ok) expect(names(res.doc)).toContain('q')
  })

  it('reads a change inside the waveformer block when it is shown', () => {
    const doc = base()
    const text = sourceText(doc, true).replace('"color":null', '"color":"#123456"')
    const res = parseSource(text, doc, true)
    expect(res.ok).toBe(true)
    if (res.ok) expect(rows(res.doc)[0]!.color).toBe('#123456')
  })

  it('compares documents by their saved content', () => {
    const doc = base()
    expect(sameDoc(doc, { ...doc })).toBe(true)
    expect(sameDoc(doc, setRange(doc, rows(doc)[0]!.id, 0, 2, '1'))).toBe(false)
  })

  it('maps the cursor around a change', () => {
    expect(mapCursor('hello world', 'hello brave world', 3)).toBe(3)
    expect(mapCursor('hello world', 'hello brave world', 9)).toBe(15)
    expect(mapCursor('hello world', 'hello brave world', 11)).toBe(17)
    expect(mapCursor('abcXYZdef', 'abc12def', 5)).toBe(5)
    expect(mapCursor('abc', 'abc', 2)).toBe(2)
    expect(mapCursor('abc', '', 3)).toBe(0)
  })

  it('keeps domain and row ids when the domain is renamed in the text', () => {
    const doc = base()
    const res = parseSource(sourceText(doc, false).replace('["clk",', '["main",'), doc, false)
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.doc.domains[0]!.name).toBe('main')
    expect(res.doc.domains[0]!.id).toBe(doc.domains[0]!.id)
    expect(ids(res.doc)).toEqual(ids(doc))
  })
})

describe('name column width and row height', () => {
  it('defaults and clamps the width', () => {
    const doc = base()
    expect(nameWidthOf(doc)).toBe(232)
    expect(nameWidthOf({ nameWidth: 10 })).toBe(clampNameWidth(10))
    expect(clampNameWidth(9999)).toBe(520)
    expect(clampNameWidth(Number.NaN)).toBe(232)
  })

  it('sets the width and returns the same doc when it does not change', () => {
    const doc = base()
    const wide = setNameWidth(doc, 300)
    expect(wide.nameWidth).toBe(300)
    expect(setNameWidth(wide, 300)).toBe(wide)
  })

  it('survives saving and reopening in the waveformer block', () => {
    const doc = setNameWidth(base(), 288)
    const text = serializeDoc(doc)
    expect(JSON.parse(text).waveformer.doc.nameWidth).toBe(288)
    expect(parseWaveFile(text).nameWidth).toBe(288)
    expect(coerceDoc(JSON.parse(JSON.stringify(doc)))?.nameWidth).toBe(288)
    expect(parseWaveFile(serializeDoc(base())).nameWidth).toBeUndefined()
  })

  it('uses the row height in the layout', () => {
    const doc = base()
    const normal = layoutDoc(doc, 48)
    const compact = layoutDoc(doc, 48, 'square', ROW_HEIGHTS.compact)
    const roomy = layoutDoc(doc, 48, 'square', ROW_HEIGHTS.roomy)
    expect(normal.rowH).toBe(40)
    expect(normal.height - compact.height).toBe(5 * (40 - 32))
    expect(roomy.height - normal.height).toBe(5 * 8)
    const rowItem = compact.items.find((it) => it.kind === 'row')
    expect(rowItem?.h).toBe(32)
  })

  it('row kind change keeps working through setRowKind', () => {
    const doc = base()
    expect(rows(setRowKind(doc, rows(doc)[0]!.id, 'bus'))[0]!.kind).toBe('bus')
  })
})

describe('find', () => {
  it('matches names ignoring case, in document order', () => {
    const doc = withBus()
    expect(findRows(doc, 'SIG')).toHaveLength(5)
    expect(findRows(doc, 'data')).toEqual([rows(doc)[3]!.id])
    expect(findRows(doc, '  ')).toEqual([])
    expect(findRows(doc, 'zzz')).toEqual([])
  })

  it('steps and wraps', () => {
    expect(stepIndex(0, 3, 1)).toBe(1)
    expect(stepIndex(2, 3, 1)).toBe(0)
    expect(stepIndex(0, 3, -1)).toBe(2)
    expect(stepIndex(0, 0, 1)).toBe(0)
  })

  it('stays fast with many rows', () => {
    const doc = base()
    const d = doc.domains[0]!
    const many = Array.from({ length: 3000 }, (_, i) => newRow('bit', `net_${i}`, 8))
    const big = { ...doc, domains: [{ ...d, rows: many }] }
    const t = performance.now()
    expect(findRows(big, 'net_29')).toHaveLength(111)
    expect(performance.now() - t).toBeLessThan(200)
  })
})
