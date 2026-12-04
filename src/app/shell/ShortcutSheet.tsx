import type { MessageKey } from '../../i18n'
import { useT } from '../../i18n/react'
import { Dialog } from './Dialog'

/** A key cap is either a literal key or the key of a translated word (Drag, Click, Wheel). */
type Cap = string | { key: MessageKey }

const GROUPS: { title: MessageKey; rows: [Cap[], MessageKey][] }[] = [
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

export function ShortcutSheet({ onClose }: { onClose: () => void }) {
  const t = useT()
  return (
    <Dialog title={t('status.shortcuts')} width={560} onClose={onClose}>
      <div className="sc-grid">
        {GROUPS.map((g) => (
          <section key={g.title} className="sc-group">
            <h3>{t(g.title)}</h3>
            {g.rows.map(([keys, label]) => (
              <div key={label} className="sc-row">
                <span>{t(label)}</span>
                <span className="sc-keys">
                  {keys.map((k) => {
                    const text = typeof k === 'string' ? k : t(k.key)
                    return <kbd key={text}>{text}</kbd>
                  })}
                </span>
              </div>
            ))}
          </section>
        ))}
      </div>
    </Dialog>
  )
}
