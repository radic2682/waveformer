import { z } from 'zod'
import { GUIDE_PAGES, SERVER_INSTRUCTIONS } from './guide'
import type { Catalogue, PromptDef, ResourceDef, ToolDef, ToolSpec } from './types'
import { allTools } from './tools'

export function jsonSchemaOf(spec: ToolSpec): Record<string, unknown> {
  const s = z.toJSONSchema(spec.schema, { io: 'input', unrepresentable: 'any' }) as Record<string, unknown>
  delete s.$schema
  return s
}

export const RESOURCES: ResourceDef[] = [
  { uri: 'waveformer://state', name: 'App state', description: 'Open documents, the active tab, screen, settings and the VCD viewer, as JSON.', mimeType: 'application/json' },
  {
    uri: 'waveformer://doc/{doc_id}',
    name: 'Document',
    description: 'One open document as WaveJSON, followed by the text description (rows as wave strings). doc_id comes from get_state.',
    mimeType: 'application/json',
    template: true,
  },
  ...Object.entries(GUIDE_PAGES).map(([k, p]) => ({ uri: `waveformer://guide/${k}`, name: `Guide: ${p.title}`, description: `Waveformer guide page "${k}".`, mimeType: 'text/markdown' })),
]

export const PROMPTS: PromptDef[] = [
  {
    name: 'draw_protocol',
    title: 'Draw a protocol',
    description: 'Draw a timing diagram in the open app for a protocol or behaviour described in words (handshake, serial bus, request/response ...).',
    arguments: [
      { name: 'description', description: 'What to draw, e.g. "a valid/ready handshake transferring 3 beats of data".', required: true },
      { name: 'cycles', description: 'Length in cycles (optional).' },
    ],
  },
  { name: 'explain_diagram', title: 'Explain a diagram', description: 'Explain what a timing diagram shows, cycle by cycle.', arguments: [{ name: 'doc_id', description: 'Document to explain (default: the active tab).' }] },
  {
    name: 'vcd_to_diagram',
    title: 'VCD to diagram',
    description: 'Turn part of a simulation dump (VCD) into an editable timing diagram.',
    arguments: [
      { name: 'path', description: 'Absolute path of the .vcd file.', required: true },
      { name: 'goal', description: 'What you want to see (optional).' },
    ],
  },
]

export function buildCatalogue(tools: ToolSpec[] = allTools()): Catalogue {
  const defs: ToolDef[] = tools.map((t) => ({
    name: t.name,
    title: t.title ?? t.name.replace(/_/g, ' '),
    description: t.description,
    inputSchema: jsonSchemaOf(t),
    class: t.cls,
    ...(t.timeoutMs ? { timeoutMs: t.timeoutMs } : {}),
  }))
  return { tools: defs, resources: RESOURCES, prompts: PROMPTS, instructions: SERVER_INSTRUCTIONS }
}
