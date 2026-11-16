import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { trimDoc } from '../src/core/model'
import { viewDoc } from './describe'
import { ToolError } from './errors'
import { vcdListSignals, vcdToDiagram } from './vcd'

// 10 ns clock; req goes high at 12 ns, ack at 32 ns; a bus changes at the rising edges.
const VCD = `$date made up $end
$timescale 1ns $end
$scope module top $end
$var wire 1 ! clk $end
$var wire 1 " req $end
$var wire 1 # ack $end
$scope module cpu $end
$var wire 8 $ data [7:0] $end
$upscope $end
$upscope $end
$enddefinitions $end
#0
0!
0"
0#
b00000000 $
#5
1!
b00000001 $
#10
0!
#12
1"
#15
1!
b00101010 $
#20
0!
#25
1!
#30
0!
#32
1#
#35
1!
b11110000 $
#40
0!
#45
1!
#50
0!
`

let dir: string

beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'wf-vcd-'))
  writeFileSync(path.join(dir, 'small.vcd'), VCD)
  process.env.WAVEFORMER_MCP_ROOT = dir
})
afterAll(() => {
  delete process.env.WAVEFORMER_MCP_ROOT
  rmSync(dir, { recursive: true, force: true })
})

describe('vcd_list_signals', () => {
  it('lists signals with paths, widths and timescale', async () => {
    const r = await vcdListSignals('small.vcd', undefined, 100)
    expect(r.signals.map((s) => s.path)).toEqual(['top.clk', 'top.req', 'top.ack', 'top.cpu.data'])
    expect(r.text).toContain('timescale 1 ns')
    expect(r.text).toContain('8 bits')
  })

  it('filters by substring and glob, and limits', async () => {
    expect((await vcdListSignals('small.vcd', 'CPU', 100)).signals.map((s) => s.path)).toEqual(['top.cpu.data'])
    expect((await vcdListSignals('small.vcd', 'top.*q', 100)).signals.map((s) => s.path)).toEqual(['top.req'])
    const limited = await vcdListSignals('small.vcd', undefined, 2)
    expect(limited.signals).toHaveLength(2)
    expect(limited.text).toMatch(/showing the first 2/)
  })

  it('reports missing files and non-VCD input', async () => {
    await expect(vcdListSignals('nope.vcd', undefined, 10)).rejects.toThrow(/not found/)
    writeFileSync(path.join(dir, 'bad.vcd'), 'hello world\n')
    await expect(vcdListSignals('bad.vcd', undefined, 10)).rejects.toThrow(ToolError)
  })
})

describe('vcd_to_diagram', () => {
  it('samples one value per clock cycle', async () => {
    const { doc } = await vcdToDiagram({ path: 'small.vcd', signals: ['req', 'ack', 'top.cpu.data'], clock: 'clk', from_ns: 0, to_ns: 50 })
    const rows = viewDoc(trimDoc(doc)).domains[0]!.rows
    expect(rows.map((r) => r.name)).toEqual(expect.arrayContaining(['req', 'ack', 'data']))
    const req = rows.find((r) => r.name === 'req')!
    const ack = rows.find((r) => r.name === 'ack')!
    expect(req.wave.indexOf('1')).toBeGreaterThanOrEqual(0)
    expect(req.wave.indexOf('1')).toBeLessThan(ack.wave.indexOf('1'))
    const data = rows.find((r) => r.name === 'data')!
    expect(data.kind).toBe('bus')
    expect(data.values).toEqual(expect.arrayContaining(['2A', 'F0']))
  })

  it('detects a clock named clk and supports a fixed period and radix', async () => {
    const auto = await vcdToDiagram({ path: 'small.vcd', signals: ['req'] })
    expect(auto.notes.join(' ')).toMatch(/using "top.clk"/)
    const fixed = await vcdToDiagram({ path: 'small.vcd', signals: ['data'], period_ns: 10, radix: 'dec', to_ns: 50 })
    expect(viewDoc(trimDoc(fixed.doc)).domains[0]!.rows[0]!.values).toEqual(expect.arrayContaining(['42']))
  })

  it('explains bad requests', async () => {
    await expect(vcdToDiagram({ path: 'small.vcd', signals: ['nothing'] })).rejects.toThrow(/No signal "nothing"/)
    await expect(vcdToDiagram({ path: 'small.vcd', signals: [] })).rejects.toThrow(/at least one/)
    await expect(vcdToDiagram({ path: 'small.vcd', signals: ['req'], clock: 'clk', period_ns: 10 })).rejects.toThrow(/either/)
    await expect(vcdToDiagram({ path: 'small.vcd', signals: ['req'], clock: 'clk', from_ns: 40, to_ns: 10 })).rejects.toThrow(/greater/)
  })

  it('streams across chunk boundaries (file larger than one chunk)', async () => {
    // pad the dump past one 4 MB chunk with changes of an unrelated signal
    const lines: string[] = []
    for (let i = 0; i < 500_000; i += 1) lines.push(`#${100 + i}`, `${i & 1}"`)
    writeFileSync(path.join(dir, 'big.vcd'), VCD + lines.join('\n') + '\n')
    const { doc } = await vcdToDiagram({ path: 'big.vcd', signals: ['ack'], clock: 'clk', from_ns: 0, to_ns: 50 })
    expect(doc.cycles).toBeGreaterThan(3)
  })
})
