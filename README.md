# Waveformer

[한국어](README.ko.md)

Draw digital timing diagrams with the mouse, the way you see them in a Verilog simulator,
and open large VCD dumps in the same view.
Files are saved as WaveJSON, so WaveDrom opens them as they are.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/editor-dark-en.png">
  <img alt="Waveformer editor with a handshake diagram" src="docs/images/editor-light-en.png">
</picture>

More about the app: [sunhong.dev/en/apps/waveformer](https://sunhong.dev/en/apps/waveformer/)

## Features

- Draw signals by clicking or dragging cells: high, low, X, Z, and bus values.
- Several clock domains, each with its own period. A domain can also be async (time grid only, no clock).
- Rows are signals, buses, or clocks. Reorder them by dragging. Dividers (solid, dashed, dotted, thick, double, blank or titled) separate groups of rows and domains. A row can be shifted sideways by any number of cycles.
- Arrows between transitions, also across clock domains, with labels and straight or curved shapes.
- Square or slanted transitions (simulator style or datasheet style).
- Group rows, add timing annotations (setup, hold and other spans), fill patterns, and edit many rows at once.
- Export to PNG or SVG in document, screen or dark style, or copy a PNG to the clipboard.
- Open large VCD dumps (hundreds of MB) in the same view as diagrams. Pick signals from a tree, set the radix per row, and turn the window on screen into an editable diagram with one toggle.
- Regions and markers: drag on the ruler for a region, click for a marker, and see the time between them. Zoom-box mode (R) zooms to the range you drag across.
- Zoomed far out, very short pulses stay visible, dense bursts become an activity band, and the overview shows the whole file.
- Markup on top of the waves: pen, highlighter, boxes, text, arrows and span brackets. It never changes the waveform and is included in exported images.
- Tabs, find, a WaveJSON source pane, and a start screen with examples.
- A built-in MCP server: AI assistants such as Claude Code can draw, edit, export and check diagrams in the open app, with every change undoable.
- Undo and redo, zoom, light and dark theme, Korean and English UI, automatic updates.
- Your work is kept on this computer while you edit, so closing the app does not lose it.
- Opens plain WaveDrom files (JSON5 syntax too).

| | |
|---|---|
| ![A VCD dump with two regions and a marker](docs/images/vcd-en.png) | ![Markup on a diagram](docs/images/markup-en.png) |
| VCD dump with regions and a marker | Markup: circles, highlights, notes, brackets |
| ![Two clock domains with a cross-domain arrow](docs/images/clock-domains-en.png) | ![A 120 ms dump zoomed out with the overview](docs/images/zoomed-out-en.png) |
| Two clock domains, a cross-domain arrow, setup and hold | 120 ms zoomed out, with short pulses, X/Z and the overview |

## Install

Download the installer from the [releases page](https://github.com/radic2682/waveformer/releases) (Windows).

## Build from source

You need Node.js 22 or newer, the Rust stable toolchain, and the
[Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/).

```bash
npm install
npm run tauri dev     # desktop app (Vite on http://localhost:5175)
npm run dev           # browser preview (saving falls back to a download)
npm test              # unit tests
npm run typecheck
npx tauri build       # installer (NSIS)
```

## Usage

| Action | How |
|---|---|
| Toggle high/low | Edit tool (B), click a cell. Drag to paint the same value |
| X / Z | Shift+click / Alt+click, or the right-click menu |
| Transition shape | Square (default, changes right at the edge, like a simulator) / slanted (changes just after the edge, like a datasheet). Affects the drawing and exported images only |
| Bus values | Row badge `1-bit` on the right, choose Bus. Click or drag cells to enter a value, Enter moves to the next cell. The same popover sets the display radix (original, hex, dec, bin) and the width |
| Select a range | Select tool (S) and drag, or Ctrl+drag with the Edit tool. With the select tool, Shift+click extends it. Esc clears it |
| Copy, cut, paste | Ctrl+C / Ctrl+X / Ctrl+V on a range. Paste starts at the cell under the pointer |
| Fill, invert, clear | 1, 0, X, Z fill the range. I inverts High and Low. Del clears. Auto-increment for bus values is in the right-click menu |
| Insert / delete a cycle | Right-click a cell or the ruler. In the base domain markers and arrows move with the change |
| Time markers | Click the ruler to add one (K adds one at the pointer), drag to move, Del to delete, double-click or F2 to rename. The gap between markers shows on the ruler and in the status bar. Up to 26, saved only in the `waveformer` block |
| Regions | Drag on the ruler. Drag a region to move it or its edges to resize; it snaps to the grid and other edges (Alt turns snapping off) |
| Zoom box | R or the toolbar toggle, then drag across the waves. Esc ends it |
| Markup | Markup (M) in the toolbar: pen, highlighter, shapes, text, arrows, span brackets |
| Arrows | Edit tool, Arrow mode (L): drag from a transition to another transition. Works across clock domains. In Draw values the same drag works too |
| Edit an arrow | Double-click: label. Drag the label to move it, the round handle to bend it (double-click it to straighten), an end to attach it elsewhere. Right-click: curved or straight. Del: delete |
| Add a row | In the name column, hover the border between rows and click the round `+`: signal, bus, text, clock or divider. `+ Signal` at the end of a domain adds a signal, its caret has the rest (a clock toggles at the domain period; edit it to make a gated clock) |
| Reorder rows | Drag the handle at the left of the name |
| Clock domain | Toolbar `+ clock`. Edit name, period (with units such as `2.5us`) and frequency in the header row |
| Async | Hover a clock row and use the trash button: a domain without a clock (time grid only). The clock button in the header row restores it |
| Zoom | Ctrl+wheel, Ctrl+= / Ctrl+- / Ctrl+0 |
| Image | `Image` saves PNG/SVG, `Copy` (Ctrl+Shift+C) copies a PNG |
| Settings | Gear button (Ctrl+,): language (system, Korean, English), theme (system, dark, light), defaults for new documents, about |
| Shortcuts | `Shortcuts` in the status bar, or ? |
| Recent files, drop | Clock button in the toolbar. Dropping a `.json`, `.json5` or `.wavejson` file on the window opens it |
| Unsaved changes | New, open and closing the window ask: Save, Don't save, Cancel |
| Auto-save | Every edit is kept on this computer; reopening the app continues where you left off (saving a file is separate) |
| Files | Ctrl+N / Ctrl+O / Ctrl+S / Ctrl+Shift+S, undo Ctrl+Z / Ctrl+Y |

The full guide is in [docs/manual/en.md](docs/manual/en.md) ([한국어](docs/manual/ko.md)).

## File format

```jsonc
{
  "signal": [ ["clk", {"name":"clk","wave":"p..."}, {"name":"req","wave":"01.0","node":".a.."}] ],
  "edge": ["a~>b"],
  "waveformer": { "version": 1, "doc": { /* the original document: colors, exact clock periods, ... */ } }
}
```

- Each top-level group is one clock domain.
- On open, if `signal` and `edge` match what `waveformer.doc` would produce, the original is restored as it was.
  If the file was edited in WaveDrom, the WaveJSON is parsed instead, and rows with the same name keep their colors.
- Plain WaveDrom files (JSON5 syntax included) open as well.

## Working with AI assistants (MCP)

The app has a built-in MCP server. Claude Code and other MCP clients can do everything you can do in the app, on the documents you have open: draw and edit diagrams, open and save files, export images, drive the VCD viewer, and render a PNG to check their work. Every AI edit is one undo step, and a small badge lists what the AI changed with an "Undo all" button.

1. Settings → **Connect external AI** → turn it on. It listens on `127.0.0.1:47831` only and needs a token.
2. Copy the command shown there and run it once:

   ```sh
   claude mcp add --transport http waveformer http://127.0.0.1:47831/mcp --header "Authorization: Bearer <token>"
   ```

   Settings also has a JSON snippet for clients configured by file, and a `waveformer.exe --mcp` line for clients that only speak stdio.

For scripts without the app, `mcp/` holds a standalone Node server (`waveformer-mcp`) that works on `.wavejson` files. See [docs/mcp.md](docs/mcp.md) ([한국어](docs/mcp.ko.md)) for the tool reference and the wave string syntax, and [docs/design/mcp-in-app.md](docs/design/mcp-in-app.md) for how the built-in server works.

## Project structure

- `mcp/`: the MCP server (tools, wave string parser, rendering); reuses `src/core/`
- `src/core/`: pure logic. Document model (`model.ts`), layout and wave shapes (`geometry.ts`), WaveJSON conversion (`wavedrom.ts`)
- `src/app/`: React UI. `WaveLayers.tsx` draws for both the screen and image export
- `src/bridge/`: Tauri access (window, dialogs, files), with fallbacks in the browser
- `src-tauri/`: the Tauri 2 shell (Rust)
- `scripts/drive*.mjs`: dev scripts that drive Edge/WebView2 and take screenshots
- `scripts/release-*.mjs`: release build, scan and updater manifest

## License

[MIT](LICENSE)
