/**
 * 웹뷰가 기본으로 띄우는 오른쪽 클릭 메뉴(뒤로, 새로 고침, 페이지 저장 등)는 앱에 맞지 않아서 막는다.
 * 글자를 고치는 칸만 예외로 두어 잘라내기, 복사, 붙여넣기, 모두 선택을 그대로 쓰게 한다.
 * 앱 메뉴는 React 의 contextmenu 처리기가 따로 띄우므로 여기서 기본 동작만 막으면 된다.
 */

/** 글자를 넣는 input 종류. 체크 상자, 단추, 슬라이더 같은 것은 글자 칸이 아니다. */
const TEXT_INPUT_TYPES = new Set(['', 'text', 'search', 'number', 'url', 'tel', 'email', 'password'])

interface ElementLike {
  tagName?: string
  type?: string
  isContentEditable?: boolean
  closest?: (selector: string) => unknown
}

/** 고칠 수 있는 글자 칸인지. 일반 요소 안에 든 글자는 해당하지 않는다. */
export function isEditableTarget(target: EventTarget | null): boolean {
  const el = target as ElementLike | null
  if (!el || typeof el !== 'object') return false
  const tag = (el.tagName ?? '').toUpperCase()
  if (tag === 'TEXTAREA') return true
  if (tag === 'INPUT') return TEXT_INPUT_TYPES.has((el.type ?? '').toLowerCase())
  if (el.isContentEditable) return true
  return !!el.closest?.('[contenteditable=""], [contenteditable="true"]')
}

/** 이 오른쪽 클릭에서 웹뷰 기본 메뉴를 막아야 하는지 */
export function shouldBlockContextMenu(e: { target: EventTarget | null }): boolean {
  return !isEditableTarget(e.target)
}

/** 문서 전체에 거는 막이. 캡처 단계라 어떤 요소가 이벤트를 삼켜도 먼저 걸린다. 해제 함수를 돌려 준다. */
export function installContextBlocker(target: Pick<Document, 'addEventListener' | 'removeEventListener'> = document): () => void {
  const onContext = (e: Event) => {
    if (shouldBlockContextMenu(e)) e.preventDefault()
  }
  target.addEventListener('contextmenu', onContext, true)
  return () => target.removeEventListener('contextmenu', onContext, true)
}
