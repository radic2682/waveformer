import { describe, expect, it } from 'vitest'
import { Eye } from '@phosphor-icons/react'
import type { MenuEntry } from '../menu/model'
import { type WaveDoc, createDoc, insertRow, newId, setRange, updateRow } from '../../core/model'
import { addMarker } from '../../core/markers'
import { setBusRadix } from '../../core/busvalue'
import { DUMP_MENU_KEYS, VIEW_SAFE_MENU_KEYS, canStepInViewMode, effectiveTool, guardValueEdit, hasPickable, isViewSafeKey, toggledViewMode, toolAllowed, viewModeOf, viewModeRefusal, viewOnlyEntries } from './viewMode'

const item = (key: string, extra: Partial<Extract<MenuEntry, { onSelect: () => void }>> = {}): MenuEntry => ({ key, icon: Eye, label: key, onSelect: () => undefined, ...extra })

describe('view mode state', () => {
  it('is on for a dump document and follows the flag for a diagram tab', () => {
    const dump = { dump: { name: 'a.vcd', start: 0, end: 1, tick: 1e-9 } }
    expect(viewModeOf({}, dump)).toBe(true)
    expect(viewModeOf({ viewMode: false }, dump)).toBe(true)
    expect(viewModeOf({}, {})).toBe(false)
    expect(viewModeOf({ viewMode: true }, {})).toBe(true)
    expect(viewModeOf(null)).toBe(false)
  })

  it('toggles the flag of a diagram tab', () => {
    expect(toggledViewMode({})).toBe(true)
    expect(toggledViewMode({ viewMode: true })).toBe(false)
  })
})

describe('view mode guards', () => {
  it('lets the select and markup tools through', () => {
    expect(toolAllowed('draw', true)).toBe(false)
    expect(toolAllowed('markup', true)).toBe(true)
    expect(toolAllowed('select', true)).toBe(true)
    expect(toolAllowed('draw', false)).toBe(true)
    expect(effectiveTool('painter', true)).toBe('select')
    expect(effectiveTool('markup', true)).toBe('markup')
  })

  describe('view actions against value edits', () => {
    const base = (): WaveDoc => {
      const doc = createDoc()
      return insertRow(doc, doc.domains[0]!.id, 0, 'bus', newId('r')).doc
    }
    const run = (doc: WaveDoc, fn: (d: WaveDoc) => WaveDoc, view: boolean): WaveDoc => {
      let cur = doc
      guardValueEdit((f) => void (cur = f(cur)), view)(fn)
      return cur
    }

    it('lets a view action through in view mode', () => {
      const doc = base()
      const id = doc.domains[0]!.rows[0]!.id
      expect(run(doc, (d) => updateRow(d, id, { color: '#2f7be6' }), true).domains[0]!.rows[0]!.color).toBe('#2f7be6')
      expect(run(doc, (d) => addMarker(d, 10), true).markers).toHaveLength(1)
      expect(run(doc, (d) => ({ ...d, nameWidth: 300 }), true).nameWidth).toBe(300)
      expect(run(doc, (d) => setBusRadix(d, id, 'hex'), true).domains[0]!.rows[0]!.radix).toBe('hex')
    })

    it('lets markup through in view mode (strokes, shapes and text are view state)', () => {
      const doc = base()
      const item = { id: 'k', kind: 'rect' as const, points: [[0, 0], [10, 1]] as [number, number][], color: '#cf4a3c', width: 2, dash: 'solid' as const, fill: 'none' as const, opacity: 1, size: 12, head: 'none' as const }
      const marked = run(doc, (d) => ({ ...d, markup: [...(d.markup ?? []), item] }), true)
      expect(marked.markup).toHaveLength(1)
      expect(run(marked, (d) => ({ ...d, markup: [] }), true).markup).toEqual([])
    })

    it('blocks a value edit in view mode, and lets it through otherwise', () => {
      const doc = base()
      const row = doc.domains[0]!.rows[0]!
      const edit = (d: WaveDoc) => setRange(d, row.id, 0, 2, '5')
      expect(run(doc, edit, true)).toBe(doc)
      expect(run(doc, edit, false)).not.toBe(doc)
      expect(run(doc, (d) => updateRow(d, row.id, { name: 'other' }), true)).toBe(doc)
      expect(run(doc, (d) => ({ ...d, cycles: d.cycles + 1 }), true)).toBe(doc)
    })

    it('steps undo and redo through view state only', () => {
      const doc = base()
      const id = doc.domains[0]!.rows[0]!.id
      expect(canStepInViewMode(doc, updateRow(doc, id, { color: '#1e9e69' }))).toBe(true)
      expect(canStepInViewMode(doc, setRange(doc, id, 0, 2, '5'))).toBe(false)
      expect(canStepInViewMode(undefined, doc)).toBe(false)
    })
  })

  it('keeps view actions and tidies the separators in a menu', () => {
    const menu: MenuEntry[] = [item('rename'), item('cut'), { separator: true }, item('copy'), item('select-row'), item('color'), { separator: true }, item('zoom-in'), item('radix-hex'), { separator: true }, item('row-delete', { danger: true }), { note: 'hint' }]
    const keys = viewOnlyEntries(menu).map((e) => ('key' in e ? e.key : '-'))
    expect(keys).toEqual(['copy', 'select-row', 'color', '-', 'zoom-in', 'radix-hex'])
    expect(hasPickable(viewOnlyEntries([item('rename'), item('paste')]))).toBe(false)
    // on a dump, taking a signal out is a view action
    expect(viewOnlyEntries([item('row-delete', { danger: true })], DUMP_MENU_KEYS)).toHaveLength(1)
  })

  it('keeps marker and region actions, deletes included, in view mode', () => {
    const menu: MenuEntry[] = [item('region-rename'), item('region-go'), { separator: true }, item('region-delete', { danger: true }), item('marker-delete', { danger: true }), item('cycle-delete', { danger: true })]
    expect(viewOnlyEntries(menu).map((e) => ('key' in e ? e.key : '-'))).toEqual(['region-rename', 'region-go', '-', 'region-delete', 'marker-delete'])
  })

  it('never lists an editing key as safe', () => {
    for (const key of ['paste', 'cut', 'clear', 'delete', 'rename', 'row-delete', 'cycle-insert', 'add-signal', 'to-bus']) expect(isViewSafeKey(key)).toBe(false)
    for (const key of ['color', 'up', 'marker-add', 'chart-step', 'radix-dec', 'mk-delete']) expect(isViewSafeKey(key)).toBe(true)
    expect(VIEW_SAFE_MENU_KEYS.has('copy')).toBe(true)
  })

  it('words the MCP refusal with the way out', () => {
    const m = viewModeRefusal('spi')
    expect(m).toContain('spi')
    expect(m).toContain('set_view_mode')
  })
})
