import { describe, expect, it } from 'vitest'
import { busShape, busShapeFromSegments, segments } from './geometry'
import { STYLE_DEFAULTS } from './rowstyle'

describe('busShapeFromSegments', () => {
  const values = ['a', 'a', 'a', 'b', 'b', 'x', 'z', 'z', 'c', 'c', 'c', 'c']
  it('gives the same outline as busShape for every edge style and cell shape', () => {
    for (const edge of ['square', 'slope'] as const) {
      for (const shape of ['hex', 'rect', 'round'] as const) {
        const style = { ...STYLE_DEFAULTS.bus, shape }
        for (const slotW of [2, 6, 24]) {
          const direct = busShape(values, slotW, 4, 24, edge, { style })
          const split = busShapeFromSegments(segments(values), values.length, slotW, 4, 24, edge, { style })
          expect(split).toEqual(direct)
        }
      }
    }
  })
  it('keeps the breaks of a row (same value, new segment)', () => {
    const vals = ['a', 'a', 'a', 'a']
    const direct = busShape(vals, 10, 0, 20, 'square', { breaks: [2] })
    const split = busShapeFromSegments(segments(vals, [2]), 4, 10, 0, 20, 'square')
    expect(split).toEqual(direct)
    expect(split).toHaveLength(2)
  })
  it('works for text rows with empty values', () => {
    const vals = ['', 'hi', 'hi', '', 'yo']
    const style = { ...STYLE_DEFAULTS.bus }
    expect(busShapeFromSegments(segments(vals), 5, 8, 0, 20, 'square', { style, text: true })).toEqual(busShape(vals, 8, 0, 20, 'square', { style, text: true }))
  })
})
