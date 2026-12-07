# Waveformer MCP server

`waveformer-mcp` is a [Model Context Protocol](https://modelcontextprotocol.io) server that lets AI assistants (Claude Code, Claude Desktop, Cursor, ...) create, read, edit and render Waveformer timing diagrams. It works on the same WaveDrom-compatible `.wavejson` files the desktop app opens, and its pictures come from the same drawing code as the app's image export, so they look identical.

- Transport: stdio. Node 20 or newer.
- State: files. Every tool takes a `path`, reads the file, and (for edits) writes it back atomically (temp file + rename). The server keeps no open-document session.
- Rendering: SVG as text, PNG as an MCP image (rasterised with `@resvg/resvg-js`).

## Install

From a checkout of this repository:

```sh
npm install
npm run build:mcp        # writes mcp/dist/waveformer-mcp.mjs
```

The server is one bundled file. The only runtime dependency left outside the bundle is `@resvg/resvg-js` (prebuilt native binaries, no compiler needed). The `mcp/package.json` file describes the standalone `waveformer-mcp` package (`bin: waveformer-mcp`), so once it is published `npx waveformer-mcp` works without a checkout.

### Claude Code

```sh
# local build
claude mcp add waveformer -- node /absolute/path/to/waveformer/mcp/dist/waveformer-mcp.mjs

# published package
claude mcp add waveformer -- npx -y waveformer-mcp
```

### Claude Desktop

Edit `claude_desktop_config.json` (Settings, Developer, Edit Config):

```json
{
  "mcpServers": {
    "waveformer": {
      "command": "node",
      "args": ["/absolute/path/to/waveformer/mcp/dist/waveformer-mcp.mjs"],
      "env": { "WAVEFORMER_MCP_ROOT": "/absolute/path/to/my/diagrams" }
    }
  }
}
```

With the published package use `"command": "npx", "args": ["-y", "waveformer-mcp"]`.

### Cursor

`.cursor/mcp.json` in a project, or `~/.cursor/mcp.json` globally:

```json
{
  "mcpServers": {
    "waveformer": {
      "command": "node",
      "args": ["/absolute/path/to/waveformer/mcp/dist/waveformer-mcp.mjs"]
    }
  }
}
```

### Environment variables

| Variable | Effect |
|---|---|
| `WAVEFORMER_MCP_ROOT` | Confine every file path to this folder (relative paths start here, `..` escapes are refused). Without it, relative paths start at the server's working directory and absolute paths are allowed. |
| `WAVEFORMER_FONT_DIR` | Extra font folder for PNG rendering. System fonts are loaded automatically; on a machine without fonts, text in PNGs is missing, so install one or point this at a font folder. |

## Concepts

- A **diagram** has one or more **domains** (clock domains). A domain has a period (kept in ns; tools take a number in ns, or text with a unit such as `"2.5us"` or `"100 MHz"` for `period_ns`) and a list of rows, plus an automatic clock row named `clock:<domain>` unless the domain is async.
- **Rows** are 1-bit signals or multi-bit buses, addressed by name (`req`). If two domains use the same name write `domain/name`.
- **Cycles** are 0-based and belong to the row's domain. Half cycles are written `2.5`. The diagram length is `cycles` of the first (base) domain.
- Arrow endpoints are `{row, cycle}`; use row `clock:clk` to attach to a clock edge.
- Markers are placed in ns or in base-domain cycles and are named A, B, ... in creation order.

## Wave strings

One character per time unit: a full cycle by default, or a half cycle with `unit: "half"`.

| Char | Meaning |
|---|---|
| `0` `1` | low / high (bit rows) |
| `x` | unknown (hatched) |
| `z` | high impedance |
| `=` | a new bus value, taken in order from `values` (bus rows) |
| `.` | keep the previous unit's value |
| `p` `n` | one clock pulse in a cycle: `p` high then low, `n` low then high (bit rows, cycle unit) |
| space, `_` | ignored |

```text
"0011100"                       bit: low 2 cycles, high 3, low 2
"x==.x" + values ["A5","3C"]    bus: unknown, A5 (1 cycle), 3C (2 cycles), unknown
"pppp"                          a 4 cycle clock
```

- `add_signal`, `add_bus` and `create_diagram`: after the wave ends, the last value holds to the end of the diagram.
- `set_wave` changes only the cells the string covers; a leading `.` continues the value before `from_cycle`.
- Every `=` starts its own box, as in WaveDrom: `===` with values `["0","0","0"]` is three boxes that read 0, with a transition between them. A `.` continues the box before it. Use `split_segment` (cut a box in two at a cycle) and `merge_segments` (join equal neighbours) to change this afterwards. The file keeps these splits (`breaks` in the `waveformer` block) and writes `=` for each in the WaveDrom `wave`.
- A wave longer than the diagram is an error that tells you to call `set_cycles` or `insert_cycles` first.
- `describe_diagram` prints rows in this same syntax, so a model can read a row and write it back.

## Tools

Every tool takes `path`. Edit tools save the file and reply with a diff:

```text
Saved a.wavejson.
Wrote 1 cycle to "ready" from cycle 5.

Changes:
  ~ row ready [bit]: 0001111100
    was: 0001100000
```

Errors say what is wrong and how to fix the call, for example `No row named "rqe". Rows: "req", "ack". Did you mean "req"?`.

### Files and views

| Tool | Arguments | What it does |
|---|---|---|
| `create_diagram` | `path`, `cycles?`, `domains?`, `overwrite?` | New file. `domains`: `[{name?, period_ns?, async?, signals?: [{name, kind?: bit/bus/clock, wave?, values?, unit?, width?, radix?, color?}]}]`. Fails if the file exists unless `overwrite`. |
| `open_diagram` | `path` | Read and validate a file, return the summary. |
| `list_markup` | `path` | Markup over the waveform (rectangles, ellipses, lines, arrows, text boxes, range brackets, pen): every item with kind, place (cycle and row), text and style, plus counts, time range in ns and the text of every text box. `get_markup` and the old name `get_ink` do the same. |
| `describe_diagram` | `path`, `format?: text/json` | Summary: domains, rows with per-cycle wave strings, groups, arrows (`#n`), dimensions (`#n`), markers, markup (`#n`, one line each). |
| `save_diagram` | `path`, `save_as?`, `overwrite?` | Rewrite in canonical form or save a copy. |
| `render` | `path`, `format?: png/svg`, `style?: screen/paper/dark`, `ruler?: cycle/time/off`, `grid?`, `scale?`, `transparent?`, `zoom?`, `edge_style?: square/slope`, `markup?` (default true), `output_path?` | PNG returned as an image, SVG as text; optionally also written to a file. |
| `export_wavedrom` | `path`, `out_path?`, `include_extension?` | WaveDrom WaveJSON text (plain, without the Waveformer block by default). |
| `import_wavedrom` | `path`, `json`, `overwrite?` | New diagram from WaveJSON text or object. Groups become domains, `node`/`edge` become arrows. |
| `batch_edit` | `path`, `ops[]` | Many edits, one atomic save (see below). |

### Rows

| Tool | Arguments |
|---|---|
| `add_signal` | `name`, `domain?`, `wave?`, `values?`, `unit?`, `color?`, `index?` |
| `add_bus` | `name`, `domain?`, `width?`, `radix?: hex/dec/bin`, `wave?`, `values?`, `unit?`, `color?`, `index?` |
| `add_clock` | `name`, `domain?`, `color?`, `index?` (an extra clock row, same as `add_clock_row` with div 1) |
| `add_clock_row` | `name`, `domain?`, `div?` (1, 2, 4, 8, 16 ...), `phase?` (0 or 0.5 cycles), `gates?` (`[[start, end], ...]` cycle ranges held low), `color?`, `index?` (a derived divided or gated clock) |
| `set_clock_row` | `row`, `div?`, `phase?`, `gates?` |
| `remove_row` | `row` (attached arrows go too) |
| `rename_row` | `row`, `new_name` |
| `move_row` | `row`, `index` |
| `set_row_color` | `row`, `color` (hex, CSS name or `null`) |
| `set_bus_radix` | `row`, `radix: hex/dec/bin/none` (numeric values are reformatted) |
| `set_bus_width` | `row`, `width` |
| `set_row_kind` | `row`, `kind: bit/bus` |
| `add_divider` / `set_divider` / `remove_divider` | `domain?`, `index` (position in the domain; dividers have no name), `style?` (solid, dashed, dotted, thick, double, blank, title), `height?` (small, normal, large), `label?`, `color?` |
| `set_row_shift` | `row`, `shift` (cycles, decimals such as 0.25 allowed, + is right), `relative?` (add to the current shift; `0` resets; written as the WaveDrom `phase` with the opposite sign) |
| `add_gap` / `move_gap` / `remove_gap` | `cycle` (or `from_cycle`, `to_cycle`), `row?` (omit for the whole domain), `domain?` |

### Waveforms

| Tool | Arguments |
|---|---|
| `set_wave` | `row`, `from_cycle?`, `wave`, `values?`, `unit?` |
| `split_segment` | `row`, `cycle` |
| `merge_segments` | `row`, `from_cycle`, `to_cycle?` |
| `fill_range` | `rows`, `from_cycle`, `to_cycle?`, `value` (`to_cycle` is exclusive) |
| `invert_range` | `rows`, `from_cycle`, `to_cycle?` (bit rows) |
| `copy_range` | `rows`, `from_cycle`, `to_cycle` (to the server clipboard; no change to the file) |
| `paste_range` | `row`, `at_cycle`, `mode?` (`overwrite` or `insert`; clipboard from `copy_range`; extra rows go to the rows below; bus values are refused in a signal row) |
| `insert_cycles` | `domain?`, `at_cycle`, `count?` (new cycles hold the previous value; arrows and markers shift) |
| `delete_cycles` | `domain?`, `at_cycle`, `count?` |
| `set_cycles` | `cycles` (1 to 512; arrows and markers past the end are removed and reported) |

### Arrows and markers

| Tool | Arguments |
|---|---|
| `add_arrow` | `from: {row, cycle}`, `to: {row, cycle}`, `label?`, `style?: curve/straight` |
| `update_arrow` | `arrow` (id or `#n`), `label?`, `style?` |
| `remove_arrow` | `arrow` |
| `add_marker` | `time_ns` or `cycle` |
| `remove_marker` | `marker` (letter, id or `#n`) |
| `clear_markers` | none |

### Markup

Markup is what the person draws with the Markup tool (key M) over the waveform: review comments, call-outs and measured windows. Items are anchored to a cycle and a row, so they follow zoom, scrolling and row edits. Rendered images include markup by default; pass `markup: false` for a clean picture. Copying a cell range (`copy_range` / `paste_range`) carries the markup inside the range.

A point is `{cycle, row, at?}`: the cycle on that row's domain ruler (2.5 is the middle of cycle 2), the row name (or `clock:<domain>`), and `at`: `top`, `middle`, `bottom` or a number of rows from the row top (0 top, 1 bottom, 1.5 half a row below it).

| Tool | Arguments |
|---|---|
| `add_markup` | `kind: rectangle/rounded_rectangle/ellipse/line/arrow/text/span/pen/highlighter`, `from?`, `to?`, `points?` (pen and highlighter), `text?`, `color?`, `width?`, `dash?: solid/dashed/dotted`, `fill?: none/tint/solid`, `opacity?`, `font_size?`, `head?: none/end/both` |
| `update_markup` | `id` (id or `#n`), then any of `from`, `to`, `points`, `text`, `color`, `width`, `dash`, `fill`, `opacity`, `font_size`, `head` |
| `remove_markup` | `id` (id, `#n` or a list) |
| `clear_markup` | `confirm: true` (delete all markup; `clear_ink` is the old name) |

Kinds: `rectangle`, `rounded_rectangle` and `ellipse` take `from` and `to` as opposite corners (defaults: top of the first row and bottom of the last). `line` and `arrow` run from `from` to `to` (an arrow has a head at the end by default). `text` is a box with its top-left at `from`; add `to` for a callout pointer. `span` is a horizontal bracket with end ticks between two cycles and an optional `text` label. `pen` and `highlighter` take `points`. Colors: `red`, `orange`, `green`, `teal`, `blue`, `violet`, `pink`, `grey`, `text` (the theme text color), a hex or a CSS name; the palette names follow the theme.

```text
add_markup  kind ellipse  from {cycle 4, row ack, at top}  to {cycle 6, row ack, at bottom}  color red  dash dashed
add_markup  kind text  from {cycle 6.5, row req, at top}  to {cycle 6, row ack}  text "late by 1T"  fill tint
add_markup  kind span  from {cycle 2, row data}  to {cycle 5, row data}  text tSU
```

### Groups and dimensions

| Tool | Arguments |
|---|---|
| `add_group` | `from_row`, `to_row` (inclusive, same domain), `name?`, `collapsed?`, `domain?` (groups nest up to 2 levels) |
| `ungroup` | `group` (name), `domain?` |
| `collapse_group` | `group`, `collapsed?` (default true; false expands) |
| `add_dimension` | `from: {row, cycle}`, `to: {row, cycle}`, `name?`, `text?`, `side?: above/below` (the elapsed ns is written automatically) |
| `remove_dimension` | `dimension` (id or `#n`) |

### VCD

| Tool | Arguments | What it does |
|---|---|---|
| `vcd_list_signals` | `path`, `filter?`, `limit?` | Signal paths, widths and timescale from the header only (fast on huge files). `filter` is a substring or a glob with `*`. |
| `vcd_to_diagram` | `path`, `signals[]`, `from_ns?`, `to_ns?`, `clock?` or `period_ns?`, `radix?`, `half?`, `out_path`, `overwrite?` | Samples a time window once per clock cycle into a new diagram file. The file is streamed from disk in chunks. |

### Domains

| Tool | Arguments |
|---|---|
| `add_domain` | `name?`, `period_ns?`, `async?` |
| `remove_domain` | `domain` |
| `rename_domain` | `domain`, `new_name` |
| `set_domain_period` | `domain?`, `period_ns` |
| `set_domain_async` | `domain?`, `async` |

### batch_edit

```json
{
  "path": "handshake.wavejson",
  "ops": [
    { "op": "add_signal", "name": "valid", "wave": "0.11.0" },
    { "op": "set_wave", "row": "req", "from_cycle": 2, "wave": "1100" },
    { "op": "add_arrow", "from": { "row": "req", "cycle": 2 }, "to": { "row": "ack", "cycle": 4 }, "label": "t_resp" }
  ]
}
```

Each op is `{"op": "<tool name>", ...that tool's arguments without path}` (any edit tool). Ops run in order, so later ops can use rows created earlier. If any op fails nothing is written, and the error names the failing op (`ops[1] (set_wave): ...`). One call means one file write and one diff.

## Resources and prompts

- `waveformer://guide`: the wave string syntax, addressing rules and a typical workflow.
- `waveformer://diagram/{path}`: the same summary as `describe_diagram` (URL-encode the path).
- Prompt `draw_protocol` (`description`, `path`, `cycles?`): draw a handshake, serial bus or request/response from a description.
- Prompt `explain_diagram` (`path`): explain a diagram cycle by cycle.

## Example session

```text
create_diagram  path "hs.wavejson", cycles 10, domains [{signals: [
    {name:"valid", wave:"0111100"}, {name:"ready", wave:"0001100"},
    {name:"data", kind:"bus", wave:"x=..x", values:["D0"]}]}]
batch_edit      ops [ add_arrow valid@1 -> ready@3 "wait", add_marker cycle 3, add_marker cycle 5 ]
render          path "hs.wavejson", format "png"      -> image
```

## Working with the app

The server writes the file atomically, so the app never sees a half-written file. The app does not yet reload a file that changes on disk by itself; reopen the file in the app (or use the app's auto-reload once it lands) to see the assistant's changes. Do not edit the same file in the app and through the server at the same moment: the last save wins.

## Development

- Source: `mcp/` (`ops.ts` is the edit registry, `dsl.ts` the wave parser, `describe.ts` the summary and diff, `render.tsx` the drawing, `server.ts` the MCP wiring). Document logic comes from `src/core/`.
- `npm run build:mcp` bundles with esbuild. `npx vitest run` runs the unit tests and an end-to-end test that spawns the built server over stdio.
- `node scripts/mcp-sample.mjs` draws a sample diagram through the server and writes PNGs to `.tmp/mcp-sample/`.
