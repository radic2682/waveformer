import { useSyncExternalStore } from 'react'

/** What the Arrow tool makes. Picked in the edit strip and read by the editor, so it lives outside both. */
export type LinkMode = 'arrow' | 'dim'

let mode: LinkMode = 'arrow'
const listeners = new Set<() => void>()

export function setLinkMode(next: LinkMode): void {
  mode = next
  listeners.forEach((l) => l())
}

export function useLinkMode(): LinkMode {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => mode,
  )
}
