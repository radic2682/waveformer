import { useMemo } from 'react'
import { FilePlus, FileText, FolderOpen, Pulse } from '@phosphor-icons/react'
import { EXAMPLES, type Example, loadExample } from '../../examples'
import type { RecentFile } from '../shell/recent'
import { Thumb } from './Thumb'

function parentName(path: string): string {
  const parts = path.split(/[\\/]/)
  return parts.length > 1 ? (parts[parts.length - 2] ?? '') : ''
}

/**
 * 열린 문서가 없을 때(또는 새로 만들기 메뉴에서) 보이는 시작 화면.
 * 새로 만들기, 열기, 최근 파일, 예제를 한 화면에 둔다.
 */
export function StartView({
  recent,
  onNew,
  onOpen,
  onOpenVcd,
  onOpenRecent,
  onClearRecent,
  onExample,
}: {
  recent: RecentFile[]
  onNew: () => void
  onOpen: () => void
  /** VCD 가져오기는 다른 쪽에서 붙인다. 이 화면은 호출만 한다. */
  onOpenVcd: () => void
  onOpenRecent: (r: RecentFile) => void
  onClearRecent: () => void
  onExample: (ex: Example) => void
}) {
  const docs = useMemo(() => EXAMPLES.map((ex) => ({ ex, doc: loadExample(ex) })), [])
  return (
    <div className="start">
      <div className="start-inner">
        <section className="start-col start-main" aria-label="시작">
          <h1 className="start-title">Waveformer</h1>
          <div className="start-actions">
            <button type="button" className="start-act primary" onClick={onNew} title="빈 다이어그램을 새 탭에서 엽니다.">
              <FilePlus size={18} />
              <span>새 다이어그램</span>
              <kbd>Ctrl+N</kbd>
            </button>
            <button type="button" className="start-act" onClick={onOpen} title="WaveJSON 파일을 엽니다.">
              <FolderOpen size={18} />
              <span>열기</span>
              <kbd>Ctrl+O</kbd>
            </button>
            <button type="button" className="start-act" onClick={onOpenVcd} title="VCD 파일을 가져와 엽니다.">
              <Pulse size={18} />
              <span>VCD 열기</span>
            </button>
          </div>
          <div className="start-head">
            <h2>최근 파일</h2>
            {recent.length > 0 && (
              <button type="button" className="start-link" onClick={onClearRecent} title="최근 파일 목록을 비웁니다.">
                목록 지우기
              </button>
            )}
          </div>
          {recent.length === 0 ? (
            <p className="start-empty">최근에 연 파일이 없습니다.</p>
          ) : (
            <ul className="start-recent">
              {recent.slice(0, 5).map((r) => (
                <li key={`${r.path ?? ''}|${r.name}|${r.at}`}>
                  <button type="button" onClick={() => onOpenRecent(r)} title={r.path ?? r.name}>
                    <FileText size={15} />
                    <span className="start-rname">{r.name}</span>
                    <span className="start-rdir">{r.path ? parentName(r.path) : '이 브라우저'}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="start-col start-examples" aria-label="예제">
          <div className="start-head">
            <h2>예제</h2>
          </div>
          <div className="start-grid">
            {docs.map(({ ex, doc }) => (
              <button key={ex.id} type="button" className="start-card" onClick={() => onExample(ex)} title={ex.desc}>
                <span className="start-thumb">
                  <Thumb doc={doc} />
                </span>
                <span className="start-ctitle">{ex.title}</span>
                <span className="start-cdesc">{ex.desc}</span>
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  )
}
