/**
 * The dump sources of the open tabs. A dump tab is an ordinary tab whose document points at a file; the file is
 * read by a DumpSource that lives here, apart from the document and the undo history. This hook keeps the two in
 * step: when the header arrives the document gets its tick length, its default signals and the migrated old
 * session; when the index finishes it gets its time range; whatever rows the document has get loaded.
 * Those changes are bookkeeping, not something the person did, so they bypass the undo history.
 */
import { useCallback, useReducer, useRef } from 'react'
import type { WaveDoc } from '../core/model'
import { DumpSource } from '../vcd/dumpSource'
import type { VcdSource } from '../vcd/client'
import { addDumpRows, createDumpDoc, dumpPaths, dumpRowFor, setDumpRange } from '../vcd/dumpDoc'
import { defaultVars, deserializeSession } from '../vcd/session'
import { docFromSession } from '../vcd/sessionDoc'
import type { TabsAction, TabsState } from './tabs/tabsState'

export interface DumpTabsDeps {
  /** change the live (active tab) document without a history step */
  patchLive: (fn: (doc: WaveDoc) => WaveDoc) => void
  liveDoc: () => WaveDoc
  tabs: () => TabsState
  commitTabs: (a: TabsAction) => void
}

/** The empty document a new dump tab starts with, until the header says how long a tick is. */
export function placeholderDumpDoc(name: string): WaveDoc {
  return createDumpDoc({ name, start: 0, end: 1, tick: 1e-9 })
}

export function useDumpTabs(deps: DumpTabsDeps) {
  const sources = useRef(new Map<string, DumpSource>())
  const [, rerender] = useReducer((n: number) => n + 1, 0)
  const depsRef = useRef(deps)
  depsRef.current = deps

  /** apply fn to the document of a tab, live or stashed, without a history step */
  const patchTabDoc = useCallback((id: string, fn: (doc: WaveDoc) => WaveDoc) => {
    const d = depsRef.current
    const state = d.tabs()
    if (state.activeId === id) {
      d.patchLive(fn)
      return
    }
    const tab = state.tabs.find((t) => t.id === id)
    if (!tab) return
    const next = fn(tab.doc)
    if (next !== tab.doc) d.commitTabs({ type: 'update', id, patch: { doc: next } })
  }, [])

  const docOf = useCallback((id: string): WaveDoc | null => {
    const d = depsRef.current
    const state = d.tabs()
    if (state.activeId === id) return d.liveDoc()
    return state.tabs.find((t) => t.id === id)?.doc ?? null
  }, [])

  /** Bring the document of a tab and its source in step. Safe to call at any time and as often as you like. */
  const sync = useCallback(
    (id: string) => {
      const ds = sources.current.get(id)
      const h = ds?.header
      if (!ds || !h) return
      const tab = depsRef.current.tabs().tabs.find((t) => t.id === id)
      const doc = docOf(id)
      if (!tab || !doc || !doc.dump) return
      // 1. the tick length and the time range
      const r = ds.range()
      patchTabDoc(id, (d) => setDumpRange(d, r.start, r.end, h.timescale.seconds))
      // 2. an old session saved by an earlier version becomes the view state of the document
      const legacy = tab.vcd?.session
      if (legacy) {
        const s = deserializeSession(legacy)
        depsRef.current.commitTabs({ type: 'update', id, patch: { vcd: { ...tab.vcd!, session: null, seeded: true } } })
        if (s) patchTabDoc(id, (d) => docFromSession(setDumpRange(d, r.start, r.end, h.timescale.seconds), h, s).doc)
        return
      }
      // 3. a new tab shows the signals that stand out
      if (tab.vcd && tab.vcd.seeded !== true) {
        depsRef.current.commitTabs({ type: 'update', id, patch: { vcd: { ...tab.vcd, seeded: true } } })
        patchTabDoc(id, (d) =>
          d.domains[0]?.rows.length ? d : addDumpRows(d, defaultVars(h).map((i) => dumpRowFor(h, h.vars[i]!))),
        )
      }
      // 4. whatever rows the document shows get loaded
      ds.need(dumpPaths(docOf(id) ?? doc))
    },
    [docOf, patchTabDoc],
  )

  const attach = useCallback(
    (id: string, vsrc: VcdSource): DumpSource => {
      sources.current.get(id)?.dispose()
      const ds = new DumpSource(vsrc)
      sources.current.set(id, ds)
      ds.subscribe(() => sync(id))
      rerender()
      return ds
    },
    [sync],
  )

  const detach = useCallback((id: string) => {
    sources.current.get(id)?.dispose()
    sources.current.delete(id)
    rerender()
  }, [])

  const sourceOf = useCallback((id: string | null): DumpSource | null => (id ? (sources.current.get(id) ?? null) : null), [])

  return { sourceOf, attach, detach, sync, patchTabDoc }
}
