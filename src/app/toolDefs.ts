import { ArrowUpRight, Cursor, PaintBrush, HandPointing, PencilSimple, Shapes, WaveSine } from '@phosphor-icons/react'
import type { Icon } from '@phosphor-icons/react'
import type { MessageKey } from '../i18n'

/**
 * The label and icon of every tool, in one place. Rename a tool or swap its icon here and the
 * toolbar, the status bar, the sub-mode strip and the shortcut sheet follow.
 */
export interface ToolDef {
  /** i18n key of the name */
  label: MessageKey
  icon: Icon
}

export const TOOL_SELECT: ToolDef = { label: 'tool.select', icon: Cursor }
export const TOOL_EDIT: ToolDef = { label: 'tool.edit', icon: PencilSimple }
export const TOOL_MARKUP: ToolDef = { label: 'tool.markup', icon: Shapes }

/** Sub-modes of the edit tool (the strip on the second row) */
export const MODE_VALUES: ToolDef = { label: 'tool.drawValues', icon: HandPointing }
export const MODE_ARROW: ToolDef = { label: 'tool.arrow', icon: ArrowUpRight }
export const MODE_COPY_FORMAT: ToolDef = { label: 'tool.copyFormat', icon: PaintBrush }
export const MODE_GAP: ToolDef = { label: 'tool.gap', icon: WaveSine }
