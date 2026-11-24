/** 가로 보기 창(시간 축) 계산. 화면 그리기와 무관한 순수 함수. */

export interface View {
  /** 화면 왼쪽 끝의 시각(틱) */
  t0: number
  /** 틱당 픽셀 */
  scale: number
}

export interface TimeRange {
  start: number
  end: number
}

/** 틱 하나가 이보다 넓어지면 더 확대하지 않는다 */
export const MAX_SCALE = 96

export function minScale(range: TimeRange, width: number): number {
  const span = Math.max(1, range.end - range.start)
  return Math.max(width, 1) / (span * 1.5)
}

export function clampScale(scale: number, range: TimeRange, width: number): number {
  return Math.min(MAX_SCALE, Math.max(minScale(range, width), scale))
}

/** 화면 맞춤: 파형이 이름 열 가장자리에서 바로 시작한다(편집 탭과 같다) */
export function fitView(range: TimeRange, width: number, padPx = 0): View {
  const span = Math.max(1, range.end - range.start)
  const usable = Math.max(1, width - padPx * 2)
  const scale = Math.min(MAX_SCALE, usable / span)
  return { t0: range.start - padPx / scale, scale }
}

/** 구간 [a, b] 가 화면 가득 보이게 */
export function viewOfSpan(a: number, b: number, width: number, padPx = 0): View {
  const lo = Math.min(a, b)
  const hi = Math.max(a, b, lo + 1)
  const usable = Math.max(1, width - padPx * 2)
  const scale = Math.min(MAX_SCALE, usable / (hi - lo))
  return { t0: lo - padPx / scale, scale }
}

/** 화면 x(px) 아래의 시각이 그대로인 채 factor 배로 확대 */
export function zoomAt(view: View, px: number, factor: number, range: TimeRange, width: number): View {
  const scale = clampScale(view.scale * factor, range, width)
  const t = view.t0 + px / view.scale
  return clampPan({ t0: t - px / scale, scale }, range, width)
}

/** dx(px)만큼 끌어서 이동. 양수면 콘텐츠가 오른쪽으로 간다(= 더 이른 시각이 보인다). */
export function panBy(view: View, dxPx: number, range: TimeRange, width: number): View {
  return clampPan({ t0: view.t0 - dxPx / view.scale, scale: view.scale }, range, width)
}

/** 구간을 너무 멀리 벗어나지 않게: 구간의 일부는 항상 화면에 남는다 */
export function clampPan(view: View, range: TimeRange, width: number): View {
  const visible = width / view.scale
  const keep = visible * 0.15
  const lo = range.start - visible + keep
  const hi = range.end - keep
  return { t0: Math.min(hi, Math.max(lo, view.t0)), scale: view.scale }
}

export function timeAtX(view: View, px: number): number {
  return view.t0 + px / view.scale
}

export function xAtTime(view: View, t: number): number {
  return (t - view.t0) * view.scale
}

/** 눈금 간격(틱). minPx 이상 떨어지는 1·2·5 × 10^k. */
export function tickStep(scale: number, minPx: number): number {
  const raw = minPx / scale
  if (raw <= 1) return 1
  const exp = Math.floor(Math.log10(raw))
  const f = raw / Math.pow(10, exp)
  const m = f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10
  return m * Math.pow(10, exp)
}

/** 보이는 구간 안의 눈금 시각들 */
export function ticksIn(t0: number, t1: number, step: number): number[] {
  const out: number[] = []
  const first = Math.ceil(t0 / step) * step
  for (let t = first; t <= t1 && out.length < 4000; t += step) out.push(t)
  return out
}

/** 가장 가까운 눈금으로. 확대 중 값이 흐트러지지 않게 정수 틱으로 맞출 때 쓴다. */
export function snapTick(t: number): number {
  return Math.round(t)
}
