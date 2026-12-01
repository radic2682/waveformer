# One waveform view for diagrams and dumps

Status: approved by the owner (2026-12-01). Replaces the "VCD as a tab" approach, where the VCD tab
re-implemented the editor's look with its own code (src/vcd/WaveViewer.tsx copying `nm-*` classes,
its own ruler, canvas, overview and fixed name width). That duplication is a defect.

## Goal

A single view component draws every tab. A diagram tab and a VCD tab differ only in their **data
source**. The name column, ruler, overview, row interactions, regions, markers, markup, hover readout,
selection, zoom/pan and context menus are the same code for both.

```
            ┌──────────── WaveView (one component) ────────────┐
DocSource ─▶│ name column · ruler · rows · overview · markup  │
VcdSource ─▶│ regions/markers · hover · menus · navigation    │
            └──────────────────────────────────────────────────┘
```

## Data source interface (sketch; refine in code)

- `rows`: id, name, kind (bit/bus/text/clock/real), width, colour, radix, style, analog settings, value map,
  group/collapse, domain.
- Time base: diagrams are cycle-based per domain; dumps are time-based (ns). The view works in one
  timeline (ns), with per-domain cycle grids for diagrams and a time grid for dumps. The ruler shows cycles
  or time from the same code.
- Drawing queries per visible window and pixel scale: runs/segments for detail, and per-pixel summaries
  for zoomed-out drawing (transition count, high ratio, X/Z presence, min/max for analog). The existing
  LOD (src/core/lod.ts) and the VCD query code (src/vcd/query.ts, series.ts) become implementations of
  the same summary contract.
- `valueAt(row, t)` for hover/readout; async loading for dump tracks (rows show a loading state).
- Capabilities: `canEditValues` (diagram yes, dump no).

## View state vs document edits

Two kinds of actions:
- **View actions** never change waveform data and work in view mode and on dumps: name column width,
  row order, row colour, row height, radix (per row, from the row's right-click menu), analog view,
  value-name map, colour by value, group collapse, zoom/pan, regions, markers, markup, selection, copy, export.
  For diagrams these are still saved with the document; for dumps they are saved in the view session.
  They are undoable.
- **Value edits** change waveform data (cells, segments, rows added/removed, cycles, arrows/dimensions,
  domains, clocks). Only these are blocked in view mode.

## View mode toggle

- One toolbar toggle switches view ↔ edit instantly for the active tab, no dialog.
- On a dump tab, switching to edit converts the tab in place into an editable diagram built from the
  shown rows (clock auto-detected, as "import" does today) over the current window, keeping row order,
  colours, radix, names maps, regions as markers and markup. The tab keeps a link to its source dump
  ("원본 VCD 열기" in the tab menu). A one-line status notice says what happened; undo restores the dump view.

## Other approved items built on this

- Signal picker: a clean dialog/panel (search, tree, filters, multi-select, add/remove), not a clamped popover.
- Short signals stay visible when zoomed out: an isolated pulse or glitch gets a visible mark at its place
  (not just a 1px hairline), in rows and in the overview.
- Regions and markers: drag to move, drag region edges to resize, rename inline, delete; handles on the ruler.
- Radix is per row (right-click menu, format bar in row mode), not a global setting.
- Zoom-box mode: a toolbar toggle; while on, dragging across the waves zooms to that range (Verdi-style).
- Overview stays meaningful with many rows: an aggregate activity strip (density/heat per column), X/Z and
  markers/regions, the viewport; per-row lanes only when they are tall enough to read.
- Markup is usable in view mode.

## Code health

Delete the duplicated VCD viewer UI once the shared view draws dumps. One name column, one ruler,
one overview, one LOD contract, one set of menus. Keep modules small and named for what they do.
