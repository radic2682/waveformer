/** App 이 쓰는 VCD 입구: 파일(File 또는 경로)을 읽을 입력으로 바꾼다. */
import { t } from '../i18n'
import type { VcdSource } from './client'
import { isVcdFileName, pickVcd, sourceFromFile, sourceFromPath } from './files'

/** 열기 대화상자나 끌어다 놓기로 받은 파일(File 또는 경로)을 보기 입력으로 바꾼다 */
export async function vcdSourceOf(x: { file?: File; path?: string }): Promise<VcdSource> {
  if (x.file) return sourceFromFile(x.file)
  if (x.path) return sourceFromPath(x.path)
  throw new Error(t('vcd.err.noFile'))
}

export { isVcdFileName, pickVcd }
export type { VcdSource }
