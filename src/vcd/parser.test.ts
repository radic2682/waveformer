import { describe, expect, it } from 'vitest'
import { VcdParser, idKey, parseReal, parseVcdBytes } from './parser'
import type { TrackData } from './types'

const enc = new TextEncoder()

const FIXTURE = `$date today $end
$version made up $end
$timescale 10 ps $end
$scope module top $end
$var wire 1 ! clk $end
$var wire 1 " rst_n $end
$var reg 8 # data_bus [7:0] $end
$scope module sub $end
$var wire 1 ! clk_alias $end
$var real 1 $ volt $end
$var wire 1 !! wide_id $end
$var wire 4 %%% nib $end
$upscope $end
$upscope $end
$enddefinitions $end
$comment ignore #999 1! $end
#0
$dumpvars
0!
1"
b00001111 #
r1.5 $
0!!
bx %%%
$end
#5
1!
#10
0!
b101 #
r-2.5e1 $
1!!
bz1 %%%
#15
$dumpoff
x!
bxxxxxxxx #
$end
#20
$dumpon
1!
b1 #
r0 $
`

function load(text: string, select?: number[], chunk = 1 << 22) {
  return parseVcdBytes(enc.encode(text), { mode: 'load', select }, chunk)
}
const bitsOf = (t: TrackData) => Array.from(t.vals!.subarray(0, t.n))
const timesOf = (t: TrackData) => Array.from(t.times.subarray(0, t.n))

describe('idKey', () => {
  it('is unique across lengths', () => {
    expect(idKey('!')).not.toBe(idKey('!!'))
    expect(idKey('!"')).not.toBe(idKey('"!'))
  })
})

describe('header', () => {
  it('reads scopes, vars, timescale and aliases', () => {
    const p = load(FIXTURE)
    const h = p.header!
    expect(h.timescale).toMatchObject({ magnitude: 10, unit: 'ps' })
    expect(h.timescale.seconds).toBeCloseTo(1e-11, 20)
    expect(h.date).toBe('today')
    expect(h.scopes.map((s) => s.name)).toEqual(['top', 'sub'])
    expect(h.scopes[1]!.parent).toBe(0)
    expect(h.vars.map((v) => v.name)).toEqual(['clk', 'rst_n', 'data_bus', 'clk_alias', 'volt', 'wide_id', 'nib'])
    expect(h.vars[2]).toMatchObject({ width: 8, range: '[7:0]', kind: 'vec', scope: 0 })
    expect(h.vars[4]!.kind).toBe('real')
    // clk and clk_alias share id "!"
    expect(h.vars[0]!.store).toBe(h.vars[3]!.store)
    expect(h.storeCount).toBe(6)
  })

  it('accepts a compact timescale', () => {
    const p = load('$timescale 1ns $end $enddefinitions $end')
    expect(p.header!.timescale.unit).toBe('ns')
    expect(p.header!.timescale.seconds).toBeCloseTo(1e-9, 20)
  })

  it('knows every unit from fs to s', () => {
    for (const [u, s] of [['fs', 1e-15], ['ps', 1e-12], ['ns', 1e-9], ['us', 1e-6], ['ms', 1e-3], ['s', 1]] as const) {
      const p = load(`$timescale 100 ${u} $end $enddefinitions $end`)
      expect(p.header!.timescale.seconds).toBeCloseTo(100 * s, 20)
    }
  })
})

describe('body', () => {
  const p = load(FIXTURE)
  const h = p.header!
  const tr = (name: string) => p.tracks().get(h.vars.find((v) => v.name === name)!.store)!

  it('parses scalars with dump sections and skips comments', () => {
    const clk = tr('clk')
    expect(timesOf(clk)).toEqual([0, 5, 10, 15, 20])
    expect(bitsOf(clk)).toEqual([0, 1, 0, 2, 1])
    expect(tr('rst_n').n).toBe(1)
  })

  it('handles multi-char ids', () => {
    expect(bitsOf(tr('wide_id'))).toEqual([0, 1])
  })

  it('parses vectors, left extension and x/z', () => {
    const d = tr('data_bus')
    expect(d.nw).toBe(1)
    expect(d.n).toBe(4)
    expect(Array.from(d.words!.subarray(0, 4))).toEqual([15, 5, 0, 1])
    // x vector: mask all 8 bits, value 0
    expect(d.xz![2]).toBe(0xff)
    const nib = tr('nib')
    // bx extends x over 4 bits
    expect(nib.xz![0]).toBe(0xf)
    expect(nib.words![0]).toBe(0)
    // bz1: lowest bit 1, upper three z
    expect(nib.xz![1]).toBe(0xe)
    expect(nib.words![1]).toBe(0xf)
    expect(timesOf(nib)).toEqual([0, 10])
  })

  it('parses reals', () => {
    const v = tr('volt')
    expect(Array.from(v.reals!.subarray(0, v.n))).toEqual([1.5, -25, 0])
    expect(v.min).toBe(-25)
    expect(v.max).toBe(1.5)
  })

  it('wide vectors use several words', () => {
    const big = load('$var wire 40 ! w $end $enddefinitions $end #1 b1' + '0'.repeat(38) + '1 !')
    const t = big.tracks().get(0)!
    expect(t.nw).toBe(2)
    expect(t.words![0]).toBe(1)
    expect(t.words![1]).toBe(0x80)
  })

  it('skips repeated identical values', () => {
    const q = load('$var wire 1 ! a $end $enddefinitions $end #0 1! #1 1! #2 0! #3 0!')
    const t = q.tracks().get(0)!
    expect(timesOf(t)).toEqual([0, 2])
  })

  it('keeps time monotonic', () => {
    const q = load('$var wire 1 ! a $end $enddefinitions $end #10 1! #5 0!')
    expect(timesOf(q.tracks().get(0)!)).toEqual([10, 10])
    expect(q.indexResult().warnings.length).toBe(1)
  })
})

