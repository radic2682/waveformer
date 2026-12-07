// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { loadExportOptions, saveExportOptions } from './options'
import { loadImageTheme, saveImageTheme } from '../shell/settings'

describe('image theme', () => {
  beforeEach(() => localStorage.clear())

  it('is the style Export starts with, and the remembered export options no longer carry a style', () => {
    expect(loadImageTheme()).toBe('paper')
    saveImageTheme('dark')
    expect(loadExportOptions().style).toBe('dark')
    // choosing another style inside the export dialog is per export: it is not stored
    saveExportOptions({ ...loadExportOptions(), style: 'screen', scale: 3 })
    expect(JSON.parse(localStorage.getItem('waveformer.export')!)).not.toHaveProperty('style')
    expect(loadExportOptions()).toMatchObject({ style: 'dark', scale: 3 })
  })

  it('keeps the old storage key so saved choices carry over', () => {
    localStorage.setItem('waveformer.copyTheme', 'screen')
    expect(loadImageTheme()).toBe('screen')
    expect(loadExportOptions().style).toBe('screen')
  })
})
