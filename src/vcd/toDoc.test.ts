import { describe, expect, it } from 'vitest'
import { parseVcdBytes } from './parser'
import { clockEdges, slotStarts, vcdToDoc } from './toDoc'
import { MAX_CYCLES } from '../core/model'
import { deserializeSession, resolveRows, serializeSession, sessionFileName, varPath } from './session'

const enc = new TextEncoder()

// 10 ns clock (period 10 ticks of 1 ns). data_bus changes at each rising edge, ready on a later fall.
const VCD = `$timescale 1ns $end
$scope module top $end
$var wire 1 ! clk $end
$var wire 1 " ready $end
$var wire 8 # data_bus [7:0] $end
$upscope $end
$enddefinitions $end
#0
0!
0"
b00000000 #
#5
1!
b00000001 #
#10
0!
1"
#15
1!
b0000001x #
#20
0!
#25
1!
bz #
0"
#30
0!
`

function setup(text = VCD) {
  const p = parseVcdBytes(enc.encode(text), { mode: 'load' })
  const h = p.header!
  const tracks = p.tracks()
  return { h, trackOf: (s: number) => tracks.get(s) }
}

describe('clock edges', () => {
  it('finds rises and falls inside the window', () => {
    const { h, trackOf } = setup()
    const e = clockEdges(trackOf(h.vars[0]!.store)!, 0, 100)
    expect(e.rises).toEqual([5, 15, 25])
    expect(e.falls).toEqual([10, 20, 30])
    expect(clockEdges(trackOf(h.vars[0]!.store)!, 12, 22).rises).toEqual([15])
  })

  it('slotStarts uses the falling edge, or the midpoint without one', () => {
    expect(slotStarts([5, 15], [10], 30)).toEqual([5, 10, 15, 22.5])
  })
})

describe('vcdToDoc', () => {
  it('samples per cycle from a clock signal', () => {
    const { h, trackOf } = setup()
    const r = vcdToDoc(h, trackOf, { t0: 0, t1: 30, rows: [{ varIndex: 1 }, { varIndex: 2 }], radix: 'hex', clock: { kind: 'signal', varIndex: 0 }, half: false })
    expect(r.message).toBeNull()
    expect(r.cycles).toBe(3)
    expect(r.periodNs).toBe(10)
    const d = r.doc!
    expect(d.cycles).toBe(3)
    expect(d.domains[0]!.name).toBe('clk')
    const [ready, bus] = d.domains[0]!.rows
    expect(ready!.kind).toBe('bit')
    // ready rises at t=10 (after edge 5, before edge 15): cycle 1 starts at 15 -> 1, cycle 0 at 5 -> 0, cycle 2 at 25 -> 0
    expect(ready!.values).toEqual(['0', '0', '1', '1', '0', '0'])
    expect(bus!.kind).toBe('bus')
    expect(bus!.width).toBe(8)
    expect(bus!.radix).toBe('hex')
    // cycle 0 -> 01, cycle 1 -> partly unknown (x), cycle 2 -> z
    expect(bus!.values).toEqual(['01', '01', 'x', 'x', 'z', 'z'])
  })

  it('samples per half cycle', () => {
    const { h, trackOf } = setup()
    const r = vcdToDoc(h, trackOf, { t0: 0, t1: 30, rows: [{ varIndex: 1 }], radix: 'hex', clock: { kind: 'signal', varIndex: 0 }, half: true })
    // slot starts: 5,10,15,20,25,30(midpoint 27.5 for last without falls... fall at 30 is not < next=30)
    expect(r.doc!.domains[0]!.rows[0]!.values.length).toBe(6)
    expect(r.doc!.domains[0]!.rows[0]!.values.slice(0, 4)).toEqual(['0', '1', '1', '1'])
  })

  it('uses a period in ns without a clock signal', () => {
    const { h, trackOf } = setup()
    const r = vcdToDoc(h, trackOf, { t0: 5, t1: 25, rows: [{ varIndex: 2 }], radix: 'dec', clock: { kind: 'period', ns: 10 }, half: false })
    expect(r.cycles).toBe(3)
    expect(r.doc!.domains[0]!.period).toBe(10)
    expect(r.doc!.domains[0]!.rows[0]!.values[0]).toBe('1')
  })

  it('formats buses in the chosen radix', () => {
    const { h, trackOf } = setup()
    const r = vcdToDoc(h, trackOf, { t0: 0, t1: 6, rows: [{ varIndex: 2 }], radix: 'bin', clock: { kind: 'period', ns: 5 }, half: false })
    expect(r.doc!.domains[0]!.rows[0]!.values[0]).toBe('00000000')
    expect(r.doc!.domains[0]!.rows[0]!.values[2]).toBe('00000001')
  })

  it('caps cycles with a clear message', () => {
    const { h, trackOf } = setup()
    const r = vcdToDoc(h, trackOf, { t0: 0, t1: 10_000_000, rows: [{ varIndex: 1 }], radix: 'hex', clock: { kind: 'period', ns: 10 }, half: false })
    expect(r.truncated).toBe(true)
    expect(r.doc!.cycles).toBe(MAX_CYCLES)
    expect(r.message).toContain('100000')
    expect(r.doc!.domains[0]!.rows[0]!.values.length).toBe(MAX_CYCLES * 2)
  })

  it('reports problems instead of throwing', () => {
    const { h, trackOf } = setup()
    expect(vcdToDoc(h, trackOf, { t0: 0, t1: 30, rows: [], radix: 'hex', clock: { kind: 'period', ns: 10 }, half: false }).doc).toBeNull()
    expect(vcdToDoc(h, trackOf, { t0: 6, t1: 9, rows: [{ varIndex: 1 }], radix: 'hex', clock: { kind: 'signal', varIndex: 0 }, half: false }).message).toContain('상승')
    expect(vcdToDoc(h, trackOf, { t0: 0, t1: 30, rows: [{ varIndex: 1 }], radix: 'hex', clock: { kind: 'period', ns: 0 }, half: false }).doc).toBeNull()
  })

  it('maps markers inside the window to ns from the first cycle', () => {
    const { h, trackOf } = setup()
    const r = vcdToDoc(h, trackOf, { t0: 0, t1: 30, rows: [{ varIndex: 1 }], radix: 'hex', clock: { kind: 'signal', varIndex: 0 }, half: false, markers: [3, 15, 99] })
    expect(r.doc!.markers.map((m) => m.t)).toEqual([10])
  })
})

