import { describe, expect, it } from 'vitest'
import { compactCount, compileQuery, kindPasses } from './pickerFilter'
import { buildIndex, collectVars, pickList, varFilter } from './pickerTree'
import { parseVcdBytes } from './parser'

const VCD = `$timescale 1ns $end
$scope module top $end
$var wire 1 ! clk $end
$var wire 1 " psel $end
$var wire 1 # penable $end
$var wire 8 $ paddr [7:0] $end
$scope module u0 $end
$var wire 1 % cmd_en $end
$var wire 16 & count [15:0] $end
$var real 1 ' temp $end
$upscope $end
$scope module u1 $end
$var wire 1 ( done $end
$upscope $end
$upscope $end
$enddefinitions $end
#0
0!
0"
0#
b0 $
0%
b0 &
r0 '
0(
`
const header = parseVcdBytes(new TextEncoder().encode(VCD), { mode: 'load' }).header!
const idx = buildIndex(header)
const none = new Set<number>()
const f = (query = '', kind: 'all' | 'bit' | 'bus' = 'all', hideShown = false) => ({ query, kind, hideShown })
const names = (r: ReturnType<typeof pickList>) => r.items.filter((i) => i.k === 'var').map((i) => header.vars[(i as { v: number }).v]!.name)

describe('picker search', () => {
  it('matches words anywhere in the path, case-insensitively', () => {
    const q = compileQuery('U0 EN')!
    expect(q('top.u0.cmd_en')).toBe(true)
    expect(q('top.u1.done')).toBe(false)
    expect(compileQuery('   ')).toBeNull()
  })

  it('understands * and ? as a glob and keeps other characters literal', () => {
    expect(compileQuery('psel*')!('top.psel')).toBe(true)
    expect(compileQuery('u0.*en')!('top.u0.cmd_en')).toBe(true)
    expect(compileQuery('u0.*en')!('top.u0x.cmd_en')).toBe(false)
    expect(compileQuery('p?el')!('top.psel')).toBe(true)
    expect(compileQuery('count [15:0]')!('top.u0.count [15:0]')).toBe(true) // two words, both found
    expect(compileQuery('[15:0]')!('top.u0.count [15:0]')).toBe(true)
    expect(compileQuery('a*(')!('x.a_b(')).toBe(true)
  })

  it('splits kinds into bits and buses (reals are buses)', () => {
    expect(kindPasses('bit', 'bit')).toBe(true)
    expect(kindPasses('vec', 'bit')).toBe(false)
    expect(kindPasses('real', 'bus')).toBe(true)
    expect(kindPasses('bit', 'bus')).toBe(false)
    expect(kindPasses('real', 'all')).toBe(true)
  })

  it('formats counts compactly', () => {
    expect([999, 1000, 1234, 34000, 5600000, 25000000].map(compactCount)).toEqual(['999', '1k', '1.2k', '34k', '5.6M', '25M'])
  })
})

describe('picker list', () => {
  it('lists scopes with their signal counts, closed by default', () => {
    const r = pickList(header, idx, f(), none, new Set())
    expect(r.items).toHaveLength(1)
    expect(r.items[0]).toMatchObject({ k: 'scope', count: 8 })
    expect(r.total).toBe(8)
  })

  it('opens scopes and lists signals after nested scopes', () => {
    const top = idx.rootScopes[0]!
    const u0 = idx.childScopes[top]![0]!
    const r = pickList(header, idx, f(), none, new Set([top, u0]))
    expect(r.items.map((i) => i.k)).toEqual(['scope', 'scope', 'var', 'var', 'var', 'scope', 'var', 'var', 'var', 'var'])
    expect(names(r)).toEqual(['cmd_en', 'count', 'temp', 'clk', 'psel', 'penable', 'paddr'])
  })

  it('searches the whole file as a flat list', () => {
    const r = pickList(header, idx, f('u0.*'), none, new Set())
    expect(r.flat).toBe(true)
    expect(names(r)).toEqual(['cmd_en', 'count', 'temp'])
    expect(r.truncated).toBe(false)
  })

  it('filters by kind and hides signals that are shown already', () => {
    const open = new Set(header.scopes.map((_, i) => i))
    const bits = pickList(header, idx, f('', 'bit'), none, open)
    expect(names(bits).sort()).toEqual(['clk', 'cmd_en', 'done', 'penable', 'psel'])
    const buses = pickList(header, idx, f('', 'bus'), none, open)
    expect(names(buses).sort()).toEqual(['count', 'paddr', 'temp'])
    const clk = header.vars.find((v) => v.name === 'clk')!.index
    const hidden = pickList(header, idx, f('', 'all', true), new Set([clk]), open)
    expect(names(hidden)).not.toContain('clk')
    expect(hidden.total).toBe(7)
  })

  it('drops a scope whose signals are all filtered away', () => {
    const open = new Set(header.scopes.map((_, i) => i))
    const r = pickList(header, idx, f('', 'bus'), none, open)
    // u1 holds one bit only
    const scopeNames = r.items.filter((i) => i.k === 'scope').map((i) => header.scopes[(i as { scope: number }).scope]!.name)
    expect(scopeNames).toEqual(['top', 'u0'])
  })

  it('collects the signals below a scope through the filter', () => {
    const top = idx.rootScopes[0]!
    const pass = varFilter(header, idx, f('', 'bit'), none)
    expect(collectVars(idx, top, pass).map((v) => header.vars[v]!.name)).toEqual(['clk', 'psel', 'penable', 'cmd_en', 'done'])
  })

  it('finds a shown signal by path', () => {
    const v = header.vars.find((x) => x.name === 'cmd_en')!
    expect(idx.byPath.get(idx.paths[v.index]!)).toBe(v.index)
  })
})
