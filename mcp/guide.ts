/** Text shown to the model: server instructions, the waveformer://guide resource, prompt bodies. */

export const SERVER_INSTRUCTIONS = `Waveformer draws digital timing diagrams stored as WaveDrom-compatible WaveJSON files.
Files are the state: every tool takes a file "path", reads it, and (for edits) writes it back atomically. Start with create_diagram or open_diagram, then use the edit tools (or batch_edit for many changes in one save), and call render to see the picture.
Time is in cycles of a domain's clock; rows are addressed by name. Read waveformer://guide once for the wave string syntax.`

export const WAVE_STRINGS_GUIDE = `## Wave strings (set_wave, add_signal, add_bus, create_diagram)
One character per time unit (a full cycle by default; pass unit "half" for half cycles):

| char | meaning |
|---|---|
| 0 1 | low / high (bit rows) |
| x | unknown (hatched) |
| z | high impedance |
| = | a new bus value, taken in order from \`values\` (bus rows) |
| . | keep the previous unit's value |
| p n | one clock pulse in this cycle: p = high then low, n = low then high (bit rows, cycle unit) |
| space, _ | ignored, for grouping |

Examples
- \`"0011100"\` on a bit row: low 2 cycles, high 3, low 2.
- \`"x==.=x"\` with \`values ["A5","3C","7F"]\` on a bus: unknown for 1 cycle, A5 for 1 cycle, 3C for 2 cycles ("=" opens a value, "." extends it), 7F for 1 cycle, then unknown.
- \`"==="\` with \`values ["0","0","0"]\` on a bus: three separate boxes that all read 0, with a transition between them (as in WaveDrom). Every "=" starts its own box, even when its value equals the one before; a "." continues the box before it. So a counter or prescaler that repeats a value needs no tricks (no alternating spaces): write one "=" per box.
- split_segment cuts one bus or text box in two at a cycle (the new box keeps the value); merge_segments joins neighbouring boxes with the same value back into one. describe_diagram prints "=" at every box start, so what you read is what is drawn.
- \`"pppp"\` on a bit row draws a 4-cycle clock.
- add_signal / add_bus / create_diagram: after the wave ends the last value holds to the end of the diagram. set_wave changes only the cells the string covers.
- set_wave with from_cycle 4 and wave \`".1"\`: the "." continues the value that precedes cycle 4.
- Text rows (add_text, or set_row_kind text) are label lanes: \`"z=.=z"\` with \`values ["IDLE","ADDR"]\`; z (or x) is an empty span that draws no box.
- Dividers (separator rows between signals or domains, with an optional section title) are added with add_divider and changed with set_divider / remove_divider by their position in the domain.
- A row can be nudged sideways with set_row_shift (cycles, decimals allowed, + is right); the wave string and values are not changed.
- Time breaks (the double wavy line for skipped time) are not in the wave string: use add_gap with a cycle boundary, on one row or on the whole domain; move_gap and remove_gap change it later.

### Repeats (long waves)
\`*N\` repeats the symbol or group before it, so long waves stay short:

| text | meaning |
|---|---|
| \`p*4156\` | 4156 clock pulses |
| \`0*100\` | 100 low cycles |
| \`(01)*8\` | "01" eight times |
| \`(=..)*3\` | "=.." three times |
| \`((01)*2 1)*3\` | groups nest (up to 8 deep) |

- A space ends a count: \`0*3 1\` is three 0s then a 1. The count must follow the \`*\` directly (a space is allowed before it).
- Repeats work wherever a wave string is typed: set_wave, add_signal, add_bus, new_doc / create_diagram, WaveJSON ("wave" fields) and pattern fill.
- Bus values: with \`(=..)*3\` give either one value per "=" as written (every repetition shows that value) or one per "=" after expanding (each repetition takes the next).
- A repeated wave may be longer than the diagram: new documents and set_wave grow the diagram to fit it (up to 100,000 cycles). A wave without repeats that is too long is still an error, so a typo does not silently change the length.
- Bad syntax is an error that names the position: "*" with nothing before it, no count, a count of 0, unmatched parentheses, an empty "()".
- WaveJSON export writes the plain WaveDrom form (no repeats), because WaveDrom has none.

describe_diagram prints rows in exactly this syntax, so you can read a row and write it back. Rows longer than 96 characters are printed with repeats ("p.*4155"); pass from_cycle and to_cycle to read just a part. Very long diagrams: set_zoom with fit, then from_cycle and to_cycle to look at a part.`

