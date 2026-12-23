/**
 * 위쪽 도구 줄 단추에서 여는 메뉴의 항목 목록. 오른쪽 클릭 메뉴와 같은 틀(`menu/model`)로 만든다.
 */
import { FolderOpen, FloppyDisk, FloppyDiskBack, Waveform, FileImage, FilePlus, FileSvg, FileText, House, ImageSquare, Minus, MinusCircle, Palette, Plus, SlidersHorizontal, WaveTriangle, WaveSquare } from '@phosphor-icons/react'
import { t } from '../../i18n'
import { type MenuEntry, joinMenu } from '../menu/model'
import { zoomMenuItems, type ZoomMenuCtx } from '../edit/contextMenus'
import { getBinding as keysOf } from '../shortcuts'
import type { AppMenuGroups } from './AppMenu'

export function newMenuItems(c: { onNew: () => void; onStartScreen: () => void }): MenuEntry[] {
  return [
    { key: 'new', icon: FilePlus, label: t('menu.newDiagram'), shortcut: keysOf('file.new'), onSelect: c.onNew },
    { key: 'start', icon: House, label: t('menu.startScreen'), onSelect: c.onStartScreen },
  ]
}

export function exportMenuItems(c: { onOptions: () => void; onPng: () => void; onSvg: () => void; onCopy: () => void; onImageTheme: () => void }): MenuEntry[] {
  return joinMenu(
    [{ key: 'options', icon: SlidersHorizontal, label: t('menu.exportOptions'), shortcut: keysOf('file.export'), onSelect: c.onOptions }],
    [
      { key: 'png', icon: FileImage, label: t('ctx.savePng'), onSelect: c.onPng },
      { key: 'svg', icon: FileSvg, label: t('ctx.saveSvg'), onSelect: c.onSvg },
    ],
    [
      { key: 'copy', icon: ImageSquare, label: t('ctx.copyImage'), shortcut: keysOf('file.copyImage'), onSelect: c.onCopy },
      { key: 'copy-theme', icon: Palette, label: t('menu.imageTheme'), onSelect: c.onImageTheme },
    ],
  )
}

export function recentFilesMenuItems(c: { files: { key: string; name: string; folder: string; onOpen: () => void }[]; onClear: () => void; onVcd: () => void }): MenuEntry[] {
  return joinMenu(
    [{ key: 'vcd', icon: Waveform, label: t('tb.vcd'), onSelect: c.onVcd }],
    c.files.length ? c.files.map((f) => ({ key: f.key, icon: FileText, label: f.name, detail: f.folder, onSelect: f.onOpen })) : [{ note: t('ctx.noRecent') }],
    c.files.length > 0 && [{ key: 'clear', icon: MinusCircle, label: t('start.clear'), danger: true, onSelect: c.onClear }],
  )
}

export function saveMenuItems(c: { onSave: () => void; onSaveAs: () => void }): MenuEntry[] {
  return [
    { key: 'save', icon: FloppyDisk, label: t('tb.save'), shortcut: keysOf('file.save'), onSelect: c.onSave },
    { key: 'save-as', icon: FloppyDiskBack, label: t('tb.saveAs'), shortcut: keysOf('file.saveAs'), onSelect: c.onSaveAs },
  ]
}

/** VCD 탭의 파일 메뉴: 보기 상태(신호, 구간, 표지, 진법, 확대)를 파일로 남기고 불러온다 */
export function vcdSaveMenuItems(c: { onSave: () => void; onLoad: () => void }): MenuEntry[] {
  return [
    { key: 'save', icon: FloppyDisk, label: t('vcd.saveView'), shortcut: keysOf('file.save'), onSelect: c.onSave },
    { key: 'load', icon: FolderOpen, label: t('vcd.loadView'), onSelect: c.onLoad },
  ]
}

