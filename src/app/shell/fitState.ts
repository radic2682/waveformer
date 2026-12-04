/**
 * 맞춤 상태. 맞춤을 누르면 그 탭은 "맞춤 상태"가 되어, 창이나 이름 열 폭이 바뀔 때마다 다시 맞춘다.
 * 사용자가 다른 방법으로 확대·축소하면 상태가 풀린다. 프로그램이 스스로 맞출 때(다시 맞춤, 탭 바꾸기)는
 * 잠깐 "내가 한 것" 표시를 해 두어 사용자의 확대와 구별한다.
 */
export const GUARD_MS = 700

export class FitTracker {
  private on = new Set<string>()
  private guardUntil = 0

  isOn(tab: string | null | undefined): boolean {
    return !!tab && this.on.has(tab)
  }

  set(tab: string, on: boolean): void {
    if (on) this.on.add(tab)
    else this.on.delete(tab)
  }

  forget(tab: string): void {
    this.on.delete(tab)
  }

  /** 프로그램이 확대를 바꾸는 중: 이 시각 뒤 잠깐 동안의 확대 변화는 사용자의 것이 아니다 */
  guard(now: number, ms = GUARD_MS): void {
    this.guardUntil = Math.max(this.guardUntil, now + ms)
  }

  /** 확대 값이 바뀌었다. 사용자가 한 것이면 맞춤 상태를 풀고 true 를 돌려준다. */
  userZoomed(tab: string, now: number): boolean {
    if (now < this.guardUntil || !this.on.has(tab)) return false
    this.on.delete(tab)
    return true
  }
}
