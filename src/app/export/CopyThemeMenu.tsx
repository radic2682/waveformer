import { ContextMenu } from '../menu/ContextMenu'
import { menuLabel, type MenuEntry } from '../menu/model'
import { useT } from '../../i18n/react'
import { STYLES, STYLE_ORDER, type ExportStyleId } from './styles'
import { ThemeSwatch } from './ThemeSwatch'

/** Dropdown under the toolbar Copy button: pick the theme that Copy uses. */
export function CopyThemeMenu({ x, y, current, onPick, onClose }: { x: number; y: number; current: ExportStyleId; onPick: (id: ExportStyleId) => void; onClose: () => void }) {
  const t = useT()
  const entries: MenuEntry[] = [
    { note: t('export.copyTheme') },
    ...STYLE_ORDER.map((id) => ({
      key: id,
      icon: <ThemeSwatch id={id} />,
      label: t(STYLES[id].labelKey),
      current: id === current,
      onSelect: () => onPick(id),
    })),
  ]
  return <ContextMenu x={x} y={y} label={menuLabel(t('ctx.t.theme'))} entries={entries} onClose={onClose} autoFocus />
}
