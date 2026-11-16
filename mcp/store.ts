/** Reading and writing diagram files. Files are the only state; every edit loads, changes and saves. */
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { type WaveDoc, trimDoc } from '../src/core/model'
import { parseWaveFile, serializeDoc } from '../src/core/wavedrom'
import { ToolError } from './errors'

/** Optional sandbox: set WAVEFORMER_MCP_ROOT to confine every path to that folder. */
export function resolvePath(p: string, root = process.env.WAVEFORMER_MCP_ROOT): string {
  if (!p || typeof p !== 'string') throw new ToolError('path is required, e.g. "diagrams/handshake.wavejson".')
  const base = root ? path.resolve(root) : process.cwd()
  const abs = path.resolve(base, p)
  if (root) {
    const rel = path.relative(base, abs)
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
      throw new ToolError(`path "${p}" is outside the allowed folder (${base}). Use a path inside it.`)
    }
  }
  return abs
}

export async function exists(abs: string): Promise<boolean> {
  try {
    await fs.access(abs)
    return true
  } catch {
    return false
  }
}

export async function loadDoc(p: string): Promise<WaveDoc> {
  const abs = resolvePath(p)
  let text: string
  try {
    text = await fs.readFile(abs, 'utf8')
  } catch (cause) {
    const code = (cause as NodeJS.ErrnoException).code
    if (code === 'ENOENT') {
      throw new ToolError(`File not found: ${abs}. Create it with create_diagram, or check the path (relative paths start at ${process.cwd()}).`)
    }
    throw new ToolError(`Cannot read ${abs}: ${(cause as Error).message}`)
  }
  try {
    return parseWaveFile(text)
  } catch (cause) {
    throw new ToolError(
      `${abs} is not a Waveformer/WaveJSON file: ${cause instanceof Error ? cause.message : String(cause)}. Expected JSON with a "signal" array (WaveDrom) or a "waveformer" block.`,
    )
  }
}

/** Write text atomically: temp file in the same folder, then rename over the target. */
export async function writeTextAtomic(abs: string, text: string): Promise<void> {
  await fs.mkdir(path.dirname(abs), { recursive: true })
  const tmp = path.join(path.dirname(abs), `.${path.basename(abs)}.${process.pid}.${Date.now().toString(36)}.tmp`)
  await fs.writeFile(tmp, text, 'utf8')
  let lastError: unknown
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      await fs.rename(tmp, abs)
      return
    } catch (cause) {
      lastError = cause
      const code = (cause as NodeJS.ErrnoException).code
      if (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES') break
      await new Promise((r) => setTimeout(r, 40 * (attempt + 1)))
    }
  }
  await fs.rm(tmp, { force: true })
  throw new ToolError(`Cannot write ${abs}: ${(lastError as Error).message}. Is the file open read-only in another program?`)
}

export async function saveDoc(p: string, doc: WaveDoc): Promise<void> {
  await writeTextAtomic(resolvePath(p), serializeDoc(trimDoc(doc)))
}
