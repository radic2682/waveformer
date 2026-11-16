# Waveformer

Verilog 시뮬레이션에서 보는 것 같은 디지털 타이밍 다이어그램을 마우스로 그리는 데스크톱 도구.
저장 파일은 그대로 WaveDrom 에서 열리는 WaveJSON 이다.

## 실행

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
| High/Low 토글 | 손 도구(H)로 칸 클릭. 끌면 같은 값으로 칠한다 |
| X / Z | Shift+클릭 / Alt+클릭, 또는 우클릭 메뉴 |
| 편집 단위 | 1T(한 사이클) / ½T(반 사이클) — G 로 전환 |
| 전이 모양 | 직각(기본, 시뮬레이터처럼 edge 에서 바로) / 사선(데이터시트처럼 edge 직후) — 그림·이미지에만 적용 |
| Bus 값 | 행 오른쪽 `1b` 배지 → Bus. 칸을 클릭/끌어서 값 입력, Enter 로 다음 칸 |
| 화살표 | 점 도구(P)로 전이 지점에서 끌어 다른 전이에 놓기. 다른 클럭 도메인끼리도 된다 |
| 화살표 편집 | 더블클릭: 레이블 · 우클릭: 곡선/직선 · Del: 삭제 |
| 행 추가 | 이름 열에서 행 사이 경계에 마우스를 올리면 `+ 신호` `+ 버스` `+ 클럭` (클럭 = 도메인 주기로 토글하는 신호, 고쳐서 gated clock 등) |
| 행 순서 | 이름 왼쪽 손잡이를 끌기 |
| 클럭 도메인 | 도구 막대 `+ 클럭`. 머리줄에서 이름·주기(ns) 수정 |
| async | 클럭 줄에 마우스를 올려 휴지통 → 클럭 없는 도메인(시간 격자만). 머리줄 시계 단추로 되살림 |
| 확대/축소 | Ctrl+휠, Ctrl+= / Ctrl+- / Ctrl+0 |
| 이미지 | `이미지` → PNG/SVG 저장, `복사`(Ctrl+Shift+C) → 클립보드 PNG |
| 임시 저장 | 고칠 때마다 이 컴퓨터에 자동 보관 — 앱을 다시 열면 이어서 작업 (파일 저장은 따로) |
| 파일 | Ctrl+N / Ctrl+O / Ctrl+S / Ctrl+Shift+S, 되돌리기 Ctrl+Z / Ctrl+Y |

## 파일 형식

```jsonc
{
  "signal": [ ["clk", {"name":"clk","wave":"p..."}, {"name":"req","wave":"01.0","node":".a.."}] ],
  "edge": ["a~>b"],
  "waveformer": { "version": 1, "doc": { /* 원본 문서: 색, 정확한 클럭 주기 등 */ } }
}
```

- 맨 위 묶음 하나 = 클럭 도메인 하나.
- 다시 열 때 `signal`/`edge` 가 `waveformer.doc` 에서 만든 것과 같으면 원본을 그대로 복원한다.
  WaveDrom 쪽에서 고쳤으면 WaveJSON 을 해석해 가져오고, 같은 이름 행의 색은 살린다.
- 일반 WaveDrom 파일(JSON5 문법 포함)도 열 수 있다.

## 구조

- `src/core/` — 순수 로직: 문서 모델(`model.ts`), 배치·파형 모양(`geometry.ts`), WaveJSON 변환(`wavedrom.ts`)
- `src/app/` — React 화면. `WaveLayers.tsx` 는 화면과 이미지 내보내기가 같이 쓰는 그리기
- `src/bridge/` — Tauri(창·대화상자·파일) 접근. 브라우저에서는 대체 동작
- `scripts/drive*.mjs` — Edge/WebView2 를 조작해 스크린샷을 찍는 개발용 스크립트
