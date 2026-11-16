import { describe, expect, it } from 'vitest'
import { CHECK_INTERVAL_MS, type PrefsStorage, loadUpdatePrefs, saveUpdatePrefs, shouldAutoCheck } from './updateCheck'

const base = { desktop: true, auto: true, lastCheck: null as number | null, now: 1_000_000_000_000 }

describe('update check throttling', () => {
  it('checks when it never ran', () => {
    expect(shouldAutoCheck(base)).toBe(true)
  })
  it('never checks in the browser or when auto is off', () => {
    expect(shouldAutoCheck({ ...base, desktop: false })).toBe(false)
    expect(shouldAutoCheck({ ...base, auto: false })).toBe(false)
  })
  it('waits a day between checks', () => {
    expect(shouldAutoCheck({ ...base, lastCheck: base.now - 60_000 })).toBe(false)
    expect(shouldAutoCheck({ ...base, lastCheck: base.now - CHECK_INTERVAL_MS + 1 })).toBe(false)
    expect(shouldAutoCheck({ ...base, lastCheck: base.now - CHECK_INTERVAL_MS })).toBe(true)
  })
  it('checks again when the clock went backwards', () => {
    expect(shouldAutoCheck({ ...base, lastCheck: base.now + 5000 })).toBe(true)
  })
})

describe('update prefs storage', () => {
  const memory = (): PrefsStorage & { data: Map<string, string> } => {
    const data = new Map<string, string>()
    return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) }
  }
  it('defaults to auto on', () => {
    expect(loadUpdatePrefs(memory())).toEqual({ auto: true, lastCheck: null })
  })
  it('round-trips and survives bad data', () => {
    const store = memory()
    saveUpdatePrefs({ auto: false, lastCheck: 123 }, store)
    expect(loadUpdatePrefs(store)).toEqual({ auto: false, lastCheck: 123 })
    store.data.set('waveformer.update', '{oops')
    expect(loadUpdatePrefs(store)).toEqual({ auto: true, lastCheck: null })
  })
})
