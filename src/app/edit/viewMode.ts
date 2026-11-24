/**
 * View mode (보기 모드): a tab that can be looked at but not changed. Pure helpers only, so the rules are tested
 * apart from the screen. A VCD tab is always in view mode; a diagram tab has it as a switch that is kept per tab.
 */
import { type MenuEntry, isItem, tidyMenu } from '../menu/model'
import type { TabState } from '../tabs/tabsState'
import type { EditorTool } from './selectionInfo'

/** Shortcut of the toolbar toggle. */
export const VIEW_MODE_SHORTCUT = 'Ctrl+Shift+H'

type TabLike = Pick<TabState, 'kind' | 'viewMode'>

/** A VCD tab is view-only for good; a diagram tab follows its switch. */
export function viewModeOf(tab: TabLike | null | undefined): boolean {
  if (!tab) return false
  return tab.kind === 'vcd' || tab.viewMode === true
}

/** The toggle can be flipped only on a diagram tab. */
export function canToggleViewMode(tab: TabLike | null | undefined): boolean {
  return !!tab && tab.kind !== 'vcd'
}

/** The view-mode flag after a toggle (VCD tabs never change). */
export function toggledViewMode(tab: TabLike): boolean {
  return canToggleViewMode(tab) ? !(tab.viewMode === true) : true
}

/** Only the select tool is usable in view mode: the others draw, link, paint or write ink into the document. */
export function toolAllowed(tool: EditorTool, viewMode: boolean): boolean {
  return !viewMode || tool === 'select'
}

/** The tool to use for a requested tool: in view mode always select. */
export function effectiveTool(tool: EditorTool, viewMode: boolean): EditorTool {
  return toolAllowed(tool, viewMode) ? tool : 'select'
}

type Edit<A extends unknown[]> = (...args: A) => void

/** An edit entry point (apply, begin, end) that does nothing while view mode is on. */
export function guardEdit<A extends unknown[]>(fn: Edit<A>, viewMode: boolean): Edit<A> {
  return viewMode ? () => undefined : fn
}

/** Menu items that stay in view mode: they copy, select, zoom or navigate, and never change the document. */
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
])

/** A menu without its editing items. Hints and inline choices go too, since they belong to editing. */
export function viewOnlyEntries(entries: readonly MenuEntry[]): MenuEntry[] {
  return tidyMenu(entries.filter((e) => !isItem(e) || (VIEW_SAFE_MENU_KEYS.has(e.key) && !e.danger)).filter((e) => isItem(e) || 'separator' in e))
}

/** True when a menu has at least one item the person can pick. */
export function hasPickable(entries: readonly MenuEntry[]): boolean {
  return entries.some((e) => isItem(e))
}

/** What an MCP write tool says when it meets a tab in view mode. */
export function viewModeRefusal(name: string): string {
  return `"${name}" is in view mode (read-only), so it cannot be changed. Turn view mode off with set_view_mode {"on": false} (the person can also press the 보기 모드 toolbar button), then repeat the call.`
}
