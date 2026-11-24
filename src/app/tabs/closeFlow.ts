/**
 * 탭을 닫기 전에 저장 안 한 변경을 어떻게 할지 정하는 순서. 화면(대화상자, 저장)은 io 로 받아서 순수하게 둔다.
 * - 저장 안 한 탭이 없으면 바로 통과
 * - 하나면 기존 대화상자(askOne)
 * - 둘 이상이면 한 번에(askMany): 모두 저장은 차례로 저장하다 하나라도 취소되면 멈춘다
 */
import type { TabState } from './tabsState'

export type DiscardChoice = 'save' | 'discard' | 'cancel'

export interface DiscardIo {
  /** 탭 하나에 대한 기존 저장 여부 대화상자. 취소하면 false */
  askOne: (tab: TabState) => Promise<boolean>
  askMany: (names: string[]) => Promise<DiscardChoice>
  /** 그 탭을 저장한다. 저장하지 못하거나 취소하면 false */
  saveTab: (tab: TabState) => Promise<boolean>
  nameOf: (tab: TabState) => string
}

/** 닫아도 되면 true. false 면 아무것도 닫지 않는다. */
export async function resolveDiscard(dirty: readonly TabState[], io: DiscardIo): Promise<boolean> {
  if (dirty.length === 0) return true
  if (dirty.length === 1) return io.askOne(dirty[0]!)
  const choice = await io.askMany(dirty.map(io.nameOf))
  if (choice === 'cancel') return false
  if (choice === 'save') {
    for (const tab of dirty) if (!(await io.saveTab(tab))) return false
  }
  return true
}
