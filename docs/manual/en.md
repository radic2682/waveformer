# Waveformer user guide

[한국어](ko.md)

Waveformer draws digital timing diagrams. You paint values into cells with the mouse, connect
transitions with arrows, and save the result as WaveJSON that WaveDrom can open.

## Screen

- Top bar: the logo (a button that opens the app menu), app name, file tabs (a dot after a name means unsaved changes), settings button, window buttons.
- App menu: click the logo. It holds `New`, `Open…`, `Recent files`, `Export…`, `Copy image`, `Show shortcuts`, `User manual` (opens this guide on GitHub in your browser), a light or dark switch, `Check for updates`, `Settings` and `About`. The shortcuts shown are your current ones. Arrow keys move, Home and End jump, Esc closes.
- Toolbar: new, open, recent files, save, undo, redo, tools (`Select`, `Edit` with its `Draw values`, `Arrow`, `Copy format` and `Gap` modes, `Markup`), transition shape, the cycle count (`-`, a number field, `+`), `Fit`, zoom box and overview, view mode, `+ clock`, image export and copy. `Fit` stays on (highlighted) and refits whenever the window, a pane or the name column changes size, until you zoom another way.
- Wave area: the name column on the left, one row per signal, bus or clock, with a header row for each clock domain. The header row carries the ruler with cycle numbers.
- Status bar: a hint for the current tool and whatever is under the pointer, then a `Shortcuts` button and status chips on the right. The chips show the auto-save time, the gap between the two latest markers, the domain count (when there is more than one) and the arrow count. At the right end are the view size controls: a row height slider (hover for the value in px; choosing Settings > Editing > row height resets it to a preset) and the zoom (`-`, a slider on a log scale that stays fine near the usual size, `+`, and the percentage, which resets to 100%). Narrow windows hide the auto-save and marker chips first. The domain header row holds each domain's period. The bar under the toolbar only shows format controls for the chosen cells or rows.
- When the window is narrow (below about 1040 px), transition shape, the cycle count, `Fit`, zoom and `+ clock` move into a `...` menu one group at a time.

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

Choose the `Edit` tool (B) in the toolbar. `Draw values` at the start of the second row must be on.

- Click a cell to toggle High and Low. Drag across cells to paint the same value.
- Shift+click sets X (unknown). Alt+click sets Z (high impedance). The right-click menu offers the same.
- Editing always works in whole cycles. Older files that use half-cycle cells still open and draw as saved.
- The cycle count in the toolbar sets how many cycles the diagram has. A dump has no cycle count.
- To insert or delete a cycle, right-click a cell or the ruler. See `Insert and delete cycles` below.

### Transition shape

The toolbar has two shapes. Square changes right at the clock edge, like a simulator.
Slanted changes just after the edge, like a datasheet. This only affects the drawing and exported images, not the saved data.

## Buses

Click the `1bit` badge at the right of a row and choose Bus. Then click or drag cells and type a value.
Enter or Tab moves to the next cell, Esc cancels. With the select tool, double-clicking a cell also opens the value field.
Leaving it empty gives Z, and `x` gives X.

Neighbouring segments with the same value are not merged. Typing the same value into the next segment keeps it as its own box, with a transition drawn between the two.
`Split segment` (right-click menu, format bar) cuts a segment in two at the cursor cell, and `Merge segments` joins segments with the same value into one.

The same popover has a `Display` row: `Original`, `hex`, `dec` or `bin`. Choosing one rewrites the values in that radix.
Values are padded to the width in bits. A `0x` or `0b` prefix is always read in that radix, whatever the row uses.
The popover also sets the width in bits (2 to 1024).

## Rows

- Add a row: in the name column, hover the border between two rows. A line with a round `+` appears; click it and choose `Signal`, `Bus`, `Text`, `Clock` or `Divider`. The row goes in at that border. At the end of a domain, `+ Signal` adds a signal and its caret menu holds `Bus`, `Text`, `Clock` and `Divider`.
  A clock row toggles at the domain period. Edit it to make a gated clock.
