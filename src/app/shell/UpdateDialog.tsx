import { useState } from 'react'
import { Dialog } from './Dialog'
import type { AvailableUpdate, InstallProgress } from '../../bridge/updater'
import pkg from '../../../package.json'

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
      title="새 버전이 있습니다"
      width={440}
      closable={!busy}
      onClose={() => {
        if (!busy) onClose()
      }}
      footer={
        <>
          <span className="dialog-spacer" />
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            나중에
          </button>
          <button type="button" className="btn primary" disabled={busy} onClick={() => void install()}>
            {phase === 'error' ? '다시 시도' : '설치 후 다시 시작'}
          </button>
        </>
      }
    >
      <div className="upd-versions">
        <div className="about-row">
          <span>현재 버전</span>
          <span>{pkg.version}</span>
        </div>
        <div className="about-row">
          <span>새 버전</span>
          <span className="upd-new">{update.version}</span>
        </div>
      </div>
      {update.notes && (
        <>
          <h3 className="upd-head">변경 내용</h3>
          <div className="upd-notes">{update.notes}</div>
        </>
      )}
      {phase !== 'ready' && (
        <div className="upd-status" role="status">
          {phase === 'error' ? (
            <span className="upd-err">설치하지 못했습니다. 네트워크를 확인하고 다시 시도하세요.</span>
          ) : (
            <>
              <div className="upd-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct ?? undefined}>
                <div className={`upd-fill${pct === null ? ' indeterminate' : ''}`} style={pct === null ? undefined : { width: `${pct}%` }} />
              </div>
              <span className="upd-label">{phase === 'restarting' ? '다시 시작하는 중입니다.' : pct === null ? '내려받는 중입니다.' : `내려받는 중입니다. ${pct}%`}</span>
            </>
          )}
        </div>
      )}
    </Dialog>
  )
}
