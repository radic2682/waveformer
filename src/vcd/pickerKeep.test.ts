import { describe, expect, it } from 'vitest'
import { type PickItem, keptIndex } from './pickerTree'

const v = (n: number): PickItem => ({ k: 'var', v: n, depth: 0 })

describe('the picker cursor when the list changes', () => {
  it('stays on its item, or goes away with it', () => {
    const before = [v(0), v(1), v(2)]
    expect(keptIndex(before, [v(2)], 2)).toBe(0)
    expect(keptIndex(before, [v(0)], 2)).toBe(-1)
    expect(keptIndex(before, before, -1)).toBe(-1)
  })
})