- Reorder: drag the handle at the left of the name.
- Rename: click the name.
- Color: click the color dot at the left of the name.
- Delete: the trash button in the name column, or right-click the row and choose `Delete row`.
- Shift: move a row sideways without changing its values. Right-click the row and choose `Shift left`, `Shift right` or `Reset shift`, press Alt+Shift+Left or Alt+Shift+Right on the chosen rows (half a cycle each), or type a number such as `0.25` in the `Shift` field of the format bar. A shift of `+0.5T` moves the row half a cycle to the right. Several chosen rows shift together, and each change is one undo step. WaveJSON stores it as the WaveDrom `phase` of the signal, with the opposite sign because WaveDrom moves the wave left for a positive phase.
- A domain with no rows shows a placeholder row (`No signals`) with `+ signal` and `+ bus` buttons.

## Clock domains

- Add a domain: toolbar `+ clock`. Each domain has its own header row with the name, the period and the frequency, for example `clk_b  500 ns ▾  ·  2 MHz`.
- Period: type a number and pick a unit (`ps`, `ns`, `µs`, `ms`, `s`) from the menu, or type the unit yourself (`2.5us`, `100 MHz`). Picking a unit keeps the period and only changes how it is shown (500 ns becomes 0.5 µs). The frequency box is editable too: typing `2 MHz` sets the period. The document keeps ns; the unit you picked last is remembered for each domain.
- An async domain shows its grid step with units and no frequency. The clock row shows only the clock icon.
- Async: hover a clock row and press the trash button. The domain then has no clock and shows only the time grid.
  The clock button in the header row brings it back.

## Range selection and editing

Select a range of cells and edit them together. Use the select tool (S, `Select`) and drag, or hold Ctrl and drag with the Edit tool.
A range stays inside one domain and snaps to whole cycles. With the select tool, Shift+click extends it.

| Action | Key |
|---|---|
| Copy / cut / paste | Ctrl+C / Ctrl+X / Ctrl+V |
| Select all | Ctrl+A (the domain under the pointer, otherwise the first domain) |
| Clear | Del. Signals return to Low, buses to X |
| Fill | 1, 0, X, Z. Buses only take X and Z |
| Invert | I. Swaps High and Low on signals only. X, Z and buses stay |
| Auto-increment | Right-click menu. Counts bus values up by 1 per cycle (per cell for half-cycle cells), wrapping at the width |
| Clear the selection | Esc |

Paste starts at the cell under the pointer, or at the top left of the selection when the pointer is elsewhere. The pasted range becomes the new selection.
The copied content lives inside the app, so you can paste it after switching or opening another document. Right-clicking inside a range shows the same actions as a menu.

Each action is one undo step.

## Insert and delete cycles

Right-click a cell or a ruler tick and choose `Insert cycle` or `Delete cycle`. An inserted cycle holds the value just before it.
In the base clock domain the whole diagram grows or shrinks by one cycle, and markers and arrows move with it.
Arrows with an end inside a deleted cycle are removed. The last remaining cycle cannot be deleted.

## Dividers

A divider is a full-width separator row between signals, or at the end of a domain to separate it from the next. Styles are solid, dashed, dotted, thick, double, blank (a spacer) and title (a section label with a line). Each has a colour and a small, normal or large height.

- Hover the border between two rows, click the round `+` and choose `Divider`, or right-click a row and choose `Add divider above` or `Add divider below`. A new divider is solid. Right-click a divider to pick another style from a list that previews each line, with a check on the current one, or use the format bar.
- A divider is thin, but its hover and click area is at least 24 px tall in both the name column and the wave area. Hover shows the drag handle on the left and the delete button on the right. A blank divider shows a faint dashed outline while hovered or chosen.
- Select a divider (click its name column) to set style, colour, height and title text in the format bar.
- A divider has no cells. Drawing, selecting, arrows and markup skip it. You can drag it to reorder, copy and paste it, delete it and undo.
- WaveJSON stores it as the WaveDrom spacer `{}`. The full divider stays in the `waveformer` block. A plain WaveDrom `{}` opens as a blank divider.

## Gaps

A gap is the double wavy line for skipped time. Right-click a cell and choose `Add gap (row)` or `Add gap (domain)`, or press `Gap` in the second row and then a cycle boundary (hold Shift to cut the whole domain).

- Click a gap to select it. Drag it along the row to move it; it snaps to cycle boundaries.
- Press Del, or right-click it and choose `Delete gap (row)` or `Delete gap (domain)`, to remove it.
- Each move or delete is one undo step.

## Time markers

Click the ruler to place a marker at that time (it snaps to the half-cycle grid of the domain). You can also right-click the ruler and choose `Add marker`, `Delete marker` or `Delete all markers`.
Markers are named A, B, C in the order you place them. There can be up to 26 (A to Z), and two cannot share a time.

