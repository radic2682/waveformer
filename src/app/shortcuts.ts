/**
 * Central registry of the keyboard shortcuts a user may rebind. Each entry has an id, the default keys,
 * the catalog key of its label and a scope. Handlers ask `matches(id, event)` instead of comparing keys,
 * so a rebound key works everywhere, and menus and tooltips show the current keys through `{sc:id}` in a message.
 *
 * A combo is a string like `Ctrl+Shift+S`, `V` or `F2`: modifiers first (Ctrl, Alt, Shift), then one key.
 * Letters and digits are matched by what the key means, so the shortcut also works while a Korean IME is on.
 */
import { useSyncExternalStore } from 'react'
import { type MessageKey, setShortcutLabelResolver } from '../i18n'

export type ShortcutScope = 'file' | 'tools' | 'edit' | 'view'

export interface ShortcutDef {
  id: string
  keys: string
  label: MessageKey
  scope: ShortcutScope
}

export const SCOPES: ShortcutScope[] = ['file', 'tools', 'edit', 'view']

export const SHORTCUTS: readonly ShortcutDef[] = [
  { id: 'file.new', keys: 'Ctrl+N', label: 'sc.new', scope: 'file' },
  { id: 'file.newTab', keys: 'Ctrl+T', label: 'sc.newTab', scope: 'file' },
  { id: 'file.closeTab', keys: 'Ctrl+W', label: 'sc.closeTab', scope: 'file' },
  { id: 'file.closeAll', keys: 'Ctrl+Shift+W', label: 'sc.closeAll', scope: 'file' },
  { id: 'file.nextTab', keys: 'Ctrl+Tab', label: 'sc.nextTab', scope: 'file' },
  { id: 'file.prevTab', keys: 'Ctrl+Shift+Tab', label: 'sc.prevTab', scope: 'file' },
  { id: 'file.open', keys: 'Ctrl+O', label: 'sc.open', scope: 'file' },
  { id: 'file.save', keys: 'Ctrl+S', label: 'sc.save', scope: 'file' },
  { id: 'file.saveAs', keys: 'Ctrl+Shift+S', label: 'sc.saveAs', scope: 'file' },
  { id: 'file.copyImage', keys: 'Ctrl+Shift+C', label: 'sc.copyImage', scope: 'file' },
  { id: 'file.export', keys: 'Ctrl+Shift+E', label: 'sc.exportOptions', scope: 'file' },
  { id: 'file.settings', keys: 'Ctrl+,', label: 'sc.settings', scope: 'file' },

  { id: 'tool.select', keys: 'V', label: 'sc.select', scope: 'tools' },
  { id: 'tool.edit', keys: 'B', label: 'sc.editTool', scope: 'tools' },
  { id: 'tool.arrow', keys: 'L', label: 'sc.arrowTool', scope: 'tools' },
  { id: 'tool.painter', keys: 'P', label: 'sc.painter', scope: 'tools' },
  { id: 'tool.markup', keys: 'M', label: 'sc.markup', scope: 'tools' },
  { id: 'tool.zoomBox', keys: 'R', label: 'sc.zoomBox', scope: 'tools' },
  { id: 'tool.marker', keys: 'K', label: 'sc.addMarker', scope: 'tools' },

  { id: 'edit.undo', keys: 'Ctrl+Z', label: 'sc.undo', scope: 'edit' },
  { id: 'edit.redo', keys: 'Ctrl+Y', label: 'sc.redo', scope: 'edit' },
  { id: 'edit.copy', keys: 'Ctrl+C', label: 'sc.copyCells', scope: 'edit' },
  { id: 'edit.cut', keys: 'Ctrl+X', label: 'sc.cutCells', scope: 'edit' },
  { id: 'edit.paste', keys: 'Ctrl+V', label: 'sc.paste', scope: 'edit' },
  { id: 'edit.insertPaste', keys: 'Ctrl+Shift+V', label: 'sc.insertPaste', scope: 'edit' },
  { id: 'edit.selectAll', keys: 'Ctrl+A', label: 'sc.selectAll', scope: 'edit' },
  { id: 'edit.duplicate', keys: 'Ctrl+D', label: 'sc.duplicateRows', scope: 'edit' },
  { id: 'edit.group', keys: 'Ctrl+G', label: 'sc.groupRows', scope: 'edit' },
  { id: 'edit.invert', keys: 'I', label: 'sc.invert', scope: 'edit' },
  { id: 'edit.find', keys: 'Ctrl+F', label: 'sc.find', scope: 'edit' },
  { id: 'edit.source', keys: 'Ctrl+Shift+J', label: 'sc.source', scope: 'edit' },

  { id: 'view.zoomIn', keys: 'Ctrl+=', label: 'sc.zoomIn', scope: 'view' },
  { id: 'view.zoomOut', keys: 'Ctrl+-', label: 'sc.zoomOut', scope: 'view' },
  { id: 'view.fit', keys: 'Ctrl+0', label: 'sc.fitWidth', scope: 'view' },
  { id: 'view.actual', keys: 'Ctrl+1', label: 'sc.actualSize', scope: 'view' },
  { id: 'view.zoomSelection', keys: 'Ctrl+Shift+0', label: 'sc.zoomSelection', scope: 'view' },
  { id: 'view.overview', keys: 'Ctrl+Shift+M', label: 'sc.overview', scope: 'view' },
  { id: 'view.shortcuts', keys: '?', label: 'sc.showShortcuts', scope: 'view' },
]

