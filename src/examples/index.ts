/**
 * 예제 문서. 시작 화면에서 고르면 제목 없는 새 문서로 열린다.
 * 파일은 WaveDrom 에서도 열리는 WaveJSON 이고, 내용은 공개된 일반 지식으로 만든 것이다.
 */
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
  title: string
  desc: string
  text: string
}

export const EXAMPLES: Example[] = [
  { id: 'spi-mode0', title: 'SPI 전송', desc: 'mode 0으로 한 바이트를 주고받습니다.', text: spi },
  { id: 'i2c-write', title: 'I2C 쓰기', desc: '시작부터 정지까지 한 바이트를 씁니다.', text: i2c },
  { id: 'axi-stream-handshake', title: 'AXI-Stream 핸드셰이크', desc: 'valid와 ready가 맞는 사이클에 전송됩니다.', text: axis },
  { id: 'uart-byte', title: 'UART 바이트', desc: '시작 비트와 정지 비트로 감싼 한 프레임입니다.', text: uart },
  { id: 'sram-read', title: 'SRAM 읽기 사이클', desc: '주소를 주고 한 사이클 뒤에 데이터를 받습니다.', text: sram },
  { id: 'clock-domain-crossing', title: '클럭 도메인 건너가기', desc: '2단 동기화로 신호를 넘깁니다.', text: cdc },
]

export function loadExample(example: Example): WaveDoc {
  return parseWaveFile(example.text)
}