export const GUIDE = `# Waveformer MCP guide

## Model
- A diagram is a file (.wavejson / .json). Every tool takes \`path\`. Relative paths start at the server's working directory.
- A diagram has one or more **domains** (clock domains). Each domain has a period in ns and a list of **rows**: 1-bit signals, multi-bit buses, plus an automatic clock row (\`clock:<domain>\`) unless the domain is async. Extra clock rows (add_clock_row) are derived from the domain clock: div, phase (half-cycle delay) and gate ranges held low. The Markup layer (the app Markup tool, key M) holds shapes drawn over the waveform: rectangle, rounded_rectangle, ellipse, line, arrow, text (box or callout), span (a bracket over a time window) and pen or highlighter strokes. Items are anchored to cycles and rows, so they follow zoom and edits. Read them with list_markup, add with add_markup (cycle and row anchors), change with update_markup, remove with remove_markup. Rendered images include markup by default.
- The diagram length is \`cycles\` of the first (base) domain. Other domains cover the same time span with their own clock.
- Cycle numbers are 0-based. Cycle 2 starts at the rising clock edge number 2. Half cycles are written 2.5.
- Rows are named by their signal name ("req"). If two domains reuse a name, write "domain/name". Clock rows are "clock:<domain>".

${WAVE_STRINGS_GUIDE}
## Typical flow
1. create_diagram (path, cycles, domains with signals) or open_diagram.
2. set_wave / add_signal / add_bus / fill_range ... to draw. Use batch_edit to do many in one save.
3. add_arrow for causality (req rising -> ack rising), add_dimension for the time between two edges (t_su, t_hold), add_marker for timing measurements. add_group collapses related rows under one header.
   To start from a simulation dump: vcd_list_signals, then vcd_to_diagram with a small window.
4. render (png or svg) to check the result visually.

## Errors
Tool errors say what is wrong and how to fix the call (unknown row names list the available rows, wave strings that run past the end say how many cycles exist).

## Live sync with the app
The server writes the file atomically (temp file + rename). Open the same file in the Waveformer app to see changes after reload.
`

export function drawProtocolPrompt(description: string, path: string, cycles?: number): string {
  return `Draw a timing diagram with the Waveformer tools for the following protocol or behaviour:

${description}

Steps:
1. Read the waveformer://guide resource if you have not already (wave string syntax).
2. Plan the signals (clock, control bits, buses) and the cycle each event happens in. Use generic, descriptive signal names.
3. Call create_diagram with path "${path}"${cycles ? ` and cycles ${cycles}` : ' and enough cycles to show the whole transaction plus a little idle time'}, giving each signal a wave string (use overwrite true only if the user asked to replace an existing file).
4. Add causality arrows (add_arrow) between the edges that cause each other, with short labels, and markers (add_marker) where a time interval matters. Use batch_edit when making several edits.
5. Call render with format "png" and look at the result. Fix anything that looks wrong (set_wave, move_row, set_cycles) and render again.
6. Tell the user the file path and summarise what the diagram shows.`
}

export function explainDiagramPrompt(path: string): string {
  return `Explain the timing diagram stored at "${path}".

1. Call describe_diagram for the exact per-cycle values (and render with format "png" if a picture helps).
2. Walk through the behaviour cycle by cycle: what each signal does, which events cause which (arrows), and what the markers measure.
3. Point out anything that looks like a mistake or an ambiguity (unknown x values, missing handshake responses, glitches), and say what you would check next.`
}
