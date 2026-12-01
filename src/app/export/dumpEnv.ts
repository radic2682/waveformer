/** What an image export of a dump tab needs from the running app (see dumpSvg.tsx). */
import type { DumpSource } from '../../vcd/dumpSource'
import type { DumpWindow } from './options'

export interface DumpExportEnv {
  source: DumpSource
  /** the ticks on screen now (the default time window); null when not known */
  visible: DumpWindow | null
  /** width of the wave area on screen in px */
  viewW: number
}
