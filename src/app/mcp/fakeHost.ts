/** An in-memory McpHost for tests: tabs with history, files in a Map, no DOM. */
import type { WaveDoc } from '../../core/model'
import { createDoc } from '../../core/model'
import { parseWaveFile, serializeDoc } from '../../core/wavedrom'
import type { Selection } from '../../core/selection'
import type { VcdControl } from '../../vcd/control'
import { buildExportSvg } from '../export/svg'
import { EXAMPLES, loadExample } from '../../examples'
import type { AppSettingsPatch, AppSettingsView, DocInfo, ExportShot, McpHost, RasterOut, ScreenName } from './types'

interface FakeTab {
  id: string
  name: string
  path: string | null
  doc: WaveDoc
  saved: WaveDoc
  past: WaveDoc[]
  future: WaveDoc[]
  zoom: number
  viewMode?: boolean
}

export interface FakeHost extends McpHost {
  tabs: FakeTab[]
  files: Map<string, string>
  binary: Map<string, Uint8Array>
  allowed: string[]
  /** Default save folder from Settings (null = none). */
  saveFolder: string | null
  selection: Selection | null
  segments: { domainId: string; items: { rowId: string; start: number; end: number }[] } | null
  zoomLog: (number | 'fit')[]
  scrolled: { rowId?: string; slot?: number }[]
  dialogs: string[]
  clipboard: Uint8Array | null
  vcdControl: VcdControl | null
  /** the user edits the active or given tab (a plain history step) */
  userEdit(id: string, next: WaveDoc): void
}

