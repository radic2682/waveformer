/**
 * What the outside AI changed, and the pill that shows it is working.
 *
 * Documents are immutable, so "the user has not edited since" is an identity check: an AI change is
 * revertable while the tab's current document is exactly the document that change produced. A chain of
 * AI changes unwinds newest first; the first break means the person edited in between.
 */
import { useSyncExternalStore } from 'react'
import type { WaveDoc } from '../../core/model'
import type { McpHost } from './types'

export interface AiChange {
  seq: number
  docId: string
  docName: string
  tool: string
  /** Undo label shown in that tab's history, "AI: <tool>" */
  label: string
  summary: string
  count: number
  at: string
  before: WaveDoc
  after: WaveDoc
  undone: boolean
}

export interface AiChangeView {
  seq: number
  doc_id: string
  doc: string
  tool: string
  summary: string
  count: number
  at: string
  undone: boolean
  edited_since: boolean
}

export const AI_CHANGE_LIMIT = 200

let seq = 0
let log: AiChange[] = []
const listeners = new Set<() => void>()

/** Labels of the history steps the AI made, keyed by the document each step produced. */
export const historyLabels = new WeakMap<WaveDoc, string>()

function notify(): void {
  version += 1
  for (const l of [...listeners]) l()
}
let version = 0

export function subscribeAiChanges(l: () => void): () => void {
  listeners.add(l)
  return () => listeners.delete(l)
}

export function resetAiLog(): void {
  seq = 0
  log = []
  notify()
}

export function recordChange(c: Omit<AiChange, 'seq' | 'at' | 'undone' | 'label'>): AiChange {
  seq += 1
  const entry: AiChange = { ...c, seq, label: `AI: ${c.tool}`, at: new Date().toISOString(), undone: false }
  historyLabels.set(entry.after, entry.label)
  log = [...log, entry].slice(-AI_CHANGE_LIMIT)
  notify()
  return entry
}

export function aiChangeCount(): number {
  return log.filter((c) => !c.undone).length
}

/** Which changes can still be reverted right now, newest first, given the current doc of every tab. */
function revertable(host: Pick<McpHost, 'docs'>): Set<number> {
  const current = new Map(host.docs().map((d) => [d.id, d.doc]))
  const out = new Set<number>()
  const cursor = new Map<string, WaveDoc>(current)
  for (const c of [...log].reverse()) {
    if (c.undone) continue
    const cur = cursor.get(c.docId)
    if (cur !== undefined && cur === c.after) {
      out.add(c.seq)
      cursor.set(c.docId, c.before)
    } else {
      // the chain for this tab is broken from here on
      cursor.delete(c.docId)
    }
  }
  return out
}

export function viewChanges(host: Pick<McpHost, 'docs'>, limit = 50): AiChangeView[] {
  const ok = revertable(host)
  const open = new Set(host.docs().map((d) => d.id))
  return [...log]
    .reverse()
    .slice(0, Math.max(1, limit))
    .map((c) => ({
      seq: c.seq,
      doc_id: c.docId,
      doc: c.docName,
      tool: c.tool,
      summary: c.summary,
      count: c.count,
      at: c.at,
      undone: c.undone,
      edited_since: !c.undone && !ok.has(c.seq) && open.has(c.docId),
    }))
}

export function hasRevertable(host: Pick<McpHost, 'docs'>): boolean {
  return revertable(host).size > 0
}

export interface AiUndoResult {
  undone: { seq: number; tool: string; doc: string }[]
  skipped: { seq: number; reason: string }[]
}

/**
 * Revert AI changes newest first. `steps` limits how many (default 1); `docId` limits to one document;
 * `seq` reverts exactly that change (when it is the newest revertable one of its document).
 */