/** 좁은 창에서 도구 줄에 다 못 들어간 항목들 */
export function moreMenuItems(c: {
  narrow: boolean
  tiny: boolean
  compact: boolean
  huge: boolean
  edgeStyle: 'square' | 'slope'
  setEdgeStyle: (s: 'square' | 'slope') => void
  zoom: ZoomMenuCtx
  /** 도구 줄에서 사이클 칸이 빠졌을 때(맨 좁은 창) 메뉴로 늘리고 줄인다. 덤프 탭은 null. */
  cycles?: { value: number; onChange: (n: number) => void } | null
  onAddDomain: () => void
  onCopyImage: () => void
}): MenuEntry[] {
  return joinMenu(
    c.narrow && [
      { key: 'square', icon: WaveSquare, label: t('menu.square'), current: c.edgeStyle === 'square', onSelect: () => c.setEdgeStyle('square') },
      { key: 'slanted', icon: WaveTriangle, label: t('menu.slanted'), current: c.edgeStyle === 'slope', onSelect: () => c.setEdgeStyle('slope') },
    ],
    c.tiny && zoomMenuItems(c.zoom),
    c.huge && c.cycles && [
      { key: 'cycles-up', icon: Plus, label: t('menu.cyclesUp'), onSelect: () => c.cycles!.onChange(c.cycles!.value + 1) },
      { key: 'cycles-down', icon: Minus, label: t('menu.cyclesDown'), onSelect: () => c.cycles!.onChange(c.cycles!.value - 1) },
    ],
    c.tiny && [{ key: 'add-domain', icon: Plus, label: t('menu.addDomain'), onSelect: c.onAddDomain }],
    c.compact && [{ key: 'copy-image', icon: ImageSquare, label: t('ctx.copyImage'), shortcut: keysOf('file.copyImage'), onSelect: c.onCopyImage }],
  )
}

/** Items of the logo menu in the title bar, in groups. Hints come from the shortcut registry. */
export function appMenuGroups(c: {
  recent: { key: string; name: string; onOpen: () => void }[]
  dark: boolean
  /** the start screen is showing: there is no picture to export or copy */
  noDocument?: boolean
  onNew: () => void
  onOpen: () => void
  onExport: () => void
  onCopyImage: () => void
  onShortcuts: () => void
  onManual: () => void
  onToggleTheme: () => void
  onUpdates: () => void
  onSettings: () => void
  onAbout: () => void
}): AppMenuGroups {
  const hint = (id: string) => keysOf(id)
  return [
    [
      { id: 'new', label: t('tb.new'), hint: hint('file.new'), onSelect: c.onNew },
      { id: 'open', label: t('app.open'), hint: hint('file.open'), onSelect: c.onOpen },
      {
        id: 'recent',
        label: t('tb.recent'),
        disabled: c.recent.length === 0,
        submenu: c.recent.map((r) => ({ id: `recent:${r.key}`, label: r.name, onSelect: r.onOpen })),
      },
    ],
    [
      { id: 'export', label: t('app.export'), hint: hint('file.export'), disabled: c.noDocument, onSelect: c.onExport },
      { id: 'copy', label: t('ctx.copyImage'), hint: hint('file.copyImage'), disabled: c.noDocument, onSelect: c.onCopyImage },
    ],
    [
      { id: 'shortcuts', label: t('sc.showShortcuts'), hint: hint('view.shortcuts'), onSelect: c.onShortcuts },
      { id: 'manual', label: t('app.manual'), onSelect: c.onManual },
    ],
    [{ id: 'theme', label: c.dark ? t('app.toLight') : t('app.toDark'), onSelect: c.onToggleTheme }],
    [
      { id: 'updates', label: t('app.checkUpdate'), onSelect: c.onUpdates },
      { id: 'settings', label: t('tb.settings'), hint: hint('file.settings'), onSelect: c.onSettings },
      { id: 'about', label: t('st.about.open'), onSelect: c.onAbout },
    ],
  ]
}
