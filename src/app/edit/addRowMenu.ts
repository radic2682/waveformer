import { Binary, Clock, Minus, TextT, WaveSquare } from '@phosphor-icons/react'
import type { RowPreset } from '../../core/model'
import { type MenuEntry, joinMenu } from '../menu/model'
import { t } from '../../i18n'

/**
 * The compact menu of the add-row controls: the plus between two rows and the caret of the split button
 * at the bottom of a domain. A divider is inserted solid; its style changes in the row menu or the format bar.
 */
export function addRowMenuItems(c: { onAdd: (preset: RowPreset) => void; withSignal?: boolean }): MenuEntry[] {
  return joinMenu(
    [
      c.withSignal !== false && { key: 'add-bit', icon: WaveSquare, label: t('bulk.signal'), onSelect: () => c.onAdd('bit') },
      { key: 'add-bus', icon: Binary, label: t('bulk.bus'), onSelect: () => c.onAdd('bus') },
      { key: 'add-text', icon: TextT, label: t('bulk.text'), onSelect: () => c.onAdd('text') },
      { key: 'add-clock', icon: Clock, label: t('domain.clockBtn'), onSelect: () => c.onAdd('clock') },
    ],
    [{ key: 'add-divider', icon: Minus, label: t('divider.add'), onSelect: () => c.onAdd('divider') }],
  )
}
