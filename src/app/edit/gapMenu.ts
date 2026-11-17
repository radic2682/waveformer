/**
 * 물결표(시간 끊김) 메뉴 항목. 메뉴를 만드는 쪽에서 가져다 이어 붙이는 작은 함수다.
 * 경계 b 는 도메인의 반주기 경계 번호이고, nearestGapBoundary 로 클릭 위치에서 구한다.
 */
import { t } from '../../i18n'
import { addGap, findGap, removeGap, validGapBoundary } from '../../core/gaps'
import { type WaveDoc, newId } from '../../core/model'
import type { MenuItem } from '../Floating'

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
 * 행이 있으면 "행에 넣기"/"행의 물결표 삭제"가 앞에 오고, 도메인 항목이 뒤따른다.
 */
export function gapMenuItems({ doc, domainId, rowId, b, apply }: GapMenuArgs): (MenuItem | 'sep')[] {
  const domain = doc.domains.find((d) => d.id === domainId)
  if (!domain || !validGapBoundary(doc, domain, b)) return []
  const items: MenuItem[] = []
  const wholeDomain = !!findGap(domain, b, null)
  if (rowId !== null && !wholeDomain) {
    if (findGap(domain, b, rowId)) items.push({ label: t('gap.deleteRow'), danger: true, onSelect: () => apply((d) => removeGap(d, domainId, b, rowId)) })
    else {
      const id = newId('p')
      items.push({ label: t('gap.addRow'), onSelect: () => apply((d) => addGap(d, domainId, b, rowId, id)) })
    }
  }
  if (wholeDomain) items.push({ label: t('gap.deleteDomain'), danger: true, onSelect: () => apply((d) => removeGap(d, domainId, b, null)) })
  else {
    const id = newId('p')
    items.push({ label: t('gap.addDomain'), onSelect: () => apply((d) => addGap(d, domainId, b, null, id)) })
  }
  return items
}
