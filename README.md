<p align="center">
  <img src="design/logo/waveformer-icon.png" width="96" alt="Waveformer logo">
</p>

<h1 align="center">Waveformer: timing diagrams by mouse</h1>

<p align="center">
  Draw digital timing diagrams the way a simulator shows them, and open huge VCD dumps in the same view.<br>
  Files are plain WaveJSON, so WaveDrom opens them as they are.
</p>

<p align="center">
  <img alt="Version 0.4.6" src="https://img.shields.io/badge/version-0.4.6-2563eb">
  <img alt="Tauri 2" src="https://img.shields.io/badge/Tauri-2-24c8db">
  <img alt="React 19" src="https://img.shields.io/badge/React-19-149eca">
  <img alt="Platform: Windows" src="https://img.shields.io/badge/platform-Windows-0078d4">
  <img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-16a34a">
</p>

<p align="center"><a href="https://sunhong.dev/en/apps/waveformer/">Website</a> · <a href="README.ko.md">한국어</a></p> <!-- release-scan-allow: the author publishes this blog address on purpose -->

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/editor-dark-en.png">
    <img src="docs/images/editor-light-en.png" width="900" alt="Waveformer showing a request and acknowledge handshake: clock, request, acknowledge and data rows with arrows between transitions">
  </picture>
</p>

> **Status:** alpha. Drawing, VCD viewing, markup and the MCP server work, but screens and file details may still change between versions.

## Why Waveformer

Text-based tools make you describe a waveform and then render it. Simulator viewers show real waves but cannot be edited into a clean figure for a document or a review. Waveformer sits between them.

- **Draw it, don't describe it.** Click or drag cells to paint High, Low, X, Z and bus values. Connect transitions with arrows, even across clock domains. The view looks like a simulator's.
- **WaveDrom-compatible files.** Diagrams are saved as WaveJSON, and the exact document rides along in a `waveformer` block. Plain WaveDrom files open too.
- **Huge VCD dumps, same view.** Open a dump of hundreds of MB, pick signals from a tree, mark regions and markers, and turn the part on screen into an editable diagram with one toggle.
- **Markup for reviews.** Circle a glitch, highlight an edge, bracket a time window or leave a note on top of the waves. Markup never changes the waveform and goes into exported images.
- **Built-in MCP server.** An AI assistant such as Claude Code can draw, edit, export and check diagrams in the open app. Every AI edit is one undo step.
- **Local and private.** Documents stay on your computer, and drafts are kept there while you edit. Nothing is uploaded, and the MCP server is off until you switch it on.

## Features

### Large VCD dumps

Drag on the ruler to make a region and click it to add a marker; the time between them is shown. Zoom-box mode (`R`) zooms to the range you drag across. Rows can show hex, dec or bin values.

<p align="center">
  <img src="docs/images/vcd-en.png" width="900" alt="A VCD dump with two regions and a marker on the ruler, with the time between markers shown">
</p>

### Markup on top of the waves

Pen, highlighter, rectangles, ellipses, lines, arrows, text boxes and range brackets. Each stays where you put it when you zoom, scroll or add rows.

<p align="center">
  <img src="docs/images/markup-en.png" width="900" alt="A diagram with circles, highlights, a note and a range bracket drawn over the waveform">
</p>

### Clock domains

Each domain has its own period, shown with its unit and frequency in the header row. A domain can also be async: a time grid and no clock. Arrows can cross domains, and setup and hold spans can be added.

<p align="center">
  <img src="docs/images/clock-domains-en.png" width="900" alt="Two clock domains with a cross-domain arrow and setup and hold annotations">
</p>

### Zoomed far out

Short pulses stay visible, dense bursts become an activity band, and the overview strip shows the whole file with a rectangle for what the screen shows.

<p align="center">
  <img src="docs/images/zoomed-out-en.png" width="900" alt="A 120 ms dump zoomed out, with short pulses, X and Z values and the overview strip below the waves">
</p>

More: square or slanted transitions, row groups and dividers, rows shifted by cycles, pattern fill, export to PNG or SVG (or copy a PNG), tabs, find, a WaveJSON source pane, light and dark themes, Korean and English, and automatic updates.

## Install

