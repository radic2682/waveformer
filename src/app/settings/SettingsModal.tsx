import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Database, Keyboard, PaintBrush, PencilSimple, Plugs, X, ArrowsClockwise, FilePlus } from '@phosphor-icons/react'
import { useT } from '../../i18n/react'
import { isRecordingShortcut } from '../shortcuts'
import { mcpAvailable } from '../../bridge/mcp'
import { AiSettings } from '../shell/AiSettings'
import { UpdateSettings, type UpdateSettingsProps } from '../shell/UpdateSettings'
import { ShortcutSettings } from './ShortcutSettings'
import { AppearanceSection, DataSection, EditingSection, NewDocSection, type SectionProps } from './sections'

export type SectionId = 'appearance' | 'newDoc' | 'editing' | 'shortcuts' | 'ai' | 'updates' | 'data'

const FOCUSABLE = 'button:not(:disabled), input:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])'

export interface SettingsModalProps extends Omit<SectionProps, 'onNotify'> {
  onNotify: (msg: string) => void
  initialSection?: SectionId
  /** 데스크톱에서만 넘긴다. 없으면 업데이트 구역을 숨긴다. */
  updates?: UpdateSettingsProps
  onClose: () => void
}

/**
 * A modal with a left nav and a scrolling body (IWAE-style). Changes apply at once, so there is no Save.
 * Focus starts on the close button, Tab stays inside, and focus goes back to where it was on close.
 */
export function SettingsModal(props: SettingsModalProps) {
  const { initialSection, updates, onClose, onNotify } = props
  const t = useT()
  const dialog = useRef<HTMLElement>(null)
  const closeBtn = useRef<HTMLButtonElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  const sections: { id: SectionId; label: string; icon: ReactNode; content: ReactNode }[] = [
    { id: 'appearance', label: t('st.sec.appearance'), icon: <PaintBrush size={16} />, content: <AppearanceSection {...props} /> },
    { id: 'newDoc', label: t('st.sec.newDoc'), icon: <FilePlus size={16} />, content: <NewDocSection {...props} /> },
    { id: 'editing', label: t('st.sec.editing'), icon: <PencilSimple size={16} />, content: <EditingSection {...props} /> },
    { id: 'shortcuts', label: t('st.sec.shortcuts'), icon: <Keyboard size={16} />, content: <ShortcutSettings /> },
  ]
  if (mcpAvailable()) sections.push({ id: 'ai', label: t('st.sec.ai'), icon: <Plugs size={16} />, content: <AiSettings onNotify={onNotify} /> })
  if (updates) sections.push({ id: 'updates', label: t('st.sec.updates'), icon: <ArrowsClockwise size={16} />, content: <UpdateSettings {...updates} /> })
  sections.push({ id: 'data', label: t('st.sec.data'), icon: <Database size={16} />, content: <DataSection {...props} /> })

  const [active, setActive] = useState<SectionId>(initialSection ?? 'appearance')
  const current = sections.find((s) => s.id === active) ?? sections[0]!

  useEffect(() => {
    if (initialSection) setActive(initialSection)
  }, [initialSection])
  useEffect(() => {
    body.current?.scrollTo({ top: 0 })
  }, [current.id])

  useLayoutEffect(() => {
    const before = document.activeElement as HTMLElement | null
    closeBtn.current?.focus({ preventScroll: true })
    return () => before?.focus?.({ preventScroll: true })
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isRecordingShortcut()) return
        // an open dropdown or a search box with text handles Escape itself
        const t0 = e.target as HTMLElement | null
        if (t0?.closest('[role="listbox"]')) return
        if (t0 instanceof HTMLInputElement && t0.dataset.escown !== undefined && t0.value) {
          return
        }
        e.stopPropagation()
        e.preventDefault()
        closeRef.current()
        return
      }
      const el = dialog.current
      if (e.key === 'Tab' && el && !isRecordingShortcut()) {
        const list = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)]
        if (!list.length) return
        const a = list[0]!
        const z = list[list.length - 1]!
        if (e.shiftKey && (document.activeElement === a || !el.contains(document.activeElement))) {
          e.preventDefault()
          z.focus()
        } else if (!e.shiftKey && (document.activeElement === z || !el.contains(document.activeElement))) {
          e.preventDefault()
          a.focus()
        }
      } else if ((e.ctrlKey || e.metaKey) && !isRecordingShortcut() && !(e.target instanceof HTMLInputElement)) {
        // keep the shortcuts of the window behind from running under the settings
        e.stopPropagation()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  return (
    <div
      className="st-backdrop"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) closeRef.current()
      }}
    >
      <section ref={dialog} className="st-modal" role="dialog" aria-modal="true" aria-labelledby="st-title">
        <header className="st-head">
          <h2 id="st-title">{t('set.title')}</h2>
          <button ref={closeBtn} type="button" className="st-x" title={t('common.closeEsc')} aria-label={t('common.close')} onClick={onClose}>
            <X size={16} weight="bold" aria-hidden="true" />
          </button>
        </header>
        <div className="st-work">
          <nav className="st-nav" aria-label={t('st.nav')}>
            {sections.map((s) => (
              <button key={s.id} type="button" aria-current={s.id === current.id ? 'page' : undefined} onClick={() => setActive(s.id)}>
                {s.icon}
                <span>{s.label}</span>
              </button>
            ))}
          </nav>
          <div className="st-body" ref={body}>
            <h2 className="st-sr">{current.label}</h2>
            {current.content}
          </div>
        </div>
      </section>
    </div>
  )
}
