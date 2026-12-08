<p align="center">
  <img src="design/logo/waveformer-icon.png" width="96" alt="Waveformer 로고">
</p>

<h1 align="center">Waveformer: 마우스로 그리는 타이밍 다이어그램</h1>

<p align="center">
  시뮬레이터에서 보는 것 같은 디지털 타이밍 다이어그램을 그리고, 큰 VCD 덤프도 같은 화면에서 엽니다.<br>
  저장 파일은 그대로 WaveDrom에서 열리는 WaveJSON입니다.
</p>

<p align="center">
  <img alt="Version 0.4.7" src="https://img.shields.io/badge/version-0.4.7-2563eb">
  <img alt="Tauri 2" src="https://img.shields.io/badge/Tauri-2-24c8db">
  <img alt="React 19" src="https://img.shields.io/badge/React-19-149eca">
  <img alt="Platform: Windows" src="https://img.shields.io/badge/platform-Windows-0078d4">
  <img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-16a34a">
</p>

<p align="center"><a href="https://sunhong.dev/apps/waveformer/">웹사이트</a> · <a href="README.md">English</a></p> <!-- release-scan-allow: 사용자가 일부러 공개하는 블로그 주소 -->

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/editor-dark-ko.png">
    <img src="docs/images/editor-light-ko.png" width="900" alt="핸드셰이크 다이어그램을 연 Waveformer 화면. 클럭, 요청, 응답, 데이터 행과 전이 사이의 화살표가 보입니다">
  </picture>
</p>

> **상태:** 알파입니다. 그리기, VCD 보기, 마크업, MCP 서버는 동작하지만 화면과 파일 세부 사항은 버전마다 바뀔 수 있습니다.

## 왜 Waveformer인가

글로 쓰는 도구는 파형을 말로 적은 뒤에야 그림이 나옵니다. 시뮬레이터 뷰어는 실제 파형을 보여 주지만, 문서나 리뷰에 넣을 깔끔한 그림으로 고칠 수는 없습니다. Waveformer는 그 사이에 있습니다.

- **적지 말고 그립니다.** 칸을 클릭하거나 끌어서 High, Low, X, Z, 버스 값을 칠합니다. 전이끼리 화살표로 잇고, 다른 클럭 도메인끼리도 이을 수 있습니다. 화면은 시뮬레이터와 같은 모양입니다.
- **WaveDrom과 호환되는 파일.** WaveJSON으로 저장하고, 원본 문서는 `waveformer` 블록에 함께 남깁니다. 일반 WaveDrom 파일도 엽니다.
- **큰 VCD 덤프도 같은 화면에서.** 수백 MB 덤프를 열고, 트리에서 신호를 고르고, 구간과 표지를 놓고, 화면에 보이는 범위를 단추 하나로 편집할 수 있는 다이어그램으로 바꿉니다.
- **리뷰를 위한 마크업.** 파형 위에 글리치를 동그라미 치고, edge를 형광펜으로 칠하고, 시간 범위를 묶고, 메모를 남깁니다. 파형은 바뀌지 않고 내보낸 이미지에 들어갑니다.
- **MCP 서버 내장.** Claude Code 같은 AI 도우미가 열린 앱에서 다이어그램을 그리고, 고치고, 내보내고, 확인합니다. AI가 고친 것은 한 번에 하나씩 되돌릴 수 있습니다.
- **내 컴퓨터 안에서만.** 문서는 이 컴퓨터에 있고, 고치는 동안 임시 저장도 이 컴퓨터에 남습니다. 올리는 것은 없고, MCP 서버는 직접 켜기 전까지 꺼져 있습니다.

## 기능

### 큰 VCD 덤프

눈금을 끌면 구간, 클릭하면 표지가 생기고 그 사이 시간이 나옵니다. 범위 확대(`R`)를 켜고 파형 위를 끌면 그 범위로 확대합니다. 행마다 hex, dec, bin으로 값을 볼 수 있습니다.

<p align="center">
  <img src="docs/images/vcd-ko.png" width="900" alt="눈금 위에 구간 2개와 표지가 있고 표지 사이의 시간이 나오는 VCD 덤프">
</p>

### 파형 위의 마크업

펜, 형광펜, 사각형, 타원, 직선, 화살표, 글자 상자, 범위 표시. 확대하거나 스크롤하거나 행을 넣어도 그린 자리에 그대로 있습니다.

<p align="center">
  <img src="docs/images/markup-ko.png" width="900" alt="파형 위에 동그라미, 형광펜, 메모, 범위 표시를 그린 다이어그램">
</p>

### 클럭 도메인

도메인마다 주기가 따로 있고, 머리줄에 단위와 주파수가 함께 나옵니다. 클럭 없이 시간 격자만 있는 async 도메인도 됩니다. 화살표는 도메인을 넘을 수 있고, setup과 hold 구간도 달 수 있습니다.

<p align="center">
  <img src="docs/images/clock-domains-ko.png" width="900" alt="도메인을 넘는 화살표와 setup, hold 주석이 있는 클럭 도메인 2개">
