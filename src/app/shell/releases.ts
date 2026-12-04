/**
 * Release notes bundled with the app (docs/releases/vX.Y.Z.md), so the update history works offline.
 * A note is a summary line followed by "## Heading" blocks of "- bullet" lines.
 */
const files = import.meta.glob('../../../docs/releases/v*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

export type NoteBlock = { kind: 'p'; text: string } | { kind: 'h'; text: string } | { kind: 'li'; text: string }

export interface ReleaseNote {
  version: string
  summary: string
  blocks: NoteBlock[]
}

export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map((n) => Number(n) || 0)
  const pb = b.split('.').map((n) => Number(n) || 0)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d !== 0) return d
  }
  return 0
}

export function parseNote(version: string, raw: string): ReleaseNote {
  const lines = raw.replace(/\r\n/g, '\n').split('\n')
  const blocks: NoteBlock[] = []
  for (const line of lines) {
    const l = line.trimEnd()
    if (!l.trim()) continue
    if (l.startsWith('## ')) blocks.push({ kind: 'h', text: l.slice(3).trim() })
    else if (/^\s*[-*] /.test(l)) blocks.push({ kind: 'li', text: l.replace(/^\s*[-*] /, '') })
    else blocks.push({ kind: 'p', text: l.trim() })
  }
  const first = blocks[0]
  const summary = first && first.kind === 'p' ? first.text : ''
  return { version, summary, blocks: summary ? blocks.slice(1) : blocks }
}

/** Newest first. */
export function bundledReleases(source: Record<string, string> = files): ReleaseNote[] {
  const out: ReleaseNote[] = []
  for (const [path, raw] of Object.entries(source)) {
    const m = /v(\d+\.\d+\.\d+)\.md$/.exec(path)
    if (m) out.push(parseNote(m[1]!, raw))
  }
  return out.sort((a, b) => compareVersions(b.version, a.version))
}
