# Markup

Markup (마크업, key M) draws on top of the waveform: shapes, arrows, text boxes, range brackets and pen
strokes. It replaced the feedback (ink) mode. The name is the standard term for drawing on a document,
and the shorter alternatives are taken (표지 = marker, 치수 = dimension, 그리기 = the Draw tool).

## Model

`doc.markup: MarkupItem[]` in `src/core/model.ts`. Order is drawing order (later = on top).

```ts
interface MarkupItem {
  id: string
  kind: 'pen' | 'highlighter' | 'rect' | 'round' | 'ellipse' | 'line' | 'arrow' | 'text' | 'span'
  points: [timeNs, y][]   // meaning depends on kind, see below
  row?: string | null     // row (layout item id) of the first point
  row2?: string | null    // row of the second point (two-point kinds); defaults to row
  color: string           // light lane hex (themed on screen and in dark exports) or 'text'
  width: number           // px, 0 = no outline
  dash: 'solid' | 'dashed' | 'dotted'
  fill: 'none' | 'tint' | 'solid'
  opacity: number         // 0.1 to 1
  size: number            // font px for text and span labels
  head: 'none' | 'end' | 'both'
  text?: string           // text box text, span label
}
```

- Points are anchored to time (ns) and rows: x = ns, y = row units from the top of the row the point is
  on (a row is `rowH` tall; a row that is gone falls back to px from the top of the picture). Zoom,
  scroll and the culled viewport only change the layout, so markup follows. Each corner of a rectangle
  has its own row, so inserting a row between two corners stretches the shape.
- pen, highlighter: the stroke (all points relative to `row`). rect, round, ellipse: two corners.
  line, arrow: start and end. text: first point is the top-left of the box, an optional second point is
  what the callout pointer points at. span: start and end time at one height.
- Highlighter defaults to width 16 and opacity 0.32; arrows default to a head at the end.
- `DOC_VERSION` is 6. Files with `ink` (versions up to 5) open: `coerceDoc` turns pen and highlighter
  items into the same kinds and notes into text boxes, in front of any `markup` items. Saving writes
  `markup` only.

## Code

| File | Job |
|---|---|
| `src/core/markup.ts` | Pure logic: px conversion, geometry, hit testing, handles and resizing, move, snapping, drawing pieces (`markupPrims`, shared by screen and export), clipboard (`copyMarkupRange`, `copyMarkupRows`, `pasteMarkup`), reports for MCP. |
| `src/app/MarkupLayer.tsx` | The layer inside the waveform svg: drawing, selection, gestures (one `apply` per gesture), text input, keyboard, context menu hook. Visible always, editable only in markup mode (no capture rect otherwise, so cell editing is never blocked). |
| `src/app/MarkupBar.tsx` | The markup toolbar. It docks into the format-bar row (see Toolbar below): tools, snap, clear all, Done, then the style controls that follow the selection. |
| `src/app/edit/markupMenu.ts` | Right-click menu, built to docs/design/context-menus.md. |
| `src/app/export/markupSvg.ts` | Export: the same pieces as SVG strings, themed through the export palette. |

## Toolbar

In markup mode the format-bar row under the toolbar becomes the markup toolbar, with the same 34px
height, 10px side padding, segmented groups, icons and tooltips as the FormatBar. Nothing floats over the
canvas, and the row height never changes, so the canvas does not jump when markup mode starts.

Left to right: tool groups (select | pen, highlighter, eraser | rectangle, rounded rectangle, ellipse |
line, arrow | text box, range bracket), snap, clear all (asks inline), Done, a separator, then the style
controls: colour swatches, width, dash, fill, arrowheads, text size, opacity, and duplicate, order, delete.
The style controls follow the selection, or the active draw tool when nothing is selected, so the row
holds only the tools while the select tool has nothing selected.

When the row is too narrow it uses the FormatBar rule: whole items from the end fold into a "..." panel,
so style controls go first and the tools stay. `MarkupBar` is rendered by `WaveEditor`, which owns the
tool state, and portals into a slot that `App` keeps in the format-bar position. Esc still means Done.

## Copy, export, MCP

- Ctrl+C of a cell range stores the markup whose box center lies inside the range (anchored to rows of
  that domain). Ctrl+V places it relative to the paste cell, skipping what would fall below the last row;
  one undo step covers cells and markup. Copying whole rows carries the markup anchored to them.
- Export option `markup` is on by default and remembered. The toolbar Copy and the quick export use
  the remembered options, so every theme includes markup unless the person turned it off.
- MCP: `list_markup` (aliases `get_markup`, `get_ink`), `add_markup`, `update_markup`,
  `remove_markup`, `clear_markup` (alias `clear_ink`). Points are `{cycle, row, at?}`. render and
  export include markup unless `markup: false`; `describe_diagram` lists it one line per item.
