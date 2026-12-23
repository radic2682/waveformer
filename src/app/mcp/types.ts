import type { z } from 'zod'
import type { WaveDoc } from '../../core/model'
import type { EdgeStyle } from '../../core/geometry'
import type { ThemePreference } from '../../core/theme'
import type { RowDensity } from '../../core/geometry'
import type { Selection } from '../../core/selection'
import type { OpContext } from '../../../mcp/ops'
import type { ExportOptions } from '../export/options'
import type { VcdControl } from '../../vcd/control'
import type { ChunkSource } from '../../../mcp/vcdCore'

/** R read, W write, D destructive (closes or overwrites), Ui view or setting only. Same letters Rust serializes on. */
export type ToolClass = 'R' | 'W' | 'D' | 'Ui'

export type Content = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }

/** MCP tool result. Rust passes it through unchanged. */
export interface ToolResult {
  [k: string]: unknown
  content: Content[]
  isError?: boolean
  structuredContent?: unknown
}

/** What Rust gets from mcp_register. */
export interface ToolDef {
  name: string
  title?: string
  description: string
  inputSchema: Record<string, unknown>
  class: ToolClass
  timeoutMs?: number
}

export interface ResourceDef {
  uri: string
  name: string
  description: string
  mimeType: string
  /** true for URI templates such as waveformer://doc/{doc_id} */
  template?: boolean
}

export interface PromptArg {
  name: string
  description: string
  required?: boolean
}

export interface PromptDef {
  name: string
  title?: string
  description: string
  arguments: PromptArg[]
}

export interface Catalogue {
  tools: ToolDef[]
  resources: ResourceDef[]
  prompts: PromptDef[]
  instructions: string
}

/** One open document as the host reports it. */
export interface DocInfo {
  id: string
  name: string
  path: string | null
  doc: WaveDoc
  dirty: boolean
  active: boolean
  canUndo: boolean
  canRedo: boolean
  zoom: number
  /** View mode: the tab is read-only; write tools refuse it. */
  viewMode: boolean
}

export type ScreenName = 'start' | 'editor' | 'vcd'

export interface AppSettingsView {
  theme: ThemePreference
  language: 'ko' | 'en'
  languageSetting: 'system' | 'ko' | 'en'
  edge_style: EdgeStyle
  row_height: RowDensity
  defaults: { cycles: number; period_ns: number; name_width: number }
}

export interface AppSettingsPatch {
  theme?: ThemePreference
  language?: 'system' | 'ko' | 'en'
  edge_style?: EdgeStyle
  row_height?: RowDensity
  defaults?: Partial<{ cycles: number; period_ns: number; name_width: number }>
}

export interface RasterOut {
  /** base64 PNG */
  data: string
  width: number
  height: number
  scale: number
  clamped: boolean
}

export interface ExportShot {
  svg: string
  width: number
  height: number
}

/** What the model can see and set in the editor view (the active document only). */
export interface EditorView {
  selection: Selection | null
  zoom: number
  /** the cycles on screen (first and last shown) of the base domain, and its length */
  visible: { first: number; last: number; cycles: number } | null
}

/**
 * Everything the tools need from the running app. App.tsx implements it on the live tab state;
 * tests implement it on a fake tab store.
 */
export interface McpHost {
  screen(): ScreenName
  activeId(): string | null
  /** Wait for the person to finish a drag or a burst of typing. False when they are still at it after a few seconds. */
  settle(): Promise<boolean>
  docs(): DocInfo[]
  /** The dump (VCD) tabs. Only the picture tools (render, export) may reach them. */
  dumpDocs(): DocInfo[]
  /** Replace a document in ONE undo step. Returns the doc that was replaced and the new one. */
  applyDoc(id: string, next: WaveDoc): { before: WaveDoc; after: WaveDoc } | null
  /** Put `to` back if the document is still exactly `from`. False when it changed since. */
  restoreDoc(id: string, from: WaveDoc, to: WaveDoc): boolean
  undoDoc(id: string): boolean
  redoDoc(id: string): boolean
  newDoc(doc?: WaveDoc, name?: string): string
  openExample(exampleId: string): string | null
  /** Open a WaveJSON file. The path must already be allowed (the tool calls allowPath first). */
  openFile(path: string): Promise<string>
  focusDoc(id: string): Promise<void>
  /** Close a tab without asking. The tool has already checked `confirm`. */
  closeDoc(id: string): Promise<void>
  /** The default save folder from Settings, or null. */
  defaultSaveFolder(): string | null
  /** Write the document to `path` (or its own path, or the default save folder for a never-saved one), mark it saved. Returns the path written. */
  saveDoc(id: string, path?: string): Promise<{ path: string; name: string }>
  fileExists(path: string): Promise<boolean>
  writeBinary(path: string, bytes: Uint8Array): Promise<void>
  writeText(path: string, text: string): Promise<void>
  readText(path: string): Promise<string>
  allowPath(path: string): Promise<void>
  settings(): AppSettingsView
  setSettings(patch: AppSettingsPatch): void
  /** View of the editor for the active doc. */
  editor(): EditorView | null
  setZoom(zoom: number | 'fit'): void
  /** Zoom so that base-domain cycles [from, to] fill the wave area. */
  zoomToCycles(from: number, to: number): void
  select(sel: Selection | null): void
  selectSegments(domainId: string, items: { rowId: string; start: number; end: number }[]): void
  scrollTo(target: { rowId?: string; slot?: number }): void
  find(query: string, opts?: { filter?: boolean }): { matches: string[] }
  closeFind(): void
  /** Turn view mode on or off for a diagram tab. False when the tab does not exist or is a VCD tab (always view-only). */
  setViewMode(id: string, on: boolean): boolean
  /** Draw a document with the export options. PNG is made only when asked, SVG always. */
  buildExport(doc: WaveDoc, o: ExportOptions, extra: { docId: string; zoom: number; edgeStyle: EdgeStyle; usePick: boolean }): Promise<ExportShot>
  rasterize(shot: ExportShot, scale: number): Promise<RasterOut>
  copyImage(png: Uint8Array): Promise<void>
  /** Chunks of a VCD file on disk (for files that are not open in the viewer). The path is allowed first. */
  vcdChunks(path: string): Promise<{ src: ChunkSource; size: number; name: string }>
  /** The VCD viewer, if one is open. */
  vcd(): VcdControl | null
  openVcd(path: string): Promise<VcdControl>
  closeVcd(): void
  /** the view-mode toggle of the active dump tab: on:false converts it to an editable diagram (a screen later). Returns whether it did. */
  vcdViewMode(on: boolean): boolean
  /** Open the settings dialog, shortcuts etc. */
  showDialog(name: 'settings' | 'shortcuts' | 'export' | 'start' | 'close'): void
}

export interface ToolCtx {
  host: McpHost
  /** name of the tool being run (the undo label is "AI: <tool>") */
  tool: string
  ops: OpContext
}

export interface ToolSpec {
  name: string
  title?: string
  description: string
  cls: ToolClass
  timeoutMs?: number
  schema: z.ZodObject
  run: (args: any, ctx: ToolCtx) => Promise<ToolResult | string> | ToolResult | string // eslint-disable-line @typescript-eslint/no-explicit-any
}
