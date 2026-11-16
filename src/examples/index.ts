/**
 * 예제 문서. 시작 화면에서 고르면 제목 없는 새 문서로 열린다.
 * 파일은 WaveDrom 에서도 열리는 WaveJSON 이고, 내용은 공개된 일반 지식으로 만든 것이다.
 */
import { type MessageKey, t, tIn } from '../i18n'
import { type WaveDoc } from '../core/model'
import { parseWaveFile } from '../core/wavedrom'
import spi from './spi-mode0.wavejson?raw'
import i2c from './i2c-write.wavejson?raw'
import axis from './axi-stream-handshake.wavejson?raw'
import uart from './uart-byte.wavejson?raw'
import sram from './sram-read.wavejson?raw'
import cdc from './clock-domain-crossing.wavejson?raw'

export interface Example {
  id: string
  titleKey: MessageKey
  descKey: MessageKey
  text: string
}

export const EXAMPLES: Example[] = [
  { id: 'spi-mode0', titleKey: 'example.spi.title', descKey: 'example.spi.desc', text: spi },
  { id: 'i2c-write', titleKey: 'example.i2c.title', descKey: 'example.i2c.desc', text: i2c },
  { id: 'axi-stream-handshake', titleKey: 'example.axis.title', descKey: 'example.axis.desc', text: axis },
  { id: 'uart-byte', titleKey: 'example.uart.title', descKey: 'example.uart.desc', text: uart },
  { id: 'sram-read', titleKey: 'example.sram.title', descKey: 'example.sram.desc', text: sram },
  { id: 'clock-domain-crossing', titleKey: 'example.cdc.title', descKey: 'example.cdc.desc', text: cdc },
]

/** Labels written inside the sample files are Korean; they are swapped for the current language when it loads. */
const LABEL_KEYS: MessageKey[] = ['example.label.treadyWait', 'example.label.setupViolation', 'example.label.stable', 'example.label.delay1T']

export function loadExample(example: Example): WaveDoc {
  let text = example.text
  for (const key of LABEL_KEYS) text = text.split(tIn('ko', key)).join(t(key))
  return parseWaveFile(text)
}
