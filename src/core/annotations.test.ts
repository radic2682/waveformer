import { describe, expect, it } from 'vitest'
import { addDomain, clockRowId, coerceDoc, createDoc, deleteRow, setRange, updateDomain, type WaveDoc } from './model'
import { addDim, deleteDim, dimText, measureDim, parseDimText, setDimText, updateDim } from './annotations'
import { deleteCycle, insertCycle } from './cycles'
import { parseWaveFile, serializeDoc, toWaveJson } from './wavedrom'
import { anchorPoint, dimGeom, layoutDoc } from './geometry'

function sample(): WaveDoc {
  let d = { ...createDoc(), cycles: 8 }
  const row = d.domains[0]!.rows[0]!
  d = setRange(d, row.id, 2, 8, '1')
  return d
}
const row0 = (d: WaveDoc) => d.domains[0]!.rows[0]!.id

describe('dimension measurement', () => {
  it('measures the delta in ns from the domain period', () => {
    const d = sample() // period 10 ns, half cycle 5 ns
    expect(measureDim(d, { from: { rowId: row0(d), b: 2 }, to: { rowId: row0(d), b: 6 } })).toBe(20)
    expect(measureDim(d, { from: { rowId: row0(d), b: 6 }, to: { rowId: row0(d), b: 2 } })).toBe(20)
  })

  it('works across domains with different periods', () => {
    let d = addDomain(sample()) // clk_b period 20 ns
    const other = d.domains[1]!.rows[0]!.id
    const dim = { from: { rowId: row0(d), b: 4 }, to: { rowId: other, b: 3 } } // 20 ns to 30 ns
    expect(measureDim(d, dim)).toBe(10)
    expect(measureDim(d, { from: { rowId: clockRowId(d.domains[1]!.id), b: 2 }, to: { rowId: row0(d), b: 0 } })).toBe(20)
    d = updateDomain(d, d.domains[1]!.id, { period: 30 })
    expect(measureDim(d, dim)).toBe(25)
  })

  it('is null when an end is gone', () => {
    const d = sample()
    expect(measureDim(d, { from: { rowId: 'nope', b: 0 }, to: { rowId: row0(d), b: 1 } })).toBeNull()
  })
})

describe('dimension text', () => {
  it('auto text follows the wave, name is a prefix', () => {
    let d = sample()
    const made = addDim(d, { rowId: row0(d), b: 2 }, { rowId: row0(d), b: 5 }, 'n1')
    d = made.doc
    expect(dimText(d, d.dims![0]!)).toBe('15 ns')
    d = updateDim(d, made.dimId, { name: 'tSU' })
    expect(dimText(d, d.dims![0]!)).toBe('tSU 15 ns')
    d = updateDomain(d, d.domains[0]!.id, { period: 20 })
    expect(dimText(d, d.dims![0]!)).toBe('tSU 30 ns')
  })

  it('parses edited text: delta kept means live, otherwise override', () => {
    const d = sample()
    const dim = { from: { rowId: row0(d), b: 2 }, to: { rowId: row0(d), b: 6 } } // 20 ns
    expect(parseDimText(d, dim, 'tH 20 ns')).toEqual({ name: 'tH', override: null })
    expect(parseDimText(d, dim, '20ns')).toEqual({ name: '', override: null })
    expect(parseDimText(d, dim, 'tSU')).toEqual({ name: '', override: 'tSU' })
    expect(parseDimText(d, dim, '  ')).toEqual({ name: '', override: null })
    expect(parseDimText(d, dim, 'tH 120 ns')).toEqual({ name: '', override: 'tH 120 ns' })
  })

  it('setDimText applies the parse and an override stays fixed', () => {
    let d = sample()
    d = addDim(d, { rowId: row0(d), b: 2 }, { rowId: row0(d), b: 6 }, 'n1').doc
    d = setDimText(d, 'n1', 'hold')
    d = updateDomain(d, d.domains[0]!.id, { period: 40 })
    expect(dimText(d, d.dims![0]!)).toBe('hold')
    d = setDimText(d, 'n1', '')
    expect(dimText(d, d.dims![0]!)).toBe('80 ns')
  })

  it('delete removes the dim', () => {
    let d = sample()
    d = addDim(d, { rowId: row0(d), b: 2 }, { rowId: row0(d), b: 6 }, 'n1').doc
    expect(deleteDim(d, 'n1').dims).toEqual([])
    expect(deleteDim(d, 'zzz')).toBe(d)
  })
})

describe('dimensions follow edits', () => {
  it('shift with inserted cycles and vanish with deleted cycles or rows', () => {
    let d = sample()
    d = addDim(d, { rowId: row0(d), b: 2 }, { rowId: row0(d), b: 6 }, 'n1').doc
    const ins = insertCycle(d, d.domains[0]!.id, 2) // slot 4 앞에 2칸
    expect(ins.dims![0]!.to.b).toBe(8)
    expect(ins.dims![0]!.from.b).toBe(2)
    const del = deleteCycle(d, d.domains[0]!.id, 1) // slot 2..4 삭제, 시작 끝점이 죽는다
    expect(del.dims).toEqual([])
    expect(deleteRow(d, row0(d)).dims).toEqual([])
  })
})

describe('persistence', () => {
  it('round-trips through waveformer.doc', () => {
    let d = sample()
    d = addDim(d, { rowId: row0(d), b: 2 }, { rowId: row0(d), b: 6 }, 'n1', 'below').doc
    d = updateDim(d, 'n1', { name: 'tSU' })
    const back = parseWaveFile(serializeDoc(d))
    expect(back.dims).toEqual(d.dims)
    expect(coerceDoc(JSON.parse(JSON.stringify(d)))!.dims).toEqual(d.dims)
  })

  it('old files without dims load with none', () => {
    const old = JSON.parse(JSON.stringify(sample()))
    delete old.dims
    old.version = 2
    expect(coerceDoc(old)!.dims).toBeUndefined()
  })

  it('exports the closest WaveDrom edge form', () => {
    let d = sample()
    d = addDim(d, { rowId: row0(d), b: 2 }, { rowId: row0(d), b: 6 }, 'n1').doc
    d = updateDim(d, 'n1', { name: 'tH' })
    const json = toWaveJson(d)
    expect(json.edge).toEqual(['a<->b tH 20 ns'])
  })

  it('imports <-> as a dimension and other edges stay arrows', () => {
    const doc = parseWaveFile(
      `{signal: [{name: 'clk', wave: 'p.....'}, {name: 'a', wave: '0.1..0', node: '.a...b'}], edge: ['a<->b setup', 'a~>b go']}`,
    )
    expect(doc.dims).toHaveLength(1)
    expect(doc.dims![0]).toMatchObject({ override: 'setup', name: '' })
    expect(doc.arrows).toHaveLength(1)
    expect(doc.arrows[0]!.label).toBe('go')
  })
})

describe('dimension geometry', () => {
  it('sits above or below the anchor rows', () => {
    const p1 = { x: 10, y: 100 }
    const p2 = { x: 110, y: 140 }
    expect(dimGeom(p1, p2, 'above', 30).y).toBeLessThan(100)
    expect(dimGeom(p1, p2, 'below', 30).y).toBeGreaterThan(140)
    expect(dimGeom(p1, p2, 'above', 30).inside).toBe(true)
    expect(dimGeom(p1, { x: 30, y: 100 }, 'above', 60).inside).toBe(false)
  })

  it('anchors resolve through the layout', () => {
    const d = sample()
    const lay = layoutDoc(d, 40)
    expect(anchorPoint(lay, { rowId: row0(d), b: 2 })!.x).toBe(40)
  })
})
