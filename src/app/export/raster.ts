/** SVG 를 PNG 로 굽는다. 큰 그림은 세로 띠로 나눠 굽고 띠 사이마다 화면에 양보한다. */
import { rasterSize } from './options'
import { t } from '../../i18n'

export interface RasterResult {
  blob: Blob
  /** 실제로 쓴 배율 */
  scale: number
  clamped: boolean
  width: number
  height: number
}

const TILE = 2048

const pause = () => new Promise<void>((r) => setTimeout(r, 0))

async function loadImage(svg: string): Promise<{ img: HTMLImageElement; done: () => void }> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }))
  const img = new Image()
  img.src = url
  try {
    await img.decode()
  } catch {
    URL.revokeObjectURL(url)
    throw new Error(t('export.err.create'))
  }
  return { img, done: () => URL.revokeObjectURL(url) }
}

export async function rasterize(svg: string, width: number, height: number, scale: number, isStale?: () => boolean): Promise<RasterResult | null> {
  const size = rasterSize(width, height, scale)
  const { img, done } = await loadImage(svg)
  try {
    // OffscreenCanvas 는 PNG 인코딩을 따로 돌려 큰 그림에서도 화면이 덜 멎는다
    const off = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(size.width, size.height) : null
    const canvas = off ?? document.createElement('canvas')
    if (!off) {
      ;(canvas as HTMLCanvasElement).width = size.width
      ;(canvas as HTMLCanvasElement).height = size.height
    }
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | null
    if (!ctx) throw new Error(t('export.err.create'))
    const k = size.scale
    const tileUnits = Math.max(64, Math.floor(TILE / k))
    let last = performance.now()
    for (let sx = 0; sx < width; sx += tileUnits) {
      const sw = Math.min(tileUnits, width - sx)
      const dx = Math.floor(sx * k)
      const dw = Math.min(size.width - dx, Math.ceil(sw * k) + (sx + sw < width ? 1 : 0))
      ctx.drawImage(img, sx, 0, sw + (sx + sw < width ? 1 / k : 0), height, dx, 0, dw, size.height)
      ctx.getImageData(dx, 0, 1, 1) // 그리기를 이 자리에서 끝내게 해 비용을 띠마다 나눈다
      if (performance.now() - last > 12) {
        await pause()
        if (isStale?.()) return null
        last = performance.now()
      }
    }
    const blob = off
      ? await off.convertToBlob({ type: 'image/png' })
      : await new Promise<Blob>((resolve, reject) =>
      (canvas as HTMLCanvasElement).toBlob((b) => (b ? resolve(b) : reject(new Error(t('export.err.png')))), 'image/png'),
    )
    return { blob, scale: size.scale, clamped: size.clamped, width: size.width, height: size.height }
  } finally {
    done()
  }
}
