/**
 * 오른쪽 클릭 메뉴의 자료 모양과 묶음 잇기. 화면은 모르고 순수 함수만 둔다.
 * 스타일 규칙은 docs/design/context-menus.md 에 있다.
 *
 * 항목을 더하는 방법: 새 기능의 `xxxMenuItems(...)` 가 묶음(배열)을 돌려주게 만들고
 * `joinMenu(cellMenuItems(ctx), xxxMenuItems(...))` 처럼 잇거나, 각 ctx 의 `extra` 묶음에 넣는다.
 */
import type { Icon } from '@phosphor-icons/react'
import type { ReactElement } from 'react'
import { t } from '../../i18n'

/** 15px 아이콘 칸에 그려진다. 겹쳐 그려야 하는 그림(견본 등)은 요소로 넘긴다. */
export type MenuIcon = Icon | ReactElement

export interface MenuItem {
  /** 메뉴 안에서 겹치지 않는 이름 */
  key: string
  /** Optional: a menu of plain choices has no icons */
  icon?: MenuIcon
  label: string
  onSelect: () => void
  /** 실제로 있는 단축키만 */
  shortcut?: string
  danger?: boolean
  /** 지금은 할 수 없지만 이 대상에는 해당하는 동작 */
  disabled?: boolean
  /** 고른 상태로 칠한다(`aria-checked`) */
  current?: boolean
  /** 오른쪽에 흐리게 붙는 짧은 설명. 단축키는 `shortcut` 에 둔다. */
  detail?: string
}

export interface MenuSeparator {
  separator: true
}

/** 도움말 한 줄 */
export interface MenuNote {
  note: string
}

export interface MenuChoice {
  key: string
  label: string
  /** 말풍선과 접근성 이름. 없으면 label */
  title?: string
  /** 있으면 글자 대신 이 색의 동그라미로 그린다 */
  swatch?: string
  onSelect: () => void
  current?: boolean
}

/** 이름표가 붙은 한 줄짜리 고르기(채우기 High/Low/X/Z, 강조 색). 많이 쓰지 않는다. */
export interface MenuChoiceRow {
  key: string
  /** 줄 이름표 */
  heading: string
  icon: MenuIcon
  options: MenuChoice[]
  /** 선택지가 많을 때 간격과 안쪽 여백을 줄여 한 줄에 담는다 */
  dense?: boolean
}

export type MenuEntry = MenuItem | MenuSeparator | MenuNote | MenuChoiceRow

export const isSeparator = (e: MenuEntry): e is MenuSeparator => 'separator' in e
export const isNote = (e: MenuEntry): e is MenuNote => 'note' in e
export const isChoiceRow = (e: MenuEntry): e is MenuChoiceRow => 'options' in e
export const isItem = (e: MenuEntry): e is MenuItem => 'onSelect' in e

type Falsy = false | null | undefined
/** 묶음 하나. `cond && item` 처럼 조건에 따라 빠지는 항목은 false 로 둔다. */
export type MenuGroup = readonly (MenuEntry | Falsy)[] | Falsy

const SEP: MenuSeparator = { separator: true }

/** 빈 칸(false)을 빼고, 처음과 끝과 겹친 구분선을 없앤다 */
export function tidyMenu(entries: readonly (MenuEntry | Falsy)[]): MenuEntry[] {
  const out: MenuEntry[] = []
  for (const e of entries) {
    if (!e) continue
    if (isSeparator(e) && (out.length === 0 || isSeparator(out[out.length - 1]!))) continue
    out.push(e)
  }
  while (out.length && isSeparator(out[out.length - 1]!)) out.pop()
  return out
}

/** 묶음들을 구분선으로 이은 목록. 비었거나 구분선뿐인 묶음은 건너뛴다. */
export function joinMenu(...groups: MenuGroup[]): MenuEntry[] {
  const out: MenuEntry[] = []
  for (const g of groups) {
    if (!g) continue
    const part = tidyMenu(g)
    if (part.length === 0) continue
    if (out.length) out.push(SEP)
    out.push(...part)
  }
  return tidyMenu(out)
}

/** 메뉴의 `aria-label`: "{대상} 작업" */
export function menuLabel(target: string): string {
  return t('ctx.aria', { target })
}
