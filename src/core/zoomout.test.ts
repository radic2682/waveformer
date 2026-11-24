import { describe, expect, it } from 'vitest'
import { analogDetail, analogSummary, chartRange, formatAxis, numericOf, rowHeightMult, seriesOf, seriesRange, setRowAnalog, yOfValue } from './analog'
import { densityLayers, dutyOf, formatFrequency, periodicHalf, xzPrefix } from './density'
import { bitSummary, transitionList } from './lod'
import { type SignalRow, type Value, type WaveDoc, createDoc, newId, setRowKind } from './model'
import { addValueMap, assignValueMap, formatMapList, mapById, nameFor, parseMapList, removeValueMap, updateValueMap, valueKey } from './valuemap'
import { VALUE_LANES, valueHash, valueLaneIndex } from './valuecolor'
import { parseWaveFile, serializeDoc } from './wavedrom'

const args = (n: number, cell: number, slotW: number) => ({ slotA: 0, slotB: n, n, slotW, cell, top: 4, bottom: 20 })

function busDoc(values: Value[]): { doc: WaveDoc; id: string } {
  const doc = createDoc()
  const id = newId('r')
  const row: SignalRow = { id, name: 'cnt', kind: 'bus', width: 8, color: null, values }
  return { doc: { ...doc, domains: [{ ...doc.domains[0]!, rows: [row, ...doc.domains[0]!.rows] }, ...doc.domains.slice(1)] }, id }
}

