import { describe, expect, it } from 'vitest'
import { trimDoc } from '../src/core/model'
import { parseWaveFile, serializeDoc } from '../src/core/wavedrom'
import { describeDoc, diffDocs, viewDoc } from './describe'
import { ToolError } from './errors'
import { type OpContext, OPS, applyOps, buildDoc } from './ops'

const ctx = (): OpContext => ({ clipboard: null })

function handshake() {
  return buildDoc(8, [
    {
      name: 'clk',
      period_ns: 10,
      signals: [
        { name: 'req', wave: '0011100' },
        { name: 'ack', wave: '000011' },
        { name: 'data', kind: 'bus', wave: 'x==.x', values: ['A5', '3C'], radix: 'hex' },
      ],
    },
  ])
}

const run = (doc: ReturnType<typeof buildDoc>, ...ops: { op: string; [k: string]: unknown }[]) => applyOps(doc, ops, ctx()).doc
const wave = (doc: ReturnType<typeof buildDoc>, row: string) => viewDoc(trimDoc(doc)).domains[0]!.rows.find((r) => r.name === row)!

describe('buildDoc / create', () => {
  it('builds rows from wave strings; the last value holds to the end', () => {
    const doc = handshake()
    expect(wave(doc, 'req').wave).toBe('00111000')
    expect(wave(doc, 'ack').wave).toBe('00001111')
    expect(wave(doc, 'data')).toMatchObject({ wave: 'x==.x...', kind: 'bus', radix: 'hex' })
    expect(wave(doc, 'data').values).toEqual(['A5', '3C'])
  })

  it('rejects bad input with a fix', () => {
    expect(() => buildDoc(0)).toThrow(ToolError)
    expect(() => buildDoc(8, [{ name: 'a' }, { name: 'a' }])).toThrow(/used twice/)
    expect(() => buildDoc(8, [{ signals: [{ name: 'a' }, { name: 'a' }] }])).toThrow(/already has a row/)
    expect(() => buildDoc(2, [{ signals: [{ name: 'a', wave: '01010' }] }])).toThrow(/set_cycles/)
  })
})

describe('row tools', () => {
  it('add_signal / add_bus / add_clock', () => {
    let doc = handshake()
    doc = run(doc, { op: 'add_signal', name: 'valid', wave: '0110' }, { op: 'add_bus', name: 'addr', width: 16, radix: 'hex', wave: '=.', values: ['ff'] }, { op: 'add_clock', name: 'gclk', index: 0 })
    const names = doc.domains[0]!.rows.map((r) => r.name)
    expect(names).toEqual(['gclk', 'req', 'ack', 'data', 'valid', 'addr'])
    expect(wave(doc, 'gclk').wave).toBe('1010101010101010')
    expect(wave(doc, 'addr')).toMatchObject({ width: 16, values: ['00FF'] })
    expect(() => run(doc, { op: 'add_signal', name: 'req' })).toThrow(/already has a row named "req"/)
  })

  it('remove_row drops attached arrows', () => {
    let doc = run(handshake(), { op: 'add_arrow', from: { row: 'req', cycle: 2 }, to: { row: 'ack', cycle: 4 } })
    expect(doc.arrows).toHaveLength(1)
    doc = run(doc, { op: 'remove_row', row: 'ack' })
    expect(doc.arrows).toHaveLength(0)
    expect(doc.domains[0]!.rows.map((r) => r.name)).toEqual(['req', 'data'])
  })

  it('rename, move, color, radix, width, kind', () => {
    let doc = handshake()
    doc = run(doc, { op: 'rename_row', row: 'req', new_name: 'request' }, { op: 'move_row', row: 'data', index: 0 }, { op: 'set_row_color', row: 'request', color: '#d94f4f' })
    expect(doc.domains[0]!.rows.map((r) => r.name)).toEqual(['data', 'request', 'ack'])
    expect(doc.domains[0]!.rows[1]!.color).toBe('#d94f4f')
    doc = run(doc, { op: 'set_row_color', row: 'request', color: null }, { op: 'set_bus_radix', row: 'data', radix: 'bin' }, { op: 'set_bus_width', row: 'data', width: 8 })
    expect(doc.domains[0]!.rows[0]).toMatchObject({ radix: 'bin', width: 8, values: expect.arrayContaining(['10100101']) })
    expect(doc.domains[0]!.rows[1]!.color).toBeNull()
    expect(() => run(doc, { op: 'set_bus_radix', row: 'ack', radix: 'hex' })).toThrow(/bit row/)
    expect(() => run(doc, { op: 'set_row_color', row: 'ack', color: 'not a color!' })).toThrow(/Invalid color/)
    expect(() => run(doc, { op: 'rename_row', row: 'ack', new_name: 'a/b' })).toThrow(/must not contain/)
  })

  it('unknown rows list the rows and suggest the closest', () => {
    expect(() => run(handshake(), { op: 'remove_row', row: 'rqe' })).toThrow(/Did you mean "req"/)
    expect(() => run(handshake(), { op: 'remove_row', row: 'nope' })).toThrow(/Rows: "req", "ack", "data"/)
  })
})

