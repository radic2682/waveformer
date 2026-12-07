import { describe, expect, it } from 'vitest'
import { clampFlagLeft, clampRegionLabelX, flagShift, labelHitsFlag } from './flagclamp'

describe('clampFlagLeft', () => {
  it('leaves a flag that is already inside', () => {
    expect(clampFlagLeft(100, 16, 0, 400)).toBe(92)
    expect(flagShift(100, 16, 0, 400)).toBe(0)
  })
  it('holds a flag at time 0 inside the left edge and extends it to the right', () => {
    expect(clampFlagLeft(0, 16, 0, 400)).toBe(0)
    expect(flagShift(0, 16, 0, 400)).toBe(8)
    expect(clampFlagLeft(5, 30, 0, 400)).toBe(0)
  })
  it('holds a flag at the right edge and extends it to the left', () => {
    expect(clampFlagLeft(400, 16, 0, 400)).toBe(384)
    expect(clampFlagLeft(395, 30, 0, 400)).toBe(370)
  })
  it('follows a scrolled left edge', () => {
    expect(clampFlagLeft(1003, 16, 1000, 1400)).toBe(1000)
  })
  it('does not move a flag whose line is out of range', () => {
    expect(clampFlagLeft(-20, 16, 0, 400)).toBe(-28)
    expect(clampFlagLeft(500, 16, 0, 400)).toBe(492)
  })
  it('pins to the left when the range is narrower than the flag', () => {
    expect(clampFlagLeft(10, 50, 0, 40)).toBe(0)
  })
})

describe('clampRegionLabelX', () => {
  it('starts after the region start when it is visible', () => {
    expect(clampRegionLabelX(100, 300, 40, 0)).toBe(106)
  })
  it('sticks to the left edge while the start is scrolled out', () => {
    expect(clampRegionLabelX(100, 600, 40, 300)).toBe(306)
  })
  it('never leaves the region', () => {
    expect(clampRegionLabelX(100, 360, 40, 340)).toBe(314)
    expect(clampRegionLabelX(100, 130, 40, 120)).toBe(106)
  })
})

describe('labelHitsFlag', () => {
  it('detects overlap', () => {
    expect(labelHitsFlag(4, 8, 0, 18)).toBe(true)
    expect(labelHitsFlag(40, 8, 0, 18)).toBe(false)
  })
})