Download the setup from the [Releases](https://github.com/radic2682/waveformer/releases/latest) page (Windows).

- Run `Waveformer_<version>_x64-setup.exe`. The setup window has an **Install** button, a **Change location** link and a language menu (Korean or English). It installs for the current user, so no administrator rights are needed. If Waveformer is already installed, it offers **Update** or **Reinstall**.
- The installer is not code-signed, so Windows SmartScreen may say "Windows protected your PC" on the first run. Click **More info**, then **Run anyway**.
- Updates from inside the app run the same setup and keep your settings. Uninstalling keeps your saved files and settings.

## Usage

Choose a tool in the toolbar: **Select** (`V`), **Edit** (`B`) or **Markup** (`M`). Edit has sub-modes in the second row: **Draw values**, **Arrow** (`L`), **Copy format** and **Gap**.

| Action | How |
|---|---|
| Toggle High / Low | Edit tool, Draw values, click a cell. Drag to paint the same value |
| X / Z | Shift+click / Alt+click, or the right-click menu |
| Bus values | Click the `1bit` badge at the right of a row and choose Bus. Click or drag cells to type a value, Enter moves to the next cell. The same popover sets the radix (original, hex, dec, bin) and the width |
| Add a row | Hover the border between rows in the name column and click the round `+` line, or use `+ Signal ▾` at the end of a domain: signal, bus, text, clock or divider |
| Reorder rows | Drag the handle at the left of the name |
| Clock domain | Toolbar `+ clock`. The header row shows the period with its unit and the frequency. Type `2.5us` or `100 MHz` to change either |
| Select a range | Select tool and drag, or Ctrl+drag with the Edit tool. Then copy, cut, paste, fill (1, 0, X, Z), invert (I) or clear (Del) |
| Insert / delete a cycle | Right-click a cell or the ruler |
| Time markers | Click the ruler (K adds one at the pointer). The gap between markers shows on the ruler and in the status bar |
| Regions, zoom box | Drag on the ruler for a region. R, then drag across the waves to zoom to that range |
| Arrows | Edit tool, Arrow mode (L): drag from a transition to another one. Double-click an arrow for its label, drag the round handle to bend it |
| Markup | Markup tool (M): pen, highlighter, shapes, text, arrows, range brackets |
| Zoom | Ctrl+wheel, Ctrl+= / Ctrl+- / Ctrl+0. `Fit` refits as the window changes. Ctrl+Shift+M toggles the overview |
| Image | `Image` saves PNG or SVG, `Copy` (Ctrl+Shift+C) copies a PNG |
| App menu | Click the logo: New, Open, Recent files, Export, Copy image, Shortcuts, manual, theme, Check for updates, Settings, About |
| Settings, shortcuts | Gear button (Ctrl+,). Shortcuts can be changed in Settings. `Shortcuts` in the status bar (or `?`) lists them |
| Files | Ctrl+N / Ctrl+O / Ctrl+S / Ctrl+Shift+S. Drop a `.json`, `.json5` or `.wavejson` file on the window to open it |

Every edit is kept on this computer while you work, so closing the app does not lose anything. The full guide is in [docs/manual/en.md](docs/manual/en.md) ([한국어](docs/manual/ko.md)).

## File format

```jsonc
{
  "signal": [ ["clk", {"name":"clk","wave":"p..."}, {"name":"req","wave":"01.0","node":".a.."}] ],
  "edge": ["a~>b"],
  "waveformer": { "version": 1, "doc": { /* the original document: colors, exact clock periods, ... */ } }
}
```

- Each top-level group is one clock domain.
- On open, if `signal` and `edge` match what `waveformer.doc` would produce, the original is restored as it was. If the file was edited in WaveDrom, the WaveJSON is parsed instead, and rows with the same name keep their colors.
- Plain WaveDrom files (JSON5 syntax included) open as well.

## Working with AI assistants (MCP)

The app has a built-in MCP server. Claude Code and other MCP clients can do what you can do in the app, on the documents you have open: draw and edit diagrams, open and save files, export images, drive the VCD viewer, and render a PNG to check their work. A small badge lists what the AI changed, with an **Undo all** button.

1. Settings → **External AI** → turn it on. It listens on `127.0.0.1:47831` only and needs a token.
2. Copy the command shown there and run it once:

   ```sh
   claude mcp add --transport http waveformer http://127.0.0.1:47831/mcp --header "Authorization: Bearer <token>"
   ```

   Settings also has a JSON snippet for clients configured by file, and a `waveformer.exe --mcp` line for clients that only speak stdio.

For scripts without the app, `mcp/` holds a standalone Node server (`waveformer-mcp`) that works on `.wavejson` files. See [docs/mcp.md](docs/mcp.md) ([한국어](docs/mcp.ko.md)) for the tool reference and the wave string syntax, and [docs/design/mcp-in-app.md](docs/design/mcp-in-app.md) for how the built-in server works.

## Build from source

You need Node.js 22 or newer, the Rust stable toolchain and the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/). [CONTRIBUTING.md](CONTRIBUTING.md) has the details.

```bash
git clone https://github.com/radic2682/waveformer.git
cd waveformer
npm install
npm run tauri dev
```

| Command | Purpose |
| --- | --- |
| `npm run tauri dev` | Run the desktop app (Vite on http://localhost:5175) |
| `npm run dev` | Browser preview (saving falls back to a download) |
| `npm test` | Unit tests |
| `npm run typecheck` | Type-check the app and the setup UI |
| `npm run build` | Type-check and build the frontend |
| `npx tauri build` | Build the installer (NSIS) |
| `npm run setup:dev` | Preview the custom setup window with a fake backend |
| `npm run test:scripts` | Tests for the release scripts |
| `node scripts/release-scan.mjs` | Check tracked files for personal paths, emails and denylisted words |

## Project structure

- `src/core/`: pure logic. Document model (`model.ts`), layout and wave shapes (`geometry.ts`), WaveJSON conversion (`wavedrom.ts`)
- `src/app/`: React UI. `WaveLayers.tsx` draws for both the screen and image export
- `src/bridge/`: Tauri access (window, dialogs, files), with fallbacks in the browser
- `src-tauri/`: the Tauri 2 shell (Rust) and the NSIS installer hooks
- `setup/`: the custom setup window
- `mcp/`: the MCP server (tools, wave string parser, rendering); reuses `src/core/`
- `scripts/`: dev drivers (`drive*.mjs`) and release scripts (`release-*.mjs`)
- `docs/`: the manual, MCP reference, copy guide and release notes

## License

[MIT](LICENSE)
