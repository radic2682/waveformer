# Editor UX round (approved by the owner)

This is the plan for the editor usability round. Four people work in parallel; the contracts below are
what they share. UI strings follow docs/copy-guide.md; menus follow docs/design/context-menus.md.

## 1. Adding rows

- Name column chips: **+ 신호 · + 버스 · + 텍스트 · + 클럭**. A chip inserts below the selected row
  (or at the end of the domain). Enter on the last row's name adds another row of the same kind.
- **+ 클럭** creates a real clock row: kind `clock` with `{ div: 1|2|4|8…, phase: 0|0.5 (half cycle),
  gates: [start,end) cycle ranges where it is held low }` relative to the domain clock. It draws like the
  domain clock row and its values are derived, not painted. (Domain clock rows stay automatic.)

## 2. Top toolbar

Groups, left to right:
- File: 새 문서 · 열기▾ (VCD 열기, 최근 파일) · 저장▾ (다른 이름으로 저장)
- Edit: 되돌리기 · 다시 실행
- Tools (mutually exclusive): 선택 V · 그리기 B · 연결 L · 서식 붓 P · 마크업 M
- Grid: 1T/½T · 직각/사선
- View: 축소 · % · 확대 · 맞춤 · 개요
- Right: 이미지▾ · 복사▾ · 소스
"사이클 −/+" and "+ 클럭" leave the toolbar (they move to the format bar / domain header).
Overflow collapses into "…" by measured width as today.

## 3. Format bar

A single row under the toolbar whose content follows the editor selection (`SelectionInfo` below):
- nothing: domain period · cycles · row height
- bit cells: 0 · 1 · X · Z · 반전 · 클럭 패턴 · 물결표
- bus segment(s): 값 · 진법 · 자동 증가 · 모양 (뾰족/사각/둥근, radius) · 채우기 · 테두리 · 물결표
- text segment(s): 글자 · 모양 · 정렬 · 물결표
- row(s): 이름 · 색 · 종류/비트 수 · 그룹
- arrow / dimension: 이름표 · 직선/곡선 · 지우기
- clock row: 분주 · 위상 · 게이트
It hides in markup mode. Height ~34px, compact at window height 440.

## 4. Row kinds and handling

- Bit chip: clicking opens the type popover with the bit-count field always editable; 1 = signal,
  2+ = bus (auto conversion, values kept sensibly). Kinds: signal, bus, text, clock.
- Row name: double-click or F2 edits.
- 1-bit rows: click toggles, drag paints (as now).
- Bus/text rows are segment objects:
  - click selects the segment (format bar shows its value/style); Shift/Ctrl+click adds to selection
  - double-click edits the value
  - drag the body moves it; drag an end resizes it
  - drag on empty cells creates a new segment
  - overlap rule: the moved/resized segment overwrites only the overlapped part; the remainder of the
    other segment stays, trimmed. Holding Alt on drop inserts instead (shifts later cells right).
  - each gesture is one undo step

## 5. Markup mode (M)

(This was feedback mode with pen ink before the Markup rename; docs/design/markup.md has the full model.) View-only mode for drawing on top of the waveform. Editing is locked; a floating palette (top right, draggable) offers select, pen, highlighter, eraser, rectangle, rounded rectangle, ellipse, line, arrow, text box and range bracket, with a style row that follows the selection (color, width, dash, fill, opacity, font size, arrowheads). Items live in the document (`doc.markup`), anchored to time (ns) and rows so they follow zoom and scroll, are drawn outside markup mode too, are copied with cell ranges, are included in image export by default (option "마크업 포함") and are readable and writable through MCP (`list_markup`, `add_markup`, `update_markup`, `remove_markup`; `get_ink` and `clear_ink` remain as aliases).

## 6. Context menus

Rebuilt to docs/design/context-menus.md: one data-driven component, icons on every item, groups of 2-5,
no submenus, hide what doesn't apply, danger last, one vocabulary.

## 7. Format painter (P)

Pick the painter, click a source (segment, row or arrow) to copy its format (shape, radius, fill,
border, align, colour, radix — never values), then drag over targets to apply. Double-click the tool
to keep it armed; Esc ends.

## 8. Shortcuts

Ctrl+C/X/V, Ctrl+Shift+V (insert paste), Ctrl+D (duplicate), Del, Ctrl+A, Ctrl+Z/Y, Ctrl+S/Shift+S,
Ctrl+N/O/W/Tab, Ctrl+F, Ctrl+G, F2 (rename), Enter (edit value), 0/1/X/Z, I (invert), arrows move the
selection, Shift+arrows extend, Ctrl+arrows jump by segment, V/B/L/P/F tools, Esc, ? (shortcut sheet).
The shortcut sheet lists all of them.

## 9. Clipboard and paste position

- A thin vertical **cursor** marks the last clicked cell (row, slot). It moves with arrow keys.
- Ctrl+V pastes with the cursor as the top-left, overwriting; a multi-row clip goes down that many rows.
- Ctrl+Shift+V inserts at the cursor, shifting later cells right.
- A copied whole row pastes as new row(s) below the selected row.
- Kind conversion: bit → bus becomes 0/1 values; bus → bit is refused with a message. Cross-domain
  paste is by cycle.
- Before committing, a dashed preview box shows where the paste lands (brief flash).

## Shared contracts

```ts
// src/app/edit/selectionInfo.ts (owned by the editor-interaction work; others import it)
export type SelectionInfo =
  | { kind: 'none'; domainId: string | null }
  | { kind: 'cells'; domainId: string; rowIds: string[]; s0: number; s1: number; rowKinds: RowKind[] }
  | { kind: 'segments'; domainId: string; items: { rowId: string; start: number; end: number }[]; rowKind: 'bus' | 'text' }
  | { kind: 'rows'; rowIds: string[] }
  | { kind: 'arrow'; id: string } | { kind: 'dimension'; id: string }
  | { kind: 'clockRow'; rowId: string }

export type EditorTool = 'select' | 'draw' | 'link' | 'painter' | 'markup'
```
- WaveEditor reports `onSelectionInfo(info)` on every selection change and takes `tool: EditorTool`.
- The format bar acts through the document (`apply(fn)`), plus a small `EditorCommands` handle from
  WaveEditor for things that need editor state (`insertGapAtSelection()`, `editValue()`, `renameRow()`).
- Markup mode = `tool === 'markup'`; the markup overlay is a separate layer component given the same
  viewport transform the gap layer uses.