export function createFakeHost(): FakeHost {
  let n = 0
  let active: string | null = null
  let settings: AppSettingsView = { theme: 'system', language: 'ko', languageSetting: 'ko', edge_style: 'square', row_height: 'normal', defaults: { cycles: 24, period_ns: 10, name_width: 232 } }
  const infos = (): DocInfo[] =>
    host.tabs.map((t) => ({ id: t.id, name: t.name, path: t.path, doc: t.doc, dirty: t.doc !== t.saved, active: t.id === active, canUndo: t.past.length > 0, canRedo: t.future.length > 0, zoom: t.zoom, viewMode: t.viewMode === true || t.doc.dump !== undefined }))
  const host: FakeHost = {
    tabs: [],
    files: new Map(),
    binary: new Map(),
    allowed: [],
    saveFolder: null,
    selection: null,
    segments: null,
    zoomLog: [],
    scrolled: [],
    dialogs: [],
    clipboard: null,
    vcdControl: null,
    screen: (): ScreenName => (host.vcdControl ? 'vcd' : host.tabs.length ? 'editor' : 'start'),
    activeId: () => active,
    settle: async () => true,
    docs: () => infos().filter((d) => !d.doc.dump),
    dumpDocs: () => infos().filter((d) => d.doc.dump),
    setViewMode(id, on) {
      const t = host.tabs.find((x) => x.id === id)
      if (!t) return false
      t.viewMode = on
      return true
    },
    applyDoc(id, next) {
      const t = host.tabs.find((x) => x.id === id)
      if (!t) return null
      const before = t.doc
      t.past.push(before)
      t.future = []
      t.doc = next
      return { before, after: next }
    },
    restoreDoc(id, from, to) {
      const t = host.tabs.find((x) => x.id === id)
      if (!t || t.doc !== from) return false
      if (t.past[t.past.length - 1] === to) {
        t.past.pop()
        t.future.unshift(from)
      } else {
        t.past.push(from)
        t.future = []
      }
      t.doc = to
      return true
    },
    undoDoc(id) {
      const t = host.tabs.find((x) => x.id === id)
      const prev = t?.past.pop()
      if (!t || prev === undefined) return false
      t.future.unshift(t.doc)
      t.doc = prev
      return true
    },
    redoDoc(id) {
      const t = host.tabs.find((x) => x.id === id)
      const next = t?.future.shift()
      if (!t || next === undefined) return false
      t.past.push(t.doc)
      t.doc = next
      return true
    },
    newDoc(doc, name) {
      n += 1
      const d = doc ?? createDoc()
      host.tabs.push({ id: `tab-${n}`, name: name ?? (n === 1 ? 'Untitled' : `Untitled ${n}`), path: null, doc: d, saved: d, past: [], future: [], zoom: 48 })
      active = `tab-${n}`
      return active
    },
    openExample(id) {
      const ex = EXAMPLES.find((e) => e.id === id)
      return ex ? host.newDoc(loadExample(ex), ex.id) : null
    },
    async openFile(path) {
      const hit = host.tabs.find((t) => t.path === path)
      if (hit) {
        active = hit.id
        return hit.id
      }
      const text = host.files.get(path)
      if (text === undefined) throw new Error(`File not found: ${path}`)
      const id = host.newDoc(parseWaveFile(text), path.split('/').pop())
      host.tabs.find((t) => t.id === id)!.path = path
      return id
    },
    async focusDoc(id) {
      if (host.tabs.some((t) => t.id === id)) active = id
    },
    async closeDoc(id) {
      host.tabs = host.tabs.filter((t) => t.id !== id)
      if (active === id) active = host.tabs[0]?.id ?? null
    },
    defaultSaveFolder: () => host.saveFolder,
    async saveDoc(id, path) {
      const t = host.tabs.find((x) => x.id === id)!
      let p = path ?? t.path
      if (!p && host.saveFolder) {
        let n = 1
        while (host.files.has(`${host.saveFolder}/${t.name}${n > 1 ? ' ' + n : ''}.wavejson`)) n += 1
        p = `${host.saveFolder}/${t.name}${n > 1 ? ' ' + n : ''}.wavejson`
      }
      if (!p) throw new Error('no path')
      host.files.set(p, serializeDoc(t.doc))
      t.path = p
      t.name = p.split('/').pop()!
      t.saved = t.doc
      return { path: p, name: t.name }
    },
    async fileExists(p) {
      return host.files.has(p)
    },
    async writeBinary(p, bytes) {
      host.binary.set(p, bytes)
    },
    async writeText(p, text) {
      host.files.set(p, text)
    },
    async readText(p) {
      const t = host.files.get(p)
      if (t === undefined) throw new Error(`File not found: ${p}`)
      return t
    },
    async allowPath(p) {
      host.allowed.push(p)
    },
    settings: () => settings,
    setSettings(patch: AppSettingsPatch) {
      const { defaults, language, ...rest } = patch
      settings = { ...settings, ...rest, ...(language ? { languageSetting: language, language: language === 'system' ? 'ko' : language } : {}), defaults: { ...settings.defaults, ...(defaults ?? {}) } }
    },
    editor: () => (active ? { selection: host.selection, zoom: 48, visible: { first: 0, last: 15, cycles: 16 } } : null),
    setZoom: (z) => void host.zoomLog.push(z),
    zoomToCycles: (a) => void host.zoomLog.push(a),
    select: (s) => void (host.selection = s),
    selectSegments: (domainId, items) => void (host.segments = { domainId, items }),
    scrollTo: (t) => void host.scrolled.push(t),
    find(q) {
      const t = host.tabs.find((x) => x.id === active)
      const hits = t ? t.doc.domains.flatMap((d) => d.rows).filter((r) => r.name.toLowerCase().includes(q.toLowerCase())).map((r) => r.name) : []
      return { matches: hits }
    },
    closeFind: () => undefined,
    async buildExport(doc, o, extra): Promise<ExportShot> {
      if (doc.dump) throw new Error('dump export is not available in the fake host')
      const b = buildExportSvg(doc, o, { zoom: extra.zoom, edgeStyle: extra.edgeStyle })
      return { svg: b.svg, width: b.width, height: b.height }
    },
    async rasterize(shot, scale): Promise<RasterOut> {
      // a stand-in "PNG": enough bytes that the size budget logic is exercised
      const size = Math.round(shot.width * shot.height * scale * scale * 0.02)
      return { data: btoa('x'.repeat(Math.max(8, size))), width: Math.ceil(shot.width * scale), height: Math.ceil(shot.height * scale), scale, clamped: false }
    },
    async copyImage(png) {
      host.clipboard = png
    },
    async vcdChunks(path) {
      const text = host.files.get(path)
      if (text === undefined) throw new Error(`File not found: ${path}`)
      const bytes = new TextEncoder().encode(text)
      return { src: async function* () { yield bytes }, size: bytes.length, name: path.split('/').pop()! }
    },
    vcd: () => host.vcdControl,
    async openVcd() {
      if (!host.vcdControl) throw new Error('no vcd in this fake')
      return host.vcdControl
    },
    closeVcd: () => void (host.vcdControl = null),
    vcdViewMode: () => false,
    showDialog: (name) => void host.dialogs.push(name),
    userEdit(id, next) {
      const t = host.tabs.find((x) => x.id === id)!
      t.past.push(t.doc)
      t.future = []
      t.doc = next
    },
  }
  return host
}
