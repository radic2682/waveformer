import { describe, expect, it } from 'vitest'
import { formatTime, formatVector, indexAt, lowerBound, niceStep, upperBound, valueText } from './query'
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
