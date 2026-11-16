import { describe, expect, it } from 'vitest'
import { formatTime, formatVector, gallopLower, indexAt, lodGroups, lowerBound, makeGroups, niceStep, upperBound, valueText } from './query'
import { MAX_SCALE, clampPan, fitView, panBy, tickStep, ticksIn, timeAtX, viewOfSpan, xAtTime, zoomAt } from './view'
import type { TrackData } from './types'

const f64 = (a: number[]) => Float64Array.from(a)

describe('bounds', () => {
  const t = f64([0, 5, 5, 10, 20])
  it('upperBound / lowerBound', () => {
    expect(lowerBound(t, 5, 5)).toBe(1)
    expect(upperBound(t, 5, 5)).toBe(3)
    expect(lowerBound(t, 5, -1)).toBe(0)
    expect(upperBound(t, 5, 99)).toBe(5)
    expect(lowerBound(t, 5, 21)).toBe(5)
  })
  it('indexAt gives the value index in force', () => {
    expect(indexAt(t, 5, -1)).toBe(-1)
    expect(indexAt(t, 5, 0)).toBe(0)
    expect(indexAt(t, 5, 7)).toBe(2)
    expect(indexAt(t, 5, 1000)).toBe(4)
  })
  it('gallopLower agrees with lowerBound everywhere', () => {
    const arr = f64(Array.from({ length: 300 }, (_, i) => i * 3))
    for (let from = 0; from < 300; from += 7) {
      for (let x = from * 3 - 5; x < 910; x += 11) {
        const want = lowerBound(arr, 300, x, from)
        expect(gallopLower(arr, 300, x, from)).toBe(want)
      }
    }
  })
})

describe('lodGroups', () => {
  // 1 px per tick: every change in its own column unless they share an integer tick
  it('splits sparse changes into singletons', () => {
    const times = f64([10, 20, 30])
    const g = makeGroups(100)
    lodGroups(times, 3, 0, 50, 1, g)
    expect(g.count).toBe(3)
    expect(Array.from(g.end.subarray(0, 3))).toEqual([1, 2, 3])
  })

  it('merges changes that land in one pixel column', () => {
    const times = f64([10, 10.2, 10.4, 20])
    const g = makeGroups(100)
    lodGroups(times, 4, 0, 50, 1, g)
    expect(g.count).toBe(2)
    expect([g.start[0], g.end[0]]).toEqual([0, 3])
    expect([g.start[1], g.end[1]]).toEqual([3, 4])
  })

  it('excludes changes at or before the left edge and after the right edge', () => {
    const times = f64([0, 10, 20, 30])
    const g = makeGroups(100)
    lodGroups(times, 4, 10, 20, 1, g)
    expect(g.count).toBe(1)
    expect(g.start[0]).toBe(2)
  })

  it('covers every change exactly once and never exceeds the column count on dense data', () => {
    const n = 200000
    const times = new Float64Array(n)
    for (let i = 0; i < n; i += 1) times[i] = i * 0.37
    const width = 800
    const span = n * 0.37
    const g = makeGroups(width + 4)
    lodGroups(times, n, 0, span, width / span, g)
    expect(g.count).toBeLessThanOrEqual(width + 1)
    let total = 0
    let prevEnd = 1
    for (let i = 0; i < g.count; i += 1) {
      expect(g.start[i]).toBe(prevEnd)
      total += g.end[i]! - g.start[i]!
      prevEnd = g.end[i]!
    }
    expect(total).toBe(n - 1)
  })
})