describe('analog numbers', () => {
  it('reads values in the row radix, signed or not', () => {
    expect(numericOf('0x1F', undefined, 8, false)).toBe(31)
    expect(numericOf('1F', 'hex', 8, false)).toBe(31)
    expect(numericOf('FF', 'hex', 8, true)).toBe(-1)
    expect(numericOf('80', 'hex', 8, true)).toBe(-128)
    expect(numericOf('7F', 'hex', 8, true)).toBe(127)
    // a hex value that starts with 0B is hex, not a 0b prefix
    expect(numericOf('0B1F', 'hex', 16, false)).toBe(0x0b1f)
    expect(numericOf('x', 'hex', 8, false)).toBeNull()
    expect(numericOf('IDLE', undefined, 8, false)).toBeNull()
  })

  it('scales to min..max of the window or of all data', () => {
    const v = ['0', '10', '20', '5', '100', '0']
    const s = seriesOf(v, undefined, 8, false, v.length)
    expect(seriesRange(s, 0, 6)).toEqual({ min: 0, max: 100 })
    expect(chartRange(s, 'visible', 0, 4)).toEqual({ min: 0, max: 20 })
    expect(chartRange(s, 'all', 0, 4)).toEqual({ min: 0, max: 100 })
    const r = { min: 0, max: 100 }
    expect(yOfValue(0, r, 10, 50)).toBe(50)
    expect(yOfValue(100, r, 10, 50)).toBe(10)
    expect(yOfValue(50, r, 10, 50)).toBe(30)
  })

  it('a flat series sits in the middle', () => {
    const v = ['7', '7', '7']
    const s = seriesOf(v, undefined, 8, false, 3)
    const r = chartRange(s, 'all', 0, 3)!
    expect(yOfValue(7, r, 0, 20)).toBe(10)
  })

  it('range over a long series uses the block pyramid', () => {
    const v = Array.from({ length: 1000 }, (_, i) => String(i === 700 ? 5000 : i % 50))
    const s = seriesOf(v, undefined, 16, false, 1000)
    expect(seriesRange(s, 0, 1000)).toEqual({ min: 0, max: 5000 })
    expect(seriesRange(s, 0, 600)).toEqual({ min: 0, max: 49 })
  })

  it('step draws a staircase and interpolation a ramp, X breaks the line', () => {
    const v = ['0', '10', 'x', '4']
    const s = seriesOf(v, undefined, 8, false, 4)
    const base = { range: { min: 0, max: 10 }, top: 0, bottom: 10 }
    const step = analogDetail(v, s, 10, { ...base, mode: 'step' })
    expect(step.d).toBe('M0 10H10L10 0H20M30 6H40')
    expect(step.xBand).toBe('M20 0H30V10H20Z')
    const interp = analogDetail(['0', '10', '4'], seriesOf(['0', '10', '4'], undefined, 8, false, 3), 10, { ...base, mode: 'interp' })
    expect(interp.d).toBe('M0 10L10 0L20 6H30')
  })

  it('Z is a middle line', () => {
    const v = ['2', 'z', '8']
    const s = seriesOf(v, undefined, 8, false, 3)
    const sh = analogDetail(v, s, 10, { mode: 'step', range: { min: 0, max: 10 }, top: 0, bottom: 10 })
    expect(sh.zLine).toBe('M10 5H20')
  })

  it('summary keeps the min..max bar of every cell, so a spike survives', () => {
    const v = Array.from({ length: 2000 }, () => '3')
    v[1000] = '200'
    const s = seriesOf(v, undefined, 8, false, 2000)
    const range = chartRange(s, 'all', 0, 2000)!
    const sh = analogSummary(s, { mode: 'step', range, top: 0, bottom: 40 }, 0, 500, 4, 0.5, 2000)
    const spikeX = (1000 / 4) * 2 + 1
    expect(sh.d).toContain(`M${spikeX} 0V`)
  })

  it('summary marks X and Z stretches', () => {
    const v = [...new Array<string>(100).fill('4'), ...new Array<string>(100).fill('x'), ...new Array<string>(100).fill('z')]
    const s = seriesOf(v, undefined, 8, false, 300)
    const sh = analogSummary(s, { mode: 'step', range: { min: 0, max: 8 }, top: 0, bottom: 20 }, 0, 150, 2, 1, 300)
    expect(sh.xBand).toBe('M100 0H200V20H100Z')
    expect(sh.zLine).toBe('M200 10H300')
  })

  it('row height multiplier and the row field', () => {
    const { doc, id } = busDoc(['1', '2'])
    expect(rowHeightMult(doc.domains[0]!.rows[0]!)).toBe(1)
    const d2 = setRowAnalog(doc, id, { mode: 'interp', height: 3, signed: true })
    const row = d2.domains[0]!.rows[0]!
    expect(row.analog).toEqual({ mode: 'interp', scale: 'visible', height: 3, signed: true })
    expect(rowHeightMult(row)).toBe(3)
    expect(setRowAnalog(d2, id, null).domains[0]!.rows[0]!.analog).toBeUndefined()
    // bit rows ignore it, and a row that stops being a bus loses it
    const bit = d2.domains[0]!.rows[1]!
    expect(setRowAnalog(d2, bit.id, { mode: 'step' }).domains[0]!.rows[1]!.analog).toBeUndefined()
    expect(setRowKind(d2, id, 'bit').domains[0]!.rows[0]!.analog).toBeUndefined()
    expect(formatAxis(255, 'hex', 8, false)).toBe('0xFF')
    expect(formatAxis(-3, 'hex', 8, true)).toBe('-3')
  })

  it('analog settings survive a WaveJSON round trip', () => {
    const { doc, id } = busDoc(['1', '2', '3'])
    const d2 = setRowAnalog(doc, id, { mode: 'interp', scale: 'all', height: 4 })
    const back = parseWaveFile(serializeDoc(d2))
    expect(back.domains[0]!.rows[0]!.analog).toEqual({ mode: 'interp', scale: 'all', height: 4 })
  })
})

