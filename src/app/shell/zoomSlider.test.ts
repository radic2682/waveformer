import { describe, expect, it } from 'vitest'
import { sliderToZoom, zoomToSlider } from './StatusControls'

describe('zoom slider', () => {
  const min = 0.8
  const max = 1e7
  it('covers the whole range end to end', () => {
    expect(zoomToSlider(min, min, max)).toBe(0)
    expect(zoomToSlider(max, min, max)).toBe(1000)
    expect(sliderToZoom(0, min, max)).toBeCloseTo(min, 9)
    expect(sliderToZoom(1000, min, max) / max).toBeCloseTo(1, 9)
  })
  it('round-trips through the slider', () => {
    for (const v of [0, 100, 450, 600, 777, 1000]) expect(zoomToSlider(sliderToZoom(v, min, max), min, max)).toBe(v)
  })
  it('is steady and fine near the usual zoom, even for a huge range', () => {
    expect(zoomToSlider(48, min, max)).toBe(600)
    // one slider step near the default changes the zoom by only a few percent
    const a = sliderToZoom(600, min, max)
    const b = sliderToZoom(601, min, max)
    expect(b / a).toBeLessThan(1.04)
    expect(b).toBeGreaterThan(a)
  })
  it('falls back to a plain log scale when the range does not hold the usual zoom', () => {
    expect(zoomToSlider(300, 100, 1e6)).toBe(Math.round((Math.log(3) / Math.log(1e4)) * 1000))
  })
})
