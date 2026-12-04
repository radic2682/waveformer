import { useEffect, useRef, useState } from 'react'
import { useT } from '../i18n/react'

/** 누르면 그 자리에서 고치는 글자. Enter/바깥 클릭으로 확정, Esc 로 취소. */
export function InlineText({
  value,
  onCommit,
  className = '',
  placeholder = '',
  editing: editingProp,
  onEditingChange,
  onEnter,
  title,
  startOn = 'click',
}: {
  value: string
  onCommit: (value: string) => void
  className?: string
  placeholder?: string
  /** 밖에서 편집을 시작시킬 때(새 행을 만든 직후 등) */
  editing?: boolean
  onEditingChange?: (editing: boolean) => void
  /** Called after Enter committed the text (not after Esc or a click elsewhere). */
  onEnter?: () => void
  title?: string
  /** 한 번 누를 때 고칠지, 더블클릭할 때 고칠지 */
  startOn?: 'click' | 'dblclick'
}) {
  const t = useT()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value)
  const input = useRef<HTMLInputElement>(null)
  const cancelled = useRef(false)
  const entered = useRef(false)

  useEffect(() => {
    if (editingProp) start()
  }, [editingProp])

  useEffect(() => {
    if (editing) {
      input.current?.focus()
      input.current?.select()
    }
  }, [editing])

  function start() {
    cancelled.current = false
    setDraft(value)
    setEditing(true)
    onEditingChange?.(true)
  }

  function finish() {
    setEditing(false)
    onEditingChange?.(false)
    if (!cancelled.current) {
      const v = draft.trim()
      if (v !== value) onCommit(v)
      if (entered.current) onEnter?.()
    }
    entered.current = false
  }

  if (editing) {
    return (
      <input
        ref={input}
        className={`inline-input ${className}`}
        value={draft}
        placeholder={placeholder}
        spellCheck={false}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={finish}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Enter') {
            entered.current = true
            input.current?.blur()
          }
          if (e.key === 'Escape') {
            cancelled.current = true
            input.current?.blur()
          }
        }}
      />
    )
  }
  return (
    <span className={`inline-text ${className}${value ? '' : ' inline-empty'}`} title={title ?? (value.length > 14 ? value : t('inline.edit'))} onClick={startOn === 'click' ? start : undefined} onDoubleClick={startOn === 'dblclick' ? start : undefined}>
      {className.includes('nm-name') && value ? <bdi>{value}</bdi> : value || placeholder}
    </span>
  )
}
