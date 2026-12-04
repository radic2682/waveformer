import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  SHORTCUTS,
  assignableFor,
  comboOf,
  conflictOf,
  getBinding,
  isValidCombo,
  matches,
  owner,
  reloadShortcuts,
  resetAllBindings,
  resetBinding,
  sanitizeOverrides,
  setBinding,
  swapBindings,
} from './shortcuts'
import { tIn } from '../i18n'

const ev = (key: string, mods: { ctrl?: boolean; shift?: boolean; alt?: boolean } = {}, code = '') => ({
  key,
  code,
  ctrlKey: !!mods.ctrl,
  shiftKey: !!mods.shift,
  altKey: !!mods.alt,
  metaKey: false,
})

beforeEach(() => {
  const store = new Map<string, string>()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
  })
  reloadShortcuts()
})
afterEach(() => resetAllBindings())

describe('registry', () => {
  it('has unique ids and unique default keys, all valid', () => {
    expect(new Set(SHORTCUTS.map((s) => s.id)).size).toBe(SHORTCUTS.length)
    expect(new Set(SHORTCUTS.map((s) => s.keys)).size).toBe(SHORTCUTS.length)
    for (const s of SHORTCUTS) {
      expect(isValidCombo(s.keys), s.id).toBe(true)
      expect(assignableFor(s.id, s.keys), s.id).toBe(true)
    }
  })
})

describe('combos', () => {
  it('names events the same way as the defaults', () => {
    expect(comboOf(ev('s', { ctrl: true }, 'KeyS'))).toBe('Ctrl+S')
    expect(comboOf(ev('S', { ctrl: true, shift: true }, 'KeyS'))).toBe('Ctrl+Shift+S')
    expect(comboOf(ev('v', {}, 'KeyV'))).toBe('V')
    expect(comboOf(ev(')', { ctrl: true, shift: true }, 'Digit0'))).toBe('Ctrl+Shift+0')
    expect(comboOf(ev('+', { ctrl: true, shift: true }, 'Equal'))).toBe('Ctrl+=')
    expect(comboOf(ev('=', { ctrl: true }, 'Equal'))).toBe('Ctrl+=')
    expect(comboOf(ev('?', { shift: true }, 'Slash'))).toBe('?')
    expect(comboOf(ev('Tab', { ctrl: true, shift: true }))).toBe('Ctrl+Shift+Tab')
    expect(comboOf(ev('Control', { ctrl: true }))).toBeNull()
  })

  it('matches a letter while a Korean IME reports another key', () => {
    expect(comboOf(ev('ㅠ', {}, 'KeyB'))).toBe('B')
  })

  it('matches the default keys through the registry', () => {
    expect(matches('file.save', ev('s', { ctrl: true }, 'KeyS'))).toBe(true)
    expect(matches('file.saveAs', ev('s', { ctrl: true }, 'KeyS'))).toBe(false)
    expect(matches('tool.edit', ev('b', {}, 'KeyB'))).toBe(true)
  })
})

describe('overrides', () => {
  it('rebinds, persists and resets a shortcut', () => {
    setBinding('tool.edit', 'E')
    expect(getBinding('tool.edit')).toBe('E')
    expect(matches('tool.edit', ev('e', {}, 'KeyE'))).toBe(true)
    expect(matches('tool.edit', ev('b', {}, 'KeyB'))).toBe(false)
    reloadShortcuts()
    expect(getBinding('tool.edit')).toBe('E')
    resetBinding('tool.edit')
    expect(getBinding('tool.edit')).toBe('B')
  })

  it('clears a shortcut and never matches it', () => {
    setBinding('tool.markup', '')
    expect(getBinding('tool.markup')).toBe('')
    expect(matches('tool.markup', ev('m', {}, 'KeyM'))).toBe(false)
  })

  it('resets everything', () => {
    setBinding('tool.edit', 'E')
    setBinding('file.save', 'Ctrl+Q')
    resetAllBindings()
    expect(getBinding('tool.edit')).toBe('B')
    expect(getBinding('file.save')).toBe('Ctrl+S')
  })

  it('drops bad stored values and double claims', () => {
    const out = sanitizeOverrides({ 'tool.edit': 'Esc', 'file.save': 'Ctrl+Alt+S', nope: 'Q', 'tool.select': 'B', 'tool.painter': 'J' })
    expect(out).toEqual({ 'tool.select': 'B', 'tool.edit': '', 'tool.painter': 'J' })
  })
})

describe('conflicts', () => {
  it('finds the owner of a combo', () => {
    expect(owner('Ctrl+S')).toBe('file.save')
    expect(owner('Ctrl+S', 'file.save')).toBeNull()
    expect(conflictOf('tool.select', 'B')).toEqual({ kind: 'shortcut', id: 'tool.edit' })
    expect(conflictOf('tool.select', 'J')).toBeNull()
  })

  it('refuses keys the editor needs', () => {
    expect(conflictOf('tool.select', 'Esc')?.kind).toBe('reserved')
    expect(conflictOf('tool.select', 'X')?.kind).toBe('reserved')
    expect(conflictOf('file.save', 'Ctrl+Shift+H')?.kind).toBe('reserved')
  })

  it('keeps single keys and Ctrl chords apart', () => {
    expect(assignableFor('tool.select', 'J')).toBe(true)
    expect(assignableFor('tool.select', 'Ctrl+J')).toBe(false)
    expect(assignableFor('file.save', 'J')).toBe(false)
    expect(assignableFor('file.save', 'Ctrl+Alt+J')).toBe(false)
  })

  it('swaps two shortcuts', () => {
    swapBindings('tool.select', 'B')
    expect(getBinding('tool.select')).toBe('B')
    expect(getBinding('tool.edit')).toBe('V')
    swapBindings('tool.select', 'V')
    expect(getBinding('tool.select')).toBe('V')
    expect(getBinding('tool.edit')).toBe('B')
  })
})

describe('messages', () => {
  it('fills a shortcut into a tooltip and drops it when unbound', () => {
    expect(tIn('ko', 'tb.saveTip')).toContain('(Ctrl+S)')
    setBinding('file.save', 'Ctrl+Q')
    expect(tIn('en', 'tb.saveTip')).toContain('(Ctrl+Q)')
    setBinding('file.save', '')
    expect(tIn('en', 'tb.saveTip')).not.toContain('(')
  })
})
