import { useState } from 'react'
import { Dialog } from './Dialog'
import type { AvailableUpdate, InstallProgress } from '../../bridge/updater'
import pkg from '../../../package.json'
import { useT } from '../../i18n/react'

type Phase = 'ready' | 'installing' | 'restarting' | 'error'

/** 새 버전 안내. 설치가 끝나면 앱을 다시 시작한다. */
export function UpdateDialog({
  update,
  onInstalled,
  onClose,
}: {
  update: AvailableUpdate
  /** 설치가 끝난 뒤 다시 시작하기 전에 부른다(작업 저장용) */
  onInstalled: () => Promise<void>
  onClose: () => void
}) {
  const t = useT()
  const [phase, setPhase] = useState<Phase>('ready')
  const [progress, setProgress] = useState<InstallProgress | null>(null)
  const busy = phase === 'installing' || phase === 'restarting'
  const pct = progress && progress.total ? Math.min(100, Math.round((progress.done / progress.total) * 100)) : null

  const install = async () => {
    setPhase('installing')
    setProgress(null)
    try {
      await update.install(setProgress)
      setPhase('restarting')
      await onInstalled()
    } catch {
      setPhase('error')
    }
  }

  return (
    <Dialog
      title={t('update.title')}
      width={440}
      closable={!busy}
      onClose={() => {
        if (!busy) onClose()
      }}
      footer={
        <>
          <span className="dialog-spacer" />
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            {t('update.later')}
          </button>
          <button type="button" className="btn primary" disabled={busy} onClick={() => void install()}>
            {phase === 'error' ? t('update.retry') : t('update.install')}
          </button>
        </>
      }
    >
      <div className="upd-versions">
        <div className="about-row">
          <span>{t('update.current')}</span>
          <span>{pkg.version}</span>
        </div>
        <div className="about-row">
          <span>{t('update.new')}</span>
          <span className="upd-new">{update.version}</span>
        </div>
      </div>
      {update.notes && (
        <>
          <h3 className="upd-head">{t('update.notes')}</h3>
          <div className="upd-notes">{update.notes}</div>
        </>
      )}
      {phase !== 'ready' && (
        <div className="upd-status" role="status">
          {phase === 'error' ? (
            <span className="upd-err">{t('update.failed')}</span>
          ) : (
            <>
              <div className="upd-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct ?? undefined}>
                <div className={`upd-fill${pct === null ? ' indeterminate' : ''}`} style={pct === null ? undefined : { width: `${pct}%` }} />
              </div>
              <span className="upd-label">{phase === 'restarting' ? t('update.restarting') : pct === null ? t('update.downloading') : t('update.downloadingPct', { pct })}</span>
            </>
          )}
        </div>
      )}
    </Dialog>
  )
}