describe('value name maps', () => {
  it('compares values as numbers', () => {
    expect(valueKey('0x1F')).toBe('31')
    expect(valueKey('0b11')).toBe('3')
    expect(valueKey('IDLE')).toBe('IDLE')
    expect(valueKey('x')).toBe('x')
  })

  it('parses a pasted list', () => {
    const r = parseMapList('0 IDLE\n1\tADDR\n0x2 = DATA\n# comment\n3: ACK phase\nbad\n1 DUP')
    expect(r.entries).toEqual([
      { value: '0', name: 'IDLE' },
      { value: '1', name: 'ADDR' },
      { value: '0x2', name: 'DATA' },
      { value: '3', name: 'ACK phase' },
    ])
    expect(r.bad).toBe(2)
  })

  it('adds, edits, assigns and removes', () => {
    const { doc, id } = busDoc(['0', '1', '2'])
    const a = addValueMap(doc, 'state', [{ value: '0', name: 'IDLE' }, { value: '1', name: 'ADDR' }])
    const map = mapById(a.doc, a.id)!
    expect(nameFor(map, '0x1')).toBe('ADDR')
    expect(nameFor(map, '2')).toBeUndefined()
    expect(nameFor(map, 'x')).toBeUndefined()
    const assigned = assignValueMap(a.doc, [id, a.doc.domains[0]!.rows[1]!.id], a.id)
    expect(assigned.domains[0]!.rows[0]!.valueMap).toBe(a.id)
    expect(assigned.domains[0]!.rows[1]!.valueMap).toBeUndefined() // a bit row
    const edited = updateValueMap(assigned, a.id, { entries: [{ value: '2', name: 'DATA' }, { value: '2', name: 'dup' }] })
    expect(mapById(edited, a.id)!.entries).toEqual([{ value: '2', name: 'DATA' }])
    expect(formatMapList(mapById(edited, a.id)!)).toBe('2 DATA')
    const gone = removeValueMap(edited, a.id)
    expect(gone.valueMaps).toBeUndefined()
    expect(gone.domains[0]!.rows[0]!.valueMap).toBeUndefined()
    expect(assignValueMap(a.doc, [id], 'nope')).toBe(a.doc)
  })

  it('survives a WaveJSON round trip, with row assignments', () => {
    const { doc, id } = busDoc(['0', '1', '2'])
    const a = addValueMap(doc, 'state', [{ value: '0', name: 'IDLE' }, { value: '1', name: 'ADDR' }], 'vmx')
    const d2 = assignValueMap(a.doc, [id], 'vmx')
    const row = { ...d2.domains[0]!.rows[0]!, colorByValue: true }
    const d3 = { ...d2, domains: [{ ...d2.domains[0]!, rows: [row, ...d2.domains[0]!.rows.slice(1)] }] }
    const back = parseWaveFile(serializeDoc(d3))
    expect(back.valueMaps).toEqual(d3.valueMaps)
    expect(back.domains[0]!.rows[0]!.valueMap).toBe('vmx')
    expect(back.domains[0]!.rows[0]!.colorByValue).toBe(true)
  })

  it('a row pointing at a missing map loses it on read', () => {
    const { doc, id } = busDoc(['0'])
    const row = { ...doc.domains[0]!.rows[0]!, valueMap: 'gone' }
    const bad = { ...doc, domains: [{ ...doc.domains[0]!, rows: [row, ...doc.domains[0]!.rows.slice(1)] }] }
    expect(id).toBeTruthy()
    expect(parseWaveFile(serializeDoc(bad)).domains[0]!.rows[0]!.valueMap).toBeUndefined()
  })
})

describe('value colors', () => {
  it('is stable and ignores how the number is written', () => {
    expect(valueHash('0x1F')).toBe(valueHash('31'))
    expect(valueLaneIndex('IDLE')).toBe(valueLaneIndex('IDLE'))
    expect(VALUE_LANES).not.toContain('grey')
    const used = new Set(Array.from({ length: 64 }, (_, i) => valueLaneIndex(String(i))))
    expect(used.size).toBeGreaterThan(4)
  })
})

