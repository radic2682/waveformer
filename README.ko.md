# Waveformer

[English](README.md)

Verilog 시뮬레이션에서 보는 것 같은 디지털 타이밍 다이어그램을 마우스로 그리는 데스크톱 도구입니다.
큰 VCD 덤프도 같은 화면에서 엽니다.
저장 파일은 그대로 WaveDrom에서 열리는 WaveJSON입니다.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/editor-dark-ko.png">
  <img alt="핸드셰이크 다이어그램을 연 Waveformer 편집 화면" src="docs/images/editor-light-ko.png">
</picture>

앱 소개: [sunhong.dev/apps/waveformer](https://sunhong.dev/apps/waveformer/)

## 기능

- 칸을 클릭하거나 끌어서 신호를 그립니다. High, Low, X, Z, 버스 값.
- 클럭 도메인을 여러 개 둘 수 있고, 도메인마다 주기가 따로 있습니다. async 도메인(시간 격자만)도 됩니다.
- 행은 신호, 버스, 클럭 중 하나입니다. 끌어서 순서를 바꿉니다. 칸막이(실선, 파선, 점선, 굵은 선, 이중선, 빈 칸, 제목)로 행과 도메인을 나눕니다. 행은 사이클 단위로 소수까지 옆으로 밀 수 있습니다.
- 전이와 전이를 잇는 화살표. 다른 클럭 도메인끼리도 됩니다. 레이블, 직선, 곡선.
- 직각 전이와 사선 전이(시뮬레이터식, 데이터시트식).
- 행을 그룹으로 묶고, 타이밍 주석(setup, hold 같은 구간)을 달고, 패턴으로 채우고, 여러 행을 한꺼번에 고칩니다.
- PNG나 SVG로 내보내기(문서, 화면, 어둡게 스타일), 클립보드에 PNG 복사.
- 큰 VCD 파일(수백 MB)도 다이어그램과 같은 화면에서 엽니다. 트리에서 신호를 고르고, 행마다 진법을 정하고, 단추 하나로 화면에 보이는 범위를 편집할 수 있는 다이어그램으로 바꿉니다.
- 구간과 표지: 눈금을 끌면 구간, 클릭하면 표지가 생기고 그 사이 시간이 나옵니다. 범위 확대(R)를 켜고 파형 위를 끌면 그 범위로 확대합니다.
- 아주 멀리 축소해도 짧은 펄스는 보이고, 빽빽한 구간은 활동 띠로 그립니다. 개요에서 파일 전체를 봅니다.
- 파형 위에 그리는 마크업: 펜, 형광펜, 도형, 글자 상자, 화살표, 범위 표시. 파형은 바뀌지 않고, 내보낸 이미지에 들어갑니다.
- 탭, 찾기, WaveJSON 소스 창, 예제가 있는 시작 화면.
- MCP 서버 내장: Claude Code 같은 AI 도우미가 열린 앱에서 파형을 그리고, 고치고, 내보내고, 확인합니다. 모든 변경은 되돌릴 수 있습니다.
- 되돌리기와 다시 실행, 확대와 축소, 라이트와 다크 테마, 한국어와 영어 화면, 자동 업데이트.
- 고칠 때마다 이 컴퓨터에 임시 저장해서, 앱을 닫아도 작업이 남습니다.
- 일반 WaveDrom 파일(JSON5 문법 포함)도 엽니다.

| | |
|---|---|
| ![구간 2개와 표지가 있는 VCD 덤프](docs/images/vcd-ko.png) | ![다이어그램 위의 마크업](docs/images/markup-ko.png) |
| 구간과 표지를 놓은 VCD 덤프 | 마크업: 동그라미, 형광펜, 메모, 범위 표시 |
| ![도메인을 넘는 화살표가 있는 클럭 도메인 2개](docs/images/clock-domains-ko.png) | ![120 ms 덤프를 축소한 화면과 개요](docs/images/zoomed-out-ko.png) |
| 클럭 도메인 2개, 도메인을 넘는 화살표, setup과 hold | 120 ms 전체 축소: 짧은 펄스, X/Z, 개요 |

## 설치

[릴리스 페이지](https://github.com/radic2682/waveformer/releases)에서 설치 파일을 받습니다(Windows).

## 소스에서 빌드

Node.js 22 이상, Rust stable, [Tauri 2 사전 요구 사항](https://v2.tauri.app/start/prerequisites/)이 필요합니다.

```bash
npm install
npm run tauri dev     # 데스크톱 앱 (Vite: http://localhost:5175)
npm run dev           # 브라우저 미리보기 (파일 저장은 다운로드로 대체)
npm test              # 단위 테스트
npm run typecheck
npx tauri build       # 설치 파일(NSIS)
```

## 사용법

| 동작 | 방법 |
|---|---|
| High/Low 토글 | 편집 도구(B)로 칸 클릭. 끌면 같은 값으로 칠합니다 |
| X / Z | Shift+클릭 / Alt+클릭, 또는 우클릭 메뉴 |
| 전이 모양 | 직각(기본, 시뮬레이터처럼 edge에서 바로) / 사선(데이터시트처럼 edge 직후). 그림과 이미지에만 적용됩니다 |
| 버스 값 | 행 오른쪽 `1비트` 배지에서 `버스` 선택. 칸을 클릭하거나 끌어서 값을 입력하고, Enter로 다음 칸. 같은 상자에서 값 표시(원본, hex, dec, bin)와 폭을 고칩니다 |
| 범위 선택 | 선택 도구(S)로 끌기, 또는 편집 도구에서 Ctrl+끌기. 선택 도구에서 Shift+클릭으로 넓히고 Esc로 풉니다 |
| 복사, 잘라내기, 붙여넣기 | 범위에서 Ctrl+C / Ctrl+X / Ctrl+V. 붙여넣기는 마우스가 올라간 칸에서 시작합니다 |
| 채우기, 반전, 지우기 | 1, 0, X, Z로 채우고, I로 High와 Low를 뒤집고, Del로 지웁니다. 버스 값 자동 증가는 우클릭 메뉴에 있습니다 |
| 사이클 삽입, 삭제 | 칸이나 눈금을 우클릭. 기준 도메인에서는 표지와 화살표가 함께 움직입니다 |
| 시간 표지 | 눈금을 클릭하면 추가(K는 마우스 위치에 추가), 끌면 이동, Del로 삭제, 더블클릭이나 F2로 이름 바꾸기. 표지 사이 간격이 눈금과 상태 표시줄에 나옵니다. 26개까지, `waveformer` 블록에만 저장됩니다 |
| 구간 | 눈금에서 끌기. 구간을 끌면 옮기고 끝을 끌면 길이가 바뀝니다. 격자와 다른 끝에 붙습니다(Alt로 끕니다) |
| 범위 확대 | R 또는 도구 막대 단추를 켜고 파형 위를 끌기. Esc로 끝냅니다 |
| 마크업 | 도구 막대 `마크업`(M): 펜, 형광펜, 도형, 글자 상자, 화살표, 범위 표시 |
| 화살표 | 점 도구(P)로 전이 지점에서 다른 전이로 끌어 놓기. 다른 클럭 도메인끼리도 됩니다 |
| 화살표 편집 | 더블클릭: 레이블. 우클릭: 곡선/직선. Del: 삭제 |
| 행 추가 | 이름 열에서 행 사이 경계에 마우스를 올리면 `+ 신호` `+ 버스` `+ 클럭`. 클럭은 도메인 주기로 토글하는 신호이고, 고쳐서 gated clock 등을 만듭니다 |
| 행 순서 | 이름 왼쪽 손잡이를 끌기 |
| 클럭 도메인 | 도구 막대 `+ 클럭`. 머리줄에서 이름과 주기(ns)를 고칩니다 |
| async | 클럭 줄에 마우스를 올려 휴지통을 누르면 클럭 없는 도메인(시간 격자만)이 됩니다. 머리줄 시계 단추로 되살립니다 |
| 확대/축소 | Ctrl+휠, Ctrl+= / Ctrl+- / Ctrl+0 |
| 이미지 | `이미지`로 PNG/SVG 저장, `복사`(Ctrl+Shift+C)로 클립보드에 PNG 복사 |
| 설정 | 톱니 단추(Ctrl+,): 언어(시스템, 한국어, English), 테마(시스템, 어둡게, 밝게), 새 문서 기본값, 정보 |
| 단축키 | 상태 표시줄의 `단축키`, 또는 ? |
| 최근 파일, 끌어다 놓기 | 도구 막대 시계 단추. `.json`, `.json5`, `.wavejson` 파일을 창에 놓으면 엽니다 |
| 저장하지 않은 변경 | 새로 만들기, 열기, 창 닫기 전에 `저장`, `저장 안 함`, `취소`를 묻습니다 |
| 임시 저장 | 고칠 때마다 이 컴퓨터에 자동 보관합니다. 앱을 다시 열면 이어서 작업합니다(파일 저장은 따로) |
| 파일 | Ctrl+N / Ctrl+O / Ctrl+S / Ctrl+Shift+S, 되돌리기 Ctrl+Z / Ctrl+Y |

자세한 안내는 [docs/manual/ko.md](docs/manual/ko.md)에 있습니다([English](docs/manual/en.md)).

## 파일 형식

```jsonc
{
  "signal": [ ["clk", {"name":"clk","wave":"p..."}, {"name":"req","wave":"01.0","node":".a.."}] ],
  "edge": ["a~>b"],
  "waveformer": { "version": 1, "doc": { /* 원본 문서: 색, 정확한 클럭 주기 등 */ } }
}
```

- 맨 위 묶음 하나가 클럭 도메인 하나입니다.
- 다시 열 때 `signal`/`edge`가 `waveformer.doc`에서 만든 것과 같으면 원본을 그대로 복원합니다.
  WaveDrom 쪽에서 고쳤으면 WaveJSON을 해석해 가져오고, 같은 이름 행의 색은 살립니다.
- 일반 WaveDrom 파일(JSON5 문법 포함)도 열 수 있습니다.

## AI 도우미와 함께 쓰기 (MCP)

앱에 MCP 서버가 들어 있습니다. Claude Code 같은 MCP 클라이언트가 지금 열린 문서로 앱에서 할 수 있는 일을 모두 할 수 있습니다. 파형 그리기와 고치기, 파일 열기와 저장, 이미지 내보내기, VCD 뷰어 조작, 그린 결과를 PNG로 받아 확인하기까지 됩니다. AI가 한 변경은 하나씩 되돌리기 단위로 남고, 작은 표시에서 AI가 바꾼 내용을 보고 한 번에 되돌릴 수 있습니다.

1. 설정 → **외부 AI 연결**을 켭니다. `127.0.0.1:47831`에서만 받고, 토큰이 있어야 연결됩니다.
2. 거기 나오는 명령을 복사해 한 번 실행합니다.

   ```sh
   claude mcp add --transport http waveformer http://127.0.0.1:47831/mcp --header "Authorization: Bearer <토큰>"
   ```

   파일로 설정하는 클라이언트용 JSON과, 표준 입출력만 쓰는 클라이언트용 `waveformer.exe --mcp` 명령도 설정에 있습니다.

앱 없이 스크립트로 쓰려면 `mcp/`의 Node 서버(`waveformer-mcp`)가 `.wavejson` 파일을 직접 다룹니다. 도구 목록과 파형 문자열 문법은 [docs/mcp.ko.md](docs/mcp.ko.md)([English](docs/mcp.md))에, 앱 안 서버의 구조는 [docs/design/mcp-in-app.md](docs/design/mcp-in-app.md)에 있습니다.

## 구조

- `mcp/`: MCP 서버(도구, 파형 문자열 해석, 그리기). `src/core/`를 그대로 씁니다
- `src/core/`: 순수 로직. 문서 모델(`model.ts`), 배치와 파형 모양(`geometry.ts`), WaveJSON 변환(`wavedrom.ts`)
- `src/app/`: React 화면. `WaveLayers.tsx`는 화면과 이미지 내보내기가 같이 쓰는 그리기
- `src/bridge/`: Tauri(창, 대화상자, 파일) 접근. 브라우저에서는 대체 동작
- `src-tauri/`: Tauri 2 셸(Rust)
- `scripts/drive*.mjs`: Edge/WebView2를 조작해 스크린샷을 찍는 개발용 스크립트
- `scripts/release-*.mjs`: 릴리스 빌드, 검사, 업데이트 목록

## 라이선스

[MIT](LICENSE)
