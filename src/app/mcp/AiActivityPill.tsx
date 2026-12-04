import { useEffect, useRef, useState } from 'react'
import { ArrowCounterClockwise, GearSix, Robot, X } from '@phosphor-icons/react'
import { useT } from '../../i18n/react'
import { aiUndo, hasRevertable, useAiActivity, useAiChanges, viewChanges } from './aiLog'
import type { McpHost } from './types'

/**
 * Bottom-right pill that shows an outside AI is working ("AI가 읽는 중…" / "AI가 <문서>를 고치는 중 (n개 변경)").
 * It lingers 3 seconds after the last request. Clicking it opens the list of AI changes with "모두 되돌리기".
 */
export function AiActivityPill({ host, onSettings }: { host: McpHost; onSettings?: () => void }) {
  const t = useT()
  const act = useAiActivity()
  useAiChanges()
  const [open, setOpen] = useState(false)
  const wrap = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      setOpen(false)
      button.current?.focus()
    }
    const onPointer = (e: PointerEvent) => {
      if (e.target instanceof Node && !wrap.current?.contains(e.target)) setOpen(false)
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('pointerdown', onPointer, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('pointerdown', onPointer, true)
    }
  }, [open])

  if (!act.active && !open) return null
  const changes = viewChanges(host, 50)
  const label = act.active
    ? act.changes > 0
      ? act.target
        ? t('ai.pill.editing', { name: act.target, n: act.changes })
        : t('ai.pill.editingAny', { n: act.changes })
      : act.writing
        ? t('ai.pill.working')
        : t('ai.pill.reading')
    : t('ai.pill.idle', { n: changes.filter((c) => !c.undone).length })

  return (
    <div className="ai-pill-wrap" ref={wrap}>
      {open && (
        <div className="ai-list" role="dialog" aria-label={t('ai.list.title')}>
          <div className="ai-list-head">
            <strong>{t('ai.list.title')}</strong>
            {onSettings && (
              <button type="button" className="icon-btn ai-list-gear" title={t('st.sec.ai')} aria-label={t('st.sec.ai')} onClick={onSettings}>
                <GearSix size={13} />
              </button>
            )}
            <button type="button" className="icon-btn" title={t('common.close')} aria-label={t('common.close')} onClick={() => setOpen(false)}>
              <X size={13} />
            </button>
          </div>
          {changes.length === 0 ? (
            <p className="ai-list-empty">{t('ai.list.empty')}</p>
          ) : (
            <ol className="ai-list-items">
              {changes.map((c) => (
                <li key={c.seq} className={c.undone ? 'undone' : ''}>
                  <span className="ai-list-text">
                    <span className="ai-list-doc">{c.doc}</span>
                    <span className="ai-list-sum" title={c.summary}>
                      <code className="ai-list-tool">{c.tool}</code> {t('ai.list.count', { n: Math.max(1, c.count) })}
                    </span>
                  </span>
                  {c.undone ? <span className="ai-tag">{t('ai.list.undone')}</span> : c.edited_since ? <span className="ai-tag warn">{t('ai.list.edited')}</span> : null}
                </li>
              ))}
            </ol>
          )}
          <button type="button" className="btn ai-list-undo" title={t('ai.list.undoAllTip')} disabled={!hasRevertable(host)} onClick={() => aiUndo(host, { steps: 200 })}>
            <ArrowCounterClockwise size={14} /> {t('ai.list.undoAll')}
          </button>
        </div>
      )}
      <button ref={button} type="button" className={`ai-pill${act.active ? ' live' : ''}`} aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen((v) => !v)}>
        <Robot size={14} weight="fill" aria-hidden="true" />
        <span className="ai-pill-text">{label}</span>
      </button>
    </div>
  )
}
