import { describe, expect, it } from 'vitest'
import { LANE_MIN, overviewLayout } from './overviewDraw'

describe('overview layout', () => {
  it('draws lanes only while each lane is at least the minimum tall', () => {
    // a 34 px strip has 28 px for lanes
    expect(overviewLayout(34, 4, false, false).mode).toBe('lanes')
    expect(overviewLayout(34, Math.floor(28 / LANE_MIN), false, false).mode).toBe('lanes')
    expect(overviewLayout(34, Math.floor(28 / LANE_MIN) + 1, false, false).mode).toBe('aggregate')
    expect(overviewLayout(34, 200, false, false).mode).toBe('aggregate')
  })

  it('caps lane height and centers the lanes', () => {
    const l = overviewLayout(34, 2, false, false)
    expect(l.rowPx).toBe(6)
    expect(l.y0).toBeCloseTo(3 + (28 - 12) / 2)
  })

  it('stacks heat, events and X/Z strips without overlap in the aggregate', () => {
    const l = overviewLayout(34, 200, true, true)
    expect(l.heatTop).toBeLessThan(l.heatBottom)
    expect(l.heatBottom).toBeLessThan(l.eventTop)
    expect(l.eventTop + 4).toBeLessThan(l.xzTop)
    expect(l.xzTop + 3).toBeLessThanOrEqual(34 - 3)
    // without events or X/Z the heat band takes the room
    const plain = overviewLayout(34, 200, false, false)
    expect(plain.eventTop).toBe(-1)
    expect(plain.xzTop).toBe(-1)
    expect(plain.heatBottom).toBe(31)
  })
})