export function aiUndo(host: McpHost, opts: { steps?: number; docId?: string; seq?: number } = {}): AiUndoResult {
  const res: AiUndoResult = { undone: [], skipped: [] }
  const want = opts.seq !== undefined ? 1 : Math.max(1, Math.floor(opts.steps ?? 1))
  if (opts.seq !== undefined && !log.some((c) => c.seq === opts.seq)) {
    res.skipped.push({ seq: opts.seq, reason: 'unknown seq' })
    return res
  }
  const docsNow = host.docs()
  const open = new Set(docsNow.map((d) => d.id))
  const locked = new Set(docsNow.filter((d) => d.viewMode).map((d) => d.id))
  for (const c of [...log].reverse()) {
    if (res.undone.length >= want) break
    if (opts.docId && c.docId !== opts.docId) continue
    if (opts.seq !== undefined && c.seq !== opts.seq) continue
    if (c.undone) {
      if (opts.seq !== undefined) res.skipped.push({ seq: c.seq, reason: 'already undone' })
      continue
    }
    if (!open.has(c.docId)) {
      res.skipped.push({ seq: c.seq, reason: 'the document was closed' })
      continue
    }
    if (locked.has(c.docId)) {
      res.skipped.push({ seq: c.seq, reason: 'the tab is in view mode (turn it off with set_view_mode first)' })
      continue
    }
    if (!host.restoreDoc(c.docId, c.after, c.before)) {
      res.skipped.push({ seq: c.seq, reason: 'edited since (the person changed this document after the AI did)' })
      continue
    }
    c.undone = true
    res.undone.push({ seq: c.seq, tool: c.tool, doc: c.docName })
  }
  if (res.undone.length) notify()
  return res
}

export function useAiChanges(): number {
  return useSyncExternalStore(subscribeAiChanges, () => version, () => version)
}

export function allChanges(): readonly AiChange[] {
  return log
}

/* ── activity pill ── */

export interface AiActivityState {
  active: boolean
  /** the AI is writing (not only reading) */
  writing: boolean
  /** document the AI last worked on */
  target: string
  /** changes made in this burst of work */
  changes: number
}

export const AI_ACTIVITY_LINGER_MS = 3000
/** If an end event never arrives, the pill does not stay on forever. */
export const AI_ACTIVITY_SAFETY_MS = 150_000

const IDLE: AiActivityState = { active: false, writing: false, target: '', changes: 0 }
let activity: AiActivityState = IDLE
let running = 0
let timer: ReturnType<typeof setTimeout> | null = null
const actListeners = new Set<() => void>()
const guards: ReturnType<typeof setTimeout>[] = []

function publish(next: AiActivityState): void {
  activity = next
  for (const l of [...actListeners]) l()
}

export function getActivity(): AiActivityState {
  return activity
}

export function subscribeActivity(l: () => void): () => void {
  actListeners.add(l)
  return () => actListeners.delete(l)
}

export function useAiActivity(): AiActivityState {
  return useSyncExternalStore(subscribeActivity, getActivity, getActivity)
}

function begin(writing: boolean): void {
  running += 1
  if (timer !== null) {
    clearTimeout(timer)
    timer = null
  }
  const fresh = !activity.active
  publish({ active: true, writing: (fresh ? false : activity.writing) || writing, target: fresh ? '' : activity.target, changes: fresh ? 0 : activity.changes })
}

function end(): void {
  running = Math.max(0, running - 1)
  publish({ ...activity, active: true })
  if (running > 0) return
  if (timer !== null) clearTimeout(timer)
  timer = setTimeout(() => {
    timer = null
    if (running === 0) publish(IDLE)
  }, AI_ACTIVITY_LINGER_MS)
}

/** The dispatcher tells the pill which document was touched and how many changes were made. */
export function activityNote(target: string, changes: number): void {
  if (!activity.active) {
    // no begin event (browser preview, tests): show the pill for one linger period
    begin(changes > 0)
    publish({ ...activity, target, changes })
    end()
    return
  }
  publish({ ...activity, writing: activity.writing || changes > 0, target: target || activity.target, changes: activity.changes + Math.max(0, changes) })
}

/** Rust `mcp-activity` events. Every request, reads included, passes here. */
export function applyActivityEvent(e: { phase: 'begin' | 'end'; name?: string; class?: string }): void {
  if (e.phase === 'begin') {
    begin(e.class === 'W' || e.class === 'D')
    const g = setTimeout(() => {
      const at = guards.indexOf(g)
      if (at >= 0) guards.splice(at, 1)
      end()
    }, AI_ACTIVITY_SAFETY_MS)
    guards.push(g)
    return
  }
  const g = guards.shift()
  if (g === undefined) return
  clearTimeout(g)
  end()
}

export function resetActivity(): void {
  for (const g of guards.splice(0)) clearTimeout(g)
  running = 0
  if (timer !== null) {
    clearTimeout(timer)
    timer = null
  }
  publish(IDLE)
}