const BY_ID = new Map(SHORTCUTS.map((s) => [s.id, s]))
export const shortcutDef = (id: string): ShortcutDef | undefined => BY_ID.get(id)

/* ── combos ── */

const NAMED: Record<string, string> = {
  Tab: 'Tab',
  Enter: 'Enter',
  Escape: 'Esc',
  Delete: 'Del',
  Backspace: 'Backspace',
  ' ': 'Space',
  ArrowLeft: '←',
  ArrowRight: '→',
  ArrowUp: '↑',
  ArrowDown: '↓',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  Insert: 'Insert',
}
const MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'OS', 'CapsLock'])

/** The key part of an event, or null while only a modifier is held. Shift is dropped for keys that need it to be typed. */
function keyName(e: Pick<KeyboardEvent, 'key' | 'code'>): { key: string; shiftImplied: boolean } | null {
  if (MODIFIER_KEYS.has(e.key)) return null
  const named = NAMED[e.key]
  if (named) return { key: named, shiftImplied: false }
  if (/^F([1-9]|1[0-2])$/.test(e.key)) return { key: e.key, shiftImplied: false }
  const digit = /^Digit(\d)$/.exec(e.code) ?? /^Numpad(\d)$/.exec(e.code)
  if (digit) return { key: digit[1]!, shiftImplied: false }
  if (e.key.length === 1 && /[a-z]/i.test(e.key)) return { key: e.key.toUpperCase(), shiftImplied: false }
  const letter = /^Key([A-Z])$/.exec(e.code)
  if (letter) return { key: letter[1]!, shiftImplied: false }
  if (e.key === '+' || e.key === '=') return { key: '=', shiftImplied: e.key === '+' }
  if (e.key === '-' || e.key === '_') return { key: '-', shiftImplied: e.key === '_' }
  if (e.key === '?') return { key: '?', shiftImplied: true }
  if (e.key === ',' || e.key === '<') return { key: ',', shiftImplied: e.key === '<' }
  if (e.key === '.' || e.key === '>') return { key: '.', shiftImplied: e.key === '>' }
  if (e.key === '/') return { key: '/', shiftImplied: false }
  if (e.key === '[' || e.key === ']' || e.key === ';' || e.key === "'" || e.key === '\\' || e.key === '`') return { key: e.key, shiftImplied: false }
  return null
}

export type KeyEventLike = Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>

/** The combo an event stands for, or null for a modifier alone or a key we do not name. */
export function comboOf(e: KeyEventLike): string | null {
  const k = keyName(e)
  if (!k) return null
  const parts: string[] = []
  if (e.ctrlKey || e.metaKey) parts.push('Ctrl')
  if (e.altKey) parts.push('Alt')
  if (e.shiftKey && !k.shiftImplied) parts.push('Shift')
  parts.push(k.key)
  return parts.join('+')
}

export function splitCombo(combo: string): string[] {
  if (!combo) return []
  // a key can itself be "+" only in the display, never in a stored combo, so a plain split is safe
  return combo.split('+')
}

/** Keys shown on a key cap. */
export function formatCombo(combo: string): string {
  return combo
}

const MODS = ['Ctrl', 'Alt', 'Shift']

