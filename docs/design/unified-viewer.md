# One waveform view for diagrams and dumps

Status: approved by the owner (2026-12-01); phase 1 built. Replaces the "VCD as a tab" approach, where the VCD tab
re-implemented the editor's look with its own code (a `WaveViewer` copying `nm-*` classes, its own ruler, canvas,
overview and fixed name width). That duplication was a defect and is deleted.

## Goal

A single view draws every tab. A diagram tab and a dump tab differ only in their **data source**. The name column,
ruler, overview, row interactions, regions, markers, markup, hover readout, selection, zoom/pan and context menus are
the same code for both. Measured on a diagram and on a dump: name column width, row height, gaps, fonts, header height
and ruler text are identical (`node scripts/dev/drive-unified.mjs`).

```
              ┌───────────────── WaveEditor (the one view) ─────────────────┐
DOC_SOURCE  ─▶│ name column · ruler · rows (WaveWindow/RowWave) · overview │
DumpSource  ─▶│ regions/markers · markup · hover · menus · navigation       │
              └──────────────────────────────────────────────────────────────┘
```

## Final structure (module map)

The data source and the drawing contract

| Module | Job |
|---|---|
| `src/core/feeds.ts` | `WaveSource` (the interface), `DOC_SOURCE`, `RowFeed`/`RowFeeds`. A feed is `undefined` for a diagram row (it carries its values), `null` while a dump signal loads, else the row's series. `canEditValues` tells the shell what the source allows. |
| `src/core/rowseries.ts` | `RowSeries`: the **one LOD/summary contract**. Value at a slot, change boundaries (sorted, searched by position), counts of high / X / Z over a slot range. `docSeries` answers from a values array (cached indexes); slot numbers are plain numbers, so a dump can have billions of slots. |
| `src/core/lod.ts`, `density.ts`, `analog.ts` | The zoomed-out drawing (cells, duty bands, periodic bands, X/Z bands, charts). They read rows only through `RowSeries` / `NumSeries`. Nothing in them knows what a dump is. |
| `src/vcd/trackSeries.ts` | A loaded dump track as `RowSeries` / `NumSeries` (cumulative time arrays, binary searches). A column of a 300 MB dump costs a few searches. |
| `src/vcd/dumpSource.ts` | `DumpSource implements WaveSource`: opens the file (header, index), loads the tracks the document asks for (one job at a time), answers `feedFor`, `range`, `varOfPath`. A plain object with a version counter. |

The document of a dump

| Module | Job |
|---|---|
| `src/core/model.ts` | `SignalRow.src` (a row that points at a dump signal), `WaveDoc.dump` (file name, first tick, last tick, tick length), `WaveDoc.regions`. One slot of a dump document is one tick, a cycle two ticks; time is ns like every document. |
| `src/vcd/dumpDoc.ts` | Create a dump document, set its range and tick, rows for signals, time conversion. |
| `src/vcd/sessionDoc.ts` | Old view sessions (`.wfview.json`, the session a restored VCD tab kept) become document state, and a document can be written back as a session file. The global radix is copied into every vector row without one. |
| `src/vcd/convert.ts` | Dump document to editable diagram over a window (uses `toDoc.ts`): clock picked from the shown rows, row/domain ids, colours, radix per row, charts, value names, markers (a region becomes two), name width and markup are kept. |
| `src/core/regions.ts`, `markers.ts`, `ruler.ts`, `timefmt.ts` | Region and marker edits, the time ruler marks of a dump, time text. |

View actions and value edits

| Module | Job |
|---|---|
| `src/core/viewedit.ts` | `isViewOnlyChange(prev, next)`: true when a change touched only view state. The single rule behind view mode. |
| `src/app/edit/viewMode.ts` | `guardValueEdit` (the guarded `apply`), `canStepInViewMode` (undo/redo in view mode), view-safe menu keys, tool rules (select and markup stay in view mode). |

The shell

| Module | Job |
|---|---|
| `src/app/WaveEditor.tsx` | The view. Takes `source`, draws rows through `WaveWindow`, keeps the editing gestures behind `canEditValues` / view mode. |
| `src/app/useViewNav.ts`, `core/viewport.ts` | Zoom/scroll for both kinds. A dump uses a **virtual** left: the scroll element is a proxy (`proxyScale`), the real position is a double, drawing is relative to the render window, so a 300 MB dump zooms to a tick. |
| `src/app/WaveWindow.tsx` | Culled drawing; `RowWave` takes an optional feed. The ruler header shows cycles or time from the same code. |
| `src/app/Overview.tsx` | Overview strip; dump rows come from their feeds. |
| `src/app/useDumpTabs.ts` | The sources of the open tabs and the bookkeeping between a source and its document (tick length, range, default signals, old-session migration, loading rows). Bypasses undo. |
| `src/app/useDumpActions.ts` | View session file, convert to diagram, window image for export/copy, add region. |
| `src/app/RegionPane.tsx`, `DumpStatus.tsx` | Regions/markers list and the dump chips of the status bar. |
| `src/vcd/dumpControl.ts` | The MCP handle (`vcd_*` tools) as small steps on the document. |
| `src/vcd/SignalPicker.tsx`, `RegionPanel.tsx`, `menus.ts`, `files.ts`, `client.ts`, `worker.ts`, `parser.ts` | Kept as they were. |

