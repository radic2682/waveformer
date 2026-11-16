/// <reference lib="webworker" />
/**
 * VCD 파싱 Worker. 작업 하나(헤더+색인, 또는 고른 신호 불러오기)마다 새로 띄우고,
 * 취소는 Worker 를 끊는 것으로 한다. 파일은 File.stream() 으로 덩어리씩 읽고,
 * 파일 객체가 없으면(데스크톱 경로 읽기) 메인이 덩어리를 보내 준다.
 */
import type { MessageKey } from '../i18n'
import { VcdParser } from './parser'
import type { IndexResult, ParseProgress, TrackData, VcdHeader } from './types'

export type WorkerJob = {
  type: 'job'
  mode: 'index' | 'load'
  select?: number[] | null
  file?: File
  total: number
}
export type WorkerIn = WorkerJob | { type: 'chunk'; buf: ArrayBuffer } | { type: 'end' }
export type WorkerOut =
  | { type: 'header'; header: VcdHeader }
  | { type: 'progress'; progress: ParseProgress }
  | { type: 'index'; result: IndexResult }
  | { type: 'tracks'; tracks: [number, TrackData][]; endTime: number; warnings: string[] }
  | { type: 'ack' }
  | { type: 'error'; message: string }

const ctx = self as unknown as DedicatedWorkerGlobalScope
let parser: VcdParser | null = null
let mode: 'index' | 'load' = 'index'
let lastReport = 0

function post(msg: WorkerOut, transfer: Transferable[] = []): void {
  ctx.postMessage(msg, transfer)
}

function report(force = false): void {
  const now = performance.now()
  if (!force && now - lastReport < 120) return
  lastReport = now
  post({ type: 'progress', progress: parser!.progress() })
}

function finishJob(): void {
  const p = parser!
  p.finish()
  report(true)
  if (!p.headerDone) {
    post({ type: 'error', message: 'vcd.err.header' satisfies MessageKey })
    return
  }
  const result = p.indexResult()
  if (mode === 'index') {
    post({ type: 'index', result }, [result.counts.buffer])
    return
  }
  const tracks = [...p.tracks()]
  const seen = new Set<ArrayBuffer>()
  const transfer: ArrayBuffer[] = []
  const take = (a?: ArrayBufferView | null) => {
    if (a && a.buffer instanceof ArrayBuffer && !seen.has(a.buffer)) {
      seen.add(a.buffer)
      transfer.push(a.buffer)
    }
  }
  for (const [, t] of tracks) {
    take(t.times)
    take(t.vals)
    take(t.words)
    take(t.xz)
    take(t.reals)
  }
  post({ type: 'tracks', tracks, endTime: result.endTime, warnings: result.warnings }, transfer)
}

async function streamFile(file: File): Promise<void> {
  const reader = file.stream().getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    parser!.feed(value)
    report()
  }
  finishJob()
}

ctx.onmessage = (e: MessageEvent<WorkerIn>) => {
  const m = e.data
  try {
    if (m.type === 'job') {
      mode = m.mode
      lastReport = 0
      parser = new VcdParser({
        mode: m.mode,
        select: m.select ?? null,
        total: m.total,
        // 헤더는 바로 보낸다. 색인이 끝나기를 기다리지 않는다.
        onHeader: (header) => post({ type: 'header', header }),
      })
      if (m.file) void streamFile(m.file).catch((err) => post({ type: 'error', message: String(err instanceof Error ? err.message : err) }))
    } else if (m.type === 'chunk' && parser) {
      parser.feed(new Uint8Array(m.buf))
      report()
      post({ type: 'ack' })
    } else if (m.type === 'end' && parser) {
      finishJob()
    }
  } catch (err) {
    post({ type: 'error', message: String(err instanceof Error ? err.message : err) })
  }
}
