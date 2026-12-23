/**
 * Connects the running app to the built-in MCP server: registers the catalogue with Rust, answers
 * `mcp-request` events, feeds the activity pill. The host below is the real implementation of McpHost on the
 * live tab state (App.tsx supplies the handles in AppApi).
 */
import { flushSync } from 'react-dom'
import { ToolError } from '../../../mcp/errors'
import type { WaveDoc } from '../../core/model'
import { parseWaveFile, serializeDoc } from '../../core/wavedrom'
import { loadRowDensity, loadSaveFolder, saveRowDensity, type DocDefaults } from '../shell/settings'
import { type EdgeStyle } from '../../core/geometry'
import { type ThemePreference } from '../../core/theme'
import { displayName, untitledFile } from '../../core/untitled'
import { getLang, getLangSetting, setLangSetting } from '../../i18n'
import {
  mcpAllowPath,
  mcpRegister,
  mcpReply,
  listenMcpActivity,
  listenMcpRequest,
  type McpActivityEvent,
  type McpRequestEvent,
} from '../../bridge/mcp'
import { isDesktop } from '../../bridge/window'
import { type FileRef, baseName, freePathInFolder, copyImageToClipboard, pathExists, readTextAt, readWaveFile, saveWaveFile, writeBytesAt, writeTextAt } from '../../bridge/files'
import { EXAMPLES, loadExample } from '../../examples'
import { isWaveFileName } from '../shell/recent'
import { createDocWithDefaults } from '../shell/settings'
import { buildExportSvg } from '../export/svg'
import { buildDumpSvg, ensureLoaded } from '../export/dumpSvg'
import type { DumpExportEnv } from '../export/dumpEnv'
import { rasterize } from '../export/raster'
import { getExportPick } from '../export/selectionBridge'
import { sourceFromPath } from '../../vcd/files'
import { getVcdControl, type VcdControl } from '../../vcd/control'
import { viewModeOf } from '../edit/viewMode'
import type { VcdSource } from '../../vcd/client'
import type { History } from '../useHistory'
import type { TabState, TabsAction, TabsState } from '../tabs/tabsState'
import { buildCatalogue } from './catalogue'
import { createMcp } from './dispatch'
import { applyActivityEvent } from './aiLog'
import { getEditorControl } from './editorControl'
import type { AppSettingsPatch, AppSettingsView, DocInfo, McpHost } from './types'

const HISTORY_LIMIT = 300

/** What App.tsx hands over. Everything is read through functions so the host never holds stale state. */
export interface AppApi {
  history: () => History<WaveDoc>
  tabs: () => TabsState
  live: () => { saved: WaveDoc; file: FileRef; zoom: number }
  commitTabs: (a: TabsAction) => TabsState
  stashActive: () => void
  switchTo: (id: string, sync?: boolean) => void
  openInTab: (doc: WaveDoc, ref: FileRef, o?: { replacePristine?: boolean; fit?: boolean }) => void
  closeTab: (id: string, force?: boolean) => Promise<void>
  setSaved: (d: WaveDoc) => void
  setFile: (f: FileRef) => void
  setZoom: (z: number) => void
  fitZoom: () => void
  remember: (f: FileRef, text: string) => void
  startOpen: () => boolean
  vcdOpen: () => boolean
  showVcd: (path: string) => Promise<void>
  closeVcd: () => void
  setViewMode: (id: string, on: boolean) => boolean
  dialog: (name: 'settings' | 'shortcuts' | 'export' | 'start' | 'close') => void
  theme: () => ThemePreference
  setTheme: (t: ThemePreference) => void
  edgeStyle: () => EdgeStyle
  setEdgeStyle: (s: EdgeStyle) => void
  defaults: () => DocDefaults
  setDefaults: (d: DocDefaults) => void
  rowH: () => number
  /** a dump tab's data and what the screen shows (null when the tab has no loaded source) */
  dumpEnv: (id: string) => DumpExportEnv | null
}

const tick = () => new Promise<void>((r) => setTimeout(r, 30))

function toBase64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

