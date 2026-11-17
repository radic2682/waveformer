import { describe, expect, it } from 'vitest'
import { formatNs, visibleCycleLabels } from './viewport'
import { estimateExportSize, isHugeImage } from '../app/export/options'

describe('readouts', () => {
  it('writes times with a sensible unit', () => {
    expect(formatNs(480)).toBe('480 ns')
    expect(formatNs(12_500)).toBe('12.5 µs')
    expect(formatNs(3_200_000)).toBe('3.2 ms')
    expect(formatNs(2_000_000_000)).toBe('2 s')
  })

  it('names the first and last cycle on screen', () => {
    const v = visibleCycleLabels({ zoom: 10, left: 1000 }, 500, 10_000)
    expect(v.first).toBe(100)
    expect(v.last).toBe(149)
    expect(v.spanCycles).toBeCloseTo(50, 6)
    expect(visibleCycleLabels({ zoom: 10, left: 0 }, 500, 20).last).toBe(19)
  })
})

describe('huge export images', () => {
  it('flags a very long export and not a normal one', () => {
    const big = estimateExportSize(100_000, 48, 232, 16, 400)
    expect(big.width).toBe(232 + 100_000 * 48 + 32)
    expect(isHugeImage(big.width, big.height, 2)).toBe(true)
    const normal = estimateExportSize(40, 48, 232, 16, 400)
    expect(isHugeImage(normal.width, normal.height, 2)).toBe(false)
  })
})