/** A well-formed combo: optional modifiers in order, then one known key. */
export function isValidCombo(combo: string): boolean {
  const parts = splitCombo(combo)
  if (parts.length === 0) return false
  const key = parts[parts.length - 1]!
  const mods = parts.slice(0, -1)
  if (mods.some((m, i) => !MODS.includes(m) || MODS.indexOf(m) <= (i > 0 ? MODS.indexOf(mods[i - 1]!) : -1))) return false
  return /^([A-Z0-9]|F([1-9]|1[0-2])|Tab|Enter|Esc|Del|Backspace|Space|←|→|↑|↓|Home|End|PageUp|PageDown|Insert|[=\-,./?[\];'\\`])$/.test(key)
}

/* ── keys the editor itself needs; they cannot be given to a shortcut ── */

const RESERVED: Record<string, string> = {}
function reserve(combo: string, why: string) {
  RESERVED[combo] = why
}
for (const k of ['←', '→', '↑', '↓']) for (const m of ['', 'Shift+', 'Ctrl+', 'Alt+', 'Alt+Shift+', 'Ctrl+Shift+']) reserve(m + k, 'move')
for (const k of ['Esc', 'Enter', 'F2', 'F1', 'Del', 'Backspace', 'Home', 'End', 'Space', 'Tab', 'PageUp', 'PageDown', '=', '-', '0', '1', 'X', 'Z', 'Shift+Enter', 'Ctrl+Enter', 'Shift+Tab']) reserve(k, k)
reserve('Ctrl+Shift+H', 'view mode')
reserve('Ctrl+Shift+Z', 'redo')
reserve('Alt+F4', 'Alt+F4')
reserve('Ctrl+Alt+Del', 'Ctrl+Alt+Del')

export function reservedReason(combo: string): string | null {
  return RESERVED[combo] ?? null
}

/** Single keys (tools, invert, the shortcut sheet) fire without Ctrl; every other shortcut is a Ctrl chord. */
export function isPlain(id: string): boolean {
  return id.startsWith('tool.') || id === 'edit.invert' || id === 'view.shortcuts'
}

/** A combo this shortcut may take: valid, not reserved, no Alt (Alt is for mouse drags), and Ctrl-less only for single keys. */
export function assignableFor(id: string, combo: string): boolean {
  if (!isValidCombo(combo) || reservedReason(combo)) return false
  const parts = splitCombo(combo)
  if (parts.includes('Alt')) return false
  const key = parts[parts.length - 1]!
  if (isPlain(id)) return !parts.includes('Ctrl') && /^([A-Z]|F([1-9]|1[0-2])|\?|[,./[\];'\\`])$/.test(key)
  return parts.includes('Ctrl')
}

/* ── user overrides ── */

const STORE_KEY = 'waveformer.shortcuts'
let overrides: Record<string, string> = {}
let version = 0
const listeners = new Set<() => void>()

function emit() {
  version += 1
  listeners.forEach((fn) => fn())
}

export function sanitizeOverrides(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  if (!raw || typeof raw !== 'object') return out
  const input = raw as Record<string, unknown>
  const used = new Set<string>()
  // one combo belongs to one shortcut: in catalog order, a later claim on a used combo is left unbound
  for (const s of SHORTCUTS) {
    const v = input[s.id]
    let keys = s.keys
    if (typeof v === 'string' && (v === '' || assignableFor(s.id, v))) keys = v
    if (keys !== '' && used.has(keys)) keys = ''
    if (keys !== '') used.add(keys)
    if (keys !== s.keys) out[s.id] = keys
  }
  return out
}

function load() {
  try {
    overrides = sanitizeOverrides(JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}'))
  } catch {
    overrides = {}
  }
}
function persist() {
  try {
    if (Object.keys(overrides).length === 0) localStorage.removeItem(STORE_KEY)
    else localStorage.setItem(STORE_KEY, JSON.stringify(overrides))
  } catch {}
}
load()

export function getBinding(id: string): string {
  const o = overrides[id]
  if (o !== undefined) return o
  return BY_ID.get(id)?.keys ?? ''
}
export const isCustom = (id: string): boolean => overrides[id] !== undefined
export const hasCustom = (): boolean => Object.keys(overrides).length > 0

/** Does this key event trigger the shortcut? */
export function matches(id: string, e: KeyEventLike): boolean {
  const b = getBinding(id)
  return b !== '' && comboOf(e) === b
}

/** The shortcut that already owns this combo (other than `except`), if any. */
export function owner(combo: string, except?: string): string | null {
  if (!combo) return null
  for (const s of SHORTCUTS) if (s.id !== except && getBinding(s.id) === combo) return s.id
  return null
}

export function setBinding(id: string, combo: string): void {
  const def = BY_ID.get(id)
  if (!def) return
  if (combo === def.keys) delete overrides[id]
  else overrides[id] = combo
  persist()
  emit()
}
export function resetBinding(id: string): void {
  if (overrides[id] === undefined) return
  delete overrides[id]
  persist()
  emit()
}
export function resetAllBindings(): void {
  overrides = {}
  persist()
  emit()
}

/** Gives `id` the combo and hands the old owner the keys `id` had. */
export function swapBindings(id: string, combo: string): void {
  const other = owner(combo, id)
  const mine = getBinding(id)
  if (!other) return setBinding(id, combo)
  const otherDef = BY_ID.get(other)!
  const mineDef = BY_ID.get(id)!
  if (combo === mineDef.keys) delete overrides[id]
  else overrides[id] = combo
  if (mine === otherDef.keys) delete overrides[other]
  else overrides[other] = mine
  persist()
  emit()
}

export type Conflict = { kind: 'shortcut'; id: string } | { kind: 'reserved'; why: string } | null

export function conflictOf(id: string, combo: string): Conflict {
  const why = reservedReason(combo)
  if (why) return { kind: 'reserved', why }
  const o = owner(combo, id)
  return o ? { kind: 'shortcut', id: o } : null
}

export function subscribeShortcuts(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
/** Re-renders the component whenever a binding changes (menus and tooltips read the keys at render time). */
export function useShortcutVersion(): number {
  return useSyncExternalStore(subscribeShortcuts, () => version, () => 0)
}

/** For tests: reload overrides from storage. */
export function reloadShortcuts(): void {
  load()
  emit()
}

setShortcutLabelResolver((id) => formatCombo(getBinding(id)))

/** True while the settings window is recording a key, so Esc cancels the recording instead of closing the window. */
let recording = false
export const setRecordingShortcut = (on: boolean): void => {
  recording = on
}
export const isRecordingShortcut = (): boolean => recording
