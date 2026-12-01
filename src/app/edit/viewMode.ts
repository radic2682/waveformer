/**
 * View mode (보기 모드): a tab whose waveform data cannot be changed. Pure helpers only, so the rules are tested apart
 * from the screen. A dump (VCD) tab is always in view mode because a dump has no values to edit; a diagram tab has a
 * switch that is kept per tab. View mode blocks only value edits. View actions (name width, row order and colour, radix,
 * chart view, value names, collapse, markers, regions, markup, selection, copy, export) keep working, are undone with
 * the document and are saved with it; see src/core/viewedit.ts for the rule that tells the two apart.
 */
import { type MenuEntry, isItem, tidyMenu } from '../menu/model'
import { isViewOnlyChange } from '../../core/viewedit'
import type { WaveDoc } from '../../core/model'
import type { TabState } from '../tabs/tabsState'
import type { EditorTool } from './selectionInfo'

/** Shortcut of the toolbar toggle. */
export const VIEW_MODE_SHORTCUT = 'Ctrl+Shift+H'

type TabLike = Pick<TabState, 'viewMode'>

/** A dump document is view-only for good; a diagram follows its tab's switch. */
export function viewModeOf(tab: TabLike | null | undefined, doc?: Pick<WaveDoc, 'dump'> | null): boolean {
  if (!tab) return false
  return doc?.dump !== undefined || tab.viewMode === true
}

/** The view-mode flag after a toggle of a diagram tab. (On a dump tab the toggle converts the tab to a diagram instead.) */
export function toggledViewMode(tab: TabLike): boolean {
  return !(tab.viewMode === true)
}

/** The select tool and the markup tool are usable in view mode: the others draw, link, paint or write values. */
export function toolAllowed(tool: EditorTool, viewMode: boolean): boolean {
  return !viewMode || tool === 'select' || tool === 'markup'
}

/** The tool to use for a requested tool: in view mode select or markup, else select. */
export function effectiveTool(tool: EditorTool, viewMode: boolean): EditorTool {
  return toolAllowed(tool, viewMode) ? tool : 'select'
}

type Apply = (fn: (doc: WaveDoc) => WaveDoc) => void

/**
 * The document-changing entry point for a screen in view mode: an action goes through only when the document it
 * makes differs from the old one in view state alone. Anything that edits a value comes out unchanged.
 */
export function guardValueEdit(apply: Apply, viewMode: boolean): Apply {
  if (!viewMode) return apply
  return (fn) =>
    apply((doc) => {
      const next = fn(doc)
      return isViewOnlyChange(doc, next) ? next : doc
    })
}

/** Undo or redo is allowed in view mode only for a step that changed view state alone. */
export function canStepInViewMode(from: WaveDoc | undefined, to: WaveDoc): boolean {
  return from !== undefined && isViewOnlyChange(from, to)
}

/** Keys of menu items that stay in view mode: they copy, select, zoom or navigate, or are view actions. */
export const VIEW_SAFE_MENU_KEYS: ReadonlySet<string> = new Set([
  'copy',
  'copy-path',
  'select-row',
  'select-rows',
  'select-cycle',
  'fit',
  'actual',
  'zoom-in',
  'zoom-out',
  'zoom-selection',
  'overview',
  // view actions
  'color',
  'up',
  'down',
  'toggle',
  'marker-add',
  'marker-delete',
  'marker-clear',
  'marker-rename',
  'region-add',
  'region-rename',
  'region-go',
  'region-color',
  'region-delete',
  'chart-step',
  'chart-interp',
  'chart-off',
  'names',
  'color-by-value',
  'region-add',
  'region-delete',
])

/** Danger items that are still view actions: markers and regions can always be deleted. */
const VIEW_DANGER_KEYS: ReadonlySet<string> = new Set(['marker-delete', 'marker-clear', 'region-delete'])

/** On a dump, taking a signal out of the view is a view action too. */
export const DUMP_MENU_KEYS: ReadonlySet<string> = new Set(['delete', 'row-delete'])

/** A menu entry that stays in view mode: a listed key, a radix choice or a markup action. */
export function isViewSafeKey(key: string): boolean {
  return VIEW_SAFE_MENU_KEYS.has(key) || key.startsWith('radix-') || key.startsWith('mk-')
}

/** A menu without its editing items. Hints and inline choices go too, since they belong to editing. */
export function viewOnlyEntries(entries: readonly MenuEntry[], allow: ReadonlySet<string> = new Set()): MenuEntry[] {
  const keep = (e: MenuEntry) => isItem(e) || 'separator' in e || ('options' in e && e.key === 'region-color')
  return tidyMenu(entries.filter((e) => !isItem(e) || allow.has(e.key) || (isViewSafeKey(e.key) && (!e.danger || VIEW_DANGER_KEYS.has(e.key)))).filter(keep))
}

/** True when a menu has at least one item the person can pick. */
export function hasPickable(entries: readonly MenuEntry[]): boolean {
  return entries.some((e) => isItem(e))
}

/** What an MCP write tool says when it meets a tab in view mode. */
export function viewModeRefusal(name: string): string {
  return `"${name}" is in view mode (read-only), so it cannot be changed. Turn view mode off with set_view_mode {"on": false} (the person can also press the 보기 모드 toolbar button), then repeat the call.`
}
