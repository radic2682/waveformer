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
      return '확인하는 중입니다.'
    case 'latest':
      return '최신 버전입니다.'
    case 'available':
      return `새 버전이 있습니다. ${version ?? ''}`
    case 'error':
      return '확인하지 못했습니다. 네트워크를 확인하세요.'
    default:
      return '새 버전이 있는지 확인합니다.'
  }
}

/** 설정의 업데이트 구역. 데스크톱에서만 그린다. */
export function UpdateSettings({ auto, onAuto, state, version, onCheck, onInstall }: UpdateSettingsProps) {
  return (
    <section className="set-section">
      <h3>업데이트</h3>
      <div className="set-row">
        <div className="set-text">
          <div className="set-title">자동으로 확인</div>
          <div className="set-desc">시작하고 잠시 뒤 하루에 한 번 확인합니다.</div>
        </div>
        <div className="set-ctl">
          <div className="seg" role="group" aria-label="자동으로 확인">
            <button type="button" className={auto ? 'on' : ''} aria-pressed={auto} onClick={() => onAuto(true)}>
              켬
            </button>
            <button type="button" className={!auto ? 'on' : ''} aria-pressed={!auto} onClick={() => onAuto(false)}>
              끔
            </button>
          </div>
        </div>
      </div>
      <div className="set-row">
        <div className="set-text">
          <div className="set-title">지금 확인</div>
          <div className={`set-desc${state === 'error' ? ' upd-err' : ''}`} role="status">
            {statusText(state, version)}
          </div>
        </div>
        <div className="set-ctl">
          {state === 'available' ? (
            <button type="button" className="btn primary sm" onClick={onInstall} title="새 버전 안내를 엽니다.">
              설치
            </button>
          ) : (
            <button type="button" className="btn sm" disabled={state === 'checking'} onClick={onCheck} title="새 버전이 있는지 지금 확인합니다.">
              지금 확인
            </button>
          )}
        </div>
      </div>
    </section>
  )
}
