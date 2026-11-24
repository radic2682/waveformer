/**
 * What the app shell needs to know about the VCD tab that is on screen: the zoom text for the toolbar, and
 * the actions of the File menu (save and load the view session). The tab registers itself while it is active.
 */
import { useSyncExternalStore } from 'react'

export interface VcdUiSnap {
  /** zoom as text ("100%" = the whole dump fits) */
  pct: string
  /** the toolbar can zoom to a selected region or two markers */
  canZoomSelection: boolean
  /** height of the header row and the shown rows, with room for the add chip (the window fits to it) */
  contentH: number
}

export interface VcdTabActions {
  saveSession: () => Promise<void>
  loadSession: () => Promise<void>
  /** the tab has its header and can save a session */
  ready: () => boolean
}

const EMPTY: VcdUiSnap = { pct: '100%', canZoomSelection: false, contentH: 0 }
let snap = EMPTY
let actions: VcdTabActions | null = null
const subs = new Set<() => void>()

export function setVcdUi(next: VcdUiSnap | null): void {
  const n = next ?? EMPTY
  if (n.pct === snap.pct && n.canZoomSelection === snap.canZoomSelection && n.contentH === snap.contentH) return
  snap = n
  subs.forEach((f) => f())
}

export function useVcdUi(): VcdUiSnap {
  return useSyncExternalStore(
    (f) => {
      subs.add(f)
      return () => subs.delete(f)
    },
    () => snap,
  )
}

export function registerVcdActions(a: VcdTabActions | null): void {
  actions = a
}

export function getVcdActions(): VcdTabActions | null {
  return actions
}
