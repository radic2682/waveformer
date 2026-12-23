# Copy guide

Waveformer's UI is written in Korean first. Docs and release notes are English first, with Korean
alongside where a Korean file exists.

## Korean style

- Plain, short sentences. Say what happens, not how clever it is. 합니다체 for sentences (`저장했습니다`, `확인하세요`), never 해요체. Buttons and tooltips are just the action (`저장`, `이미지로 내보내기`).
- Attach particles to Latin words, numbers and placeholders: `clk의`, `주기를`, `{name}에서`. Never `clk 의`.
- One word per thing: **칸** = one cell of a wave row, **창** = app window or dialog, **화면** = screen. Versions are **버전**, never 판.
- No em-dash connectors, no stacked parentheses, no instruction tails like "(눌러서 … · …)".
- Tooltips: one short sentence or just the action name, with the shortcut in parentheses at the end: `새로 만들기 (Ctrl+N)`.
- No translationese, no coined verbs, nothing that reads like an AI wrote it. No emoji.
- Errors say what happened and what to do: `파일을 열지 못했습니다. WaveJSON 형식인지 확인하세요.`

## Glossary

Keep these terms fixed everywhere (UI, README, manual).

| English | Korean | UI English | Notes |
|---|---|---|---|
| signal | 신호 | signal | a one-bit row |
| bus | 버스 | bus | a multi-bit row with values |
| clock | 클럭 | clock | a row that toggles at the domain period |
| clock domain | 클럭 도메인 | clock domain / domain | `도메인` when short |
| async domain | async | async domain | a domain with no clock, time grid only |
| cycle | 사이클 | cycle | `1T` = one cycle, `½T` = half cycle |
| cell | 칸 | cell | one cycle or half cycle of one row |
| transition | 전이 | transition | an edge where the value changes |
| arrow | 화살표 | arrow | links two transitions |
| label | 레이블 | label | text on an arrow or bus cell |
| row | 행 | row | `이름 열` holds the row names |
| header row | 머리줄 | header row | domain name and period |
| high / low | High / Low | High / Low | proper nouns, as in simulators |
| X / Z | X / Z | X / Z | unknown / high impedance |
| period | 주기 | period | in ns |
| edge | edge | edge | clock edge, kept in English |
| gated clock | gated clock | gated clock | kept in English |
| edit tool / select tool | 편집 / 선택 | Edit / Select | toolbar names `선택` / `편집` / `마크업`. Dragging from a transition inside Edit links an arrow, and the `화살표` / Arrow mode does only that; Edit also holds the format copy mode (`서식 복사` / Copy format) |
| range | 범위 | range | a selected block of cells |
| markup | 마크업 | markup | shapes, text and strokes drawn over the waveform; the tool is `마크업` / Markup. Its kinds: 사각형 / Rectangle, 둥근 사각형 / Rounded rectangle, 타원 / Ellipse, 직선 / Line, 화살표 / Arrow, 글자 상자 / Text box, 범위 표시 / Range bracket |
| row shift | 밀기 | shift | a row moved sideways by cycles (`+0.5T` is half a cycle right); menu `왼쪽으로 밀기` / `오른쪽으로 밀기` / `밀기 초기화` |
| divider | 칸막이 | divider | a full-width separator row; styles 실선 / 파선 / 점선 / 굵은 선 / 이중선 / 빈 칸 / 제목 (Solid / Dashed / Dotted / Thick / Double / Blank / Title) |
| time marker | 표지 | marker | named A, B, C on the ruler |
| ruler | 눈금 | ruler | cycle numbers on the header row |
| gap (time break) | 물결표 | gap | double wavy line for skipped time |
| text row | 텍스트 | text | a label lane, spans with free text and no bit width |
| insert / delete cycle | 사이클 삽입 / 사이클 지우기 | Insert cycle / Delete cycle | menus: removing an object is `지우기`, emptying cell values is `비우기` |
| settings | 설정 | Settings | |
| shortcut sheet | 단축키 | Shortcuts | |
| square / slanted transition | 직각 / 사선 | Square / Slanted | |
| export image | 이미지 내보내기 | Export image | |
| draft (auto-save) | 임시 저장 | draft | kept on this computer |
| undo / redo | 실행 취소 / 다시 실행 | Undo / Redo | |
| zoom | 확대 / 축소 | Zoom in / Zoom out | |
| WaveJSON, WaveDrom | WaveJSON, WaveDrom | WaveJSON, WaveDrom | proper nouns |

