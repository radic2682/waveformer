import { useMemo, useState } from 'react'
import { FilePlus, FileText, FolderOpen, Pulse } from '@phosphor-icons/react'
import { EXAMPLES, type Example, loadExample } from '../../examples'
import type { RecentFile } from '../shell/recent'
import { Thumb } from './Thumb'
import { ContextMenu } from '../menu/ContextMenu'
import { type MenuEntry, menuLabel } from '../menu/model'
import { recentMenuItems } from '../edit/contextMenus'
import { useT } from '../../i18n/react'
import { getBinding as keysOf } from '../shortcuts'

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
  onRemoveRecent,
  onExample,
}: {
  recent: RecentFile[]
  onNew: () => void
  onOpen: () => void
  /** VCD 가져오기는 다른 쪽에서 붙인다. 이 화면은 호출만 한다. */
  onOpenVcd: () => void
  onOpenRecent: (r: RecentFile) => void
  onClearRecent: () => void
  onRemoveRecent: (r: RecentFile) => void
  onExample: (ex: Example) => void
}) {
  const t = useT()
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuEntry[] } | null>(null)
  const docs = useMemo(() => EXAMPLES.map((ex) => ({ ex, doc: loadExample(ex) })), [])
  return (
    <div className="start">
      <div className="start-inner">
        <section className="start-col start-main" aria-label={t('start.label')}>
          <h1 className="start-title">Waveformer</h1>
          <div className="start-actions">
            <button type="button" className="start-act primary" onClick={onNew} title={t('start.newTip')}>
              <FilePlus size={18} />
              <span>{t('start.new')}</span>
              <kbd>{keysOf('file.new')}</kbd>
            </button>
            <button type="button" className="start-act" onClick={onOpen} title={t('start.openTip')}>
              <FolderOpen size={18} />
              <span>{t('start.open')}</span>
              <kbd>{keysOf('file.open')}</kbd>
            </button>
            <button type="button" className="start-act" onClick={onOpenVcd} title={t('start.openVcdTip')}>
              <Pulse size={18} />
              <span>{t('start.openVcd')}</span>
            </button>
          </div>
          <div className="start-head">
            <h2>{t('start.recent')}</h2>
            {recent.length > 0 && (
              <button type="button" className="start-link" onClick={onClearRecent} title={t('start.clearTip')}>
                {t('start.clear')}
              </button>
            )}
          </div>
          {recent.length === 0 ? (
            <p className="start-empty">{t('start.noRecent')}</p>
          ) : (
            <ul className="start-recent">
              {recent.slice(0, 5).map((r) => (
                <li key={`${r.path ?? ''}|${r.name}|${r.at}`}>
                  <button
                    type="button"
                    onClick={() => onOpenRecent(r)}
                    title={r.path ?? r.name}
                    onContextMenu={(e) => {
                      e.preventDefault()
                      setMenu({
                        x: e.clientX,
                        y: e.clientY,
                        items: recentMenuItems({
                          hasPath: !!r.path,
                          act: {
                            open: () => onOpenRecent(r),
                            remove: () => onRemoveRecent(r),
                            copyPath: () => {
                              if (r.path) void navigator.clipboard?.writeText(r.path).catch(() => undefined)
                            },
                          },
                        }),
                      })
                    }}
                  >
                    <FileText size={15} />
                    <span className="start-rname">{r.name}</span>
                    <span className="start-rdir">{r.path ? parentName(r.path) : t('start.thisBrowser')}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="start-col start-examples" aria-label={t('start.examples')}>
          <div className="start-head">
            <h2>{t('start.examples')}</h2>
          </div>
          <div className="start-grid">
            {docs.map(({ ex, doc }) => (
              <button key={ex.id} type="button" className="start-card" onClick={() => onExample(ex)} title={t(ex.descKey)}>
                <span className="start-thumb">
                  <Thumb doc={doc} />
                </span>
                <span className="start-ctitle">{t(ex.titleKey)}</span>
                <span className="start-cdesc">{t(ex.descKey)}</span>
              </button>
            ))}
          </div>
        </section>
      </div>
      {menu && <ContextMenu x={menu.x} y={menu.y} label={menuLabel(t('ctx.t.recent'))} entries={menu.items} onClose={() => setMenu(null)} />}
    </div>
  )
}
