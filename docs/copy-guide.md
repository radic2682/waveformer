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

| English | Korean | Notes |
|---|---|---|
| signal | 신호 | a one-bit row |
| bus | 버스 | a multi-bit row with values |
| clock | 클럭 | a row that toggles at the domain period |
| clock domain | 클럭 도메인 | `도메인` when short |
| async domain | async | a domain with no clock, time grid only |
| cycle | 사이클 | `1T` = one cycle, `½T` = half cycle |
| cell | 칸 | one cycle or half cycle of one row |
| transition | 전이 | an edge where the value changes |
| arrow | 화살표 | links two transitions |
| label | 레이블 | text on an arrow or bus cell |
| row | 행 | `이름 열` holds the row names |
| header row | 머리줄 | domain name and period |
| high / low | High / Low | proper nouns, as in simulators |
| X / Z | X / Z | unknown / high impedance |
| period | 주기 | in ns |
| edge | edge | clock edge, kept in English |
| gated clock | gated clock | kept in English |
| hand tool / point tool / select tool | 손 도구 / 점 도구 / 선택 도구 | toolbar names `그리기` / `연결` / `선택` |
| range | 범위 | a selected block of cells |
| time marker | 표지 | named A, B, C on the ruler |
| ruler | 눈금 | cycle numbers on the header row |
| insert / delete cycle | 사이클 삽입 / 사이클 삭제 | delete a row or item is `삭제`, clear cell values is `지우기` |
| settings | 설정 | |
| shortcut sheet | 단축키 | |
| square / slanted transition | 직각 / 사선 | |
| export image | 이미지 내보내기 | |
| draft (auto-save) | 임시 저장 | kept on this computer |
| undo / redo | 실행 취소 / 다시 실행 | |
| zoom | 확대 / 축소 | |
| WaveJSON, WaveDrom | WaveJSON, WaveDrom | proper nouns |

## English style

Plain, short, sentence case. Same terms as the glossary (signal, bus, clock, clock domain, cycle, cell, transition, arrow).
No marketing language.