export function createAppHost(getApi: () => AppApi): McpHost {
  const tabOf = (id: string): TabState | undefined => getApi().tabs().tabs.find((t) => t.id === id)
  const isActive = (id: string) => getApi().tabs().activeId === id

  /** every open tab, dump tabs included */
  const allTabs = (): DocInfo[] => {
    const api = getApi()
    const { tabs, activeId } = api.tabs()
    return tabs.map((t) => {
      const viewMode = viewModeOf(t, t.id === activeId ? api.history().getState().present : t.doc)
      if (t.id === activeId) {
        const h = api.history().getState()
        const l = api.live()
        return { id: t.id, name: displayName(l.file), path: l.file.path, doc: h.present, dirty: h.present !== l.saved, active: true, canUndo: h.past.length > 0, canRedo: h.future.length > 0, zoom: l.zoom, viewMode }
      }
      return { id: t.id, name: displayName(t.file), path: t.file.path, doc: t.doc, dirty: t.doc !== t.saved, active: false, canUndo: t.past.length > 0, canRedo: t.future.length > 0, zoom: t.zoom, viewMode }
    })
  }

  const host: McpHost = {
    screen() {
      const api = getApi()
      if (api.vcdOpen()) return 'vcd'
      return api.tabs().tabs.length === 0 || api.startOpen() ? 'start' : 'editor'
    },
    activeId: () => getApi().tabs().activeId,
    async settle() {
      for (let i = 0; getApi().history().inGroup(); i += 1) {
        if (i >= 150) return false
        await tick()
      }
      return true
    },
    // A dump is not a document to edit: it has its own vcd_* tools. A tab that was converted to a diagram is one.
    docs: () => allTabs().filter((d) => !d.doc.dump),
    dumpDocs: () => allTabs().filter((d) => d.doc.dump),
    applyDoc(id, next) {
      const api = getApi()
      if (isActive(id)) {
        const before = api.history().getState().present
        flushSync(() => api.history().apply(() => next))
        return api.history().getState().present === next ? { before, after: next } : null
      }
      const t = tabOf(id)
      if (!t) return null
      api.commitTabs({ type: 'update', id, patch: { doc: next, past: [...t.past, t.doc].slice(-HISTORY_LIMIT), future: [] } })
      return { before: t.doc, after: next }
    },
    restoreDoc(id, from, to) {
      const api = getApi()
      if (isActive(id)) {
        const h = api.history().getState()
        if (h.present !== from) return false
        if (h.past[h.past.length - 1] === to) flushSync(() => api.history().undo())
        else flushSync(() => api.history().apply(() => to))
        return api.history().getState().present === to
      }
      const t = tabOf(id)
      if (!t || t.doc !== from) return false
      if (t.past[t.past.length - 1] === to) api.commitTabs({ type: 'update', id, patch: { doc: to, past: t.past.slice(0, -1), future: [from, ...t.future] } })
      else api.commitTabs({ type: 'update', id, patch: { doc: to, past: [...t.past, from].slice(-HISTORY_LIMIT), future: [] } })
      return true
    },
    undoDoc(id) {
      const api = getApi()
      if (isActive(id)) {
        if (!api.history().getState().past.length) return false
        flushSync(() => api.history().undo())
        return true
      }
      const t = tabOf(id)
      const prev = t?.past[t.past.length - 1]
      if (!t || prev === undefined) return false
      api.commitTabs({ type: 'update', id, patch: { doc: prev, past: t.past.slice(0, -1), future: [t.doc, ...t.future] } })
      return true
    },
    redoDoc(id) {
      const api = getApi()
      if (isActive(id)) {
        if (!api.history().getState().future.length) return false
        flushSync(() => api.history().redo())
        return true
      }
      const t = tabOf(id)
      const next = t?.future[0]
      if (!t || next === undefined) return false
      api.commitTabs({ type: 'update', id, patch: { doc: next, past: [...t.past, t.doc].slice(-HISTORY_LIMIT), future: t.future.slice(1) } })
      return true
    },
    newDoc(doc, name) {
      const api = getApi()
      const files = api.tabs().tabs.map((x) => x.file)
      const ref = name ? { path: null, name } : untitledFile(files)
      flushSync(() => api.openInTab(doc ?? createDocWithDefaults(), ref, { fit: doc !== undefined }))
      return getApi().tabs().activeId!
    },
    openExample(exampleId) {
      const ex = EXAMPLES.find((e) => e.id === exampleId)
      if (!ex) return null
      const api = getApi()
      const doc = loadExample(ex)
      flushSync(() => api.openInTab(doc, { path: null, name: ex.id }, { replacePristine: true, fit: true }))
      return getApi().tabs().activeId
    },
    async openFile(path) {
      if (!isWaveFileName(baseName(path))) throw new ToolError(`${baseName(path)} is not a WaveJSON file. open_file takes .wavejson, .json or .json5 (and .vcd for the viewer).`)
      let opened: Awaited<ReturnType<typeof readWaveFile>>
      try {
        opened = await readWaveFile(path)
      } catch (cause) {
        throw new ToolError(`Cannot read ${path}: ${cause instanceof Error ? cause.message : String(cause)}. Check that the file exists and the path is absolute.`)
      }
      let doc: WaveDoc
      try {
        doc = parseWaveFile(opened.text)
      } catch (cause) {
        throw new ToolError(`${path} is not a Waveformer/WaveJSON file: ${cause instanceof Error ? cause.message : String(cause)}. Expected JSON with a "signal" array (WaveDrom) or a "waveformer" block.`)
      }
      const api = getApi()
      flushSync(() => api.openInTab(doc, { path: opened.path, name: opened.name }, { replacePristine: true, fit: true }))
      api.remember({ path: opened.path, name: opened.name }, opened.text)
      return getApi().tabs().activeId!
    },
    async focusDoc(id) {
      getApi().switchTo(id, true)
      await tick()
    },
    async closeDoc(id) {
      await getApi().closeTab(id, true)
    },
    async saveDoc(id, path) {
      const api = getApi()
      const info = host.docs().find((d) => d.id === id)
      if (!info) throw new ToolError(`No open document "${id}".`)
      const folder = loadSaveFolder()
      const target = path ?? info.path ?? (folder ? await freePathInFolder(folder, info.name, 'Untitled') : null)
      if (!target) throw new ToolError(`${info.name} has no file yet. Use save_as with a path.`)
      const text = serializeDoc(info.doc)
      const ref = await saveWaveFile(text, { path: target, name: baseName(target) })
      if (!ref) throw new ToolError('The file was not written.')
      if (isActive(id)) {
        api.setFile(ref)
        api.setSaved(info.doc)
      } else {
        api.commitTabs({ type: 'update', id, patch: { file: ref, saved: info.doc } })
      }
      api.remember(ref, text)
      return { path: ref.path ?? target, name: ref.name }
    },
    defaultSaveFolder: () => loadSaveFolder(),
    fileExists: (p) => pathExists(p),
    writeBinary: (p, bytes) => writeBytesAt(p, bytes),
    writeText: (p, text) => writeTextAt(p, text),
    readText: async (p) => {
      try {
        return await readTextAt(p)
      } catch (cause) {
        throw new ToolError(`Cannot read ${p}: ${cause instanceof Error ? cause.message : String(cause)}.`)
      }
    },
    allowPath: (p) => mcpAllowPath(p),
    settings(): AppSettingsView {
      const api = getApi()
      const d = api.defaults()
      return { theme: api.theme(), language: getLang(), languageSetting: getLangSetting(), edge_style: api.edgeStyle(), row_height: loadRowDensity(), defaults: { cycles: d.cycles, period_ns: d.period, name_width: d.nameWidth } }
    },
    setSettings(patch: AppSettingsPatch) {
      const api = getApi()
      if (patch.theme) api.setTheme(patch.theme)
      if (patch.language) setLangSetting(patch.language)
      if (patch.edge_style) api.setEdgeStyle(patch.edge_style)
      if (patch.row_height) saveRowDensity(patch.row_height)
      if (patch.defaults) {
        const d = api.defaults()
        const p = patch.defaults
        api.setDefaults({ cycles: p.cycles ?? d.cycles, period: p.period_ns ?? d.period, nameWidth: p.name_width ?? d.nameWidth })
      }
    },
    editor() {
      const c = getEditorControl()
      if (!c) return null
      const v = c.view()
      return { selection: c.getSelection(), zoom: v.zoom, visible: { first: v.first, last: v.last, cycles: v.cycles } }
    },
    setZoom(z) {
      const api = getApi()
      if (z === 'fit') api.fitZoom()
      else api.setZoom(z)
    },
    zoomToCycles(from, to) {
      editorOrThrow().zoomToCycles(from, to)
    },
    select(sel) {
      editorOrThrow().select(sel)
    },
    selectSegments(domainId, items) {
      editorOrThrow().selectSegments(domainId, items)
    },
    scrollTo(target) {
      editorOrThrow().scrollTo(target)
    },
    find: (q, opts) => editorOrThrow().find(q, opts),
    closeFind: () => editorOrThrow().closeFind(),
    setViewMode: (id, on) => getApi().setViewMode(id, on),
    async buildExport(doc, o, extra) {
      if (doc.dump) {
        const env = getApi().dumpEnv(extra.docId)
        if (!env) throw new ToolError('This VCD tab has no data yet. Wait until the file is open and try again.')
        if (!(await ensureLoaded(env.source, doc))) throw new ToolError('The signals of this VCD tab did not finish loading. Try again in a moment.')
        const b = buildDumpSvg(doc, o, { feeds: env.source.feedFor, visible: env.visible, viewW: env.viewW, edgeStyle: extra.edgeStyle, rowH: getApi().rowH(), pick: extra.usePick ? getExportPick() : null })
        return { svg: b.svg, width: b.width, height: b.height }
      }
      const built = buildExportSvg(doc, o, { zoom: extra.zoom, edgeStyle: extra.edgeStyle, rowH: getApi().rowH(), pick: extra.usePick ? getExportPick() : null })
      return { svg: built.svg, width: built.width, height: built.height }
    },
    async rasterize(shot, scale) {
      const r = await rasterize(shot.svg, shot.width, shot.height, scale)
      if (!r) throw new ToolError('The picture could not be made. Try a smaller range (from_cycle/to_cycle).')
      return { data: toBase64(new Uint8Array(await r.blob.arrayBuffer())), width: r.width, height: r.height, scale: r.scale, clamped: r.clamped }
    },
    async copyImage(png) {
      await copyImageToClipboard(new Blob([png as BlobPart], { type: 'image/png' }))
    },
    async vcdChunks(path) {
      const source = await sourceFromPath(path).catch((cause) => {
        throw new ToolError(`Cannot read ${path}: ${cause instanceof Error ? cause.message : String(cause)}. Check that the file exists and the path is absolute.`)
      })
      return { src: () => source.chunks!(), size: source.size, name: source.name }
    },
    vcd: () => getVcdControl(),
    async openVcd(path) {
      await getApi().showVcd(path)
      const same = (p: string | null) => p !== null && p.replaceAll('\\', '/').toLowerCase() === path.replaceAll('\\', '/').toLowerCase()
      const t0 = Date.now()
      for (;;) {
        // the tab registers its control when it comes to the front; a tab that was already open for this file answers at once
        const c = getVcdControl()
        if (c && same(c.state().file.path)) return c as VcdControl
        if (Date.now() - t0 > 20_000) throw new ToolError(`The VCD tab did not open ${path}. Check that it is a readable VCD file.`)
        await tick()
      }
    },
    closeVcd: () => getApi().closeVcd(),
    vcdViewMode: (on) => {
      const id = getApi().tabs().activeId
      return !!id && !on && getApi().setViewMode(id, false)
    },
    showDialog: (n) => getApi().dialog(n),
  }
  return host
}

