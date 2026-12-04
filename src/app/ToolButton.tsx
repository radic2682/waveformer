import { useT } from '../i18n/react'
import type { ToolDef } from './toolDefs'

/** One segment of the tool group: icon and label (the label drops when the bar is tight). */
export function ToolButton({ def, on, tiny, title, disabled, onClick }: { def: ToolDef; on: boolean; tiny: boolean; title: string; disabled?: boolean; onClick: () => void }) {
  const t = useT()
  const Icon = def.icon
  return (
    <button type="button" className={on ? 'on' : ''} aria-pressed={on} aria-label={t(def.label)} title={title} disabled={disabled} onClick={onClick}>
      <Icon size={16} />
      {!tiny && <span>{t(def.label)}</span>}
    </button>
  )
}
