import { describe, expect, it } from 'vitest'
import { buildDoc } from './ops'
import { renderPng, renderSvg } from './render'

const doc = buildDoc(8, [
  { signals: [{ name: 'req', wave: '0011100' }, { name: 'data', kind: 'bus', wave: 'x==.x', values: ['A5', '3C'] }] },
])

describe('render', () => {
  it('produces a valid standalone SVG', () => {
    const svg = renderSvg(doc)
    expect(svg.startsWith('<?xml')).toBe(true)
    expect(svg).toContain('<svg')
    expect(svg).toContain('req')
    expect(svg).toContain('A5')
    expect(svg).toContain('fill="#ffffff"')
    expect(renderSvg(doc, { style: 'paper' })).toContain('#111111')
  })

  it('supports dark and transparent', () => {
    expect(renderSvg(doc, { style: 'dark' })).not.toContain('fill="#ffffff"')
    const t = renderSvg(doc, { transparent: true })
    expect(t).not.toContain('fill="#ffffff"')
  })

  it('rasterises to a non-empty PNG at the requested scale', () => {
    const png = renderPng(doc, { scale: 1 })
    expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a')
    expect(png.length).toBeGreaterThan(1000)
    const w = png.readUInt32BE(16)
    const big = renderPng(doc, { scale: 2 })
    expect(Math.abs(big.readUInt32BE(16) - w * 2)).toBeLessThanOrEqual(1)
  })

  it('rejects out-of-range options with a message', () => {
    expect(() => renderPng(doc, { scale: 50 })).toThrow(/scale/)
    expect(() => renderSvg(doc, { zoom: 1 })).toThrow(/zoom/)
  })
})
