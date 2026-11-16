import { afterEach, describe, expect, it } from 'vitest'
import { catalogs, formatMessage, getLang, getLangSetting, josa, resolveLang, setLangSetting, t, tIn } from './index'
import { en } from './en'
import { ko } from './ko'

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)(?:[@#][^}]*)?\}/g)].map((m) => m[1]!).filter((v, i, a) => a.indexOf(v) === i).sort()

describe('catalogs', () => {
  it('has the same keys in Korean and English', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(ko).sort())
  })

  it('uses the same placeholders in both languages', () => {
    for (const key of Object.keys(ko) as (keyof typeof ko)[]) {
      expect(placeholders(en[key]), key).toEqual(placeholders(ko[key]))
    }
  })

  it('has no empty Korean strings and only the known empty English ones', () => {
    for (const key of Object.keys(ko) as (keyof typeof ko)[]) expect(ko[key], key).not.toBe('')
    const empty = (Object.keys(en) as (keyof typeof en)[]).filter((k) => en[k] === '')
    expect(empty).toEqual(['pattern.increaseUnit'])
  })

  it('keeps Hangul out of the English catalog except the language name', () => {
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      if (key === 'set.language.ko') continue
      expect(/[가-힣]/.test(en[key]), key).toBe(false)
    }
  })

  it('exposes both catalogs', () => {
    expect(catalogs.ko).toBe(ko)
    expect(catalogs.en).toBe(en)
  })
})

describe('interpolation', () => {
  it('replaces named values and leaves unknown ones', () => {
    expect(formatMessage('{a} and {b}', { a: 1, b: 'two' })).toBe('1 and two')
    expect(formatMessage('{a} {missing}', { a: 'x' })).toBe('x {missing}')
    expect(formatMessage('no params')).toBe('no params')
  })

  it('picks plural forms', () => {
    expect(formatMessage('{n} cycle{n#|s}', { n: 1 })).toBe('1 cycle')
    expect(formatMessage('{n} cycle{n#|s}', { n: 3 })).toBe('3 cycles')
    expect(formatMessage('{n} {n#row|rows}', { n: 0 })).toBe('0 rows')
  })

  it('translates with parameters in both languages', () => {
    expect(tIn('ko', 'status.cycles', { n: 24 })).toBe('24사이클')
    expect(tIn('en', 'status.cycles', { n: 1 })).toBe('1 cycle')
    expect(tIn('en', 'status.cycles', { n: 24 })).toBe('24 cycles')
    expect(tIn('ko', 'delta.text', { ns: '25', cyc: '2.5' })).toBe('25 ns, 2.5사이클')
    expect(tIn('en', 'delta.text', { ns: '25', cyc: '1' })).toBe('25 ns, 1 cycle')
  })
})

describe('josa', () => {
  it('follows the last Hangul syllable', () => {
    expect(josa('파일', '을/를')).toBe('을')
    expect(josa('주소', '을/를')).toBe('를')
    expect(josa('값', '이/가')).toBe('이')
    expect(josa('신호', '은/는')).toBe('는')
  })

  it('treats a trailing ㄹ as no consonant for 으로/로', () => {
    expect(josa('서울', '으로/로')).toBe('로')
    expect(josa('파일', '으로/로')).toBe('로')
    expect(josa('버스', '으로/로')).toBe('로')
    expect(josa('값', '으로/로')).toBe('으로')
  })

  it('reads Latin letters and digits by their Korean names', () => {
    expect(josa('PNG', '으로/로')).toBe('로')
    expect(josa('clk', '의/의')).toBe('의')
    expect(josa('ready', '이/가')).toBe('가')
    expect(josa('reg', '이/가')).toBe('가')
    expect(josa('SPI', '를/을')).toBe('을')
    expect(josa('data1', '이/가')).toBe('이')
    expect(josa('data2', '이/가')).toBe('가')
    expect(josa('data3', '이/가')).toBe('이')
    expect(josa('bus_n', '이/가')).toBe('이')
    expect(josa('', '이/가')).toBe('가')
  })

  it('works through the template syntax', () => {
    expect(formatMessage('{name@을/를} 엽니다', { name: '파일' })).toBe('을 엽니다')
    expect(formatMessage('{name@으로/로} 저장', { name: 'PNG' })).toBe('로 저장')
    expect(tIn('ko', 'export.saved', { format: 'SVG', note: '' })).toBe('로 저장했습니다')
  })
})

describe('language resolution', () => {
  afterEach(() => setLangSetting('ko'))

  it('follows the system language for the system setting', () => {
    expect(resolveLang('system', 'ko-KR')).toBe('ko')
    expect(resolveLang('system', 'KO')).toBe('ko')
    expect(resolveLang('system', 'en-US')).toBe('en')
    expect(resolveLang('system', 'ja-JP')).toBe('en')
    expect(resolveLang('system', '')).toBe('en')
  })

  it('lets an explicit choice win', () => {
    expect(resolveLang('en', 'ko-KR')).toBe('en')
    expect(resolveLang('ko', 'en-US')).toBe('ko')
  })

  it('switches the active language', () => {
    setLangSetting('en')
    expect(getLangSetting()).toBe('en')
    expect(getLang()).toBe('en')
    expect(t('common.cancel')).toBe('Cancel')
    setLangSetting('ko')
    expect(getLang()).toBe('ko')
    expect(t('common.cancel')).toBe('취소')
  })

  it('falls back to the key for an unknown message', () => {
    expect(t('nope.nothing' as never)).toBe('nope.nothing')
  })
})
