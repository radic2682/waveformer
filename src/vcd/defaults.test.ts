import { describe, expect, it } from 'vitest'
import { parseVcdBytes } from './parser'
import { defaultVars, varPath } from './session'

const hdr = (b: Uint8Array) => parseVcdBytes(b, { mode: 'load' }).header!
const vcd = (vars: string) => new TextEncoder().encode(`$timescale 1ns $end\n${vars}$enddefinitions $end\n#0\n`)

describe('defaultVars', () => {
  it('puts clock-like signals first and caps the list', () => {
    const header = hdr(
      vcd(
        '$scope module top $end\n$var wire 1 a data0 $end\n$var wire 1 b clk $end\n' +
          [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((i) => `$var wire 1 s${i} sig${i} $end\n`).join('') +
          '$upscope $end\n',
      ),
    )
    const picked = defaultVars(header, 8)
    expect(picked).toHaveLength(8)
    expect(varPath(header, header.vars[picked[0]!]!)).toBe('top.clk')
  })

  it('descends into the first child module when the top has no signals', () => {
    const header = hdr(vcd('$scope module tb $end\n$scope module dut $end\n$var wire 1 a clock $end\n$var wire 4 b q [3:0] $end\n$upscope $end\n$upscope $end\n'))
    const picked = defaultVars(header)
    expect(picked.map((i) => header.vars[i]!.name)).toEqual(['clock', 'q'])
  })
})