describe('selection and index', () => {
  it('loads only chosen vars', () => {
    const p = load(FIXTURE, [2])
    const tracks = p.tracks()
    expect([...tracks.keys()]).toEqual([2])
    expect(tracks.get(2)!.n).toBe(4)
  })

  it('selecting an alias loads the shared store', () => {
    const p = load(FIXTURE, [3])
    const h = p.header!
    expect(p.tracks().get(h.vars[3]!.store)!.n).toBe(5)
  })

  it('index mode counts changes per store and end time', () => {
    const p = parseVcdBytes(enc.encode(FIXTURE), { mode: 'index' })
    const r = p.indexResult()
    const h = p.header!
    expect(r.endTime).toBe(20)
    expect(r.counts[h.vars[0]!.store]).toBe(5)
    expect(r.counts[h.vars[2]!.store]).toBe(4)
    expect(p.tracks().size).toBe(0)
  })

  it('reports the header as soon as it is read', () => {
    let seen = 0
    const p = new VcdParser({ mode: 'index', onHeader: () => (seen += 1) })
    const bytes = enc.encode(FIXTURE)
    const cut = FIXTURE.indexOf('#0')
    p.feed(bytes.subarray(0, cut))
    expect(seen).toBe(1)
    p.feed(bytes.subarray(cut))
    p.finish()
    expect(seen).toBe(1)
  })
})

describe('chunk boundaries', () => {
  it('gives the same result for every split point', () => {
    const bytes = enc.encode(FIXTURE)
    const want = load(FIXTURE)
    const wantTracks = want.tracks()
    for (let cut = 1; cut < bytes.length; cut += 1) {
      const p = new VcdParser({ mode: 'load' })
      p.feed(bytes.subarray(0, cut))
      p.feed(bytes.subarray(cut))
      p.finish()
      const got = p.tracks()
      expect(got.size).toBe(wantTracks.size)
      for (const [k, t] of wantTracks) {
        const g = got.get(k)!
        expect(g.n, `split ${cut} store ${k}`).toBe(t.n)
        expect(Array.from(g.times.subarray(0, g.n))).toEqual(Array.from(t.times.subarray(0, t.n)))
      }
    }
  })

  it('works one byte at a time', () => {
    const bytes = enc.encode(FIXTURE)
    const p = new VcdParser({ mode: 'load' })
    for (let i = 0; i < bytes.length; i += 1) p.feed(bytes.subarray(i, i + 1))
    p.finish()
    expect(p.tracks().get(0)!.n).toBe(5)
  })

  it('handles CRLF and a missing trailing newline', () => {
    const q = load('$var wire 1 ! a $end\r\n$enddefinitions $end\r\n#0\r\n1!\r\n#7\r\n0!')
    expect(timesOf(q.tracks().get(0)!)).toEqual([0, 7])
  })

  it('accepts a vector value and id split across lines', () => {
    const q = load('$var wire 4 ! a $end $enddefinitions $end #1 b0101\n! #2 b0011 !')
    expect(q.tracks().get(0)!.n).toBe(2)
  })
})

describe('parseReal', () => {
  it('reads common shapes', () => {
    const r = (s: string) => parseReal(enc.encode(s), 0, s.length)
    expect(r('0')).toBe(0)
    expect(r('3.25')).toBe(3.25)
    expect(r('-0.5')).toBe(-0.5)
    expect(r('1e3')).toBe(1000)
    expect(r('2.5E-2')).toBeCloseTo(0.025, 12)
    expect(r('12345678901234567890')).toBeCloseTo(1.2345678901234567e19, -6)
  })
})
