import { type ReactNode, useEffect, useRef } from 'react'
import { X } from '@phosphor-icons/react'
import { tRich, useT } from '../../i18n/react'

const FOCUSABLE = 'button:not(:disabled), input:not(:disabled), select, a[href], [tabindex]:not([tabindex="-1"])'

/**
 * 가운데 뜨는 대화상자. Esc 나 바깥을 누르면 닫히고, Tab 은 상자 안에서만 돈다.
 * 닫히면 열기 전에 있던 곳으로 포커스를 돌려준다.
 */
export function Dialog({
  title,
  onClose,
  width = 420,
  closable = true,
  children,
  footer,
  className,
}: {
  title: string
  onClose: () => void
  width?: number
  /** extra class on the box (a dialog that needs its own size or an edge-to-edge body) */
  className?: string
  /** false 면 X 단추를 숨긴다(선택을 강제하는 확인 창). Esc 와 바깥 누르기는 그대로 onClose */
  closable?: boolean
  children: ReactNode
  footer?: ReactNode
}) {
  const t = useT()
  const ref = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    const el = ref.current
    // 본문 안의 첫 입력, 없으면 기본(.primary) 단추로 포커스
    const first = el?.querySelector<HTMLElement>('[data-autofocus]') ?? el?.querySelector<HTMLElement>('.btn.primary') ?? el
    first?.focus({ preventScroll: true })
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        // a field marked data-esc-own decides itself (a search box clears its text first, then closes)
        if (e.target instanceof HTMLElement && e.target.dataset.escOwn !== undefined) return
        e.stopPropagation()
        e.preventDefault()
        closeRef.current()
        return
      }
      if (e.key === 'Tab' && el) {
        const list = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)]
        if (!list.length) return
        const a = list[0]!
        const z = list[list.length - 1]!
        if (e.shiftKey && (document.activeElement === a || document.activeElement === el)) {
          e.preventDefault()
          z.focus()
        } else if (!e.shiftKey && document.activeElement === z) {
          e.preventDefault()
          a.focus()
        }
      } else if (!(e.target instanceof HTMLInputElement) || e.ctrlKey || e.metaKey) {
        // 뒤쪽 화면의 단축키(Ctrl+S 등)가 대화상자 뒤에서 돌지 않게 막는다
        // (a list that handles Ctrl+A itself is marked data-keys-own)
        if ((e.ctrlKey || e.metaKey) && !(e.target instanceof HTMLElement && e.target.closest('[data-keys-own]'))) e.stopPropagation()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      before?.focus?.({ preventScroll: true })
    }
  }, [])

  return (
    <div
      className="dialog-scrim"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) closeRef.current()
      }}
    >
      <div className={className ? `dialog ${className}` : 'dialog'} role="dialog" aria-modal="true" aria-label={title} style={{ width }} ref={ref} tabIndex={-1}>
        <div className="dialog-head">
          <h2>{title}</h2>
          {closable && (
            <button type="button" className="icon-btn dialog-x" title={t('common.closeEsc')} aria-label={t('common.close')} onClick={onClose}>
              <X size={14} />
            </button>
          )}
        </div>
        <div className="dialog-body">{children}</div>
        {footer && <div className="dialog-foot">{footer}</div>}
      </div>
    </div>
  )
}

export type UnsavedChoice = 'save' | 'discard' | 'cancel'

export function UnsavedDialog({ name, onChoose }: { name: string; onChoose: (c: UnsavedChoice) => void }) {
  const t = useT()
  return (
    <Dialog
      title={t('unsaved.title')}
      width={400}
      closable={false}
      onClose={() => onChoose('cancel')}
      footer={
        // Windows·브라우저 닫기 창과 같은 배치: 모두 오른쪽에, 저장 · 저장 안 함 · 취소
        <>
          <span className="dialog-spacer" />
          <button type="button" className="btn primary" onClick={() => onChoose('save')}>
            {t('common.save')}
          </button>
          <button type="button" className="btn" onClick={() => onChoose('discard')}>
            {t('unsaved.discard')}
          </button>
          <button type="button" className="btn" onClick={() => onChoose('cancel')}>
            {t('common.cancel')}
          </button>
        </>
      }
    >
      <p className="dialog-text">
        {tRich('unsaved.body', { name: <b className="dialog-file">{name}</b> })}
      </p>
    </Dialog>
  )
}

/** 저장 안 한 문서가 여럿일 때 한 번에 묻는다. 모두 저장 · 저장 안 함 · 취소 */
export function UnsavedManyDialog({ names, onChoose }: { names: string[]; onChoose: (c: UnsavedChoice) => void }) {
  const t = useT()
  return (
    <Dialog
      title={t('unsaved.title')}
      width={400}
      closable={false}
      onClose={() => onChoose('cancel')}
      footer={
        <>
          <span className="dialog-spacer" />
          <button type="button" className="btn primary" onClick={() => onChoose('save')}>
            {t('unsaved.saveAll')}
          </button>
          <button type="button" className="btn" onClick={() => onChoose('discard')}>
            {t('unsaved.discard')}
          </button>
          <button type="button" className="btn" onClick={() => onChoose('cancel')}>
            {t('common.cancel')}
          </button>
        </>
      }
    >
      <p className="dialog-text">{t('unsaved.manyBody', { n: names.length })}</p>
      <ul className="dialog-list">
        {names.map((n, i) => (
          <li key={i} className="dialog-file">
            {n}
          </li>
        ))}
      </ul>
    </Dialog>
  )
}
