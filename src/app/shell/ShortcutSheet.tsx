import { Dialog } from './Dialog'

const GROUPS: { title: string; rows: [string[], string][] }[] = [
  {
    title: '파일',
    rows: [
      [['Ctrl', 'N'], '새로 만들기'],
      [['Ctrl', 'T'], '새 탭'],
      [['Ctrl', 'W'], '탭 닫기'],
      [['Ctrl', 'Tab'], '다음 탭'],
      [['Ctrl', 'Shift', 'Tab'], '이전 탭'],
      [['Ctrl', 'O'], '열기'],
      [['Ctrl', 'S'], '저장'],
      [['Ctrl', 'Shift', 'S'], '다른 이름으로 저장'],
      [['Ctrl', 'Shift', 'C'], '이미지 복사'],
      [['Ctrl', 'Shift', 'E'], '내보내기 설정'],
    ],
  },
  {
    title: '도구',
    rows: [
      [['H'], '그리기'],
      [['P'], '연결'],
      [['Alt', '끌기'], '연결 도구에서 시간 치수 만들기'],
      [['S'], '선택'],
      [['Ctrl', '끌기'], '그리기 도구에서 범위 선택'],
      [['G'], '1T와 ½T 전환'],
      [['Esc'], '선택 해제'],
    ],
  },
  {
    title: '보기',
    rows: [
      [['Ctrl', '+'], '확대'],
      [['Ctrl', '-'], '축소'],
      [['Ctrl', '0'], '원래 크기'],
      [['Ctrl', '휠'], '확대와 축소'],
      [['?'], '단축키 보기'],
    ],
  },
  {
    title: '편집',
    rows: [
      [['Ctrl', 'Z'], '실행 취소'],
      [['Ctrl', 'Y'], '다시 실행'],
      [['Del'], '선택한 화살표나 표지 삭제'],
      [['Shift', '클릭'], 'X로 칠하기'],
      [['Alt', '클릭'], 'Z로 칠하기'],
      [['Ctrl', 'C'], '선택한 칸 복사'],
      [['Ctrl', 'X'], '선택한 칸 잘라내기'],
      [['Ctrl', 'V'], '붙여넣기'],
      [['Ctrl', 'A'], '모든 칸 선택'],
      [['Ctrl', 'D'], '고른 행 복제'],
      [['Ctrl', 'F'], '행 이름 찾기'],
      [['Ctrl', 'Shift', 'J'], 'WaveJSON 소스 창'],
      [['1', '0', 'X', 'Z'], '선택한 칸 채우기'],
      [['I'], '선택한 칸 반전'],
      [['Del'], '선택한 칸 지우기'],
    ],
  },]

export function ShortcutSheet({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="단축키" width={560} onClose={onClose}>
      <div className="sc-grid">
        {GROUPS.map((g) => (
          <section key={g.title} className="sc-group">
            <h3>{g.title}</h3>
            {g.rows.map(([keys, label]) => (
              <div key={label} className="sc-row">
                <span>{label}</span>
                <span className="sc-keys">
                  {keys.map((k) => (
                    <kbd key={k}>{k}</kbd>
                  ))}
                </span>
              </div>
            ))}
          </section>
        ))}
      </div>
    </Dialog>
  )
}