describe('wave tools', () => {
  it('set_wave writes only the covered cells', () => {
    const doc = run(handshake(), { op: 'set_wave', row: 'ack', from_cycle: 1, wave: '11' })
    expect(wave(doc, 'ack').wave).toBe('01101111')
  })

  it('set_wave supports half cycles and held values', () => {
    const doc = run(handshake(), { op: 'set_wave', row: 'req', from_cycle: 1, wave: '10.', unit: 'half' })
    const row = doc.domains[0]!.rows[0]!
    expect(row.values.slice(0, 6)).toEqual(['0', '0', '1', '0', '0', '1'])
    expect(wave(doc, 'req').unit).toBe('half')
  })

  it('set_wave past the end explains how to extend', () => {
    expect(() => run(handshake(), { op: 'set_wave', row: 'req', from_cycle: 6, wave: '1111' })).toThrow(/set_cycles/)
  })

  it('fill_range and invert_range', () => {
    let doc = run(handshake(), { op: 'fill_range', rows: ['req', 'ack'], from_cycle: 0, to_cycle: 3, value: '1' })
    expect(wave(doc, 'req').wave).toBe('11111000')
    expect(wave(doc, 'ack').wave).toBe('11101111')
    doc = run(doc, { op: 'invert_range', rows: 'req', from_cycle: 0, to_cycle: 2 })
    expect(wave(doc, 'req').wave).toBe('00111000')
    doc = run(doc, { op: 'fill_range', rows: 'data', from_cycle: 5, value: 'z' })
    expect(wave(doc, 'data').wave.slice(5)).toBe('z..')
    expect(() => run(doc, { op: 'fill_range', rows: 'req', from_cycle: 0, to_cycle: 2, value: 'A5' })).toThrow(/not a bit value/)
    expect(() => run(doc, { op: 'invert_range', rows: 'data', from_cycle: 0, to_cycle: 2 })).toThrow(/bus/)
    expect(() => run(doc, { op: 'fill_range', rows: 'req', from_cycle: 3, to_cycle: 2, value: '1' })).toThrow(/greater than from_cycle/)
  })

  it('copy_range then paste_range', () => {
    const c = ctx()
    const r = applyOps(
      handshake(),
      [
        { op: 'copy_range', rows: 'req', from_cycle: 2, to_cycle: 5 },
        { op: 'paste_range', row: 'ack', at_cycle: 0 },
      ],
      c,
    )
    expect(wave(r.doc, 'ack').wave).toBe('11101111')
    expect(c.clipboard?.width).toBe(6)
    expect(() => applyOps(handshake(), [{ op: 'paste_range', row: 'ack', at_cycle: 0 }], ctx())).toThrow(/clipboard is empty/)
  })

  it('paste_range can insert and shifts the later cells, and refuses a bus into a signal row', () => {
    const r = applyOps(
      handshake(),
      [
        { op: 'copy_range', rows: 'req', from_cycle: 2, to_cycle: 4 },
        { op: 'paste_range', row: 'ack', at_cycle: 0, mode: 'insert' },
      ],
      ctx(),
    )
    expect(wave(r.doc, 'ack').wave).toBe('11000011')
    expect(() =>
      applyOps(handshake(), [{ op: 'copy_range', rows: 'data', from_cycle: 1, to_cycle: 3 }, { op: 'paste_range', row: 'ack', at_cycle: 0 }], ctx()),
    ).toThrow(/signal row/)
    // a signal copied into a bus row becomes 0/1 values
    const b = applyOps(handshake(), [{ op: 'copy_range', rows: 'req', from_cycle: 2, to_cycle: 4 }, { op: 'paste_range', row: 'data', at_cycle: 5 }], ctx())
    expect(wave(b.doc, 'data').values).toContain('1')
  })
})

