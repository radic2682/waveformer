/** What the model reads: server instructions, guide pages (resources and waveformer_guide), prompt bodies. */
import { WAVE_STRINGS_GUIDE } from '../../../mcp/guide'

/** Shown to the client at initialize. Keep it under 2,500 characters. */
export const SERVER_INSTRUCTIONS = `Waveformer is a desktop app for timing diagrams. These tools act on the documents open in the app right now (live tabs), not on files. The person is watching: every edit shows up at once and is one undo step labelled "AI: <tool>".

Workflow
1. get_state: open documents (doc_id, name, dirty), the active one, the screen (editor or VCD tab), view_mode per document, settings. Omit doc_id to use the active tab; pass doc_id to work on another.
2. new_doc (a spec with domains and wave strings) or open_file / open_example. describe_diagram shows rows as wave strings you can write back.
3. Draw with the edit tools (set_wave, add_signal, add_bus, add_arrow, add_dimension, add_marker, add_group ...) or batch_edit for many ops as ONE undo step.
4. render_png and look at the picture. Fix what is wrong, render again. Markup (shapes, text boxes, range brackets drawn over the waveform: list_markup, add_markup) is drawn in images by default; the person may have left review comments there.
5. save (or save_as with a path). A new document goes to the person's default save folder when one is set in Settings, otherwise save needs save_as with a path. Closing or overwriting needs confirm: true.

Time is in cycles of a domain clock, 0-based, halves as 2.5. Rows are addressed by name ("req", or "domain/name"). Wave strings: 0 1 x z = . p n; read resource waveformer://guide/wave-strings once.

Everything a person can do is covered: rows, domains, arrows, dimensions, groups, markers, colors, radix, cycles, export (export_image), find/select/scroll/zoom (Ui tools), settings (set_settings), view mode (set_view_mode), and VCD tabs (vcd_* tools; vcd_import turns a time range into an editable diagram).

If you change your mind: undo, or ai_changes then ai_undo (reverts your own changes only, and skips documents the person edited since). Never write files behind the app's back: use save / export_image so the app stays in sync.
Call waveformer_guide for details by topic.`

const OVERVIEW = `# Waveformer overview

- **Documents are live tabs.** Each tab has a stable \`doc_id\` (see get_state). Leave doc_id out to use the active tab.
- A diagram has one or more **domains** (clock domains, each with a period in ns) holding **rows**: 1-bit signals, multi-bit buses, derived clock rows (add_clock_row: div, phase, gates). A reviewer may leave markup over the waveform (list_markup): shapes, arrows, text boxes, range brackets, pen. A clocked domain also has an automatic clock row addressed as \`clock:<domain>\`.
- Length is \`cycles\` of the first (base) domain. Cycle numbers are 0-based; cycle 2 starts at clock edge 2; half cycles are 2.5.
- Rows are named by their name ("req"). If two domains reuse a name, write "domain/name".
- Extras: **arrows** (causality between two edges), **dimensions** (measured time between two edges), **groups** (collapsible row headers), **markers** (A..H on the ruler), per-row colors, bus radix, bus charts (set_row_chart: step or interpolated line of the numeric value), value name maps (bus value to name, add_value_map), color by value.
- Every change is visible and undoable: one undo step per tool call, labelled "AI: <tool>". The person can press Ctrl+Z.
- **View mode** (set_view_mode, the eye button in the toolbar) makes a tab read-only: write tools refuse it with a message, reading and rendering still work. get_state shows view_mode per document. Turn it off before editing a tab the person locked, and only when they asked for the change.
- Files are touched only by open_file, save, save_as, export_image and the VCD tools; always through the app. Paths you name are allowed one at a time.`

const WORKFLOW = `# Workflow

1. get_state. If nothing is open, new_doc (give domains and wave strings in one call) or open_file / open_example.
2. describe_diagram to read what is there. Rows print as wave strings (the same syntax set_wave takes).
3. Edit: single tools for small changes, batch_edit for many (one undo step, nothing is applied if an op fails). Rows created earlier in a batch can be used by later ops.
4. Check visually: render_png (style "screen" matches the app, "paper" is for documents; list_themes shows every style id). Use from_cycle/to_cycle to zoom into a part.
5. Show the person something: select, scroll_to, find, set_zoom are view-only (Ui) and change no document.
6. save (existing file) or save_as (new path). If the document has unsaved changes the app marks it dirty; close_tab needs confirm: true then.
7. Made a mistake? undo (the tab history), or ai_changes + ai_undo (only your changes, only while the person has not edited that tab since).

## Draw a protocol
Plan the signals and the cycle each event happens in. new_doc with domains/signals and wave strings, then add_arrow for causality, add_dimension for t_su / t_hold, add_marker for measured intervals, add_group to fold related rows. render_png, fix, render again.

## Explain a diagram
describe_diagram (text), then walk through it cycle by cycle. render_png if a picture helps. Say what looks wrong (x values, missing responses) and what to check.`

