/**
 * 비트 수로 행 종류를 바꾼다. 1 = 신호(bit), 2 이상 = 버스(bus).
 * 값은 뜻이 이어지게 옮긴다: 버스 → 신호는 0 이 아닌 값이 High, 신호 → 버스는 0/1 이 그대로 값이 된다.
 * 아무것도 그리지 않은(전부 Low) 신호를 버스로 바꾸면 빈(X) 버스로 시작한다.
 */
import { type WaveDoc, mapRow, setRowKind } from './model'

export const MAX_BITS = 1024

export function clampBits(n: number): number {
  return Math.max(1, Math.min(MAX_BITS, Math.round(Number.isFinite(n) ? n : 1)))
}

export function setRowBits(doc: WaveDoc, rowId: string, bits: number): WaveDoc {
  const w = clampBits(bits)
  const kind = w === 1 ? 'bit' : 'bus'
  const converted = setRowKind(doc, rowId, kind)
  return mapRow(converted, rowId, (row) => (row.width === w ? row : { ...row, width: w }))
}