Deleted: `WaveViewer.tsx`, `VcdTab.tsx`, `VcdOverview.tsx`, `render.ts` (the canvas renderer), `rowlayout.ts`, `view.ts`,
`vcdUi.ts`, `ImportDialog.tsx`, `useVcdControl.ts`, the viewer menus, the viewer styles and 46 messages.

## View state vs document edits

Two kinds of actions:
- **View actions** never change waveform data and work in view mode and on dumps: name column width, row order, row
  colour, row height, radix (per row), chart view, value names, colour by value, group collapse, zoom/pan, regions,
  markers, markup, selection, copy, export. They are undoable. For diagrams they are saved with the document, for dumps
  in the document too (`doc.dump`, `row.src`, `doc.regions`, markers, markup): the session of a dump tab is its document.
  On a dump, adding and removing signals is a view action as well.
- **Value edits** change waveform data (cells, segments, rows added/removed in a diagram, cycles, arrows, dimensions,
  domains, clocks, gaps, names). Only these are blocked in view mode.

The rule is not left to each call site. `apply` in view mode lets an action through only when `isViewOnlyChange` says the
document it made differs from the old one in view state alone (a radix change rewrites the text of a bus row but not its
numbers, so it passes). `viewApply`/`viewBegin`/`viewEnd` are the explicit entry points for the same actions.
Undo and redo in view mode step only through view-only changes.

## View mode toggle

One toolbar toggle (the status pill is a label). It switches view / edit at once. On a dump tab it converts the tab in
place into an editable diagram over the window on screen (see `convert.ts`). The tab keeps a link to the source dump
("Open source VCD" in the tab menu), a notice says what happened, and undo restores the dump view (the conversion is one
history step of the same document).

## Radix

Per row: the row's right-click menu and the format bar in row mode. No global control. Old sessions with one global radix
get it copied into the rows that had none.

## Deviations from the first sketch

- The view is still called `WaveEditor` (2.8k lines). It is the shared view; splitting it into a view and an edit layer is
  a later cleanup, not needed for the dump.
- Dump rows are document rows with `src`, not a separate row model. The single `RowWave`/summary path draws both; the
  canvas renderer was not kept.
- A dump bus value with any X bit draws as X (the old viewer printed the digits with x in them); the hover readout still
  shows the exact digits of the signal's radix.
- Zoom: Ctrl+wheel zooms and the wheel scrolls, as in the editor (the old dump viewer zoomed with the plain wheel).
- Markers are limited to 26 for every tab (they were 8 in diagrams and unlimited in the dump viewer).
- Export and copy image on a dump draw the same summaries as the screen (src/app/export/dumpSvg.tsx renders WaveWindow, RegionsBody, MarkersBody and GroupsBody for a time window, then swaps the CSS variables for the theme colours). The window is a time range (visible part, whole file, custom) and the scale follows from the image width (default twice the screen width, capped at 40000 px). MCP render_png/render_svg/export_image take from_ns, to_ns, whole_file and image_width on a dump tab.

## Phase 2 (extension points)

- Signal picker redesign: `onPickSignals` and `SignalPicker` in `App.tsx` are the only places.
- Dense bit columns also get an activity band (`busy` in `densityLayers`, strength from max(duty, change density)); marks (`shortEvents`) only flag events with no other change within 12 px, so bursts read as a band, not a row of ticks.
- Short-pulse marks: the summary layers in `density.ts` (`densityLayers`) draw sparse activity edge by edge; a mark
  belongs there and in `activityBins` for the overview.
- Region/marker dragging: `RegionsBody` and `MarkersBody` (WaveLayers.tsx) draw them; handles go on the ruler band.
- Zoom-box mode: `onPointerUp` of `WaveEditor` already has the Alt+drag box (`altDown`).
- Overview: `Overview.tsx` reads rows through feeds; an aggregate strip replaces the per-row lanes there.

## Phase 2b (built)

- Regions and markers are edited in place on both tab kinds, in view mode too (`src/core/rangeedit.ts` is the pure part:
  snapping, drag maths, hit test, zoom-box range; `WaveEditor` owns the gestures). Ruler: drag empty space makes a region,
  click makes a marker, drag a marker or region body moves it, drag a region edge resizes it. Wave area: marker lines and the
  edges of the selected region are grabbable. Alt turns snapping off; snapping goes to the half-cycle grid (when its lines are
  at least 3 px apart) and to other markers and region edges. Double-click or F2 names a marker or region inline, Del deletes,
  K adds a marker at the pointer (M stays markup). Selection is shared with the region pane both ways.
- Zoom-box mode (toolbar toggle, R, Esc ends): a drag across the waves zooms to that range, animated, recorded in the zoom history.
- A dump's status bar shows its range and shown-signal count instead of step, cycles and arrows (`shell/statusItems.ts`).
- Collapsed groups on a dump read their ticks through the row feed.
- `node scripts/dev/drive-ranges.mjs` drives all of it.
