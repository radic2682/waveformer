import { type ReactNode } from 'react'
import { t } from '../../i18n'
import { useLang, useT } from '../../i18n/react'
import pkg from '../../../package.json'
import { Button, Group, Row, Toggle } from '../settings/controls'
import { type ReleaseNote, bundledReleases } from './releases'

export type UpdateCheckState = 'idle' | 'checking' | 'latest' | 'available' | 'error'

export interface UpdateSettingsProps {
  auto: boolean
  onAuto: (on: boolean) => void
  state: UpdateCheckState
  /** 새 버전이 있으면 그 버전 */
  version: string | null
  /** 마지막으로 확인에 성공한 시각(ms) */
  lastCheck: number | null
  onCheck: () => void
  onInstall: () => void
  onAbout: () => void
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

/** `code` spans in a note line. */
function inline(text: string): ReactNode[] {
  return text.split(/(`[^`]+`)/).map((p, i) => (p.startsWith('`') && p.endsWith('`') && p.length > 2 ? <code key={i}>{p.slice(1, -1)}</code> : p))
}

function Note({ note, current, open }: { note: ReleaseNote; current: boolean; open: boolean }) {
  const tr = useT()
  return (
    <details className="st-note-item" open={open}>
      <summary>
        <span className="st-note-ver">v{note.version}</span>
        {current && <span className="st-badge">{tr('st.up.now')}</span>}
        <span className="st-note-sum">{note.summary}</span>
      </summary>
      <div className="st-note-body">
        {note.blocks.map((b, i) =>
          b.kind === 'h' ? (
            <h4 key={i}>{b.text}</h4>
          ) : b.kind === 'li' ? (
            <p key={i} className="li">
              {inline(b.text)}
            </p>
          ) : (
            <p key={i}>{inline(b.text)}</p>
          ),
        )}
      </div>
    </details>
  )
}

/** 설정의 업데이트 구역. 데스크톱에서만 그린다. */
export function UpdateSettings({ auto, onAuto, state, version, lastCheck, onCheck, onInstall, onAbout }: UpdateSettingsProps) {
  const tr = useT()
  const lang = useLang()
  const notes = bundledReleases()
  const last = lastCheck === null ? tr('st.up.never') : new Date(lastCheck).toLocaleString(lang === 'ko' ? 'ko-KR' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' })
  return (
    <>
      <Group title={tr('st.up.grp.version')}>
        <Row title={tr('st.up.current')} desc={`v${pkg.version}`}>
          <Button onClick={onAbout}>{tr('st.about.open')}</Button>
        </Row>
        <Row title={tr('st.up.last')} desc={last} />
        <Row title={tr('st.up.check')} desc={<span className={state === 'error' ? 'st-err' : undefined}>{statusText(state, version)}</span>} status>
          {state === 'available' ? (
            <Button onClick={onInstall} title={tr('updateSet.installTip')}>
              {tr('updateSet.install')}
            </Button>
          ) : (
            <Button disabled={state === 'checking'} onClick={onCheck} title={tr('updateSet.nowTip')}>
              {tr('st.up.check')}
            </Button>
          )}
        </Row>
        <Row title={tr('updateSet.auto')} desc={tr('updateSet.autoDesc')}>
          <Toggle on={auto} onChange={onAuto} label={tr('updateSet.auto')} />
        </Row>
      </Group>
      {notes.length > 0 && (
        <Group title={tr('st.up.history')}>
          {notes.map((n, i) => (
            <Note key={n.version} note={n} current={n.version === pkg.version} open={i === 0} />
          ))}
        </Group>
      )}
    </>
  )
}
