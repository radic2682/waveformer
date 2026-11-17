/**
 * 물결표(시간 끊김) 메뉴 항목. 메뉴를 만드는 쪽에서 가져다 이어 붙이는 작은 함수다.
 * 경계 b 는 도메인의 반주기 경계 번호이고, nearestGapBoundary 로 클릭 위치에서 구한다.
 */
import { t } from '../../i18n'
import { addGap, findGap, removeGap, validGapBoundary } from '../../core/gaps'
import { type WaveDoc, newId } from '../../core/model'
import { WaveSine } from '@phosphor-icons/react'
import type { MenuEntry, MenuItem } from '../menu/model'

export interface GapMenuArgs {
  doc: WaveDoc
  domainId: string
  /** 행 id. 클럭 행이거나 도메인만 다루면 null */
  rowId: string | null
  /** 도메인의 반주기 경계 번호 */
  b: number
  apply: (fn: (d: WaveDoc) => WaveDoc) => void
}

/**
 * 이 경계에서 넣거나 지울 수 있는 물결표 항목. 놓을 수 없는 경계(문서 처음과 끝)면 빈 목록이다.
 * 행이 있으면 "물결표 넣기 (행)"/"지우기 (행)"이 앞에 오고, 도메인 항목이 뒤따른다. 지우기도 위험 묶음이 아니라 구조 묶음에 들어간다.
 */
export function gapMenuItems({ doc, domainId, rowId, b, apply }: GapMenuArgs): MenuEntry[] {
  const domain = doc.domains.find((d) => d.id === domainId)
  if (!domain || !validGapBoundary(doc, domain, b)) return []
  const items: MenuItem[] = []
  const wholeDomain = !!findGap(domain, b, null)
  if (rowId !== null && !wholeDomain) {
    if (findGap(domain, b, rowId)) items.push({ key: 'gap-row-delete', icon: WaveSine, label: t('gap.deleteRow'), onSelect: () => apply((d) => removeGap(d, domainId, b, rowId)) })
    else {
      const id = newId('p')
      items.push({ key: 'gap-row-add', icon: WaveSine, label: t('gap.addRow'), onSelect: () => apply((d) => addGap(d, domainId, b, rowId, id)) })
    }
  }
  if (wholeDomain) items.push({ key: 'gap-domain-delete', icon: WaveSine, label: t('gap.deleteDomain'), onSelect: () => apply((d) => removeGap(d, domainId, b, null)) })
  else {
    const id = newId('p')
    items.push({ key: 'gap-domain-add', icon: WaveSine, label: t('gap.addDomain'), onSelect: () => apply((d) => addGap(d, domainId, b, null, id)) })
  }
  return items
}
