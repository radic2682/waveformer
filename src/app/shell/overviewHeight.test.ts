// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { OVERVIEW_H_DEFAULT, OVERVIEW_H_MIN, loadOverviewH, saveOverviewH } from './viewPrefs'

describe('overview height', () => {
  beforeEach(() => localStorage.clear())

  it('starts at the minimum height when nothing is saved', () => {
    expect(OVERVIEW_H_DEFAULT).toBe(OVERVIEW_H_MIN)
    expect(loadOverviewH()).toBe(44)
  })

  it('keeps a saved height and ignores a value below the minimum', () => {
    saveOverviewH(128)
    expect(loadOverviewH()).toBe(128)
    localStorage.setItem('waveformer.overviewH', '10')
    expect(loadOverviewH()).toBe(OVERVIEW_H_MIN)
  })
})
