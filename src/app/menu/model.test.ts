import { describe, expect, it } from 'vitest'
import { Copy } from '@phosphor-icons/react'
import { type MenuEntry, type MenuItem, isChoiceRow, isItem, isNote, isSeparator, joinMenu, menuLabel, tidyMenu } from './model'

const noop = () => undefined
const item = (key: string): MenuItem => ({ key, icon: Copy, label: key, onSelect: noop })
const a = item('a')
const b = item('b')
const c = item('c')
const sep = { separator: true } as const

describe('joinMenu', () => {
  it('puts one separator between non-empty groups', () => {
    expect(joinMenu([a], [], null, false, undefined, [b])).toEqual([a, sep, b])
  })
  it('skips groups that hold only falsy entries or separators', () => {
    expect(joinMenu([a], [false, null], [sep, sep], [b])).toEqual([a, sep, b])
  })
  it('drops falsy entries inside a group so conditions can stay inline', () => {
    const show = false
    expect(joinMenu([a, show && b, c])).toEqual([a, c])
  })
  it('never starts or ends with a separator and never doubles one', () => {
    expect(joinMenu([sep, a], [b, sep])).toEqual([a, sep, b])
    expect(joinMenu([a, sep, sep, b])).toEqual([a, sep, b])
  })
  it('returns an empty list for nothing', () => {
    expect(joinMenu()).toEqual([])
    expect(joinMenu([], null, [false])).toEqual([])
  })
  it('keeps a hint note as an ordinary group member', () => {
    const out = joinMenu([a], [{ note: 'hint' }])
    expect(out.map((e) => (isNote(e) ? 'note' : isSeparator(e) ? 'sep' : (e as MenuItem).key))).toEqual(['a', 'sep', 'note'])
  })
})

describe('tidyMenu', () => {
  it('trims and collapses separators', () => {
    expect(tidyMenu([sep, a, sep, sep, b, sep])).toEqual([a, sep, b])
  })
  it('removes falsy entries', () => {
    expect(tidyMenu([false, a, null, undefined, b])).toEqual([a, b])
  })
})

describe('entry guards', () => {
  it('tells the four entry kinds apart', () => {
    const row: MenuEntry = { key: 'r', heading: 'h', icon: Copy, options: [] }
    expect(isItem(a)).toBe(true)
    expect(isChoiceRow(row)).toBe(true)
    expect(isNote({ note: 'x' })).toBe(true)
    expect(isSeparator(sep)).toBe(true)
    expect(isItem(row)).toBe(false)
  })
})

describe('menuLabel', () => {
  it('names the target', () => {
    expect(menuLabel('칸')).toMatch(/칸|Cell|cell/)
  })
})