describe('session', () => {
  const { h } = setup()
  it('round-trips', () => {
    const text = serializeSession({
      header: h,
      file: { name: 'a.vcd', size: 123, path: null },
      radix: 'dec',
      rows: [
        { id: 'a', varIndex: 2, color: 'blue', radix: 'bin' },
        { id: 'b', varIndex: 0, color: null, radix: null },
      ],
      regions: [{ id: 'r1', t0: 5, t1: 25, color: 'green', label: 'burst' }],
      markers: [{ id: 'm1', t: 12 }],
      view: { t0: 0, t1: 30 },
    })
    const s = deserializeSession(text)!
    expect(s.radix).toBe('dec')
    expect(s.rows.map((r) => r.path)).toEqual(['top.data_bus [7:0]', 'top.clk'])
    expect(s.regions).toEqual([{ t0: 5, t1: 25, color: 'green', label: 'burst' }])
    expect(s.markers).toEqual([12])
    let n = 0
    const resolved = resolveRows(h, s.rows, () => `row${(n += 1)}`)
    expect(resolved.rows.map((r) => r.varIndex)).toEqual([2, 0])
    expect(resolved.rows[0]!.color).toBe('blue')
    expect(resolved.missing).toBe(0)
  })

  it('rejects garbage and fills defaults', () => {
    expect(deserializeSession('nope')).toBeNull()
    expect(deserializeSession('{"version": 99}')).toBeNull()
    const s = deserializeSession('{"version":1,"rows":[{"path":"x","color":"nope"},{"bad":1}],"regions":[{"t0":9,"t1":2}],"view":{"t0":5,"t1":1}}')!
    expect(s.rows).toEqual([{ path: 'x', color: null, radix: null }])
    expect(s.regions[0]).toMatchObject({ t0: 2, t1: 9, color: 'yellow' })
    expect(s.view).toBeNull()
    expect(s.radix).toBe('hex')
  })

  it('counts rows that no longer exist', () => {
    const r = resolveRows(h, [{ path: 'top.gone', color: null, radix: null }], () => 'x')
    expect(r.missing).toBe(1)
  })

  it('names and paths', () => {
    expect(sessionFileName('run1.VCD')).toBe('run1.wfview.json')
    expect(varPath(h, h.vars[1]!)).toBe('top.ready')
  })
})