- Drag to move a marker. Press Del to delete the selected one.
- Between neighbouring markers the ruler shows the gap, such as `50 ns, 5 cycles`. It hides when there is no room.
- The status bar shows the gap between the two latest markers, such as `A↔B 50 ns, 5 cycles`.
- Markers are stored only in the `waveformer` block, not in the WaveJSON signal data. They are drawn in exported images.

## Arrows

Arrows connect one transition to another, also between different clock domains.

1. Choose `Edit` (B) in the toolbar and then `Arrow` (L) in the second row. In this mode clicking a cell paints nothing, and every transition shows a snap point.
2. Drag from a transition to another transition.

In `Draw values` you can also drag from a transition to another one to make an arrow.

Select an arrow by clicking it or its label. A selected arrow has handles:

- Double-click the label to edit its text. Enter keeps it, Esc cancels.
- Drag the label to move it along or off the arrow. This works over the ruler and between clock domains too.
- Drag the round handle at the middle of the arrow to bend it. Double-click the handle to make it straight again. Right-click switches between curved and straight.
- Drag either end to attach it to another transition. It snaps like a new arrow.

An arrow between neighbouring rows is bowed sideways by default, so its head and label stay clear of the line. Each change is one undo step. Select an arrow and press Del to delete it. Esc clears the selection.

The bend and the label position are saved in the `waveformer` block. The WaveDrom `edge` entry stays a plain arrow.

## Markup

Markup is for drawing on top of the waveform: circle a glitch, point at an edge, bracket a time window, leave a note. It never changes the waveform. Choose `Markup` in the toolbar (M).

- The palette offers select, pen, highlighter, eraser, rectangle, rounded rectangle, ellipse, line, arrow, text box and range bracket. Drag to draw. A text box takes a click (type, Enter to finish); drag instead to give it a pointer to what it talks about. A range bracket takes a drag from one cycle to another and then a label.
- The second palette row follows the selection: color, line width, solid, dashed or dotted, fill (none, tint, solid), opacity, font size and arrowheads. With nothing selected it sets the style of the next shape. Drag the grip on the left of the palette to move it out of the way.
- Click a shape to select it, Shift+click to add more, or drag on empty space to select the shapes inside a box. Drag a shape to move it, drag a handle to resize. Arrow keys nudge the selection (Shift for 10 px), Ctrl+D duplicates, Ctrl+C and Ctrl+V copy and paste, Del deletes. Right-click a shape for colors, line style, fill, order (to front, to back) and delete. Every move, resize or style change is one undo step.
- Shapes snap to cycle edges and to the top, middle and bottom of rows. The magnet button turns snapping off; holding Alt turns it off while you draw. Shift keeps a rectangle square and a line at 45 degrees.
- Markup stays in place when you zoom, scroll or insert rows, and is visible in every tool. It can only be edited in markup mode, and it never gets in the way of editing cells.
- Copying a range of cells (Ctrl+C) takes the markup that lies inside it, and Ctrl+V pastes it relative to the paste position. Copying whole rows takes the markup anchored to them.
- The image export and `Copy` include markup by default. Turn it off with `Include markup` in the export window; the choice is remembered.
- Markup is saved in the file (the `waveformer` block) and an AI assistant connected through MCP can read and draw it.

## Zoom and long diagrams

A diagram can be up to 100,000 cycles long. Only the part on screen is drawn, so even very long diagrams open, scroll and edit quickly.
Zoomed far out, each row is summarized: a long run of one value is one line, activity is a dense band, and bus values are left out.

- Ctrl+wheel zooms around the pointer. Ctrl+= and Ctrl+- zoom in and out, Ctrl+0 fits the whole diagram, Ctrl+1 is the default size.
- Wheel and Shift+wheel scroll sideways (when the diagram fits vertically the plain wheel does).
- Middle-drag, or Space and drag, moves the view. Alt and drag draws a zoom box; Alt and click still paints Z.
- Left and right arrows move the view, + and - zoom, Home and End jump to the start and end. Alt+left and Alt+right go back and forward through earlier views.
- Ctrl+Shift+0 zooms to the selected range.
- There is no fixed zoom range: zoom out until the whole diagram is a few pixels wide, or in until one cycle is millions of pixels wide. Only very long diagrams stop earlier, so that the drawing stays exact.
- The range of the screen is shown as "Cycles 1,207–4,185, 29.8 µs".

