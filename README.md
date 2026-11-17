# Waveformer

[한국어](README.ko.md)

Draw digital timing diagrams with the mouse, the way you see them in a Verilog simulator.
Files are saved as WaveJSON, so WaveDrom opens them as they are.

<!-- Screenshot: docs/images/waveformer.png -->
![Waveformer](docs/images/waveformer.png)

## Features

- Draw signals by clicking or dragging cells: high, low, X, Z, and bus values.
- Edit in whole cycles (1T) or half cycles (½T).
- Several clock domains, each with its own period. A domain can also be async (time grid only, no clock).
- Rows are signals, buses, or clocks. Reorder them by dragging.
- Arrows between transitions, also across clock domains, with labels and straight or curved shapes.
- Square or slanted transitions (simulator style or datasheet style).
- Group rows, add timing annotations (setup, hold and other spans), fill patterns, and edit many rows at once.
- Export to PNG or SVG in document, screen or dark style, or copy a PNG to the clipboard.
- Open large VCD dumps (hundreds of MB) in a fast viewer. Highlight regions, drop markers, and bring a time range into an editable diagram.
- Tabs, find, a WaveJSON source pane, and a start screen with examples.
- Undo and redo, zoom, light and dark theme, Korean and English UI, automatic updates.
- Your work is kept on this computer while you edit, so closing the app does not lose it.
- Opens plain WaveDrom files (JSON5 syntax too).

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
| Toggle high/low | Hand tool (H), click a cell. Drag to paint the same value |
| X / Z | Shift+click / Alt+click, or the right-click menu |
| Edit unit | 1T (one cycle) / ½T (half cycle), switch with G |
| Transition shape | Square (default, changes right at the edge, like a simulator) / slanted (changes just after the edge, like a datasheet). Affects the drawing and exported images only |
| Bus values | Row badge `1-bit` on the right, choose Bus. Click or drag cells to enter a value, Enter moves to the next cell. The same popover sets the display radix (original, hex, dec, bin) and the width |
| Select a range | Select tool (S) and drag, or Ctrl+drag with the draw tool. With the select tool, With the select tool, Shift+click extends it. Esc clears it |
| Copy, cut, paste | Ctrl+C / Ctrl+X / Ctrl+V on a range. Paste starts at the cell under the pointer |
| Fill, invert, clear | 1, 0, X, Z fill the range. I inverts High and Low. Del clears. Auto-increment for bus values is in the right-click menu |
| Insert / delete a cycle | Right-click a cell or the ruler. In the base domain markers and arrows move with the change |
| Time markers | Click the ruler to add one, drag to move, Del to delete. The gap between markers shows on the ruler and in the status bar. Up to 8, saved only in the `waveformer` block |
| Arrows | Point tool (P): drag from a transition to another transition. Works across clock domains |
| Edit an arrow | Double-click: label. Right-click: curved or straight. Del: delete |
| Add a row | In the name column, hover the border between rows: `+ signal`, `+ bus`, `+ clock` (a clock toggles at the domain period; edit it to make a gated clock) |
| Reorder rows | Drag the handle at the left of the name |
| Clock domain | Toolbar `+ clock`. Edit name and period (ns) in the header row |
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

## MCP server (for AI assistants)

`waveformer-mcp` lets Claude Code, Claude Desktop, Cursor and other MCP clients create, read, edit and render timing diagrams as the same `.wavejson` files the app opens.

```sh
npm install && npm run build:mcp
claude mcp add waveformer -- node /path/to/waveformer/mcp/dist/waveformer-mcp.mjs
```

See [docs/mcp.md](docs/mcp.md) ([한국어](docs/mcp.ko.md)) for setup, the tool reference and the wave string syntax.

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
