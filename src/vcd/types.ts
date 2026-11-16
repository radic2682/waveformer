/**
 * VCD 데이터 모양. 이 파일에는 타입만 둔다(파서가 Node 에서도 그대로 돌도록 값 import 를 피한다).
 *
 * 값 부호화
 *  - bit  : Uint8 0=0, 1=1, 2=x, 3=z
 *  - vec  : 32비트 단어 배열 두 벌. 비트마다 (값, 마스크) = (0,0)→0, (1,0)→1, (0,1)→x, (1,1)→z.
 *           마스크 배열은 x/z 가 한 번이라도 나올 때만 만든다.
 *  - real : Float64
 */

export type TimeUnit = 'fs' | 'ps' | 'ns' | 'us' | 'ms' | 's'

export interface VcdTimescale {
  /** 1, 10, 100 */
  magnitude: number
  unit: TimeUnit
  /** 시각 1틱이 몇 초인가 */
  seconds: number
}

export interface VcdScope {
  name: string
  /** module, task, function, begin, fork */
  kind: string
  parent: number
}

export type VarKind = 'bit' | 'vec' | 'real'

export interface VcdVar {
  /** 헤더에 나온 순서(0부터). 신호 선택은 이 번호로 한다. */
  index: number
  /** wire, reg, integer, parameter, real ... */
  type: string
  width: number
  /** 같은 id 코드를 쓰는 변수끼리 같은 저장소를 공유한다 */
  store: number
  kind: VarKind
  name: string
  /** 비트 선택 `[7:0]`. 없으면 빈 글자 */
  range: string
  scope: number
}

export interface VcdHeader {
  timescale: VcdTimescale
  date: string
  version: string
  scopes: VcdScope[]
  vars: VcdVar[]
  storeCount: number
  /** 저장소(id 코드)마다 대표 변수 번호 */
  storeFirstVar: number[]
}

/** 한 신호의 변화 목록. 배열은 용량이 `n` 보다 길 수 있다. */
export interface TrackData {
  kind: VarKind
  width: number
  n: number
  times: Float64Array
  /** bit */
  vals?: Uint8Array
  /** vec: 변화마다 `nw` 단어 */
  words?: Uint32Array
  xz?: Uint32Array | null
  nw: number
  /** real */
  reals?: Float64Array
  min: number
  max: number
}

export interface IndexResult {
  /** 저장소별 변화 수 */
  counts: Uint32Array
  endTime: number
  firstTime: number
  changes: number
  warnings: string[]
}

export interface ParseProgress {
  bytes: number
  total: number
  time: number
  changes: number
}