</p>

### 멀리 축소한 화면

짧은 펄스는 계속 보이고, 빽빽한 구간은 활동 띠로 그리고, 개요 띠에서 파일 전체와 지금 화면이 차지하는 부분을 봅니다.

<p align="center">
  <img src="docs/images/zoomed-out-ko.png" width="900" alt="120 ms 덤프를 축소한 화면. 짧은 펄스와 X, Z 값이 보이고 파형 아래에 개요 띠가 있습니다">
</p>

그 밖에: 직각 전이와 사선 전이, 행 그룹과 칸막이, 사이클 단위로 밀기, 패턴 채우기, PNG와 SVG 내보내기(PNG 복사도 됩니다), 탭, 찾기, WaveJSON 소스 창, 라이트와 다크 테마, 한국어와 영어 화면, 자동 업데이트.

## 설치

[Releases](https://github.com/radic2682/waveformer/releases/latest) 페이지에서 설치 파일을 받습니다(Windows).

- `Waveformer_<version>_x64-setup.exe`를 실행합니다. 설치 창에는 **설치** 단추, **설치 위치 바꾸기** 링크, 언어 메뉴(한국어, English)가 있습니다. 현재 사용자 기준으로 설치하므로 관리자 권한이 필요 없습니다. 이미 설치되어 있으면 **업데이트**나 **다시 설치**를 고를 수 있습니다.
- 설치 파일에 코드 서명이 없어서 처음 실행할 때 Windows SmartScreen이 "Windows의 PC 보호"를 띄울 수 있습니다. **추가 정보**를 누른 뒤 **실행**을 누르세요.
- 앱 안에서 하는 업데이트도 같은 설치 창을 쓰고 설정은 그대로 둡니다. 제거해도 저장한 파일과 설정은 남습니다.

## 사용법

도구 막대에서 **선택**(`V`), **편집**(`B`), **마크업**(`M`) 중 하나를 고릅니다. 편집은 둘째 줄에 **값 그리기**, **화살표**(`L`), **서식 복사**, **물결표** 모드가 있습니다.

| 동작 | 방법 |
|---|---|
| High / Low 바꾸기 | 편집 도구, 값 그리기, 칸 클릭. 끌면 같은 값으로 칠합니다 |
| X / Z | Shift+클릭 / Alt+클릭, 또는 우클릭 메뉴 |
| 버스 값 | 행 오른쪽 `1bit` 배지를 눌러 `버스`를 고릅니다. 칸을 클릭하거나 끌어서 값을 입력하고, Enter로 다음 칸으로 갑니다. 같은 창에서 진법(원래대로, hex, dec, bin)과 너비를 정합니다 |
| 행 추가 | 이름 열에서 행 사이 경계에 마우스를 올리고 둥근 `+`가 있는 줄을 누르거나, 도메인 끝의 `+ 신호 ▾`를 씁니다. 신호, 버스, 텍스트, 클럭, 칸막이 |
| 행 순서 바꾸기 | 이름 왼쪽 손잡이를 끕니다 |
| 클럭 도메인 | 도구 막대 `+ 클럭`. 머리줄에 주기가 단위와 함께, 주파수가 나옵니다. `2.5us`나 `100 MHz`처럼 입력해 바꿉니다 |
| 범위 선택 | 선택 도구로 끌거나, 편집 도구에서 Ctrl+끌기. 그다음 복사, 잘라내기, 붙여넣기, 채우기(1, 0, X, Z), 뒤집기(I), 비우기(Del) |
| 사이클 삽입 / 삭제 | 칸이나 눈금을 우클릭 |
| 표지 | 눈금을 클릭합니다(K는 마우스 위치에 추가). 표지 사이 간격이 눈금과 상태 표시줄에 나옵니다 |
| 구간, 범위 확대 | 눈금을 끌면 구간. R을 누르고 파형 위를 끌면 그 범위로 확대 |
| 화살표 | 편집 도구, 화살표 모드(L): 전이에서 다른 전이로 끕니다. 화살표를 더블클릭하면 레이블, 둥근 손잡이를 끌면 휩니다 |
| 마크업 | 마크업 도구(M): 펜, 형광펜, 도형, 글자 상자, 화살표, 범위 표시 |
| 확대 | Ctrl+휠, Ctrl+= / Ctrl+- / Ctrl+0. `맞춤`은 창이 바뀔 때마다 다시 맞춥니다. Ctrl+Shift+M으로 개요를 켜고 끕니다 |
| 이미지 | `이미지`는 PNG나 SVG로 저장, `복사`(Ctrl+Shift+C)는 PNG를 복사합니다 |
| 앱 메뉴 | 로고를 누릅니다. 새 문서, 열기, 최근 파일, 내보내기, 이미지 복사, 단축키 보기, 사용 설명서, 테마, 업데이트 확인, 설정, 정보 보기 |
| 설정, 단축키 | 톱니 단추(Ctrl+,). 단축키는 설정에서 바꿀 수 있습니다. 상태 표시줄의 `단축키`(또는 `?`)에 목록이 있습니다 |
| 파일 | Ctrl+N / Ctrl+O / Ctrl+S / Ctrl+Shift+S. `.json`, `.json5`, `.wavejson` 파일을 창에 끌어다 놓으면 엽니다 |

고치는 동안 모든 변경이 이 컴퓨터에 임시 저장되어 앱을 닫아도 작업이 남습니다. 전체 안내는 [docs/manual/ko.md](docs/manual/ko.md)([English](docs/manual/en.md))에 있습니다.

## 파일 형식

```jsonc
{
  "signal": [ ["clk", {"name":"clk","wave":"p..."}, {"name":"req","wave":"01.0","node":".a.."}] ],
  "edge": ["a~>b"],
  "waveformer": { "version": 1, "doc": { /* 원본 문서: 색, 정확한 클럭 주기 등 */ } }
}
```

- 최상위 그룹 하나가 클럭 도메인 하나입니다.
- 열 때 `signal`과 `edge`가 `waveformer.doc`에서 나올 내용과 같으면 원본을 그대로 되살립니다. WaveDrom에서 고친 파일이면 WaveJSON을 읽고, 이름이 같은 행은 색을 유지합니다.
- 일반 WaveDrom 파일(JSON5 문법 포함)도 엽니다.

## AI 도우미와 쓰기(MCP)

앱에 MCP 서버가 들어 있습니다. Claude Code 같은 MCP 클라이언트가 열려 있는 문서에서 앱에서 할 수 있는 일을 합니다. 다이어그램 그리기와 고치기, 파일 열기와 저장, 이미지 내보내기, VCD 뷰어 조작, 결과 확인용 PNG 만들기입니다. AI가 고친 내용은 작은 배지에 목록으로 나오고, **모두 되돌리기** 단추가 있습니다.

1. 설정 → **외부 AI 연결**에서 켭니다. `127.0.0.1:47831`에서만 받고 토큰이 필요합니다.
2. 거기 나온 명령을 복사해 한 번 실행합니다.

   ```sh
   claude mcp add --transport http waveformer http://127.0.0.1:47831/mcp --header "Authorization: Bearer <token>"
   ```

   설정에는 파일로 설정하는 클라이언트용 JSON 예시와, stdio만 쓰는 클라이언트용 `waveformer.exe --mcp` 줄도 있습니다.

앱 없이 스크립트에서 쓰려면 `mcp/`의 독립 Node 서버(`waveformer-mcp`)가 `.wavejson` 파일을 직접 다룹니다. 도구 목록과 wave 문자열 문법은 [docs/mcp.ko.md](docs/mcp.ko.md)([English](docs/mcp.md)), 내장 서버의 동작은 [docs/design/mcp-in-app.md](docs/design/mcp-in-app.md)를 보세요.

## 소스에서 빌드

Node.js 22 이상, Rust stable 툴체인, [Tauri 2 사전 준비물](https://v2.tauri.app/start/prerequisites/)이 필요합니다. 자세한 내용은 [CONTRIBUTING.md](CONTRIBUTING.md)에 있습니다.

```bash
git clone https://github.com/radic2682/waveformer.git
cd waveformer
npm install
npm run tauri dev
```

| 명령 | 용도 |
| --- | --- |
| `npm run tauri dev` | 데스크톱 앱 실행(Vite는 http://localhost:5175) |
| `npm run dev` | 브라우저 미리보기(저장은 다운로드로 대신합니다) |
| `npm test` | 단위 테스트 |
| `npm run typecheck` | 앱과 설치 창 UI의 타입 검사 |
| `npm run build` | 타입 검사와 프런트엔드 빌드 |
| `npx tauri build` | 설치 파일(NSIS) 빌드 |
| `npm run setup:dev` | 가짜 백엔드로 설치 창 미리 보기 |
| `npm run test:scripts` | 릴리스 스크립트 테스트 |
| `node scripts/release-scan.mjs` | 추적 중인 파일에서 개인 경로, 이메일, 금지어 검사 |

## 프로젝트 구조

- `src/core/`: 순수 로직. 문서 모델(`model.ts`), 배치와 파형 모양(`geometry.ts`), WaveJSON 변환(`wavedrom.ts`)
- `src/app/`: React 화면. `WaveLayers.tsx`는 화면과 이미지 내보내기에서 함께 그립니다
- `src/bridge/`: Tauri 접근(창, 대화상자, 파일). 브라우저에서는 대체 동작을 씁니다
- `src-tauri/`: Tauri 2 셸(Rust)과 NSIS 설치 훅
- `setup/`: 설치 창
- `mcp/`: MCP 서버(도구, wave 문자열 해석, 그리기). `src/core/`를 재사용합니다
- `scripts/`: 개발용 구동 스크립트(`drive*.mjs`)와 릴리스 스크립트(`release-*.mjs`)
- `docs/`: 사용 안내, MCP 설명서, 문구 가이드, 릴리스 노트

## 라이선스

[MIT](LICENSE)
