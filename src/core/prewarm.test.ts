// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDoc, newRow } from './model'
import { prewarmIndexes } from './prewarm'
import { transitionList } from './rowseries'

describe('prewarmIndexes', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('builds the transition list of a long row ahead of time and gives the same list the drawing would build', () => {
    const doc = createDoc()
    doc.cycles = 4000
    const n = 8000
    const row = { ...newRow('bit', 'long', n), values: Array.from({ length: n }, (_, i) => (Math.floor(i / 3) % 2 ? '1' : '0')) }
    doc.domains[0]!.rows = [row]
    const stop = prewarmIndexes(doc)
    vi.advanceTimersByTime(1000)
    const first = transitionList(row.values, n)
    expect(transitionList(row.values, n)).toBe(first)
    expect(first.length).toBeGreaterThan(1000)
    stop()
  })

  it('does nothing for a short diagram and can be stopped', () => {
    const doc = createDoc()
    const stop = prewarmIndexes(doc)
    stop()
    expect(vi.getTimerCount()).toBe(0)
  })
})
