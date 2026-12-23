import { Fragment } from 'react'
import { useT } from '../../i18n/react'
import { setLinkMode, useLinkMode } from './linkMode'
import { MODE_ARROW, MODE_COPY_FORMAT, MODE_GAP, MODE_VALUES, type ToolDef } from '../toolDefs'

export type EditMode = 'values' | 'arrow' | 'painter' | 'gap'

const MODES: { mode: EditMode; def: ToolDef; tip: 'tb.editValuesTip' | 'tb.arrowTip' | 'tb.painterTip' | 'tb.gapTip' }[] = [
  { mode: 'values', def: MODE_VALUES, tip: 'tb.editValuesTip' },
  { mode: 'arrow', def: MODE_ARROW, tip: 'tb.arrowTip' },
  { mode: 'painter', def: MODE_COPY_FORMAT, tip: 'tb.painterTip' },
  { mode: 'gap', def: MODE_GAP, tip: 'tb.gapTip' },
]

/** The sub-modes of the Edit tool, at the start of the second row. */
export function EditStrip({ mode, onPick }: { mode: EditMode; onPick: (m: EditMode, sticky?: boolean) => void }) {
  const t = useT()
  const linkMode = useLinkMode()
  return (
    <div className="seg fb-seg edit-strip" role="group" aria-label={t('tb.editModes')}>
      {MODES.map(({ mode: m, def, tip }) => {
        const Icon = def.icon
        const button = (
          <button key={m} type="button" className={mode === m ? 'on' : ''} aria-pressed={mode === m} title={t(tip)} onClick={() => onPick(m)} onDoubleClick={m === 'painter' ? () => onPick(m, true) : undefined}>
            <Icon size={14} />
            <span>{t(def.label)}</span>
          </button>
        )
        if (m !== 'arrow' || mode !== 'arrow') return button
        // the Arrow tool makes arrows or time dimensions: the choice sits right beside it while it is on
        return (
          <Fragment key={m}>
            {button}
            <span className="fb-sep" aria-hidden="true" />
            <div className="es-link" role="group" aria-label={t('link.label')}>
              {(['arrow', 'dim'] as const).map((k) => (
                <button key={k} type="button" className={linkMode === k ? 'on' : ''} aria-pressed={linkMode === k} title={t(`link.${k}Tip`)} onClick={() => setLinkMode(k)}>
                  {t(`link.${k}`)}
                </button>
              ))}
            </div>
            <span className="fb-sep" aria-hidden="true" />
          </Fragment>
        )
      })}
    </div>
  )
}
