# Waveformer MCP 서버

`waveformer-mcp`는 AI 도우미(Claude Code, Claude Desktop, Cursor 등)가 Waveformer 타이밍 다이어그램을 만들고, 읽고, 고치고, 이미지로 그릴 수 있게 하는 [MCP](https://modelcontextprotocol.io) 서버입니다. 데스크톱 앱이 여는 것과 같은 WaveDrom 호환 `.wavejson` 파일을 다루고, 그림도 앱의 이미지 내보내기와 같은 그리기 코드로 만들어 똑같이 보입니다.

- 연결 방식: stdio. Node 20 이상.
- 상태: 파일. 모든 도구가 `path`를 받아 파일을 읽고, 고치는 도구는 임시 파일에 쓴 뒤 이름을 바꾸는 방식으로 한 번에 저장합니다. 서버에는 열어 둔 문서가 없습니다.
- 그리기: SVG는 텍스트로, PNG는 MCP 이미지로 돌려줍니다(`@resvg/resvg-js`로 변환).

## 설치

이 저장소에서:

```sh
npm install
npm run build:mcp        # mcp/dist/waveformer-mcp.mjs 를 만듭니다
```

서버는 파일 하나로 묶입니다. 묶음 밖에 남는 실행 의존성은 `@resvg/resvg-js`(미리 빌드된 바이너리, 컴파일러 필요 없음) 하나입니다. `mcp/package.json`은 따로 배포할 `waveformer-mcp` 패키지(`bin: waveformer-mcp`)를 설명합니다. 배포하면 저장소 없이 `npx waveformer-mcp`로 쓸 수 있습니다.

### Claude Code

```sh
# 직접 빌드한 파일
claude mcp add waveformer -- node /절대/경로/waveformer/mcp/dist/waveformer-mcp.mjs

# 배포된 패키지
claude mcp add waveformer -- npx -y waveformer-mcp
```

### Claude Desktop

`claude_desktop_config.json`(설정, 개발자, 설정 편집)에 추가합니다.

```json
{
  "mcpServers": {
    "waveformer": {
      "command": "node",
      "args": ["/절대/경로/waveformer/mcp/dist/waveformer-mcp.mjs"],
      "env": { "WAVEFORMER_MCP_ROOT": "/절대/경로/diagrams" }
    }
  }
}
```

배포된 패키지는 `"command": "npx", "args": ["-y", "waveformer-mcp"]`로 씁니다.

### Cursor

프로젝트의 `.cursor/mcp.json` 또는 전체 설정 `~/.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "waveformer": {
      "command": "node",
      "args": ["/절대/경로/waveformer/mcp/dist/waveformer-mcp.mjs"]
    }
  }
}
```

### 환경 변수

| 변수 | 효과 |
|---|---|
| `WAVEFORMER_MCP_ROOT` | 모든 파일 경로를 이 폴더 안으로 가둡니다(상대 경로는 여기서 시작하고 `..`로 나가는 경로는 거절). 없으면 상대 경로는 서버의 작업 폴더에서 시작하고 절대 경로도 쓸 수 있습니다. |
| `WAVEFORMER_FONT_DIR` | PNG를 그릴 때 쓸 글꼴 폴더를 더합니다. 시스템 글꼴은 자동으로 읽습니다. 글꼴이 없는 컴퓨터에서는 PNG에 글자가 빠지므로 글꼴을 설치하거나 이 폴더를 지정하세요. |

## 개념

- **다이어그램**에는 **도메인**(클럭 도메인)이 하나 이상 있습니다. 도메인은 주기(ns로 저장하며 `period_ns`에는 ns 숫자나 `"2.5us"`, `"100 MHz"`처럼 단위를 붙인 글자를 쓸 수 있습니다)와 행 목록을 갖고, async가 아니면 `clock:<도메인>`이라는 클럭 행이 자동으로 붙습니다.
- **행**은 1비트 신호 또는 여러 비트 버스이고 이름(`req`)으로 부릅니다. 두 도메인이 같은 이름을 쓰면 `도메인/이름`으로 씁니다.
- **사이클**은 0부터 세고 행이 속한 도메인의 사이클입니다. 반 사이클은 `2.5`로 씁니다. 다이어그램 길이는 첫(기준) 도메인의 `cycles`입니다.
- 화살표 끝은 `{row, cycle}`입니다. 클럭 edge에 붙이려면 행에 `clock:clk`를 씁니다.
- 표지는 ns 또는 기준 도메인 사이클로 놓고, 만든 순서대로 A, B, ... 로 부릅니다.

## 파형 문자열

글자 하나가 시간 한 단위입니다. 기본은 한 사이클이고 `unit: "half"`면 반 사이클입니다.

| 글자 | 뜻 |
|---|---|
| `0` `1` | Low / High (bit 행) |
| `x` | 모름(빗금) |
| `z` | 하이 임피던스 |
| `=` | 새 버스 값. `values`에서 차례로 가져옵니다(bus 행) |
| `.` | 앞 단위의 값을 이어 갑니다 |
| `p` `n` | 한 사이클에 클럭 펄스 하나: `p`는 High 뒤 Low, `n`은 Low 뒤 High (bit 행, 사이클 단위) |
| 공백, `_` | 무시 |

```text
"0011100"                       bit: Low 2사이클, High 3, Low 2
"x==.x" + values ["A5","3C"]    bus: 모름, A5(1사이클), 3C(2사이클), 모름
"pppp"                          4사이클 클럭
```

- `add_signal`, `add_bus`, `create_diagram`: 문자열이 끝난 뒤에는 마지막 값이 끝까지 이어집니다.
- `set_wave`는 문자열이 덮는 칸만 바꿉니다. 맨 앞 `.`은 `from_cycle` 앞의 값을 이어 갑니다.
- `=` 하나가 상자 하나입니다(WaveDrom과 같음). `===`에 값 `["0","0","0"]`을 주면 0이 적힌 상자 셋이 전이를 사이에 두고 나뉩니다. `.`은 앞 상자를 이어 갑니다. 나중에 `split_segment`(한 상자를 사이클에서 둘로 나눔)와 `merge_segments`(값이 같은 이웃 상자를 합침)로 바꿀 수 있습니다. 파일에는 `waveformer` 블록의 `breaks`로 저장되고, WaveDrom `wave`에는 나눈 자리마다 `=`가 적힙니다.
- 문자열이 다이어그램보다 길면 오류가 나고, 먼저 `set_cycles`나 `insert_cycles`를 부르라고 알려 줍니다.
- `describe_diagram`은 행을 같은 문법으로 보여 주므로 읽은 행을 그대로 다시 쓸 수 있습니다.

## 도구

모든 도구가 `path`를 받습니다. 고치는 도구는 파일을 저장하고 바뀐 내용을 돌려줍니다.

```text
Saved a.wavejson.
Wrote 1 cycle to "ready" from cycle 5.

Changes:
  ~ row ready [bit]: 0001111100
    was: 0001100000
```

오류 메시지는 무엇이 잘못됐고 어떻게 고칠지 알려 줍니다. 예: `No row named "rqe". Rows: "req", "ack". Did you mean "req"?`

### 파일과 보기

| 도구 | 인자 | 하는 일 |
|---|---|---|
| `create_diagram` | `path`, `cycles?`, `domains?`, `overwrite?` | 새 파일. `domains`: `[{name?, period_ns?, async?, signals?: [{name, kind?: bit/bus/clock, wave?, values?, unit?, width?, radix?, color?}]}]`. 파일이 있으면 `overwrite` 없이는 실패. |
| `open_diagram` | `path` | 파일을 읽어 확인하고 요약을 돌려줌 |
| `describe_diagram` | `path`, `format?: text/json` | 요약: 도메인, 사이클별 파형 문자열이 있는 행, 화살표(`#n`), 표지, 마크업(`#n`, 한 줄씩) |
| `list_markup` | `path` | 파형 위의 마크업(사각형, 타원, 직선, 화살표, 글자 상자, 범위 표시, 펜): 항목마다 종류, 자리(사이클과 행), 글자, 스타일, 그리고 개수, 시간 범위(ns), 글자 상자의 글자. `get_markup`과 예전 이름 `get_ink`도 같습니다. |
| `save_diagram` | `path`, `save_as?`, `overwrite?` | 표준 형태로 다시 쓰거나 사본 저장 |
| `render` | `path`, `format?: png/svg`, `style?: screen/paper/dark`, `ruler?: cycle/time/off`, `grid?`, `scale?`, `transparent?`, `zoom?`, `edge_style?: square/slope`, `markup?`(기본 true), `output_path?` | PNG는 이미지로, SVG는 텍스트로 돌려주고 원하면 파일로도 저장 |
| `export_wavedrom` | `path`, `out_path?`, `include_extension?` | WaveDrom WaveJSON 텍스트(기본은 Waveformer 블록 없는 순수 WaveDrom) |
| `import_wavedrom` | `path`, `json`, `overwrite?` | WaveJSON 텍스트나 객체로 새 다이어그램. 묶음은 도메인, `node`/`edge`는 화살표가 됩니다. |
| `batch_edit` | `path`, `ops[]` | 여러 편집을 한 번에 저장(아래 참고) |

### 행

| 도구 | 인자 |
|---|---|
| `add_signal` | `name`, `domain?`, `wave?`, `values?`, `unit?`, `color?`, `index?` |
| `add_bus` | `name`, `domain?`, `width?`, `radix?: hex/dec/bin`, `wave?`, `values?`, `unit?`, `color?`, `index?` |
| `add_clock` | `name`, `domain?`, `color?`, `index?` (추가 클럭 행, `add_clock_row`의 div 1과 같음) |
| `add_clock_row` | `name`, `domain?`, `div?` (1, 2, 4, 8, 16 ...), `phase?` (0 또는 0.5 사이클), `gates?` (Low로 붙잡는 사이클 범위 `[[시작, 끝], ...]`), `color?`, `index?` (분주 또는 gated 클럭) |
| `set_clock_row` | `row`, `div?`, `phase?`, `gates?` |
| `remove_row` | `row` (붙은 화살표도 함께 지움) |
| `rename_row` | `row`, `new_name` |
| `move_row` | `row`, `index` |
| `set_row_color` | `row`, `color` (hex, CSS 색 이름, `null`) |
| `set_bus_radix` | `row`, `radix: hex/dec/bin/none` (숫자 값은 새 진법으로 바뀜) |
| `set_bus_width` | `row`, `width` |
| `set_row_kind` | `row`, `kind: bit/bus` |
| `add_divider` / `set_divider` / `remove_divider` | `domain?`, `index`(도메인 안 위치. 칸막이에는 이름이 없음), `style?`(solid, dashed, dotted, thick, double, blank, title), `height?`(small, normal, large), `label?`, `color?` |
| `set_row_shift` | `row`, `shift`(사이클, 0.25 같은 소수 가능, 양수가 오른쪽), `relative?`(지금 값에 더함. `0`이면 초기화. WaveDrom `phase`로 부호를 반대로 써서 저장) |
| `add_gap` / `move_gap` / `remove_gap` | `cycle`(또는 `from_cycle`, `to_cycle`), `row?`(없으면 도메인 전체), `domain?` |

### 파형

| 도구 | 인자 |
|---|---|
| `set_wave` | `row`, `from_cycle?`, `wave`, `values?`, `unit?` |
| `split_segment` | `row`, `cycle` |
| `merge_segments` | `row`, `from_cycle`, `to_cycle?` |
| `fill_range` | `rows`, `from_cycle`, `to_cycle?`, `value` (`to_cycle`은 포함하지 않음) |
| `invert_range` | `rows`, `from_cycle`, `to_cycle?` (bit 행) |
| `copy_range` | `rows`, `from_cycle`, `to_cycle` (서버 클립보드에 담음, 파일은 그대로) |
| `paste_range` | `row`, `at_cycle`, `mode?` (`overwrite` 또는 `insert`. `copy_range`로 담은 내용. 행이 여럿이면 아래 행으로 이어 붙임. 버스 값은 신호 행에 붙일 수 없음) |
| `insert_cycles` | `domain?`, `at_cycle`, `count?` (새 사이클은 앞 값을 이어 가고, 화살표와 표지는 밀림) |
| `delete_cycles` | `domain?`, `at_cycle`, `count?` |
| `set_cycles` | `cycles` (1~512. 끝을 넘는 화살표와 표지는 지우고 알려 줌) |

### 화살표와 표지

| 도구 | 인자 |
|---|---|
| `add_arrow` | `from: {row, cycle}`, `to: {row, cycle}`, `label?`, `style?: curve/straight` |
| `update_arrow` | `arrow` (id 또는 `#n`), `label?`, `style?` |
| `remove_arrow` | `arrow` |
| `add_marker` | `time_ns` 또는 `cycle` |
| `remove_marker` | `marker` (글자, id, `#n`) |
| `clear_markers` | 없음 |

### 마크업

마크업은 마크업 도구(M 키)로 파형 위에 그린 표시입니다. 검토 의견, 가리키기, 시간 범위 표시에 씁니다. 항목은 사이클과 행에 묶여 있어서 확대, 스크롤, 행 편집을 따라갑니다. 이미지에는 기본으로 마크업이 들어가고, 깨끗한 그림은 `markup: false` 로 받습니다. 칸 범위를 복사하면(`copy_range` / `paste_range`) 범위 안의 마크업도 같이 갑니다.

점은 `{cycle, row, at?}` 입니다. `cycle` 은 그 행 도메인의 눈금 기준 사이클(2.5 는 사이클 2의 가운데), `row` 는 행 이름(또는 `clock:<도메인>`), `at` 은 `top`, `middle`, `bottom` 또는 행 윗변에서 내려온 행 수(0 윗변, 1 아랫변, 1.5 는 행 아래로 반 칸)입니다.

| 도구 | 인자 |
|---|---|
| `add_markup` | `kind: rectangle/rounded_rectangle/ellipse/line/arrow/text/span/pen/highlighter`, `from?`, `to?`, `points?`(펜과 형광펜), `text?`, `color?`, `width?`, `dash?: solid/dashed/dotted`, `fill?: none/tint/solid`, `opacity?`, `font_size?`, `head?: none/end/both` |
| `update_markup` | `id`(id 또는 `#n`), 그리고 `from`, `to`, `points`, `text`, `color`, `width`, `dash`, `fill`, `opacity`, `font_size`, `head` 중 바꿀 것 |
| `remove_markup` | `id`(id, `#n` 또는 목록) |
| `clear_markup` | `confirm: true`(마크업 모두 삭제. `clear_ink` 는 예전 이름) |

종류: `rectangle`, `rounded_rectangle`, `ellipse` 는 `from` 과 `to` 가 마주 보는 모서리입니다(기본은 첫 행의 윗변과 끝 행의 아랫변). `line` 과 `arrow` 는 `from` 에서 `to` 까지이고 화살표는 끝에 촉이 기본으로 붙습니다. `text` 는 `from` 이 왼쪽 위인 상자이고, `to` 를 주면 가리키는 끝이 생깁니다. `span` 은 두 사이클 사이의 가로 괄호이며 `text` 레이블을 달 수 있습니다. `pen` 과 `highlighter` 는 `points` 를 받습니다. 색은 `red`, `orange`, `green`, `teal`, `blue`, `violet`, `pink`, `grey`, `text`(테마 글자색), hex, CSS 이름이고 팔레트 이름은 테마를 따라갑니다.

### 그룹과 치수

| 도구 | 인자 |
|---|---|
| `add_group` | `from_row`, `to_row` (양끝 포함, 같은 도메인), `name?`, `collapsed?`, `domain?` (그룹은 2단계까지 겹칠 수 있음) |
| `ungroup` | `group` (이름), `domain?` |
| `collapse_group` | `group`, `collapsed?` (기본 true, false 면 펼침) |
| `add_dimension` | `from: {row, cycle}`, `to: {row, cycle}`, `name?`, `text?`, `side?: above/below` (걸린 시간 ns 는 자동으로 적힘) |
| `remove_dimension` | `dimension` (id 또는 `#n`) |

### VCD

| 도구 | 인자 | 하는 일 |
|---|---|---|
| `vcd_list_signals` | `path`, `filter?`, `limit?` | 헤더만 읽어 신호 경로, 폭, 시간 단위를 돌려줍니다(큰 파일에서도 빠름). `filter` 는 부분 문자열이나 `*` 글롭. |
| `vcd_to_diagram` | `path`, `signals[]`, `from_ns?`, `to_ns?`, `clock?` 또는 `period_ns?`, `radix?`, `half?`, `out_path`, `overwrite?` | 시간 구간을 클럭 사이클마다 한 번씩 뽑아 새 그림 파일로 만듭니다. 파일은 디스크에서 덩어리로 읽습니다. |

### 도메인

| 도구 | 인자 |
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

각 op는 `{"op": "<도구 이름>", ...그 도구의 인자(path 제외)}`입니다(고치는 도구는 모두 쓸 수 있음). 순서대로 실행하므로 앞에서 만든 행을 뒤에서 쓸 수 있습니다. 하나라도 실패하면 아무것도 저장하지 않고, 오류에 실패한 op가 표시됩니다(`ops[1] (set_wave): ...`). 호출 한 번이 파일 쓰기 한 번, 변경 요약 한 번입니다.

## 리소스와 프롬프트

- `waveformer://guide`: 파형 문자열 문법, 이름 붙이는 규칙, 일반적인 순서
- `waveformer://diagram/{path}`: `describe_diagram`과 같은 요약(경로는 URL 인코딩)
- 프롬프트 `draw_protocol`(`description`, `path`, `cycles?`): 설명을 보고 핸드셰이크, 직렬 버스, 요청/응답 등을 그림
- 프롬프트 `explain_diagram`(`path`): 다이어그램을 사이클 단위로 설명

## 사용 예

```text
create_diagram  path "hs.wavejson", cycles 10, domains [{signals: [
    {name:"valid", wave:"0111100"}, {name:"ready", wave:"0001100"},
    {name:"data", kind:"bus", wave:"x=..x", values:["D0"]}]}]
batch_edit      ops [ add_arrow valid@1 -> ready@3 "wait", add_marker cycle 3, add_marker cycle 5 ]
render          path "hs.wavejson", format "png"      -> 이미지
```

## 앱과 같이 쓰기

서버는 파일을 한 번에 바꿔 쓰므로 앱이 쓰다 만 파일을 볼 일은 없습니다. 앱은 아직 디스크에서 바뀐 파일을 스스로 다시 읽지 않으니, 도우미가 고친 내용을 보려면 앱에서 파일을 다시 여세요(앱의 자동 다시 읽기가 들어오면 그걸 쓰면 됩니다). 같은 파일을 앱과 서버에서 동시에 고치지 마세요. 마지막 저장이 이깁니다.

## 개발

- 소스는 `mcp/`입니다(`ops.ts` 편집 목록, `dsl.ts` 파형 문자열 해석, `describe.ts` 요약과 변경 내용, `render.tsx` 그리기, `server.ts` MCP 연결). 문서 로직은 `src/core/`를 씁니다.
- `npm run build:mcp`는 esbuild로 묶습니다. `npx vitest run`은 단위 테스트와, 빌드한 서버를 stdio로 띄우는 끝에서 끝까지 테스트를 돌립니다.
- `node scripts/mcp-sample.mjs`는 서버로 예제 다이어그램을 그려 `.tmp/mcp-sample/`에 PNG를 씁니다.