describe('cycles', () => {
  it('insert_cycles lengthens and shifts arrows; delete_cycles undoes it', () => {
    let doc = run(handshake(), { op: 'add_arrow', from: { row: 'req', cycle: 2 }, to: { row: 'ack', cycle: 4 } })
    doc = run(doc, { op: 'insert_cycles', at_cycle: 1, count: 2 })
    expect(doc.cycles).toBe(10)
    expect(doc.arrows[0]!.from.b).toBe(8)
    expect(wave(doc, 'req').wave).toBe('0000111000')
    doc = run(doc, { op: 'delete_cycles', at_cycle: 1, count: 2 })
    expect(doc.cycles).toBe(8)
    expect(doc.arrows[0]!.from.b).toBe(4)
    expect(() => run(doc, { op: 'delete_cycles', at_cycle: 6, count: 5 })).toThrow(/has 8 cycles/)
  })

  it('set_cycles prunes arrows and markers past the end', () => {
    let doc = run(handshake(), { op: 'add_arrow', from: { row: 'req', cycle: 2 }, to: { row: 'ack', cycle: 6 } }, { op: 'add_marker', cycle: 7 })
    const r = applyOps(doc, [{ op: 'set_cycles', cycles: 5 }], ctx())
    doc = r.doc
    expect(doc.arrows).toHaveLength(0)
    expect(doc.markers).toHaveLength(0)
    expect(r.notes.join(' ')).toMatch(/no longer fit/)
    expect(() => run(doc, { op: 'set_cycles', cycles: 999999 })).toThrow(/invalid arguments/)
  })
})

