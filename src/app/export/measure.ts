/** 글자 폭 재기. 브라우저에서는 캔버스로 재고, 없으면 글자 종류별 어림값을 쓴다. */
export type Measure = (text: string, font: string) => number

/** 폰트 크기 1 기준의 어림 폭 */
function estimateEm(text: string, mono: boolean): number {
  let w = 0
  for (const ch of text) {
    const c = ch.charCodeAt(0)
    if (c > 0x2000) w += 1
    else if (mono) w += 0.6
    else if ('iIl.,:;|!\'` '.includes(ch)) w += 0.3
    else if ('mwMW'.includes(ch)) w += 0.85
    else if (c >= 65 && c <= 90) w += 0.67
    else w += 0.56
  }
  return w
}

export const estimateMeasure: Measure = (text, font) => {
  const size = Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 12)
  return estimateEm(text, /mono|menlo|consolas|courier/i.test(font)) * size
}

export function createMeasure(): Measure {
  try {
    const canvas: { getContext: (k: '2d') => CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null } | null =
      typeof OffscreenCanvas !== 'undefined'
        ? new OffscreenCanvas(8, 8)
        : typeof document !== 'undefined' && !/jsdom/i.test(navigator.userAgent)
          ? document.createElement('canvas')
          : null
    const ctx = canvas?.getContext('2d')
    if (!ctx) return estimateMeasure
    const cache = new Map<string, number>()
    return (text, font) => {
      const key = `${font}|${text}`
      let w = cache.get(key)
      if (w === undefined) {
        ctx.font = font
        w = ctx.measureText(text).width
        if (cache.size > 5000) cache.clear()
        cache.set(key, w)
      }
      return w
    }
  } catch {
    return estimateMeasure
  }
}

/** room 안에 들어가게 뒤를 …로 자른다. 줄임표 하나도 안 들어가면 빈 글자. */
export function ellipsize(text: string, room: number, font: string, measure: Measure): string {
  if (room <= 0) return ''
  if (measure(text, font) <= room) return text
  const dots = '…'
  if (measure(dots, font) > room) return ''
  let lo = 0
  let hi = text.length
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (measure(text.slice(0, mid) + dots, font) <= room) lo = mid
    else hi = mid - 1
  }
  return lo === 0 ? dots : text.slice(0, lo) + dots
}
