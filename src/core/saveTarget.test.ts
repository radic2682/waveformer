import { describe, expect, it } from 'vitest'
import { firstFreeName, joinPath, numberedName, routeSave, sanitizeFileName } from './saveTarget'

describe('sanitizeFileName', () => {
  it('strips characters that are invalid on Windows', () => {
    expect(sanitizeFileName('a<b>c:d"e/f\\g|h?i*j', 'x')).toBe('abcdefghij')
  })
  it('trims spaces and trailing dots', () => {
    expect(sanitizeFileName('  my wave. . ', 'x')).toBe('my wave')
  })
  it('drops a wave extension', () => {
    expect(sanitizeFileName('bus.wavejson', 'x')).toBe('bus')
  })
  it('falls back when nothing is left', () => {
    expect(sanitizeFileName('???', 'Untitled')).toBe('Untitled')
    expect(sanitizeFileName('', '  ')).toBe('Untitled')
  })
  it('avoids reserved device names', () => {
    expect(sanitizeFileName('con', 'x')).toBe('con_')
    expect(sanitizeFileName('LPT1', 'x')).toBe('LPT1_')
  })
  it('keeps Korean names', () => {
    expect(sanitizeFileName('제목 없음 2', 'x')).toBe('제목 없음 2')
  })
})

describe('conflict numbering', () => {
  it('numbers from 2', () => {
    expect(numberedName('a', 'wavejson', 1)).toBe('a.wavejson')
    expect(numberedName('a', 'wavejson', 2)).toBe('a 2.wavejson')
  })
  it('picks the first free name', async () => {
    const taken = new Set(['a.wavejson', 'a 2.wavejson'])
    expect(await firstFreeName('a', 'wavejson', (n) => taken.has(n))).toBe('a 3.wavejson')
    expect(await firstFreeName('b', 'wavejson', (n) => Promise.resolve(taken.has(n)))).toBe('b.wavejson')
  })
  it('gives up instead of overwriting', async () => {
    await expect(firstFreeName('a', 'wavejson', () => true, 5)).rejects.toThrow()
  })
})

describe('joinPath', () => {
  it('uses the folder separator and avoids doubles', () => {
    expect(joinPath('C:\\Work\\waves', 'a.wavejson')).toBe('C:\\Work\\waves\\a.wavejson')
    expect(joinPath('C:\\Work\\', 'a.wavejson')).toBe('C:\\Work\\a.wavejson')
    expect(joinPath('/home/u/w', 'a.wavejson')).toBe('/home/u/w/a.wavejson')
  })
})

describe('routeSave', () => {
  it('own path wins on a plain save', () => {
    expect(routeSave({ path: 'C:\\a.wavejson', saveAs: false, folder: 'C:\\w' })).toBe('path')
  })
  it('never-saved document goes to the folder when set', () => {
    expect(routeSave({ path: null, saveAs: false, folder: 'C:\\w' })).toBe('folder')
  })
  it('opens a dialog without a folder', () => {
    expect(routeSave({ path: null, saveAs: false, folder: null })).toBe('dialog')
    expect(routeSave({ path: null, saveAs: false, folder: '  ' })).toBe('dialog')
  })
  it('save as always opens the dialog', () => {
    expect(routeSave({ path: 'C:\\a.wavejson', saveAs: true, folder: 'C:\\w' })).toBe('dialog')
    expect(routeSave({ path: null, saveAs: true, folder: 'C:\\w' })).toBe('dialog')
  })
})
