import type { MessageKey } from '../../i18n'
import { useT } from '../../i18n/react'
import { Dialog } from './Dialog'
import { SHORTCUTS, getBinding, splitCombo } from '../shortcuts'

/** A key cap is either a literal key or the key of a translated word (Drag, Click, Wheel). */
export type Cap = string | { key: MessageKey }

export const GROUPS: { title: MessageKey; rows: [Cap[], MessageKey][] }[] = [
  {
    title: 'sc.file',
    rows: [
      [['Ctrl', 'N'], 'sc.new'],
      [['Ctrl', 'T'], 'sc.newTab'],
      [['Ctrl', 'W'], 'sc.closeTab'],
      [['Ctrl', 'Shift', 'W'], 'sc.closeAll'],
      [['Ctrl', 'Tab'], 'sc.nextTab'],
      [['Ctrl', 'Shift', 'Tab'], 'sc.prevTab'],
      [['Ctrl', 'O'], 'sc.open'],
      [['Ctrl', 'S'], 'sc.save'],
      [['Ctrl', 'Shift', 'S'], 'sc.saveAs'],
      [['Ctrl', 'Shift', 'C'], 'sc.copyImage'],
      [['Ctrl', 'Shift', 'E'], 'sc.exportOptions'],
    ],
  },
  {
    title: 'sc.tools',
    rows: [
      [['V'], 'sc.select'],
      [['B'], 'sc.editTool'],
      [[{ key: 'sc.drag' }], 'sc.link'],
      [['L'], 'sc.arrowTool'],
      [['P'], 'sc.painter'],
      [['M'], 'sc.markup'],
      [['R'], 'sc.zoomBox'],
      [['K'], 'sc.addMarker'],
      [[{ key: 'sc.drag' }], 'sc.rulerRegion'],
      [['Alt', { key: 'sc.drag' }], 'sc.dimension'],
      [['Ctrl', { key: 'sc.drag' }], 'sc.rangeSelect'],
      [['Esc'], 'sc.deselect'],
      [['Alt', 'Shift', '←', '→'], 'sc.shiftRows'],
    ],
  },
  {
    title: 'sc.selectMove',
    rows: [
      [['←', '→', '↑', '↓'], 'sc.moveSel'],
      [['Shift', '←', '→'], 'sc.extendSel'],
      [['Ctrl', '←', '→'], 'sc.jumpSel'],
      [['Enter'], 'sc.editValue'],
      [['F2'], 'sc.rename'],
      [[{ key: 'sc.dblclick' }], 'sc.editSegment'],
      [['Shift', { key: 'sc.click' }], 'sc.addSegment'],
      [['Alt', { key: 'sc.drag' }], 'sc.dropInsert'],
      [[{ key: 'sc.drag' }], 'sc.moveSegment'],
    ],
  },
  {
    title: 'sc.clipboard',
    rows: [
      [['Ctrl', 'C'], 'sc.copyCells'],
      [['Ctrl', 'X'], 'sc.cutCells'],
      [['Ctrl', 'V'], 'sc.paste'],
      [['Ctrl', 'Shift', 'V'], 'sc.insertPaste'],
      [['Ctrl', 'A'], 'sc.selectAll'],
      [['Ctrl', 'D'], 'sc.duplicateRows'],
      [['Ctrl', 'G'], 'sc.groupRows'],
    ],
  },
  {
    title: 'sc.edit',
    rows: [
      [['Ctrl', 'Z'], 'sc.undo'],
      [['Ctrl', 'Y'], 'sc.redo'],
      [['Del'], 'sc.clearCells'],
      [['Del'], 'sc.deleteItem'],
      [['1', '0', 'X', 'Z'], 'sc.fill'],
      [['I'], 'sc.invert'],
      [['Shift', { key: 'sc.click' }], 'sc.paintX'],
      [['Alt', { key: 'sc.click' }], 'sc.paintZ'],
      [['Ctrl', 'F'], 'sc.find'],
      [['Ctrl', 'Shift', 'J'], 'sc.source'],
    ],
  },
  {
    title: 'sc.markupGroup',
    rows: [
      [['Ctrl', 'D'], 'sc.markupDup'],
      [['Ctrl', 'C', 'V'], 'sc.markupCopy'],
      [['Del'], 'sc.markupDel'],
      [['Shift', { key: 'sc.click' }], 'sc.markupMulti'],
      [['Shift', { key: 'sc.drag' }], 'sc.markupKeep'],
      [['Alt', { key: 'sc.drag' }], 'sc.markupNoSnap'],
      [['←', '→', '↑', '↓'], 'sc.markupNudge'],
    ],
  },
  {
    title: 'sc.view',
    rows: [
      [['Ctrl', '+'], 'sc.zoomIn'],
      [['Ctrl', '-'], 'sc.zoomOut'],
      [['Ctrl', '0'], 'sc.fitWidth'],
      [['Ctrl', '1'], 'sc.actualSize'],
      [['Ctrl', { key: 'sc.wheel' }], 'sc.zoom'],
      [['Ctrl', 'Shift', '0'], 'sc.zoomSelection'],
      [['Ctrl', 'Shift', 'M'], 'sc.overview'],
      [['←', '→'], 'sc.navPan'],
      [['+', '-'], 'sc.navZoom'],
      [['Home', 'End'], 'sc.navEnds'],
      [['Alt', '←', '→'], 'sc.navBack'],
      [['Alt', { key: 'sc.drag' }], 'sc.navBox'],
      [['Alt', { key: 'sc.drag' }], 'sc.rangeNoSnap'],
      [['Space', { key: 'sc.drag' }], 'sc.navDrag'],
      [['?'], 'sc.showShortcuts'],
    ],
  },
]

const BY_KEYS = new Map(SHORTCUTS.map((d) => [d.keys, d.id]))

/** The shortcut id a row stands for when its caps are exactly the default keys of a rebindable shortcut. */
export function rowShortcutId(keys: Cap[]): string | null {
  if (!keys.every((k) => typeof k === 'string')) return null
  const combo = (keys as string[]).join('+').replace('Ctrl++', 'Ctrl+=')
  return BY_KEYS.get(combo) ?? null
}

export function KeyCaps({ keys }: { keys: Cap[] }) {
  const t = useT()
  const id = rowShortcutId(keys)
  const caps: string[] = id ? splitCombo(getBinding(id)) : keys.map((k) => (typeof k === 'string' ? k : t(k.key)))
  if (caps.length === 0) return <span className="sc-keys none">{t('st.sc.none')}</span>
  return (
    <span className="sc-keys">
      {caps.map((text, i) => (
        <kbd key={i}>{text}</kbd>
      ))}
    </span>
  )
}

export function ShortcutSheet({ onClose, onEdit }: { onClose: () => void; onEdit?: () => void }) {
  const t = useT()
  return (
    <Dialog
      title={t('status.shortcuts')}
      width={560}
      onClose={onClose}
      footer={
        onEdit && (
          <>
            <span className="dialog-spacer" />
            <button type="button" className="btn" onClick={onEdit}>
              {t('st.sc.edit')}
            </button>
          </>
        )
      }
    >
      <div className="sc-grid">
        {GROUPS.map((g) => (
          <section key={g.title} className="sc-group">
            <h3>{t(g.title)}</h3>
            {g.rows.map(([keys, label]) => (
              <div key={label} className="sc-row">
                <span>{t(label)}</span>
                <KeyCaps keys={keys} />
              </div>
            ))}
          </section>
        ))}
      </div>
    </Dialog>
  )
}
