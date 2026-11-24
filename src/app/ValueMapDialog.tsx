/**
 * Editor for value name maps: create and edit maps, paste a "value name" list, and choose which bus rows use
 * each map. It works on a copy and hands the whole result back on 적용, so one undo step covers it. The same
 * dialog serves editor tabs (maps live in the document) and VCD tabs (maps live in the view session).
 */
import { Plus, Trash } from '@phosphor-icons/react'
import { useMemo, useState } from 'react'
import type { ValueMap } from '../core/model'
import { newId } from '../core/model'
import { formatMapList, parseMapList } from '../core/valuemap'
import { useT } from '../i18n/react'
import { Dialog } from './shell/Dialog'

export interface MapRow {
  id: string
  name: string
  mapId: string | null
}

export interface ValueMapDialogProps {
  maps: ValueMap[]
  /** the bus rows that can take a map */
  rows: MapRow[]
  /** map to show first */
  initialId?: string | null
  /** called with the edited maps and, for every row, the map it ends up with */
  onApply: (maps: ValueMap[], assign: Record<string, string | null>) => void
  onClose: () => void
}

interface Draft {
  id: string
  name: string
  text: string
}

export function ValueMapDialog({ maps, rows, initialId, onApply, onClose }: ValueMapDialogProps) {
  const t = useT()
  const [drafts, setDrafts] = useState<Draft[]>(() => maps.map((m) => ({ id: m.id, name: m.name, text: formatMapList(m) })))
  const [assign, setAssign] = useState<Record<string, string | null>>(() => Object.fromEntries(rows.map((r) => [r.id, r.mapId])))
  const [sel, setSel] = useState<string | null>(initialId && maps.some((m) => m.id === initialId) ? initialId : (maps[0]?.id ?? null))
  const cur = drafts.find((d) => d.id === sel) ?? null
  const parsed = useMemo(() => (cur ? parseMapList(cur.text) : null), [cur])
  const patch = (id: string, p: Partial<Draft>) => setDrafts((ds) => ds.map((d) => (d.id === id ? { ...d, ...p } : d)))
  const add = () => {
    const id = newId('vm')
    const used = new Set(drafts.map((d) => d.name))
    let n = drafts.length + 1
    while (used.has(`${t('vm.defaultName')} ${n}`)) n += 1
    setDrafts((ds) => [...ds, { id, name: `${t('vm.defaultName')} ${n}`, text: '' }])
    setSel(id)
  }
  const remove = (id: string) => {
    const rest = drafts.filter((d) => d.id !== id)
    setDrafts(rest)
    setAssign((a) => Object.fromEntries(Object.entries(a).map(([k, v]) => [k, v === id ? null : v])))
    setSel(rest[0]?.id ?? null)
  }
  const apply = () => {
    const out: ValueMap[] = drafts.map((d) => ({ id: d.id, name: d.name.trim() || t('vm.defaultName'), entries: parseMapList(d.text).entries }))
    onApply(out, assign)
  }
  const count = (id: string) => Object.values(assign).filter((v) => v === id).length

  return (
    <Dialog
      title={t('vm.title')}
      onClose={onClose}
      width={640}
      footer={
        <>
          <span className="dialog-spacer" />
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn primary" onClick={apply}>
            {t('vm.apply')}
          </button>
        </>
      }
    >
      <div className="vm-body">
        <div className="vm-list" role="listbox" aria-label={t('vm.title')}>
          {drafts.map((d) => (
            <button key={d.id} type="button" role="option" aria-selected={d.id === sel} className={`vm-item${d.id === sel ? ' on' : ''}`} onClick={() => setSel(d.id)}>
              <span>{d.name}</span>
              <span className="vm-count">{count(d.id)}</span>
            </button>
          ))}
          <button type="button" className="vm-item" onClick={add}>
            <span>
              <Plus size={13} weight="bold" /> {t('vm.new')}
            </span>
          </button>
        </div>
        {cur ? (
          <div className="vm-edit">
            <label>
              {t('vm.name')}
              <input value={cur.name} spellCheck={false} onChange={(e) => patch(cur.id, { name: e.target.value })} />
            </label>
            <label>
              {t('vm.entries')}
              <textarea value={cur.text} spellCheck={false} placeholder={t('vm.placeholder')} onChange={(e) => patch(cur.id, { text: e.target.value })} />
            </label>
            <div className="vm-note">{parsed && parsed.bad > 0 ? t('vm.bad', { n: parsed.bad }) : t('vm.hint', { n: parsed?.entries.length ?? 0 })}</div>
            <div>
              <div className="vm-note">{t('vm.rows')}</div>
              <div className="vm-rows">
                {rows.length === 0 ? <span className="vm-note">{t('vm.noRows')}</span> : null}
                {rows.map((r) => (
                  <button key={r.id} type="button" className={`vm-chip${assign[r.id] === cur.id ? ' on' : ''}`} aria-pressed={assign[r.id] === cur.id} onClick={() => setAssign((a) => ({ ...a, [r.id]: a[r.id] === cur.id ? null : cur.id }))}>
                    {r.name}
                  </button>
                ))}
              </div>
            </div>
            <div className="vm-actions">
              <button type="button" className="btn sm" onClick={() => remove(cur.id)}>
                <Trash size={13} /> {t('vm.delete')}
              </button>
            </div>
          </div>
        ) : (
          <div className="vm-edit">
            <div className="vm-note">{t('vm.empty')}</div>
          </div>
        )}
      </div>
    </Dialog>
  )
}
