import { describe, expect, it } from 'vitest'
import { exportRowColor, screenRowColor } from './laneColor'

describe('laneColor', () => {
  it('maps palette hexes to lane variables on screen and dark tints in dark exports', () => {
    expect(screenRowColor('#2F7BE6')).toBe('var(--lane-blue)')
    expect(screenRowColor('#123456')).toBe('#123456')
    expect(screenRowColor(null)).toBeNull()
    expect(exportRowColor('#2f7be6', true)).toBe('#6aa6ff')
    expect(exportRowColor('#2f7be6', false)).toBe('#2f7be6')
    expect(exportRowColor('#123456', true)).toBe('#123456')
  })
})
