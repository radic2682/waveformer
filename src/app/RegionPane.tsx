/** The list of regions and markers of a dump document (a side pane). It edits the document through view actions. */
import { useMemo } from 'react'
import type { WaveDoc } from '../core/model'
import { deleteMarker } from '../core/markers'
import { deleteRegion, updateRegion } from '../core/regions'
import { RegionPanel } from '../vcd/RegionPanel'
import type { VcdMarker, VcdRegion } from '../vcd/session'
import { nsToTick, tickToNs } from '../vcd/dumpDoc'
import { getViewControl } from './viewControl'

export function RegionPane({ doc, apply, selected, onSelect }: { doc: WaveDoc; apply: (fn: (d: WaveDoc) => WaveDoc) => void; selected: string | null; onSelect: (id: string | null) => void }) {
  const info = doc.dump!
  const regions = useMemo<VcdRegion[]>(() => (doc.regions ?? []).map((r) => ({ id: r.id, t0: nsToTick(info, r.t0), t1: nsToTick(info, r.t1), color: r.color, label: r.label })), [doc.regions, info])
  const markers = useMemo<VcdMarker[]>(() => doc.markers.map((m) => ({ id: m.id, t: nsToTick(info, m.t) })), [doc.markers, info])
  return (
    <RegionPanel
      regions={regions}
      markers={markers}
      selected={selected}
      secondsPerTick={info.tick}
      onRegions={(next) =>
        apply((d) => {
          let out = d
          const keep = new Set(next.map((r) => r.id))
          for (const r of d.regions ?? []) if (!keep.has(r.id)) out = deleteRegion(out, r.id)
          for (const r of next) out = updateRegion(out, r.id, { t0: tickToNs(info, r.t0), t1: tickToNs(info, r.t1), color: r.color, label: r.label })
          return out
        })
      }
      onMarkers={(next) =>
        apply((d) => {
          const keep = new Set(next.map((m) => m.id))
          return d.markers.reduce((acc, m) => (keep.has(m.id) ? acc : deleteMarker(acc, m.id)), d)
        })
      }
      onSelect={onSelect}
      onJump={(a, b) => getViewControl()?.zoomToCycles((a - info.start) / 2, (b - info.start) / 2)}
    />
  )
}
