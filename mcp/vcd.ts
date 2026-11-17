/**
 * VCD support for the Node MCP server: reads the file from disk in chunks so large dumps never have to
 * fit in one string. The logic lives in vcdCore.ts (shared with the in-app server).
 */
import { createReadStream, promises as fs } from 'node:fs'
import { ToolError } from './errors'
import { resolvePath } from './store'
import { type ListedSignal, type VcdConversion, type VcdToDiagramArgs, diagramFrom, listSignalsFrom } from './vcdCore'

export type { ListedSignal, VcdConversion, VcdToDiagramArgs }

const CHUNK = 4 * 1024 * 1024

async function openFile(p: string): Promise<{ abs: string; size: number }> {
  const abs = resolvePath(p)
  try {
    const st = await fs.stat(abs)
    if (!st.isFile()) throw new ToolError(`${abs} is not a file.`)
    return { abs, size: st.size }
  } catch (cause) {
    if (cause instanceof ToolError) throw cause
    if ((cause as NodeJS.ErrnoException).code === 'ENOENT') throw new ToolError(`File not found: ${abs}.`)
    throw new ToolError(`Cannot read ${abs}: ${(cause as Error).message}`)
  }
}

async function* chunks(abs: string): AsyncIterable<Uint8Array> {
  const rs = createReadStream(abs, { highWaterMark: CHUNK })
  try {
    for await (const chunk of rs) yield chunk as Uint8Array
  } finally {
    rs.destroy()
  }
}

export async function vcdListSignals(path: string, filter: string | undefined, limit: number): Promise<{ text: string; signals: ListedSignal[] }> {
  const { abs, size } = await openFile(path)
  return listSignalsFrom(() => chunks(abs), path, size, filter, limit)
}

export async function vcdToDiagram(a: VcdToDiagramArgs & { path: string }): Promise<VcdConversion> {
  const { abs } = await openFile(a.path)
  return diagramFrom(() => chunks(abs), a)
}
