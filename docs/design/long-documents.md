# Long documents: viewport and culling

For the agents that merge gap marks, text rows and the right-click menus. Everything here lives in a few small modules, so the drawing code you
touch keeps its shape.

## Modules

| File | Job |
|---|---|
| `src/core/viewport.ts` | Pure math: zoom bounds, `zoomAt`, `viewForRange`, animation mix (`lerpView`), render window (`windowFor`, `needsWindow`, `slotWindow`), level of detail (`lodFor`, `cellSlots`), overview mapping, zoom history, ruler steps. No React, no DOM. |
| `src/core/lod.ts` | Cached per-row indexes (`transitionList`, `bitPrefix`) and the summary drawing (`bitSummary`, `busSummary`, clock helpers, `activityBins` for the overview). |
| `src/app/useViewNav.ts` | The hook that owns zoom, scroll, animation, wheel/pan/keys and the render window. Registers a `ViewControl` (`viewControl.ts`) for the toolbar, the overview, MCP. |
| `src/app/WaveWindow.tsx` | The culled drawing: `WaveWindow` (header, grid, rows), `RowWave`/`ClockWave` (memoized per row), `cullByX` for arrows and dimensions. |
| `src/app/Overview.tsx` | The overview strip and the range text. |

## How the editor is laid out now

- `.wave-scroll` is still the native scroller. `.wave-inner` still has the full content width (a spacer; the browser limit is about 33M px, so zoom is capped so that content stays under 24M px).
- The `<svg class="wave-svg">` is only as wide as the screen and is `position: sticky; left: nameW`. All content is inside one `<g ref={nav.viewG} transform="translate(-scrollLeft)">`. The scroll handler moves that transform directly; React does not re-render while scrolling.
- Content coordinates are unchanged: x = cycle x zoom, in the same space as before. `local(e)` adds `scrollLeft`, so every handler that reads `p.x` keeps working. Overlays (hover rect, selection, arrows, markers, bus editor) are still placed in content coordinates.
- `nav.getWindow(layout.height)` returns the render window `{x0, x1, y0, y1}` (screen plus 0.6 screen on each side, snapped to a coarse grid). It is the same object until the screen nears its edge, so memoized children do not re-render.

## Culling in one place

`WaveWindow` is the only place that decides what is drawn. It draws relative to `win.x0` (small numbers, no float trouble far out) and:

1. skips domains and rows outside `win.y0..y1`,
2. per row picks detail or summary from the slot width: `lodFor(slotW)` (summary below 3 px per half cycle),
3. detail: slices the values for the window (one extra slot each side) and calls the unchanged `bitShape` / `busShape`; runs of one value are one path segment; all segments of a row become few path elements,
4. summary: `bitSummary` / `busSummary` group slots into cells on a fixed grid (so scrolling never changes them) and use cached prefix counts and transition lists, so the cost follows the number of cells, not slots.

New row kinds or shapes (text rows, bus styles) plug into `RowWave`: add a branch for the kind; in detail mode produce the shape for the sliced values, and decide what the summary looks like (a text row can simply draw nothing in summary mode).

Gap marks: draw them as their own layer from the same window (`win.x0..x1` in content x) and, like `GroupsBody`, accept an optional `win` prop. The overview has a place for them: add a marker color to the canvas in `Overview.tsx` (see how `doc.markers` are drawn).

Right-click menus: handlers stay on the svg (`onContextMenu`), `local(e)` already returns content x, so `cellAt`, `itemAtY` and friends work as before. Alt+drag is now the zoom box (Alt+click still paints Z); the middle button and Space+drag pan.

## Not window-aware yet

- `ArrowsBody`, `DimensionsBody`: culled by `cullByX` only above 24 items; they draw in content coordinates inside the moved group, so far out in a huge diagram (beyond about 8M px) their position can be off by a pixel from float precision.
- Image export builds its own SVG string (`src/app/export/svg.ts`) and does not use the window; it takes a cycle range, and the dialog warns for huge images.

## Zoomed-out drawing (lossless summary, charts, names)

- `src/core/density.ts` adds lossless layers on top of the summary: X stretches are a red band and Z stretches an amber band (`--vcd-x`, `--vcd-z`), sparse activity is drawn edge by edge at its true x (a pixel column with a change always has an edge), dense 1-bit activity is a duty band (share of time high per cell), and evenly spaced activity is a hatched periodic band labelled with its frequency.
- `src/core/analog.ts`: a bus row can be a chart (`row.analog`: step or interpolated, scale `visible` = the render window or `all`, height 1..4, signed). Rows are `rowH x height` tall (`layoutDoc`), so culling needs nothing special. `rowChart` is the one place that picks the scale; the editor, the axis labels and the export all ask it.
- `src/core/valuemap.ts`: `doc.valueMaps` (value to name) and `row.valueMap`; `row.colorByValue` hashes the value to a lane color (`valuecolor.ts`). A dump tab keeps the same in its document (`doc.valueMaps`, row `analog`, `colorByValue`, `valueMap`).
- Hover readout: `core/readout.ts` for diagrams and dumps (a dump row answers through its feed), shown through `app/HoverReadout.tsx` (own state, no editor re-render).
- Dev check: `node scripts/dev/drive-zoomout.mjs` (needs the dev server, `gen-long.mjs` and `gen-vcd.mjs --features`).

## Limits and memory

- `MAX_CYCLES = 100,000` per diagram. Rows are arrays of one string per half cycle; edits share untouched rows between versions.
- Undo keeps up to 300 steps, fewer when rows are long (`stepLimit` in `useHistory.ts`: 12M cells in total, at least 20 steps).
- Files, drafts and sessions pack long rows as runs (`packDoc` / `runsOf` in `model.ts`); `coerceDoc` reads them back.
