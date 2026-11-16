/**
 * 메인 스레드 쪽 VCD 창구. Worker 를 작업마다 띄우고 결과(헤더, 색인, 트랙)를 모은다.
 * 트랙 배열은 Worker 에서 전송(Transferable)으로 받으므로 복사가 없다.
 */
import { t, type MessageKey } from '../i18n'
import type { IndexResult, ParseProgress, TrackData, VcdHeader } from './types'
import type { WorkerIn, WorkerOut } from './worker'

/** 읽을 파일. File 이면 Worker 가 직접 스트림으로 읽고, chunks 가 있으면 메인이 덩어리를 보낸다. */
export interface VcdSource {
  name: string
  size: number
  /** 데스크톱에서 경로를 알면 채운다(저장 파일 이름용) */
  path: string | null
  file?: File
  chunks?: () => AsyncIterable<Uint8Array>
}

export interface LoadJob {
  promise: Promise<Map<number, TrackData>>
  cancel: () => void
}

export interface OpenHandlers {
  onHeader: (h: VcdHeader) => void
  onProgress?: (p: ParseProgress, kind: 'index') => void
  onIndex: (r: IndexResult) => void
  onError: (message: string) => void
}

function spawn(): Worker {
  return new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
}

const MAX_IN_FLIGHT = 3

/** 덩어리 읽기를 Worker 로 밀어 넣는다. 처리가 밀리면 읽기를 멈춘다. */
async function pump(worker: Worker, source: VcdSource, isAlive: () => boolean, ackWaiter: { wait: () => Promise<void> }): Promise<void> {
  if (!source.chunks) return
  let inFlight = 0
  for await (const chunk of source.chunks()) {
    if (!isAlive()) return
    const copy = chunk.byteOffset === 0 && chunk.byteLength === chunk.buffer.byteLength ? (chunk.buffer as ArrayBuffer) : chunk.slice().buffer
    worker.postMessage({ type: 'chunk', buf: copy } satisfies WorkerIn, [copy])
    inFlight += 1
    while (inFlight >= MAX_IN_FLIGHT) {
      await ackWaiter.wait()
      inFlight -= 1
    }
  }
  if (isAlive()) worker.postMessage({ type: 'end' } satisfies WorkerIn)
}

function startJob(
  source: VcdSource,
  mode: 'index' | 'load',
  select: number[] | null,
  on: {
    header?: (h: VcdHeader) => void
    progress?: (p: ParseProgress) => void
    index?: (r: IndexResult) => void
    tracks?: (t: Map<number, TrackData>, endTime: number) => void
    error: (m: string) => void
  },
): () => void {
  const worker = spawn()
  let alive = true
  const acks: (() => void)[] = []
  const ackWaiter = {
    wait: () => new Promise<void>((resolve) => acks.push(resolve)),
  }
  const stop = () => {
    alive = false
    worker.terminate()
    acks.splice(0).forEach((r) => r())
  }
  worker.onmessage = (e: MessageEvent<WorkerOut>) => {
    const m = e.data
    if (m.type === 'header') on.header?.(m.header)
    else if (m.type === 'progress') on.progress?.(m.progress)
    else if (m.type === 'index') {
      on.index?.(m.result)
      stop()
    } else if (m.type === 'tracks') {
      on.tracks?.(new Map(m.tracks), m.endTime)
      stop()
    } else if (m.type === 'ack') acks.shift()?.()
    else if (m.type === 'error') {
      on.error(t(m.message as MessageKey))
      stop()
    }
  }
  worker.onerror = (e) => {
    on.error(e.message || t('vcd.err.worker'))
    stop()
  }
  const job: WorkerIn = { type: 'job', mode, select, file: source.file, total: source.size }
  worker.postMessage(job)
  if (!source.file) {
    void pump(worker, source, () => alive, ackWaiter).catch((err) => {
      on.error(String(err instanceof Error ? err.message : err))
      stop()
    })
  }
  return stop
}

export class VcdFile {
  readonly source: VcdSource
  header: VcdHeader | null = null
  /** 색인이 끝나면 채워진다. 저장소별 변화 수 */
  index: IndexResult | null = null
  private stopIndex: (() => void) | null = null
  private loads = new Set<() => void>()

  constructor(source: VcdSource, handlers: OpenHandlers) {
    this.source = source
    this.stopIndex = startJob(source, 'index', null, {
      header: (h) => {
        this.header = h
        handlers.onHeader(h)
      },
      progress: (p) => handlers.onProgress?.(p, 'index'),
      index: (r) => {
        this.index = r
        this.stopIndex = null
        handlers.onIndex(r)
      },
      error: handlers.onError,
    })
  }

  /** 고른 변수들의 값을 불러온다(파일을 한 번 더 읽는다). 반환 맵의 키는 저장소 번호. */
  load(varIndices: number[], onProgress?: (p: ParseProgress) => void): LoadJob {
    let cancel = () => undefined as void
    const promise = new Promise<Map<number, TrackData>>((resolve, reject) => {
      const stop = startJob(this.source, 'load', varIndices, {
        progress: onProgress,
        tracks: (t) => {
          this.loads.delete(stop)
          resolve(t)
        },
        error: (m) => {
          this.loads.delete(stop)
          reject(new Error(m))
        },
      })
      this.loads.add(stop)
      cancel = () => {
        this.loads.delete(stop)
        stop()
        reject(new Error('cancelled'))
      }
    })
    return { promise, cancel: () => cancel() }
  }

  dispose(): void {
    this.stopIndex?.()
    this.stopIndex = null
    for (const stop of [...this.loads]) stop()
    this.loads.clear()
  }
}
