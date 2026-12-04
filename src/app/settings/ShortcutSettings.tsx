import { useEffect, useMemo, useState } from 'react'
import { ArrowCounterClockwise, MagnifyingGlass } from '@phosphor-icons/react'
import { useT } from '../../i18n/react'
import {
  SCOPES,
  SHORTCUTS,
  type ShortcutDef,
  type ShortcutScope,
  assignableFor,
  comboOf,
  conflictOf,
  getBinding,
  isCustom,
  isPlain,
  hasCustom,
  resetAllBindings,
  resetBinding,
  setBinding,
  setRecordingShortcut,
  shortcutDef,
  splitCombo,
  swapBindings,
  useShortcutVersion,
} from '../shortcuts'
import { GROUPS, KeyCaps, rowShortcutId } from '../shell/ShortcutSheet'
import { Button, Group, Row } from './controls'

const SCOPE_TITLE = { file: 'sc.file', tools: 'sc.tools', edit: 'sc.edit', view: 'sc.view' } as const

type Notice = { kind: 'conflict'; id: string; combo: string; other: string } | { kind: 'error'; text: string } | null

function Caps({ combo }: { combo: string }) {
  const t = useT()
  const parts = splitCombo(combo)
  if (parts.length === 0) return <span className="st-key-none">{t('st.sc.none')}</span>
  return (
    <span className="sc-keys">
      {parts.map((p, i) => (
        <kbd key={i}>{p}</kbd>
      ))}
    </span>
  )
}

/** Settings section for keyboard shortcuts: click a cell to record, Esc cancels, Backspace clears. */
export function ShortcutSettings() {
  const t = useT()
  useShortcutVersion()
  const [query, setQuery] = useState('')
  const [recording, setRecording] = useState<string | null>(null)
  const [notice, setNotice] = useState<Notice>(null)

  const stop = () => {
    setRecording(null)
    setRecordingShortcut(false)
  }
  useEffect(() => () => setRecordingShortcut(false), [])

  // while a cell records, every key goes to it and nowhere else
  useEffect(() => {
    if (!recording) return
    const id = recording
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()
      e.stopImmediatePropagation()
      if (e.repeat) return
      if (e.key === 'Escape') {
        stop()
        setNotice(null)
        return
      }
      if (e.key === 'Backspace' && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) {
        setBinding(id, '')
        setNotice(null)
        stop()
        return
      }
      const combo = comboOf(e)
      if (!combo) return
      const reason = conflictOf(id, combo)
      if (reason?.kind === 'reserved') {
        setNotice({ kind: 'error', text: t('st.sc.reserved', { keys: combo }) })
        return
      }
      if (!assignableFor(id, combo)) {
        const parts = splitCombo(combo)
        const text = parts.includes('Alt') ? t('st.sc.noAlt') : isPlain(id) ? (parts.includes('Ctrl') ? t('st.sc.noCtrl') : t('st.sc.invalid')) : t('st.sc.needCtrl')
        setNotice({ kind: 'error', text })
        return
      }
      if (reason?.kind === 'shortcut') {
        setNotice({ kind: 'conflict', id, combo, other: reason.id })
        stop()
        return
      }
      setBinding(id, combo)
      setNotice(null)
      stop()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recording])

  const begin = (id: string) => {
    setNotice(null)
    setRecording(id)
    setRecordingShortcut(true)
  }

  const q = query.trim().toLowerCase()
  const shown = (d: ShortcutDef) => !q || t(d.label).toLowerCase().includes(q) || getBinding(d.id).toLowerCase().includes(q)
  const byScope = (s: ShortcutScope) => SHORTCUTS.filter((d) => d.scope === s && shown(d))
  const fixedGroups = useMemo(
    () =>
      GROUPS.map((g) => ({ title: g.title, rows: g.rows.filter(([keys]) => rowShortcutId(keys) === null) })).filter((g) => g.rows.length > 0),
    [],
  )
  const fixedShown = fixedGroups.map((g) => ({ ...g, rows: g.rows.filter(([keys, label]) => !q || t(label).toLowerCase().includes(q) || keys.some((k) => typeof k === 'string' && k.toLowerCase().includes(q))) })).filter((g) => g.rows.length > 0)
  const empty = SCOPES.every((s) => byScope(s).length === 0) && fixedShown.length === 0

  const otherDef = notice?.kind === 'conflict' ? shortcutDef(notice.other) : undefined
  const canSwap = notice?.kind === 'conflict' && assignableFor(notice.other, getBinding(notice.id)) && getBinding(notice.id) !== ''

  return (
    <>
      <div className="st-tools">
        <label className="st-search">
          <MagnifyingGlass size={14} aria-hidden="true" />
          <input value={query} placeholder={t('st.sc.find')} aria-label={t('st.sc.find')} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && query && setQuery('')} data-escown />
        </label>
        <Button icon={<ArrowCounterClockwise size={14} />} disabled={!hasCustom()} onClick={() => { resetAllBindings(); setNotice(null) }}>
          {t('st.sc.resetAll')}
        </Button>
      </div>
      {(notice || recording) && (
        <div className={'st-notice' + (notice?.kind === 'error' ? ' error' : '')} role="status">
          <div className="st-notice-text">
            {notice?.kind === 'conflict'
              ? t('st.sc.conflict', { keys: notice.combo, name: otherDef ? t(otherDef.label) : '' })
              : notice?.kind === 'error'
                ? notice.text
                : t('st.sc.hint')}
          </div>
          {notice?.kind === 'conflict' && (
            <div className="st-notice-btns">
              {canSwap && (
                <Button
                  onClick={() => {
                    swapBindings(notice.id, notice.combo)
                    setNotice(null)
                  }}
                >
                  {t('st.sc.swap')}
                </Button>
              )}
              <Button onClick={() => setNotice(null)}>{t('common.cancel')}</Button>
            </div>
          )}
        </div>
      )}
      {SCOPES.map((s) => {
        const list = byScope(s)
        if (!list.length) return null
        return (
          <Group key={s} title={t(SCOPE_TITLE[s])}>
            {list.map((d) => {
              const rec = recording === d.id
              return (
                <Row key={d.id} title={t(d.label)}>
                  <div className="st-key-ctl">
                    {isCustom(d.id) && (
                      <Button title={t('st.sc.reset')} onClick={() => resetBinding(d.id)}>
                        {t('st.sc.reset')}
                      </Button>
                    )}
                    <button
                      type="button"
                      className={'st-keycell' + (rec ? ' recording' : '') + (isCustom(d.id) ? ' custom' : '')}
                      aria-label={`${t(d.label)}: ${getBinding(d.id) || t('st.sc.none')}`}
                      title={t('st.sc.record')}
                      onClick={() => (rec ? stop() : begin(d.id))}
                      onBlur={() => rec && stop()}
                    >
                      {rec ? <span className="st-key-press">{t('st.sc.press')}</span> : <Caps combo={getBinding(d.id)} />}
                    </button>
                  </div>
                </Row>
              )
            })}
          </Group>
        )
      })}
      {fixedShown.length > 0 && (
        <>
          {fixedShown.map((g, i) => (
            <Group key={g.title} title={`${t("st.sc.fixed")} · ${t(g.title)}`}>
              {g.rows.map(([keys, label]) => (
                <Row key={label + keys.length} title={t(label)}>
                  <KeyCaps keys={keys} />
                </Row>
              ))}
            </Group>
          ))}
        </>
      )}
      {empty && <p className="st-empty">{t('st.sc.noMatch')}</p>}
    </>
  )
}
