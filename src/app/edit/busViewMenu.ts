/**
 * The right-click items for how a bus looks beyond its cells: chart (step / interpolated / off), value names,
 * and color by value. One list for editor rows and VCD rows; the caller supplies the actions.
 */
import { ChartLine, Swatches, Tag } from '@phosphor-icons/react'
import type { AnalogMode } from '../../core/model'
import { t } from '../../i18n'
import { type MenuEntry, tidyMenu } from '../menu/model'

export interface BusViewMenuCtx {
  /** current chart mode of the clicked row(s), null when they are normal cells (or mixed) */
  analog: AnalogMode | null
  colorByValue: boolean
  onAnalog: (mode: AnalogMode | null) => void
  onColorByValue: () => void
  onNames: () => void
}

export function busViewMenuItems(c: BusViewMenuCtx): MenuEntry[] {
  return tidyMenu([
    c.analog !== 'step' && { key: 'chart-step', icon: ChartLine, label: t('ctx.r.chartStep'), onSelect: () => c.onAnalog('step') },
    c.analog !== 'interp' && { key: 'chart-interp', icon: ChartLine, label: t('ctx.r.chartInterp'), onSelect: () => c.onAnalog('interp') },
    c.analog !== null && { key: 'chart-off', icon: ChartLine, label: t('ctx.r.chartOff'), onSelect: () => c.onAnalog(null) },
    { key: 'names', icon: Tag, label: t('ctx.r.names'), onSelect: c.onNames },
    { key: 'color-by-value', icon: Swatches, label: c.colorByValue ? t('ctx.r.colorByValueOff') : t('ctx.r.colorByValue'), onSelect: c.onColorByValue },
  ])
}
