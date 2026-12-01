/**
 * The data source of a dump tab (the counterpart of a diagram, which carries its own values). It opens the file in
 * the background (header first, index next), loads the tracks of the rows the document asks for, one job at a time,
 * and answers the wave drawing through `feedFor`. The document holds only the rows (paths) and the view state;
 * everything big lives here.
 *
 * It is a plain object with a version counter, so React reads it through `useSyncExternalStore` (see useDumpSource).
 */
import type { RowFeeds, WaveSource } from '../core/feeds'
import type { SignalRow, WaveDoc } from '../core/model'
import { analogOf } from '../core/analog'
import { type LoadJob, type VcdSource, VcdFile } from './client'
import { varPath } from './session'
import { trackFeed } from './trackSeries'
import type { IndexResult, ParseProgress, TrackData, VcdHeader, VcdVar } from './types'

export interface DumpState {
  header: VcdHeader | null
  index: IndexResult | null
  /** index progress (0..1) while the file is scanned */
  scan: number | null
  /** signal loading progress (0..1) while a job runs */
  loading: number | null
  error: string | null
}

export class DumpSource implements WaveSource {
  readonly kind = 'dump'
  readonly canEditValues = false
  readonly source: VcdSource
  header: VcdHeader | null = null
  index: IndexResult | null = null
  readonly tracks = new Map<number, TrackData>()
  readonly pending = new Set<number>()
  state: DumpState = { header: null, index: null, scan: null, loading: null, error: null }
  private file: VcdFile | null
  private version = 0
  private subs = new Set<() => void>()
  private queue: number[] = []
  private running: LoadJob | null = null
  private byPath: Map<string, number> | null = null
  private feeds = new Map<string, { track: TrackData; key: string; n: number; start: number; feed: ReturnType<typeof trackFeed> }>()

  constructor(source: VcdSource) {
    this.source = source
    this.file = new VcdFile(source, {
      onHeader: (h) => {
        this.header = h
        this.bump({ header: h })
      },
      onProgress: (p: ParseProgress) => this.bump({ scan: p.total ? p.bytes / p.total : null }),
      onIndex: (r) => {
        this.index = r
        this.bump({ index: r, scan: null })
      },
      onError: (m) => this.bump({ error: m }),
    })
  }

  /* ── react ── */
  subscribe = (fn: () => void): (() => void) => {
    this.subs.add(fn)
    return () => this.subs.delete(fn)
  }
  getVersion = (): number => this.version
  private bump(patch: Partial<DumpState> = {}): void {
    this.state = { ...this.state, ...patch }
    this.version += 1
    this.subs.forEach((f) => f())
  }

  /* ── what the file holds ── */
  /** first and last tick of the dump (or of what is loaded while the index still runs) */
  range(): { start: number; end: number } {
    let end = this.index?.endTime ?? 0
    if (!this.index) for (const tk of this.tracks.values()) if (tk.n) end = Math.max(end, tk.times[tk.n - 1]!)
    const start = this.index?.firstTime ?? 0
    return { start, end: Math.max(end, start + 1) }
  }

  varOfPath(path: string): VcdVar | undefined {
    const h = this.header
    if (!h) return undefined
    if (!this.byPath) {
      this.byPath = new Map()
      for (const v of h.vars) {
        const p = varPath(h, v)
        if (!this.byPath.has(p)) this.byPath.set(p, v.index)
      }
    }
    const i = this.byPath.get(path)
    return i === undefined ? undefined : h.vars[i]
  }

  trackOf(row: SignalRow): TrackData | undefined {
    const v = row.src ? this.varOfPath(row.src.path) : undefined
    return v ? this.tracks.get(v.store) : undefined
  }

  /* ── loading ── */
  /** Make sure the tracks of these signals get loaded (one job at a time, later requests are queued). */
  need(paths: readonly string[]): void {
    const h = this.header
    if (!h || !this.file) return
    const fresh: number[] = []
    for (const p of paths) {
      const v = this.varOfPath(p)
      if (v && !this.tracks.has(v.store) && !this.pending.has(v.store) && !this.queue.some((q) => h.vars[q]!.store === v.store)) fresh.push(v.index)
    }
    if (!fresh.length) return
    this.queue.push(...fresh)
    for (const i of fresh) this.pending.add(h.vars[i]!.store)
    this.bump()
    this.pump()
  }

  private pump(): void {
    const f = this.file
    const h = this.header
    if (!f || !h || this.running || this.queue.length === 0) return
    const vars = [...new Set(this.queue)]
    this.queue = []
    const stores = new Set(vars.map((v) => h.vars[v]!.store))
    this.bump({ loading: 0 })
    const job = f.load(vars, (p) => this.bump({ loading: p.total ? p.bytes / p.total : 0 }))
    this.running = job
    const done = (): void => {
      this.running = null
      stores.forEach((s) => this.pending.delete(s))
    }
    job.promise.then(
      (got) => {
        done()
        for (const [k, v] of got) this.tracks.set(k, v)
        this.bump({ loading: null })
        this.pump()
      },
      (err: Error) => {
        done()
        this.bump({ loading: null, ...(err.message !== 'cancelled' ? { error: err.message } : {}) })
      },
    )
  }

  /** Stop the running load and forget the queue (the rows that waited stay in the document, without data). */
  cancelLoading(): void {
    this.running?.cancel()
    this.running = null
    this.queue = []
    this.pending.clear()
    this.bump({ loading: null })
  }

  isLoaded(path: string): boolean {
    const v = this.varOfPath(path)
    return !!v && this.tracks.has(v.store)
  }

  clearError(): void {
    if (this.state.error !== null) this.bump({ error: null })
  }

  /* ── the drawing contract ── */
  /** The feed of a row: undefined for a diagram row, null while the signal loads, else its series. */
  feedFor: RowFeeds = (row, slots) => {
    if (!row.src) return undefined
    const v = this.varOfPath(row.src.path)
    const track = v ? this.tracks.get(v.store) : undefined
    if (!v || !track) return null
    const radix = row.radix ?? 'hex'
    const spec = analogOf(row)
    const chart = spec !== null && v.kind !== 'bit'
    const start = this.range().start
    const key = `${radix}|${chart ? (spec!.signed ? 's' : 'u') : '-'}`
    const hit = this.feeds.get(row.id)
    if (hit && hit.track === track && hit.key === key && hit.n === slots && hit.start === start) return hit.feed
    const feed = trackFeed(track, { start, n: slots, radix, signed: spec?.signed === true, chart })
    this.feeds.set(row.id, { track, key, n: slots, start, feed })
    return feed
  }

  /** Does the document hold rows this source cannot find (a changed file)? */
  missingPaths(doc: Pick<WaveDoc, 'domains'>): string[] {
    if (!this.header) return []
    const out: string[] = []
    for (const d of doc.domains) for (const r of d.rows) if (r.src && !this.varOfPath(r.src.path)) out.push(r.src.path)
    return out
  }

  dispose(): void {
    this.file?.dispose()
    this.file = null
    this.running?.cancel()
    this.running = null
    this.queue = []
    this.subs.clear()
  }
}