const VCD = `# VCD tabs

A value change dump opens as a tab beside the diagrams, in the same layout (a dump is always in view mode: view actions work, values cannot change; set_view_mode on:false converts the tab into an editable diagram, undo brings the dump back). The vcd_* tools act on the VCD tab that was in front last. Times are in ns.
- vcd_open (path), vcd_state, vcd_list_signals (filter "clk", "top.cpu.*", "*valid*").
- vcd_add_rows / vcd_remove_rows choose which signals are shown (they load from the file; keep the list small). vcd_set_radix for buses (per row, or all rows).
- vcd_add_region (highlight a time range with color and label), vcd_add_marker, vcd_set_view (zoom to a range; no arguments fits everything).
- vcd_save_session / vcd_load_session keep the view (rows, regions, markers, zoom) in a small JSON file.
- vcd_import turns a time range (a region, the visible view, or from_ns/to_ns) into a NEW editable diagram tab: one row per shown signal, sampled once per clock cycle. Give clock (a signal) or period_ns.
- vcd_list_signals and vcd_to_diagram also take a path to read a VCD that is not open (header only / a window of it).`

const WAVE_STRINGS = WAVE_STRINGS_GUIDE.replace('(set_wave, add_signal, add_bus, create_diagram)', '(set_wave, add_signal, add_bus, new_doc)').replace('add_signal / add_bus / create_diagram:', 'add_signal / add_bus / new_doc:')

const UNDO = `# Undo and visibility

- Each write tool is one history step in that tab, labelled "AI: <tool>". batch_edit is one step for all its ops.
- undo / redo act on a tab's history like the toolbar buttons (they also step over the person's own edits, so prefer ai_undo for your own work).
- ai_changes lists recent AI changes per document with edited_since (the person edited that tab after the change).
- ai_undo reverts your latest change(s). It skips documents the person edited since and says so. Use steps or seq to choose.
- The person sees an "AI is editing ..." pill in the corner and can undo everything from it.`

const TOOLS = `# Tool map

State: get_state, list_tabs, list_themes, switch_tab, close_tab, close_all_tabs, new_doc, open_file, open_example, save, save_as, undo, redo.
Read: describe_diagram, list_markup (get_markup, get_ink are aliases), export_wavedrom, render_png, render_svg.
Edit rows: add_signal, add_bus, add_text, add_clock, add_clock_row (divided or gated clock), set_clock_row, remove_row, rename_row, move_row, duplicate_row, set_row_color, set_row_kind (bit, bus, text), set_row_style, set_bus_radix, set_bus_width, set_row_chart (bus as a step or interpolated chart), set_row_color_by_value, add_value_map / set_value_map / remove_value_map / assign_value_map (bus value names). Time breaks: add_gap, remove_gap.
Edit waves: set_wave, fill_range, invert_range, clear_range, copy_range, paste_range, insert_cycles, delete_cycles, set_cycles.
Annotations: add_arrow, update_arrow, remove_arrow, add_dimension, update_dimension, remove_dimension, add_marker, move_marker, remove_marker, clear_markers.
Markup: list_markup, add_markup, update_markup, remove_markup, clear_markup (confirm true; clear_ink is the old name). Images (render_png, render_svg, export_image) include markup by default; pass markup false for a clean picture. See the "markup" guide page.
Structure: add_group, ungroup, collapse_group, rename_group, move_group, add_domain, remove_domain, rename_domain, set_domain_period, set_domain_async, set_name_width.
Batch: batch_edit (all edit ops above as {"op": name, ...}).
Import/export: import_wavedrom, export_wavedrom, export_image (png/svg to a path or the clipboard).
View (Ui): select, scroll_to, find, set_zoom, set_view_mode, set_settings, show_dialog.
VCD: vcd_open, vcd_close, vcd_state, vcd_list_signals, vcd_add_rows, vcd_remove_rows, vcd_set_radix, vcd_set_chart, vcd_set_color_by_value, vcd_add_value_map, vcd_set_value_map, vcd_add_region, vcd_remove_region, vcd_add_marker, vcd_remove_marker, vcd_set_view, vcd_save_session, vcd_load_session, vcd_import, vcd_to_diagram.
History: ai_changes, ai_undo.`

