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
      [['H'], 'sc.draw'],
      [['P'], 'sc.link'],
      [['Alt', { key: 'sc.drag' }], 'sc.dimension'],
      [['S'], 'sc.select'],
      [['Ctrl', { key: 'sc.drag' }], 'sc.rangeSelect'],
      [['G'], 'sc.step'],
      [['Esc'], 'sc.deselect'],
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
      [['Space', { key: 'sc.drag' }], 'sc.navDrag'],
      [['?'], 'sc.showShortcuts'],
    ],
  },
  {
    title: 'sc.edit',
    rows: [
      [['Ctrl', 'Z'], 'sc.undo'],
      [['Ctrl', 'Y'], 'sc.redo'],
      [['Del'], 'sc.deleteItem'],
      [['Shift', { key: 'sc.click' }], 'sc.paintX'],
      [['Alt', { key: 'sc.click' }], 'sc.paintZ'],
      [['Ctrl', 'C'], 'sc.copyCells'],
      [['Ctrl', 'X'], 'sc.cutCells'],
      [['Ctrl', 'V'], 'sc.paste'],
      [['Ctrl', 'A'], 'sc.selectAll'],
      [['Ctrl', 'D'], 'sc.duplicateRows'],
      [['Ctrl', 'F'], 'sc.find'],
      [['Ctrl', 'Shift', 'J'], 'sc.source'],
      [['1', '0', 'X', 'Z'], 'sc.fill'],
      [['I'], 'sc.invert'],
      [['Del'], 'sc.clearCells'],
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