describe('arrows and markers', () => {
  it('add / update / remove arrow, including clock edges and #n references', () => {
    let doc = run(handshake(), { op: 'add_arrow', from: { row: 'clock:clk', cycle: 2 }, to: { row: 'req', cycle: 2 }, label: 't_su', style: 'straight' })
    expect(doc.arrows[0]).toMatchObject({ label: 't_su', shape: 'straight' })
    doc = run(doc, { op: 'update_arrow', arrow: '#1', label: 'hold' }, { op: 'add_arrow', from: { row: 'req', cycle: 2 }, to: { row: 'ack', cycle: 4 } })
    expect(doc.arrows.map((a) => a.label)).toEqual(['hold', ''])
    const r = applyOps(doc, [{ op: 'add_arrow', from: { row: 'req', cycle: 1 }, to: { row: 'ack', cycle: 4 } }], ctx())
    expect(r.notes[0]).toMatch(/no edge at cycle 1/)
    doc = run(doc, { op: 'remove_arrow', arrow: '#1' })
    expect(doc.arrows).toHaveLength(1)
    expect(() => run(doc, { op: 'remove_arrow', arrow: '#9' })).toThrow(/no arrow #9/i)
    expect(() => run(doc, { op: 'add_arrow', from: { row: 'req', cycle: 2 }, to: { row: 'ack', cycle: 4 } })).toThrow(/identical/)
    expect(() => run(doc, { op: 'add_arrow', from: { row: 'req', cycle: 2 }, to: { row: 'req', cycle: 2 } })).toThrow(/same edge/)
    expect(() => run(doc, { op: 'add_arrow', from: { row: 'req', cycle: 2 }, to: { row: 'ack', cycle: 99 } })).toThrow(/past the end/)
  })

  it('markers by ns or cycle, removable by letter', () => {
    let doc = run(handshake(), { op: 'add_marker', time_ns: 20 }, { op: 'add_marker', cycle: 5 })
    expect(doc.markers.map((m) => m.t)).toEqual([20, 50])
    expect(describeDoc(trimDoc(doc))).toMatch(/A to B: 30 ns = 3 cycles/)
    doc = run(doc, { op: 'remove_marker', marker: 'a' })
    expect(doc.markers.map((m) => m.t)).toEqual([50])
    expect(() => run(doc, { op: 'add_marker', time_ns: 50 })).toThrow(/already a marker/)
    expect(() => run(doc, { op: 'add_marker' })).toThrow(/exactly one/)
    expect(() => run(doc, { op: 'add_marker', time_ns: 1e6 })).toThrow(/past the end/)
    expect(run(doc, { op: 'clear_markers' }).markers).toEqual([])
  })
})

describe('domains', () => {
  it('add_domain, qualified rows, period, async, rename, remove', () => {
    let doc = run(handshake(), { op: 'add_domain', name: 'clk_b', period_ns: 20 })
    expect(doc.domains.map((d) => d.name)).toEqual(['clk', 'clk_b'])
    expect(() => run(doc, { op: 'add_signal', name: 'x1' })).toThrow(/pass "domain"/)
    doc = run(doc, { op: 'add_signal', domain: 'clk_b', name: 'req', wave: '0110' })
    expect(() => run(doc, { op: 'set_wave', row: 'req', wave: '1' })).toThrow(/Qualify it with the domain/)
    doc = run(doc, { op: 'set_wave', row: 'clk_b/req', wave: '1' })
    expect(doc.domains[1]!.rows[0]!.values[0]).toBe('1')
    doc = run(doc, { op: 'set_domain_period', domain: 'clk_b', period_ns: 40 }, { op: 'set_domain_async', domain: 'clk_b', async: true }, { op: 'rename_domain', domain: 'clk_b', new_name: 'slow' })
    expect(doc.domains[1]).toMatchObject({ name: 'slow', period: 40, clock: false })
    // a unit string sets the period in ns
    expect(run(doc, { op: 'set_domain_period', domain: 'slow', period_ns: '2.5us' }).domains[1]!.period).toBe(2500)
    expect(run(doc, { op: 'set_domain_period', domain: 'slow', period_ns: '100 MHz' }).domains[1]!.period).toBe(10)
    expect(run(doc, { op: 'add_domain', name: 'fast', period_ns: '500 ps' }).domains[2]!.period).toBe(0.5)
    expect(() => run(doc, { op: 'set_domain_period', domain: 'slow', period_ns: 'soon' })).toThrow(/period_ns must be/)
    expect(() => run(doc, { op: 'set_domain_async', domain: 'nope', async: false })).toThrow(/No domain named "nope"/)
    doc = run(doc, { op: 'remove_domain', domain: 'slow' })
    expect(doc.domains).toHaveLength(1)
    expect(() => run(doc, { op: 'remove_domain', domain: 'clk' })).toThrow(/only domain/)
  })
})

describe('batch_edit semantics', () => {
  it('applies ops in order and later ops see earlier rows', () => {
    const doc = run(buildDoc(4), { op: 'add_signal', name: 'a', wave: '0110' }, { op: 'set_wave', row: 'a', from_cycle: 3, wave: '0' })
    expect(wave(doc, 'a').wave).toBe('0110')
  })

  it('is atomic: a failing op throws and names its index; the input doc is untouched', () => {
    const before = handshake()
    const snapshot = JSON.stringify(before)
    expect(() =>
      applyOps(
        before,
        [
          { op: 'set_wave', row: 'req', wave: '1111' },
          { op: 'set_wave', row: 'missing', wave: '1' },
        ],
        ctx(),
      ),
    ).toThrow(/ops\[1\] \(set_wave\): No row named "missing".*no changes were saved/)
    expect(JSON.stringify(before)).toBe(snapshot)
  })

  it('reports invalid arguments and unknown ops', () => {
    expect(() => applyOps(handshake(), [{ op: 'set_wave', row: 'req' }], ctx())).toThrow(/invalid arguments: wave/)
    expect(() => applyOps(handshake(), [{ op: 'explode' }], ctx())).toThrow(/Valid ops: add_signal/)
  })

  it('every op has a description and a unique name', () => {
    expect(new Set(OPS.map((o) => o.name)).size).toBe(OPS.length)
    for (const o of OPS) expect(o.description.length).toBeGreaterThan(10)
  })
})

describe('summary and diff', () => {
  it('describes rows in the DSL syntax with a cycle ruler', () => {
    const text = describeDoc(trimDoc(handshake()), 'x.wavejson')
    expect(text).toContain('8 cycles x 10 ns = 80 ns')
    expect(text).toContain('01234567')
    expect(text).toMatch(/req\s+bit\s+00111000/)
    expect(text).toMatch(/data\s+bus\[7:0\] hex\s+x==\.x\.\.\.\s+values: \["A5","3C"\]/)
    expect(text).toContain('clock:clk')
  })

  it('diff lists changed, added and removed things', () => {
    const base = handshake()
    const before = trimDoc(base)
    const after = trimDoc(run(base, { op: 'set_wave', row: 'req', wave: '1' }, { op: 'remove_row', row: 'ack' }, { op: 'add_signal', name: 'new1' }, { op: 'add_marker', cycle: 1 }))
    const d = diffDocs(before, after).join('\n')
    expect(d).toMatch(/~ row req .*: 10111000/)
    expect(d).toMatch(/- row ack/)
    expect(d).toMatch(/\+ row new1/)
    expect(d).toMatch(/\+ marker A at 10 ns/)
    expect(diffDocs(before, before)).toEqual([])
  })
})

describe('WaveJSON round trip', () => {
  it('survives serialize and parse, including arrows and buses', () => {
    const doc = trimDoc(run(handshake(), { op: 'add_arrow', from: { row: 'req', cycle: 2 }, to: { row: 'ack', cycle: 4 }, label: 'a' }, { op: 'add_marker', cycle: 3 }))
    const back = parseWaveFile(serializeDoc(doc))
    expect(viewDoc(back)).toEqual(viewDoc(doc))
  })

  it('imports plain WaveDrom', () => {
    const doc = parseWaveFile(JSON.stringify({ signal: [{ name: 'clk', wave: 'p...' }, { name: 'q', wave: '01.0' }] }))
    expect(doc.cycles).toBe(4)
    expect(doc.domains[0]!.rows.map((r) => r.name)).toContain('q')
  })
})

describe('groups and dimensions (doc v3)', () => {
  it('groups rows, describes them, collapses and ungroups', () => {
    const g = run(handshake(), { op: 'add_group', from_row: 'req', to_row: 'ack', name: 'Handshake' })
    const view = viewDoc(trimDoc(g))
    expect(view.domains[0]!.groups).toEqual([{ name: 'Handshake', collapsed: false, parent: null, rows: 2 }])
    expect(view.domains[0]!.rows.map((r) => r.group)).toEqual(['Handshake', 'Handshake', null])
    expect(describeDoc(trimDoc(g))).toMatch(/in group Handshake/)
    expect(describeDoc(trimDoc(g))).toMatch(/groups: "Handshake" \(2 rows\)/)
    const c = run(g, { op: 'collapse_group', group: 'Handshake' })
    expect(viewDoc(trimDoc(c)).domains[0]!.groups[0]!.collapsed).toBe(true)
    expect(viewDoc(trimDoc(run(c, { op: 'collapse_group', group: 'Handshake', collapsed: false }))).domains[0]!.groups[0]!.collapsed).toBe(false)
    const u = run(c, { op: 'ungroup', group: 'Handshake' })
    expect(viewDoc(trimDoc(u)).domains[0]!.groups).toEqual([])
    expect(viewDoc(trimDoc(u)).domains[0]!.rows.every((r) => r.group === null)).toBe(true)
  })

  it('names groups automatically, nests, and rejects bad requests', () => {
    const g = run(handshake(), { op: 'add_group', from_row: 'req', to_row: 'ack' })
    expect(viewDoc(trimDoc(g)).domains[0]!.groups[0]!.name).toBe('그룹1')
    const n = run(g, { op: 'add_group', from_row: 'req', to_row: 'data', name: 'All' })
    expect(viewDoc(trimDoc(n)).domains[0]!.groups.find((x) => x.name === 'All')!.rows).toBe(3)
    expect(() => run(g, { op: 'add_group', from_row: 'req', to_row: 'req', name: '그룹1' })).toThrow(/already exists/)
    expect(() => run(g, { op: 'collapse_group', group: 'nope' })).toThrow(/No group named "nope"/)
    const two = buildDoc(8, [{ name: 'a', signals: [{ name: 'x' }] }, { name: 'b', signals: [{ name: 'y' }] }])
    expect(() => run(two, { op: 'add_group', from_row: 'x', to_row: 'y' })).toThrow(/different domains/)
  })

  it('survives a file round trip with groups', () => {
    const doc = trimDoc(run(handshake(), { op: 'add_group', from_row: 'req', to_row: 'ack', name: 'Handshake', collapsed: true }))
    expect(viewDoc(parseWaveFile(serializeDoc(doc)))).toEqual(viewDoc(doc))
  })

  it('adds and removes timing dimensions with a computed time', () => {
    const d = run(
      handshake(),
      { op: 'add_dimension', from: { row: 'req', cycle: 2 }, to: { row: 'ack', cycle: 4 }, name: 't_resp' },
      { op: 'add_dimension', from: { row: 'req', cycle: 1 }, to: { row: 'req', cycle: 3 }, text: 'custom', side: 'below' },
    )
    const view = viewDoc(trimDoc(d))
    expect(view.dimensions).toMatchObject([
      { n: 1, from: 'req@2', to: 'ack@4', text: 't_resp 20 ns', side: 'above' },
      { n: 2, text: 'custom', side: 'below' },
    ])
    expect(describeDoc(trimDoc(d))).toMatch(/#1 req@2 <-> ack@4 "t_resp 20 ns"/)
    const r = run(d, { op: 'remove_dimension', dimension: '#1' })
    expect(viewDoc(trimDoc(r)).dimensions).toHaveLength(1)
    expect(() => run(r, { op: 'remove_dimension', dimension: '#5' })).toThrow(/No dimension/)
    expect(() => run(handshake(), { op: 'add_dimension', from: { row: 'req', cycle: 2 }, to: { row: 'req', cycle: 2 } })).toThrow(/same edge/)
    expect(diffDocs(trimDoc(handshake()), trimDoc(d)).join('\n')).toMatch(/\+ dimension req@2 <-> ack@4/)
  })

  it('drops dimensions that no longer fit, and those of removed rows', () => {
    const d = run(handshake(), { op: 'add_dimension', from: { row: 'req', cycle: 2 }, to: { row: 'ack', cycle: 7 } })
    const short = applyOps(d, [{ op: 'set_cycles', cycles: 4 }], ctx())
    expect(short.notes.join(' ')).toMatch(/dimension/)
    expect(viewDoc(trimDoc(short.doc)).dimensions).toHaveLength(0)
    expect(viewDoc(trimDoc(run(d, { op: 'remove_row', row: 'ack' }))).dimensions).toHaveLength(0)
  })

  it('renders groups and dimensions', async () => {
    const { renderSvg } = await import('./render')
    const d = run(handshake(), { op: 'add_group', from_row: 'req', to_row: 'ack', name: 'Handshake' }, { op: 'add_dimension', from: { row: 'req', cycle: 2 }, to: { row: 'ack', cycle: 4 }, name: 't_resp' })
    const svg = renderSvg(trimDoc(d), { style: 'paper' })
    expect(svg).toContain('Handshake')
    expect(svg).toContain('t_resp 20 ns')
  })
})

describe('arrow shape', () => {
  it('sets, describes and clears the bend and the label offset', () => {
    let doc = run(handshake(), { op: 'add_arrow', from: { row: 'req', cycle: 2 }, to: { row: 'ack', cycle: 4 }, label: 't', label_offset: { along: 0.2, across: -0.1 } })
    expect(doc.arrows[0]!.labelAt).toEqual({ u: 0.2, v: -0.1 })
    doc = run(doc, { op: 'update_arrow', arrow: '#1', bend: { along: 0, across: 0.3 } })
    expect(doc.arrows[0]).toMatchObject({ shape: 'curve', bend: { u: 0, v: 0.3 } })
    const view = viewDoc(trimDoc(doc)).arrows[0]!
    expect(view).toMatchObject({ bend: { along: 0, across: 0.3 }, label_offset: { along: 0.2, across: -0.1 } })
    // the file keeps the shape, WaveDrom's edge stays plain
    const back = parseWaveFile(serializeDoc(doc))
    expect(back.arrows[0]).toMatchObject({ bend: { u: 0, v: 0.3 }, labelAt: { u: 0.2, v: -0.1 } })
    doc = run(doc, { op: 'update_arrow', arrow: '#1', style: 'straight', label_offset: null })
    expect(doc.arrows[0]).not.toHaveProperty('bend')
    expect(doc.arrows[0]).not.toHaveProperty('labelAt')
  })
})
