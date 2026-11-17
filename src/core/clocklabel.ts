/**
 * 클럭 행 이름 열의 글자. 도메인 이름과 주기는 머리줄에 이미 있으므로 클럭 행에는
 * 클럭 아이콘과 주파수만 둔다. 머리줄이 없는 그림(눈금을 끄고 도메인이 하나)에서만 이름을 함께 쓴다.
 */
import type { Domain } from './model'

export function freqLabel(periodNs: number): string {
  const mhz = 1000 / periodNs
  const r = (n: number) => (Math.round(n * 10) / 10).toString()
  if (mhz >= 1000) return `${r(mhz / 1000)} GHz`
  if (mhz < 1) return `${r(mhz * 1000)} kHz`
  return `${r(mhz)} MHz`
}

/** name 이 null 이면 이름은 쓰지 않는다 */
export function clockRowLabel(domain: Pick<Domain, 'name' | 'period'>, headerShown: boolean): { name: string | null; freq: string } {
  return { name: headerShown ? null : domain.name, freq: freqLabel(domain.period) }
}
