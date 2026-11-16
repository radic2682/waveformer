/** App 이 쓰는 VCD 입구. 보기 화면은 무거우므로 처음 열 때만 불러온다. */
import { lazy } from 'react'
import { t } from '../i18n'
import type { VcdSource } from './client'
import { isVcdFileName, pickVcd, sourceFromFile, sourceFromPath } from './files'

export const VcdScreenLazy = lazy(() => import('./VcdScreen').then((m) => ({ default: m.VcdScreen })))

/** 열기 대화상자나 끌어다 놓기로 받은 파일(File 또는 경로)을 보기 입력으로 바꾼다 */
export async function vcdSourceOf(x: { file?: File; path?: string }): Promise<VcdSource> {
  if (x.file) return sourceFromFile(x.file)
  if (x.path) return sourceFromPath(x.path)
  throw new Error(t('vcd.err.noFile'))
}

export { isVcdFileName, pickVcd }
export type { VcdSource }
