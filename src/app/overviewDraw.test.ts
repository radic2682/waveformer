import { describe, expect, it } from 'vitest'
import { DIVIDER_WEIGHT, LANE_MIN, overviewLayout } from './overviewDraw'

describe('overview layout', () => {
  it('draws lanes only while each lane is at least the minimum tall', () => {
    // a 96 px strip has 90 px for lanes
    expect(overviewLayout(96, 4, false, false).mode).toBe('lanes')
    expect(overviewLayout(96, Math.floor(90 / LANE_MIN), false, false).mode).toBe('lanes')
    expect(overviewLayout(96, Math.floor(90 / LANE_MIN) + 1, false, false).mode).toBe('aggregate')
    expect(overviewLayout(96, 200, false, false).mode).toBe('aggregate')
  })

  it('caps lane height and centers the lanes', () => {
    const l = overviewLayout(96, 2, false, false)
    expect(l.rowPx).toBe(18)
    expect(l.y0).toBeCloseTo(3 + (90 - 36) / 2)
    expect(l.ys).toHaveLength(2)
  })

  it('gives dividers a thin share of a lane', () => {
    const l = overviewLayout(96, 3, false, false, [1, DIVIDER_WEIGHT, 1])
    expect(l.hs[1]).toBeCloseTo(l.hs[0]! * DIVIDER_WEIGHT)
    expect(l.ys[2]).toBeCloseTo(l.ys[1]! + l.hs[1]!)
  })

  it('stacks heat, events and X/Z strips without overlap in the aggregate', () => {
    const l = overviewLayout(96, 200, true, true)
    expect(l.heatTop).toBeLessThan(l.heatBottom)
    expect(l.heatBottom).toBeLessThan(l.eventTop)
    expect(l.eventTop + 4).toBeLessThan(l.xzTop)
    expect(l.xzTop + 3).toBeLessThanOrEqual(96 - 3)
    const plain = overviewLayout(96, 200, false, false)
    expect(plain.eventTop).toBe(-1)
    expect(plain.xzTop).toBe(-1)
    expect(plain.heatBottom).toBe(93)
  })
})
