import { describe, expect, it } from 'vitest'
import { setLangSetting as setLang } from '../i18n'
import { displayName, isUntitledName, untitledFile, untitledNumber } from './untitled'

describe('untitled names', () => {
  it('numbers new files after the ones already open', () => {
    setLang('ko')
    expect(untitledFile().name).toBe('제목 없음')
    expect(untitledFile([{ path: null, name: '제목 없음' }]).name).toBe('제목 없음 2')
    expect(untitledFile([{ path: null, name: '제목 없음' }, { path: null, name: 'Untitled 2' }]).name).toBe('제목 없음 3')
    expect(untitledFile([{ path: null, name: '제목 없음 2' }]).name).toBe('제목 없음')
    expect(untitledFile([{ path: 'C:/a/제목 없음', name: '제목 없음' }]).name).toBe('제목 없음')
  })

  it('recognises numbered names in both languages', () => {
    expect(untitledNumber('Untitled')).toBe(1)
    expect(untitledNumber('제목 없음 12')).toBe(12)
    expect(untitledNumber('제목 없음 0')).toBeNull()
    expect(untitledNumber('Untitled draft')).toBeNull()
    expect(isUntitledName('Untitled 4')).toBe(true)
  })

  it('shows untitled names in the current language', () => {
    setLang('en')
    expect(displayName({ path: null, name: '제목 없음 3' })).toBe('Untitled 3')
    expect(displayName({ path: 'x.wavejson', name: '제목 없음 3' })).toBe('제목 없음 3')
    setLang('ko')
  })
})
