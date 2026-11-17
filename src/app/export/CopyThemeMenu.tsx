import { Check } from '@phosphor-icons/react'
import { Floating } from '../Floating'
import { useT } from '../../i18n/react'
import { STYLES, STYLE_ORDER, type ExportStyleId } from './styles'
import { ThemeSwatch } from './ThemeSwatch'

/** Dropdown under the toolbar Copy button: pick the theme that Copy uses. */
export function CopyThemeMenu({ x, y, current, onPick, onClose }: { x: number; y: number; current: ExportStyleId; onPick: (id: ExportStyleId) => void; onClose: () => void }) {
  const t = useT()
  return (
    <Floating x={x} y={y} onClose={onClose} className="menu theme-menu">
      <div className="theme-menu-head">{t('export.copyTheme')}</div>
      {STYLE_ORDER.map((id) => (
        <button
          key={id}
          type="button"
          role="menuitemradio"
          aria-checked={id === current}
          className="menu-item"
          title={t(STYLES[id].tipKey)}
          onClick={() => {
            onClose()
            onPick(id)
          }}
        >
          <span className="menu-label">
            <ThemeSwatch id={id} />
            <span className="menu-text">{t(STYLES[id].labelKey)}</span>
          </span>
          <span className="menu-check">{id === current ? <Check size={13} weight="bold" /> : null}</span>
        </button>
      ))}
    </Floating>
  )
}
