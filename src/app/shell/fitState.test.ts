import { describe, expect, it } from 'vitest'
import { FitTracker, GUARD_MS } from './fitState'

describe('FitTracker', () => {
  it('is per tab and starts off', () => {
    const f = new FitTracker()
    expect(f.isOn('a')).toBe(false)
    f.set('a', true)
    expect(f.isOn('a')).toBe(true)
    expect(f.isOn('b')).toBe(false)
  })

  it('ends when the user zooms, but not while the app is fitting', () => {
    const f = new FitTracker()
    f.set('a', true)
    f.guard(1000)
    expect(f.userZoomed('a', 1000 + GUARD_MS - 1)).toBe(false)
    expect(f.isOn('a')).toBe(true)
    expect(f.userZoomed('a', 1000 + GUARD_MS + 1)).toBe(true)
    expect(f.isOn('a')).toBe(false)
    // a second user zoom is not news
    expect(f.userZoomed('a', 5000)).toBe(false)
  })

  it('turns back on when fit is pressed again, and ignores tabs that are not in fit state', () => {
    const f = new FitTracker()
    expect(f.userZoomed('x', 10)).toBe(false)
    f.set('a', true)
    f.userZoomed('a', 5000)
    f.set('a', true)
    expect(f.isOn('a')).toBe(true)
    f.forget('a')
    expect(f.isOn('a')).toBe(false)
  })
})