const MARKUP = `# Markup

The Markup tool (M in the app) lets the person, and you, draw over the waveform. Markup is for review comments, call-outs and measuring windows; it never changes the waveform. It is saved in the file and copied with cells.

## Kinds
- rectangle, rounded_rectangle, ellipse: \`from\` is one corner and \`to\` the opposite corner.
- line, arrow: \`from\` to \`to\`. Arrows have a head at the end; \`head\` can be none, end or both.
- text: a box with text at \`from\` (its top-left). Add \`to\` to make a callout whose pointer ends there. \`text\` is required.
- span: a horizontal bracket with end ticks from \`from.cycle\` to \`to.cycle\`, with an optional label (\`text\`). Use it for a time window ("setup", "tSU").
- pen, highlighter: \`points\`, a list of at least two points.

## Anchors
A point is \`{cycle, row, at}\`: the cycle on that row's domain ruler (2.5 = middle of cycle 2), the row name (or "clock:<domain>"), and \`at\`: top, middle, bottom or a number of rows from the row top (0 top, 1 bottom, 1.5 half a row below). Boxes default to top for from and bottom for to; the rest default to middle. Example, circle the ack pulse and label it:

\`\`\`
add_markup {"kind":"ellipse","from":{"cycle":4,"row":"ack","at":"top"},"to":{"cycle":6,"row":"ack","at":"bottom"},"color":"red","dash":"dashed"}
add_markup {"kind":"text","from":{"cycle":6.5,"row":"req","at":"top"},"to":{"cycle":6,"row":"ack","at":"middle"},"text":"late by 1T","fill":"tint"}
add_markup {"kind":"span","from":{"cycle":2,"row":"data","at":"top"},"to":{"cycle":5,"row":"data"},"text":"tSU"}
\`\`\`

## Style
color (red, orange, green, teal, blue, violet, pink, grey, text, a hex or a CSS name; palette colors follow the theme), width (px, 0 = no outline), dash (solid, dashed, dotted), fill (none, tint, solid; boxes, ellipses and text), opacity (0.1 to 1), font_size (text and span label), head (line, arrow, callout pointer).

## Reading and changing
list_markup returns every item with its id, kind, place (cycle and row), text and style, in drawing order (later items are on top). update_markup takes the id or "#n" and only the fields that change; remove_markup deletes by id; clear_markup needs confirm true. describe_diagram lists markup in one line each. render_png and render_svg draw markup unless markup is false. Copying a cell range in the app (copy_range / paste_range here too) carries the markup inside the range.`

export const GUIDE_PAGES: Record<string, { title: string; text: string }> = {
  markup: { title: 'Markup', text: MARKUP },
  overview: { title: 'Overview', text: OVERVIEW },
  'wave-strings': { title: 'Wave strings', text: `# Wave strings\n\n${WAVE_STRINGS}` },
  workflow: { title: 'Workflow', text: WORKFLOW },
  vcd: { title: 'VCD tabs', text: VCD },
  undo: { title: 'Undo and visibility', text: UNDO },
  tools: { title: 'Tool map', text: TOOLS },
}

export const GUIDE_TOPICS = Object.keys(GUIDE_PAGES)

export function drawProtocolPrompt(description: string, cycles?: number): string {
  return `Draw a timing diagram in the open Waveformer app for this protocol or behaviour:

${description}

Steps:
1. get_state, and read waveformer://guide/wave-strings if you have not already.
2. Plan the signals (clock, control bits, buses) and the cycle each event happens in. Use generic, descriptive names.
3. new_doc with${cycles ? ` cycles ${cycles},` : ' enough cycles for the whole transaction plus a little idle time,'} domains and signals with wave strings.
4. Add arrows (add_arrow) between edges that cause each other, dimensions (add_dimension) for setup/hold times, markers (add_marker) where an interval matters. Use batch_edit for several edits.
5. render_png and look at it. Fix anything wrong and render again.
6. Tell the person what the diagram shows. Do not save unless they ask; the document is open in a tab for them.`
}

export function explainDiagramPrompt(docId?: string): string {
  return `Explain the timing diagram${docId ? ` in tab ${docId}` : ' in the active Waveformer tab'}.

1. describe_diagram for the exact per-cycle values, and render_png if a picture helps.
2. Walk through the behaviour cycle by cycle: what each signal does, which events cause which (arrows), what the dimensions and markers measure.
3. Point out anything that looks like a mistake or an ambiguity (x values, missing handshake responses, glitches) and what you would check next.`
}

export function vcdToDiagramPrompt(path: string, goal?: string): string {
  return `Turn part of a simulation dump into an editable timing diagram in Waveformer.

${goal ? `Goal: ${goal}\n` : ''}1. vcd_open path "${path}" (or vcd_list_signals with a path first).
2. vcd_list_signals with a filter to find the clock and the signals that matter. Keep the list small.
3. vcd_add_rows for those signals, vcd_set_view to the interesting time range, vcd_add_region to highlight it.
4. vcd_import with clock (a signal path) or period_ns. A new tab opens with the diagram.
5. render_png to check it, then clean up with the edit tools (rename rows, add arrows and dimensions) and tell the person what it shows.`
}
