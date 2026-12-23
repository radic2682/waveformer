import { describe, expect, it } from 'vitest'
import type { WaveDoc } from '../core/model'
import { createDumpControl } from './dumpControl'
import { createDumpDoc, dumpPaths } from './dumpDoc'
import type { DumpSource } from './dumpSource'
import { parseVcdBytes } from './parser'

const header = parseVcdBytes(
  new TextEncoder().encode('$timescale 1ns $end\n$scope module top $end\n$var wire 1 ! clk $end\n$upscope $end\n$enddefinitions $end\n#0\n0!\n#5\n1!\n'),
  { mode: 'load' },
).header!

describe('adding rows', () => {
  it('returns only when the document shows them, even with the track already loaded', async () => {
    let doc: WaveDoc = createDumpDoc({ name: 'run.vcd', start: 0, end: 5, tick: 1e-9 })
    const source = { header, state: { error: null }, tracks: new Map([[header.vars[0]!.store, {}]]), need: () => {}, varOfPath: () => header.vars[0] } as unknown as DumpSource
    const control = createDumpControl({
      doc: () => doc,
      source: () => source,
      apply: (fn) => void setTimeout(() => (doc = fn(doc)), 10),
      visible: () => null,
      setView: () => {},
    })
    await control.addRows(['top.clk'])
    expect(dumpPaths(doc)).toEqual(['top.clk'])
  })
})