### Overview

The overview strip under the waves shows the whole diagram in miniature: each row as an activity bar, time markers as lines, and a rectangle for what the screen shows.
Click to jump there. Drag the rectangle to move. Drag its edges to zoom. The wheel zooms.
The toolbar button (Ctrl+Shift+M) turns it on or off and the choice is remembered. By default it appears for diagrams of 200 cycles or more, as a thin strip at its smallest height. Drag its top edge to make it taller; the height is remembered.

## Images

`Image` in the toolbar saves PNG or SVG. `Copy` (Ctrl+Shift+C) puts a PNG on the clipboard.
The button with the palette icon left of `Copy` picks the image theme (its tooltip says which one is on). Copy and Export both start with it, and the Export window can still change the theme for one export. The same choice is in Settings > Editing.
For a long diagram the export starts with the cycles on screen (use `Visible part` in the export window to set it again), and the window warns when the image would be huge.

## Settings

Open them with the gear button in the top bar (Ctrl+,). Pick a section in the list on the left. Changes apply at once and there is no Save button. Esc or a click outside closes the window. In a narrow window the section list becomes one row on top.

- Appearance: theme (`System`, `Dark`, `Light`), language (`System`, `한국어`, `English`) and a preview of the row colors. System theme follows Windows and system language follows the computer.
- New documents: cycle count, clock period, transition shape and name column width used by New.
- Editing: row height, overview (`Auto`, `Always show`, `Hide`) and the image theme (the default for Copy and Export).
- Shortcuts: see below.
- External AI: switch the built-in MCP server on or off and manage the port, connect commands and token. Desktop app only.
- Updates: current version, last check time, `Check for updates`, the auto-check switch and the release notes of each version. The notes are bundled with the app, so they work offline. `About` opens a small window with the version, license, and the GitHub and blog addresses. The Updates section is desktop only.
- Data: how the draft is kept, the default save folder, clearing the recent files list and resetting all settings. Clearing and resetting ask once more. Documents and the draft are not touched.

### Changing shortcuts

`Settings > Shortcuts` rebinds the file, tool, edit and view shortcuts. The `Edit shortcuts` button of the shortcut sheet (? key) opens it too.

- Click a key cell and press the new keys. Esc cancels and Backspace clears.
- The tool keys (V, B, P, M, R, K) and I can be a single letter. All others must be a chord with Ctrl. Alt is used by drag actions and cannot be assigned.
- A key that is already taken tells you who uses it and offers `Swap`.
- Keys the editor itself needs cannot be assigned: arrows, Enter, Esc, Del, F2, Home, End, Space, 0, 1, X, Z, + and -.
- Each row has `Reset`, the top has `Reset all`, and `Find shortcut` filters by name or keys.
- Fixed shortcuts such as mouse actions and arrow keys are listed below as read-only rows.
- Menus and tooltips show the keys you set.

## Shortcut sheet

The `Shortcuts` button in the status bar, or the ? key (F1), opens the list of shortcuts with the keys currently set. Its `Edit shortcuts` button opens the Shortcuts section of Settings. Esc closes it.

## Repeat syntax

A wave string can repeat with `*N`, so long signals stay short. It works in the WaveJSON source pane, in pattern fill, and for AI tools.

| Text | Meaning |
|---|---|
| `p*4156` | 4156 clock pulses |
| `0*100` | 100 low cycles |
| `(01)*8` | `01` eight times |
| `(=..)*3` | `=..` three times (bus values: one value for all, or one per `=` after repeating) |
| `((01)*2 1)*3` | groups can nest |

The diagram gets as long as the repeats need. A space ends a count: `0*3 1` is three 0s and a 1. Mistakes show a message with the character position
(`*` with nothing before it, no count, count 0, unmatched parentheses). The source pane writes long waves with repeats too (`p.*4155`).
Saved WaveJSON files use the plain WaveDrom form, because WaveDrom has no repeat syntax; long rows in the `waveformer` block are stored as runs, so files stay small.

## File format

The file is WaveJSON (`signal`, `edge`) plus a `waveformer` block that keeps the exact document.
Each top-level group in `signal` is one clock domain. See the README for details.
When you open a file that was edited in WaveDrom, Waveformer reads the WaveJSON and keeps the colors of rows with the same name.