describe('lossless zoomed-out drawing', () => {
  it('a single glitch survives decimation as an edge at its exact x', () => {
    const n = 100_000
    const v = new Array<string>(n).fill('0')
    v[50_000] = '1'
    const a = { ...args(n, 40, 0.05), density: true }
    const base = bitSummary(v, a)
    const dens = densityLayers(v, a, true)
    const k0 = 0
    const x = (50_000 - k0 * 40) * 0.05
    // rising edge at slot 50000, falling at 50001
    expect(dens.d).toContain(`M${x} 20V4`)
    expect(dens.d).toContain(`M${Math.round((x + 0.05) * 100) / 100} 4V20`)
    // the busy cell is not filled over (no blur), and the quiet parts are still plain lines
    expect(base.fill).toBe('')
    expect(base.d).toContain('M0 20H')
  })

  it('sparse pulses all keep an edge, even many in one window', () => {
    const n = 40_000
    const v = new Array<string>(n).fill('0')
    const spots = [100, 5000, 20_000, 39_000]
    for (const s of spots) v[s] = '1'
    const dens = densityLayers(v, { ...args(n, 40, 0.05), density: true }, true)
    const falls = dens.d.match(/V20/g)?.length ?? 0
    const rises = dens.d.match(/V4/g)?.length ?? 0
    expect(rises).toBe(spots.length)
    expect(falls).toBe(spots.length)
    // two pulses inside one pixel column are a burst: a duty band with borders
    const v2 = [...v]
    v2[5003] = '1'
    const burst = densityLayers(v2, { ...args(n, 40, 0.05), density: true }, true)
    expect(burst.duty).not.toBe('')
  })

  it('marks X and Z stretches as red and amber bands at any zoom', () => {
    const n = 20_000
    const v = new Array<string>(n).fill('0')
    for (let i = 8000; i < 9000; i += 1) v[i] = 'x'
    for (let i = 12_000; i < 12_500; i += 1) v[i] = 'z'
    v[3000] = 'x' // a lone X slot
    const dens = densityLayers(v, args(n, 20, 0.1), true)
    expect(dens.xband).toContain('M')
    expect(dens.xband.split('Z').length - 1).toBe(2)
    expect(dens.zband.split('Z').length - 1).toBe(1)
    const p = xzPrefix(v, n, true)
    expect(p.xs[n]).toBe(1001)
    expect(p.zs[n]).toBe(500)
  })

  it('X in a bus is only the literal x, other text is data', () => {
    const v = ['A', 'x', 'B', 'z', 'C']
    const p = xzPrefix(v, 5, false)
    expect(p.xs[5]).toBe(1)
    expect(p.zs[5]).toBe(1)
    const bad = ['1', 'q', '0']
    expect(xzPrefix(bad, 3, true).xs[3]).toBe(1)
  })
})

describe('duty and clock detection', () => {
  const clock = (n: number, half: number): string[] => Array.from({ length: n }, (_, i) => (Math.floor(i / half) % 2 === 0 ? '1' : '0'))

  it('computes the duty of a stretch', () => {
    const v = ['1', '1', '1', '0', 'x', 'z', '0', '1']
    expect(dutyOf(v, 8, 0, 4)).toBe(0.75)
    expect(dutyOf(v, 8, 4, 6)).toBe(0.5) // nothing known: half
    expect(dutyOf(v, 8, 0, 8)).toBe(4 / 6)
  })

  it('finds the half period of an even clock', () => {
    const v = clock(4000, 3)
    const t = transitionList(v, 4000)
    expect(periodicHalf(t, 0, t.length)).toBe(3)
  })

  it('does not call an irregular row a clock', () => {
    let seed = 7
    const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
    const v: string[] = []
    let cur = '0'
    while (v.length < 4000) {
      const run = 1 + Math.floor(rnd() * 6)
      for (let i = 0; i < run; i += 1) v.push(cur)
      cur = cur === '0' ? '1' : '0'
    }
    const t = transitionList(v, v.length)
    expect(periodicHalf(t, 0, t.length)).toBe(0)
    expect(periodicHalf(Int32Array.from([1, 2, 3]), 0, 3)).toBe(0)
  })

  it('draws a dense clock as a periodic band and dense noise as a duty band', () => {
    const n = 40_000
    const c = densityLayers(clock(n, 1), { ...args(n, 20, 0.1), density: true }, true)
    expect(c.clocks).toHaveLength(1)
    expect(c.clocks[0]!.half).toBe(1)
    expect(c.duty).toBe('')
    // 30% duty pulse train with irregular gaps
    let seed = 3
    const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff
    const v: string[] = []
    while (v.length < n) {
      const hi = 1 + Math.floor(rnd() * 3)
      const lo = 2 + Math.floor(rnd() * 6)
      for (let i = 0; i < hi; i += 1) v.push('1')
      for (let i = 0; i < lo; i += 1) v.push('0')
    }
    const d = densityLayers(v, { ...args(n, 20, 0.1), density: true }, true)
    expect(d.clocks).toHaveLength(0)
    expect(d.duty).not.toBe('')
  })

  it('formats frequencies', () => {
    expect(formatFrequency(10e-9)).toBe('100 MHz')
    expect(formatFrequency(400e-9)).toBe('2.5 MHz')
    expect(formatFrequency(1e-9)).toBe('1 GHz')
    expect(formatFrequency(1e-3)).toBe('1 kHz')
    expect(formatFrequency(0)).toBe('')
  })
})
