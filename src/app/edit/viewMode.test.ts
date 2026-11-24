import { describe, expect, it } from 'vitest'
import { Eye } from '@phosphor-icons/react'
import type { MenuEntry } from '../menu/model'
import { VIEW_SAFE_MENU_KEYS, canToggleViewMode, effectiveTool, guardEdit, hasPickable, toggledViewMode, toolAllowed, viewModeOf, viewModeRefusal, viewOnlyEntries } from './viewMode'

const item = (key: string, extra: Partial<Extract<MenuEntry, { onSelect: () => void }>> = {}): MenuEntry => ({ key, icon: Eye, label: key, onSelect: () => undefined, ...extra })

describe('view mode state', () => {
  it('is always on for a VCD tab and follows the flag for a diagram tab', () => {
    expect(viewModeOf({ kind: 'vcd' })).toBe(true)
    expect(viewModeOf({ kind: 'vcd', viewMode: false })).toBe(true)
    expect(viewModeOf({})).toBe(false)
    expect(viewModeOf({ kind: 'diagram', viewMode: true })).toBe(true)
    expect(viewModeOf(null)).toBe(false)
  })

  it('toggles only a diagram tab', () => {
    expect(canToggleViewMode({ kind: 'vcd' })).toBe(false)
    expect(canToggleViewMode({})).toBe(true)
    expect(toggledViewMode({})).toBe(true)
    expect(toggledViewMode({ viewMode: true })).toBe(false)
    expect(toggledViewMode({ kind: 'vcd' })).toBe(true)
  })
})

describe('view mode guards', () => {
  it('lets only the select tool through', () => {
    expect(toolAllowed('draw', true)).toBe(false)
    expect(toolAllowed('feedback', true)).toBe(false)
    expect(toolAllowed('select', true)).toBe(true)
    expect(toolAllowed('draw', false)).toBe(true)
    expect(effectiveTool('painter', true)).toBe('select')
    expect(effectiveTool('painter', false)).toBe('painter')
  })

  it('turns an edit entry point into a no-op', () => {
    let n = 0
    const apply = () => {
      n += 1
    }
    guardEdit(apply, true)()
    expect(n).toBe(0)
    guardEdit(apply, false)()
    expect(n).toBe(1)
  })

  it('keeps only non-editing menu items and tidies the separators', () => {
    const menu: MenuEntry[] = [item('rename'), item('cut'), { separator: true }, item('copy'), item('select-row'), { separator: true }, item('zoom-in'), { separator: true }, item('row-delete', { danger: true }), { note: 'hint' }]
    const out = viewOnlyEntries(menu)
    const keys = out.map((e) => ('key' in e ? e.key : '-'))
    expect(keys).toEqual(['copy', 'select-row', '-', 'zoom-in'])
    expect(hasPickable(out)).toBe(true)
    expect(hasPickable(viewOnlyEntries([item('rename'), item('paste')]))).toBe(false)
  })

  it('never lists an editing key as safe', () => {
    for (const key of ['paste', 'cut', 'clear', 'delete', 'rename', 'row-delete', 'cycle-insert', 'marker-add', 'add-signal']) expect(VIEW_SAFE_MENU_KEYS.has(key)).toBe(false)
  })

  it('words the MCP refusal with the way out', () => {
    const m = viewModeRefusal('spi')
    expect(m).toContain('spi')
    expect(m).toContain('set_view_mode')
  })
})