In markup menus, `화살표` is the markup arrow (a drawn shape), not the arrow that links two transitions; the menu names the object (`마크업 지우기`). Choice rows in a menu use two-character labels (`실선`, `파선`, `점선`) so they fit on one line.

Extra English terms: dimension (치수, a measured time between two transitions), group (그룹), region (구간, VCD viewer), marker (표지), step (편집 단위, 1T or ½T), Select / Edit / Markup (선택 / 편집 / 마크업, the tools).

### Menu vocabulary

Right-click menus follow docs/design/context-menus.md. One name per action everywhere; name the object when an action is on an object.

| Action | Korean | English | Notes |
|---|---|---|---|
| remove an object | `{object} 지우기` | Delete {object} | 화살표 지우기, 행 지우기, 구간 지우기, 표지 지우기, 치수 지우기, 도메인 지우기, 사이클 지우기. Always the last group, red text |
| empty cell values | 칸 비우기 | Clear cells | the cells stay, only values go |
| take out of a list or view | 빼기 | Remove | 신호 빼기, 목록에서 빼기. The source is untouched |
| rename | 이름 바꾸기 | Rename | same words for domain, group, region |
| change a setting | `{thing} 바꾸기` | Change {thing} | 주기 바꾸기, 색 바꾸기…, 레이블 바꾸기… |
| convert | `{kind}로 바꾸기` | Make {kind} / Convert to {kind} | 신호로 바꾸기, 직선으로 바꾸기. A toggle shows only the other state |
| split / merge segments | 구간 나누기 / 구간 합치기 | Split segment / Merge segments | bus and text rows; split at the clicked cell, merge equal-valued neighbours |
| add | `{object} 추가` | Add {object} | 신호 추가, 버스 추가, 도메인 추가, 표지 추가, 구간 추가 |
| fill values | 채우기 | Fill | inline row: 0, 1, X, Z, as in the format bar |
| select | `{object} 선택` | Select {object} | 행 선택, 사이클 선택 |
| group / ungroup | 그룹으로 묶기 / 그룹 풀기 | Group rows / Ungroup | |
| move | 위로 옮기기 / 아래로 옮기기 | Move up / Move down | |
| expand / collapse | 펼치기 / 접기 | Expand / Collapse | toggles flip the label |
| show / hide | 보이기 / 숨기기 | Show / Hide | 개요 보이기 / 개요 숨기기 |
| copy a path | 경로 복사 | Copy path | |
| gap | 물결표 넣기 (행) / (도메인) | Add gap (row) / (domain) | the parenthesis says how far the gap reaches; same for 지우기 |

`…` only when a box or window that needs more input follows (값 입력…, 패턴 채우기…, 색 바꾸기…). Actions that run at once or only start in-place editing have none. No explanation tails, and a parenthesis only to remove ambiguity.

## English style

Native-sounding UI English in the tone of a polished pro app. Sentence case everywhere, no marketing language, no exclamation marks.

- Tooltips are short imperative or noun phrases without a final period: `Add bus`, `Zoom in (Ctrl+=)`. Shortcuts go in parentheses at the end.
- Status hints and errors are full sentences with a period. Errors say what happened and what to do: `Can't open the file.`
- Use the glossary terms above and nothing else (signal, bus, clock, clock domain, cycle, cell, transition, arrow, marker, dimension, group, range).
- Plurals use `{n#cycle|cycles}`-style forms in the catalog, Korean particles use `{name@을/를}`.
- Catalogs live in `src/i18n/ko.ts` (source of truth) and `src/i18n/en.ts`; a missing key is a type error. Proper nouns and units (WaveDrom, PNG, SVG, VCD, ns, MHz, hex, dec, bin, 1T, ½T) are not translated.
