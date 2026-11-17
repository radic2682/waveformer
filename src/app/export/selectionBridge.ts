/** 편집기의 칸 선택을 내보내기 창이 읽을 수 있게 넘겨 주는 얇은 다리. 선택은 행 범위만 쓴다. */
import type { RowPick } from './options'

let current: RowPick | null = null

export function setExportPick(p: RowPick | null): void {
  current = p
}

export function getExportPick(): RowPick | null {
  return current
}

/** The cycles the editor shows (first and last, base domain). The export dialog can use them as its range. */
let view: { from: number; to: number } | null = null

export function setExportView(v: { from: number; to: number } | null): void {
  view = v
}

export function getExportView(): { from: number; to: number } | null {
  return view
}