describe('formatting', () => {
  const vec = (width: number, words: number[], xz?: number[]): TrackData => ({
    kind: 'vec',
    width,
    n: 1,
    times: f64([0]),
    words: Uint32Array.from(words),
    xz: xz ? Uint32Array.from(xz) : null,
    nw: Math.ceil(width / 32),
    min: 0,
    max: 0,
  })
  it('formats radices', () => {
    const t = vec(12, [0xa5c])
    expect(formatVector(t, 0, 'hex')).toBe('a5c')
    expect(formatVector(t, 0, 'dec')).toBe(String(0xa5c))
    expect(formatVector(t, 0, 'bin')).toBe('101001011100')
  })
  it('shows x and z per nibble and bit', () => {
    // low nibble x (mask only), next nibble z (mask+value)
    const t = vec(8, [0xf0], [0xff])
    expect(formatVector(t, 0, 'hex')).toBe('zx')
    expect(formatVector(t, 0, 'bin')).toBe('zzzzxxxx')
    expect(formatVector(t, 0, 'dec')).toBe('x')
  })
  it('handles wide values', () => {
    const t = vec(40, [0xffffffff, 0x80])
    expect(formatVector(t, 0, 'dec')).toBe(String(0x80n * 2n ** 32n + 0xffffffffn))
    expect(formatVector(t, 0, 'hex')).toBe('80ffffffff')
  })
  it('valueText on bits and reals', () => {
    const bit: TrackData = { kind: 'bit', width: 1, n: 2, times: f64([0, 1]), vals: Uint8Array.from([1, 3]), nw: 1, min: 0, max: 0 }
    expect(valueText(bit, 0, 'hex')).toBe('1')
    expect(valueText(bit, 1, 'hex')).toBe('z')
    expect(valueText(bit, -1, 'hex')).toBe('')
  })
  it('time units', () => {
    expect(formatTime(1500, 1e-12)).toBe('1.5 ns')
    expect(formatTime(0, 1e-9)).toBe('0 ns')
    expect(formatTime(2, 1e-3)).toBe('2 ms')
    expect(formatTime(3, 1e-15)).toBe('3 fs')
  })
  it('niceStep', () => {
    expect(niceStep(0.7)).toBe(1)
    expect(niceStep(1.2)).toBe(2)
    expect(niceStep(3)).toBe(5)
    expect(niceStep(7)).toBe(10)
    expect(niceStep(130)).toBe(200)
  })
})

describe('view math', () => {
  const range = { start: 0, end: 10000 }
  it('zoom keeps the time under the cursor fixed', () => {
    const v = { t0: 1000, scale: 0.1 }
    const z = zoomAt(v, 300, 2, range, 1000)
    expect(timeAtX(z, 300)).toBeCloseTo(timeAtX(v, 300), 6)
    expect(z.scale).toBeCloseTo(0.2, 9)
  })
  it('zoom is clamped', () => {
    const z = zoomAt({ t0: 0, scale: 1 }, 0, 1e9, range, 1000)
    expect(z.scale).toBe(MAX_SCALE)
    const out = zoomAt({ t0: 0, scale: 1 }, 0, 1e-9, range, 1000)
    expect(out.scale).toBeGreaterThan(0)
    expect(out.scale * 10000).toBeLessThanOrEqual(1000)
  })
  it('fit shows the whole range', () => {
    const v = fitView(range, 1000)
    expect(xAtTime(v, 0)).toBeGreaterThanOrEqual(0)
    expect(xAtTime(v, 10000)).toBeLessThanOrEqual(1000)
  })
  it('span view fits the span', () => {
    const v = viewOfSpan(100, 200, 1000)
    expect(xAtTime(v, 100)).toBeCloseTo(24, 6)
    expect(xAtTime(v, 200)).toBeCloseTo(976, 6)
  })
  it('pan moves content with the drag and cannot leave the range', () => {
    const v = panBy({ t0: 100, scale: 1 }, 40, range, 1000)
    expect(v.t0).toBe(60)
    const far = clampPan({ t0: 1e9, scale: 1 }, range, 1000)
    expect(far.t0).toBeLessThan(range.end)
  })
  it('tick steps', () => {
    expect(tickStep(1, 100)).toBe(100)
    expect(tickStep(0.01, 100)).toBe(10000)
    expect(tickStep(50, 100)).toBe(2)
    expect(tickStep(1000, 100)).toBe(1)
    expect(ticksIn(95, 305, 100)).toEqual([100, 200, 300])
  })
})
