# Waveformer user guide

[한국어](ko.md)

Waveformer draws digital timing diagrams. You paint values into cells with the mouse, connect
transitions with arrows, and save the result as WaveJSON that WaveDrom can open.

## Screen

- Top bar: app name, file name (a dot after it means unsaved changes), settings button, window buttons.
- Toolbar: new, open, recent files, save, undo, redo, tools (`Draw`, `Connect`, `Select`), edit unit, transition shape, cycle count, zoom, `+ clock`, image export and copy.
- Wave area: the name column on the left, one row per signal, bus or clock, with a header row for each clock domain. The header row carries the ruler with cycle numbers.
- Status bar: a hint for the current tool and whatever is under the pointer, then a `Shortcuts` button and status chips on the right. The chips show the auto-save time, the gap between the two latest markers, the edit unit, the cycle count, the domain count (when there is more than one) and the arrow count. The unit, cycle and arrow chips are clickable.
- When the window is narrow (below about 1040 px), transition shape, zoom and `+ clock` move into a `...` menu.

## Files

| Action | How |
|---|---|
| New | Ctrl+N |
| Open | Ctrl+O. WaveJSON from Waveformer or WaveDrom, JSON5 syntax included |
| Save | Ctrl+S. The first save asks for a name |
| Save as | Ctrl+Shift+S |
| Undo / redo | Ctrl+Z / Ctrl+Y |
| Recent files | The clock button in the toolbar. Clearing the list is there too |
| Drag and drop | Drop a file on the window to open it. Only `.json`, `.json5` and `.wavejson` open |

If there are unsaved changes, new, open and closing the window show a dialog with `Save`, `Don't save` and `Cancel`. Esc cancels.

Every edit is also kept on this computer automatically. If you close the app and open it again,
you continue where you left off. This is separate from saving a file.

## Drawing signals

Choose the hand tool (H, `Draw` in the toolbar).

- Click a cell to toggle High and Low. Drag across cells to paint the same value.
- Shift+click sets X (unknown). Alt+click sets Z (high impedance). The right-click menu offers the same.
- Press G, or use the `1T` and `½T` buttons, to edit in whole cycles or half cycles.
- The cycle stepper in the toolbar sets how many cycles the diagram has.
- To insert or delete a cycle, right-click a cell or the ruler. See `Insert and delete cycles` below.

### Transition shape

The toolbar has two shapes. Square changes right at the clock edge, like a simulator.
Slanted changes just after the edge, like a datasheet. This only affects the drawing and exported images, not the saved data.

## Buses

Click the `1-bit` badge at the right of a row and choose Bus. Then click or drag cells and type a value.
Enter or Tab moves to the next cell, Esc cancels. With the select tool, double-clicking a cell also opens the value field.
Leaving it empty gives Z, and `x` gives X.

The same popover has a `Display` row: `Original`, `hex`, `dec` or `bin`. Choosing one rewrites the values in that radix.
Values are padded to the width in bits. A `0x` or `0b` prefix is always read in that radix, whatever the row uses.
The popover also sets the width in bits (2 to 1024).

## Rows

- Add a row: in the name column, hover the border between two rows and choose `+ signal`, `+ bus` or `+ clock`.
  A clock row toggles at the domain period. Edit it to make a gated clock.
- Reorder: drag the handle at the left of the name.
- Rename: click the name.
- Color: click the color dot at the left of the name.
- Delete: the trash button in the name column, or right-click the row and choose `Delete row`.
- A domain with no rows shows a placeholder row (`No signals`) with `+ signal` and `+ bus` buttons.

## Clock domains

- Add a domain: toolbar `+ clock`. Each domain has its own header row, where you edit the name and the period in ns.
- Async: hover a clock row and press the trash button. The domain then has no clock and shows only the time grid.
  The clock button in the header row brings it back.

## Range selection and editing

Select a range of cells and edit them together. Use the select tool (S, `Select`) and drag, or hold Ctrl and drag with the draw tool.
A range stays inside one domain and snaps to the edit unit (1T or ½T). With the select tool, Shift+click extends it.

| Action | Key |
|---|---|
| Copy / cut / paste | Ctrl+C / Ctrl+X / Ctrl+V |
| Select all | Ctrl+A (the domain under the pointer, otherwise the first domain) |
| Clear | Del. Signals return to Low, buses to X |
| Fill | 1, 0, X, Z. Buses only take X and Z |
| Invert | I. Swaps High and Low on signals only. X, Z and buses stay |
| Auto-increment | Right-click menu. Counts bus values up by 1 per cycle (per cell in ½T), wrapping at the width |
| Clear the selection | Esc |

Paste starts at the cell under the pointer, or at the top left of the selection when the pointer is elsewhere. The pasted range becomes the new selection.
The copied content lives inside the app, so you can paste it after switching or opening another document. Right-clicking inside a range shows the same actions as a menu.

Each action is one undo step.

## Insert and delete cycles

Right-click a cell or a ruler tick and choose `Insert cycle` or `Delete cycle`. An inserted cycle holds the value just before it.
In the base clock domain the whole diagram grows or shrinks by one cycle, and markers and arrows move with it.
Arrows with an end inside a deleted cycle are removed. The last remaining cycle cannot be deleted.

## Time markers

Click the ruler to place a marker at that time (it snaps to the half-cycle grid of the domain). You can also right-click the ruler and choose `Add marker`, `Delete marker` or `Delete all markers`.
Markers are named A, B, C in the order you place them. There can be up to 8, and two cannot share a time.

- Drag to move a marker. Press Del to delete the selected one.
- Between neighbouring markers the ruler shows the gap, such as `50 ns, 5 cycles`. It hides when there is no room.
- The status bar shows the gap between the two latest markers, such as `A↔B 50 ns, 5 cycles`.
- Markers are stored only in the `waveformer` block, not in the WaveJSON signal data. They are drawn in exported images.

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

## Settings

Open them with the gear button in the top bar (Ctrl+,).

- Display: choose the language, `System`, `한국어` or `English`. System follows the computer's language (Korean if it starts with `ko`, English otherwise). The change applies at once and is remembered.
- Display: choose the theme, `System`, `Dark` or `Light`. System follows Windows. The chosen theme applies on start without a flash.
- New document: the cycle count and base clock period used by New, and the transition shape.
- About: version, license, and the GitHub and blog addresses. In the desktop app clicking an address copies it, in the browser it opens a new tab.

## Shortcut sheet

The `Shortcuts` button in the status bar, or the ? key (F1), opens the list of shortcuts. Esc closes it.

## File format

The file is WaveJSON (`signal`, `edge`) plus a `waveformer` block that keeps the exact document.
Each top-level group in `signal` is one clock domain. See the README for details.
When you open a file that was edited in WaveDrom, Waveformer reads the WaveJSON and keeps the colors of rows with the same name.
