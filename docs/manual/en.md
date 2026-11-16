# Waveformer user guide

[한국어](ko.md)

Waveformer draws digital timing diagrams. You paint values into cells with the mouse, connect
transitions with arrows, and save the result as WaveJSON that WaveDrom can open.

## Screen

- Top bar: app name, file name (a dot after it means unsaved changes), theme button, window buttons.
- Toolbar: new, open, save, undo, redo, tools, edit unit, transition shape, cycle count, zoom, `+ clock`, image export and copy.
- Wave area: the name column on the left, one row per signal, bus or clock, with a header row for each clock domain.
- Status chip: shows that your work is kept on this computer.

## Files

| Action | How |
|---|---|
| New | Ctrl+N |
| Open | Ctrl+O. WaveJSON from Waveformer or WaveDrom, JSON5 syntax included |
| Save | Ctrl+S. The first save asks for a name |
| Save as | Ctrl+Shift+S |
| Undo / redo | Ctrl+Z / Ctrl+Y |

If there are unsaved changes, new and open ask before discarding them.

Every edit is also kept on this computer automatically. If you close the app and open it again,
you continue where you left off. This is separate from saving a file.

## Drawing signals

Choose the hand tool (H, `Draw` in the toolbar).

- Click a cell to toggle High and Low. Drag across cells to paint the same value.
- Shift+click sets X (unknown). Alt+click sets Z (high impedance). The right-click menu offers the same.
- Press G, or use the `1T` and `½T` buttons, to edit in whole cycles or half cycles.
- The cycle stepper in the toolbar sets how many cycles the diagram has.

### Transition shape

The toolbar has two shapes. Square changes right at the clock edge, like a simulator.
Slanted changes just after the edge, like a datasheet. This only affects the drawing and exported images, not the saved data.

## Buses

Click the `1b` badge at the right of a row and choose Bus. Then click or drag cells and type a value.
Enter moves to the next cell, Esc cancels.

## Rows

- Add a row: in the name column, hover the border between two rows and choose `+ signal`, `+ bus` or `+ clock`.
  A clock row toggles at the domain period. Edit it to make a gated clock.
- Reorder: drag the handle at the left of the name.
- Rename: double-click the name.
- Delete: right-click the row and choose delete row.

## Clock domains

- Add a domain: toolbar `+ clock`. Each domain has its own header row, where you edit the name and the period in ns.
- Async: hover a clock row and press the trash button. The domain then has no clock and shows only the time grid.
  The clock button in the header row brings it back.

## Arrows

Arrows connect one transition to another, also between different clock domains.

1. Choose the point tool (P, `Connect` in the toolbar).
2. Drag from a transition to another transition.

Double-click an arrow to edit its label. Right-click it to switch between curved and straight. Select it and press Del to delete.
Esc clears the selection. H returns to the hand tool.

## Zoom

Ctrl+wheel zooms around the pointer. Ctrl+= and Ctrl+- zoom in and out, Ctrl+0 resets. When the diagram fits vertically,
the mouse wheel scrolls sideways.

## Images

`Image` in the toolbar saves PNG or SVG. `Copy` (Ctrl+Shift+C) puts a PNG on the clipboard.

## Theme

The theme button in the top bar cycles through system, light and dark.

## File format

The file is WaveJSON (`signal`, `edge`) plus a `waveformer` block that keeps the exact document.
Each top-level group in `signal` is one clock domain. See the README for details.
When you open a file that was edited in WaveDrom, Waveformer reads the WaveJSON and keeps the colors of rows with the same name.
