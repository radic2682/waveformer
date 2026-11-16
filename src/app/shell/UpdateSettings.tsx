import { t } from '../../i18n'
import { useT } from '../../i18n/react'
export type UpdateCheckState = 'idle' | 'checking' | 'latest' | 'available' | 'error'

export interface UpdateSettingsProps {
  auto: boolean
  onAuto: (on: boolean) => void
  state: UpdateCheckState
  /** 새 버전이 있으면 그 버전 */
  version: string | null
  onCheck: () => void
  onInstall: () => void
}

function statusText(state: UpdateCheckState, version: string | null): string {
  switch (state) {
    case 'checking':
      return t('updateSet.checking')
    case 'latest':
      return t('updateSet.upToDate')
    case 'available':
      return t('updateSet.available', { version: version ?? '' }).trim()
    case 'error':
      return t('updateSet.failed')
    default:
      return t('updateSet.idle')
  }
}

/** 설정의 업데이트 구역. 데스크톱에서만 그린다. */
export function UpdateSettings({ auto, onAuto, state, version, onCheck, onInstall }: UpdateSettingsProps) {
  const t = useT()
  return (
    <section className="set-section">
      <h3>{t('updateSet.title')}</h3>
      <div className="set-row">
        <div className="set-text">
          <div className="set-title">{t('updateSet.auto')}</div>
          <div className="set-desc">{t('updateSet.autoDesc')}</div>
        </div>
        <div className="set-ctl">
          <div className="seg" role="group" aria-label={t('updateSet.auto')}>
            <button type="button" className={auto ? 'on' : ''} aria-pressed={auto} onClick={() => onAuto(true)}>
              {t('common.on')}
            </button>
            <button type="button" className={!auto ? 'on' : ''} aria-pressed={!auto} onClick={() => onAuto(false)}>
              {t('common.off')}
            </button>
          </div>
        </div>
      </div>
      <div className="set-row">
        <div className="set-text">
          <div className="set-title">{t('updateSet.now')}</div>
          <div className={`set-desc${state === 'error' ? ' upd-err' : ''}`} role="status">
            {statusText(state, version)}
          </div>
        </div>
        <div className="set-ctl">
          {state === 'available' ? (
            <button type="button" className="btn primary sm" onClick={onInstall} title={t('updateSet.installTip')}>
              {t('updateSet.install')}
            </button>
          ) : (
            <button type="button" className="btn sm" disabled={state === 'checking'} onClick={onCheck} title={t('updateSet.nowTip')}>
              {t('updateSet.now')}
            </button>
          )}
        </div>
      </div>
    </section>
  )
}