function editorOrThrow() {
  const c = getEditorControl()
  if (!c) throw new ToolError('The editor is not on screen (the start screen or a VCD tab is showing). Call switch_tab for a document tab, then try again.')
  return c
}

export type { VcdSource }

/** Register with Rust, answer requests, feed the pill. No-op outside the desktop app. */
/** Start answering the MCP server. Returns the function that stops it. */
export function startMcpBridge(host: McpHost): () => void {
  {
    const mcp = createMcp(host)
    const register = () => void mcpRegister(buildCatalogue(mcp.tools)).catch(() => undefined)
    register()
    let alive = true
    const stops: (() => void)[] = []
    const track = (p: Promise<() => void>) =>
      void p.then((s) => {
        if (alive) stops.push(s)
        else s()
      })
    track(
      listenMcpRequest((req) => {
        void mcp.handle(req).then((reply) => mcpReply(reply).catch(() => undefined))
      }),
    )
    track(listenMcpActivity((e) => applyActivityEvent(e)))
    // Browser preview only: drive the server by DOM events, since there is no Rust side to send them.
    //   window.dispatchEvent(new CustomEvent('wf-mcp-request', { detail: { requestId, kind, name, args } }))
    //   window.addEventListener('wf-mcp-reply', (e) => e.detail)
    const onDevRequest = (e: Event) => {
      const req = (e as CustomEvent<McpRequestEvent>).detail
      applyActivityEvent({ phase: 'begin', name: req.name, class: 'W' })
      void mcp.handle(req).then((reply) => {
        applyActivityEvent({ phase: 'end', name: req.name, class: 'W' })
        window.dispatchEvent(new CustomEvent('wf-mcp-reply', { detail: reply }))
      })
    }
    const onDevActivity = (e: Event) => applyActivityEvent((e as CustomEvent<McpActivityEvent>).detail)
    if (import.meta.env.DEV && !isDesktop()) {
      window.addEventListener('wf-mcp-request', onDevRequest)
      window.addEventListener('wf-mcp-activity', onDevActivity)
    }
    // Vite hot reload swaps this module's tool table; tell Rust about the new catalogue.
    import.meta.hot?.on('vite:afterUpdate', register)
    return () => {
      alive = false
      for (const s of stops) s()
      import.meta.hot?.off('vite:afterUpdate', register)
      window.removeEventListener('wf-mcp-request', onDevRequest)
      window.removeEventListener('wf-mcp-activity', onDevActivity)
    }
  }
}
