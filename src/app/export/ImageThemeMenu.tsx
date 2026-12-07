import { ContextMenu } from '../menu/ContextMenu'
import { menuLabel, type MenuEntry } from '../menu/model'
import { useT } from '../../i18n/react'
import { STYLES, STYLE_ORDER, type ExportStyleId } from './styles'
import { ThemeSwatch } from './ThemeSwatch'

/** Dropdown of the image theme picker next to the toolbar Copy button: the theme Copy and Export start with. */
export function ImageThemeMenu({ x, y, current, onPick, onClose }: { x: number; y: number; current: ExportStyleId; onPick: (id: ExportStyleId) => void; onClose: () => void }) {
  const t = useT()
  const entries: MenuEntry[] = [
    { note: t('export.imageTheme') },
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
