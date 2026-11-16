import { useCallback, useRef, useState } from 'react'

const LIMIT = 300

interface State<T> {
  past: T[]
  present: T
  future: T[]
}

/**
 * 되돌리기 기록. 문서는 불변 객체라 스냅샷을 그대로 쌓는다.
 *
 * 드래그처럼 여러 번 고치는 동작은 begin() … end() 로 묶어 한 단계로 만든다.
 * 묶음 안의 apply 는 기록을 남기지 않고 현재 값만 바꾼다.
 */
export function useHistory<T>(initial: T) {
  const [state, setState] = useState<State<T>>({ past: [], present: initial, future: [] })
  const inTxn = useRef(false)

  const apply = useCallback((fn: (doc: T) => T) => {
    const txn = inTxn.current
    setState((s) => {
      const next = fn(s.present)
      if (Object.is(next, s.present)) return s
      if (txn) return { ...s, present: next }
      return { past: [...s.past, s.present].slice(-LIMIT), present: next, future: [] }
    })
  }, [])

  const begin = useCallback(() => {
    inTxn.current = true
    setState((s) => ({ past: [...s.past, s.present].slice(-LIMIT), present: s.present, future: [] }))
  }, [])

  const end = useCallback(() => {
    inTxn.current = false
    // 아무것도 안 바뀐 묶음은 기록에서 뺀다
    setState((s) => (s.past[s.past.length - 1] === s.present ? { ...s, past: s.past.slice(0, -1) } : s))
  }, [])

  const undo = useCallback(() => {
    setState((s) => {
      const prev = s.past[s.past.length - 1]
      if (prev === undefined) return s
      return { past: s.past.slice(0, -1), present: prev, future: [s.present, ...s.future] }
    })
  }, [])

  const redo = useCallback(() => {
    setState((s) => {
      const next = s.future[0]
      if (next === undefined) return s
      return { past: [...s.past, s.present], present: next, future: s.future.slice(1) }
    })
  }, [])

  const reset = useCallback((doc: T) => {
    inTxn.current = false
    setState({ past: [], present: doc, future: [] })
  }, [])

  return {
    present: state.present,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
    apply,
    begin,
    end,
    undo,
    redo,
    reset,
  }
}

export type History<T> = ReturnType<typeof useHistory<T>>
