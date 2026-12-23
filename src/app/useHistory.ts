import { useCallback, useRef, useState } from 'react'

const LIMIT = 300
/** Total cells (slots of the longest row) the undo stack may hold; long documents keep fewer steps. */
const BUDGET = 12_000_000
const MIN_STEPS = 20

/** How many undo steps to keep for a document of the given weight (longest row, in slots). */
export function stepLimit(weight: number): number {
  return Math.max(MIN_STEPS, Math.min(LIMIT, Math.floor(BUDGET / Math.max(1, weight))))
}

export interface HistoryState<T> {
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
export function useHistory<T>(initial: T, weigh?: (doc: T) => number) {
  const limitOf = (doc: T) => (weigh ? stepLimit(weigh(doc)) : LIMIT)
  const [state, setState] = useState<HistoryState<T>>({ past: [], present: initial, future: [] })
  const inTxn = useRef(false)
  // 탭을 바꿀 때 지금 기록을 통째로 꺼내 가기 위한 최신 값
  const latest = useRef(state)
  latest.current = state

  const apply = useCallback((fn: (doc: T) => T) => {
    const txn = inTxn.current
    setState((s) => {
      const next = fn(s.present)
      if (Object.is(next, s.present)) return s
      if (txn) return { ...s, present: next }
      return { past: [...s.past, s.present].slice(-limitOf(s.present)), present: next, future: [] }
    })
  }, [])

  /** Change the present document without a history step (bookkeeping the person did not do, like a file that finished loading). */
  const patch = useCallback((fn: (doc: T) => T) => {
    setState((s) => {
      const next = fn(s.present)
      return Object.is(next, s.present) ? s : { ...s, present: next }
    })
  }, [])

  const begin = useCallback(() => {
    inTxn.current = true
    setState((s) => ({ past: [...s.past, s.present].slice(-limitOf(s.present)), present: s.present, future: [] }))
  }, [])

  const end = useCallback(() => {
    inTxn.current = false
    // 아무것도 안 바뀐 묶음은 기록에서 뺀다
    setState((s) => (s.past[s.past.length - 1] === s.present ? { ...s, past: s.past.slice(0, -1) } : s))
  }, [])

  // Undo or redo in the middle of a drag ends the group first. If it stayed open, everything edited afterwards
  // would replace the step it landed on instead of making steps of its own, and that state would be lost.
  const undo = useCallback(() => {
    inTxn.current = false
    setState((s) => {
      const prev = s.past[s.past.length - 1]
      if (prev === undefined) return s
      return { past: s.past.slice(0, -1), present: prev, future: [s.present, ...s.future] }
    })
  }, [])

  const redo = useCallback(() => {
    inTxn.current = false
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

  /** True between begin() and end(): an edit made now would join the person's undo group. */
  const inGroup = useCallback(() => inTxn.current, [])

  /** 탭 전환용: 기록 전체를 꺼낸다 */
  const getState = useCallback((): HistoryState<T> => latest.current, [])

  /** 탭 전환용: 기록 전체를 되돌려 놓는다 */
  const restore = useCallback((next: HistoryState<T>) => {
    inTxn.current = false
    latest.current = next
    setState(next)
  }, [])

  return {
    getState,
    restore,
    present: state.present,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
    apply,
    patch,
    begin,
    end,
    inGroup,
    undo,
    redo,
    reset,
  }
}

export type History<T> = ReturnType<typeof useHistory<T>>
