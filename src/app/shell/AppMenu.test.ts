// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { AppMenu, type AppMenuGroups } from './AppMenu'
import { appMenuGroups } from './appMenus'

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

let root: Root | null = null
let host: HTMLElement | null = null
afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
  root = null
  host = null
})

function mount(groups: AppMenuGroups) {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() => root!.render(createElement(AppMenu, { groups })))
  return host.querySelector('button.topbar-app-menu') as HTMLButtonElement
}
const click = (el: Element) => act(() => void el.dispatchEvent(new MouseEvent('click', { bubbles: true })))
const key = (el: EventTarget, k: string) => act(() => void el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })))
const items = () => Array.from(document.querySelectorAll<HTMLButtonElement>('.app-menu > .app-menu-group .app-menu-item'))

const sample: AppMenuGroups = [
  [{ id: 'new', label: 'A', onSelect: vi.fn() }],
  [{ id: 'b', label: 'B', onSelect: vi.fn() }, { id: 'c', label: 'C', onSelect: vi.fn() }],
]

describe('AppMenu', () => {
  it('names the button, focuses the first item and wraps with the arrow keys, Home and End', () => {
    const btn = mount(sample)
    expect(btn.getAttribute('aria-haspopup')).toBe('menu')
    expect(btn.getAttribute('aria-label')).toBe('Waveformer 메뉴')
    expect(btn.getAttribute('aria-expanded')).toBe('false')
    click(btn)
    expect(btn.getAttribute('aria-expanded')).toBe('true')
    const list = items()
    const menu = document.querySelector('.app-menu')!
    expect(document.activeElement).toBe(list[0])
    key(menu, 'ArrowDown')
    expect(document.activeElement).toBe(list[1])
    key(menu, 'End')
    expect(document.activeElement).toBe(list[2])
    key(menu, 'ArrowDown')
    expect(document.activeElement).toBe(list[0])
    key(menu, 'ArrowUp')
    expect(document.activeElement).toBe(list[2])
    key(menu, 'Home')
    expect(document.activeElement).toBe(list[0])
  })

  it('closes on Escape (focus back on the logo), on outside pointerdown and when the logo is clicked again', () => {
    const btn = mount(sample)
    click(btn)
    key(window, 'Escape')
    expect(document.querySelector('.app-menu')).toBeNull()
    expect(document.activeElement).toBe(btn)
    click(btn)
    act(() => void document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })))
    expect(document.querySelector('.app-menu')).toBeNull()
    click(btn)
    click(btn)
    expect(document.querySelector('.app-menu')).toBeNull()
  })

  it('closes the menu and runs the chosen action', () => {
    const order: string[] = []
    const btn = mount([[{ id: 'x', label: 'X', onSelect: () => order.push('ran') }]])
    click(btn)
    click(items()[0]!)
    expect(document.querySelector('.app-menu')).toBeNull()
    expect(order).toEqual(['ran'])
  })

  it('opens the recent files submenu with the right arrow and disables it when empty', () => {
    const open = vi.fn()
    const base = { dark: false, onNew: vi.fn(), onOpen: vi.fn(), onExport: vi.fn(), onCopyImage: vi.fn(), onShortcuts: vi.fn(), onManual: vi.fn(), onToggleTheme: vi.fn(), onUpdates: vi.fn(), onSettings: vi.fn(), onAbout: vi.fn() }
    const btn = mount(appMenuGroups({ ...base, recent: [{ key: 'a', name: 'one.wf.json', onOpen: open }] }))
    click(btn)
    const recent = document.querySelector<HTMLButtonElement>('[data-id="recent"]')!
    act(() => recent.focus())
    key(recent, 'ArrowRight')
    const sub = document.querySelector('.app-menu-sub')!
    expect(sub.textContent).toContain('one.wf.json')
    expect(document.activeElement?.closest('.app-menu-sub')).toBe(sub)
    click(sub.querySelector('.app-menu-item')!)
    expect(open).toHaveBeenCalledOnce()
    expect(document.querySelector('.app-menu')).toBeNull()
    click(btn)
    act(() => root!.render(createElement(AppMenu, { groups: appMenuGroups({ ...base, recent: [] }) })))
    expect(document.querySelector<HTMLButtonElement>('[data-id="recent"]')!.disabled).toBe(true)
  })

  it('shows the registry shortcuts and one theme item that names the other theme', () => {
    const base = { recent: [], onNew: vi.fn(), onOpen: vi.fn(), onExport: vi.fn(), onCopyImage: vi.fn(), onShortcuts: vi.fn(), onManual: vi.fn(), onToggleTheme: vi.fn(), onUpdates: vi.fn(), onSettings: vi.fn(), onAbout: vi.fn() }
    const light = appMenuGroups({ ...base, dark: false }).flat()
    const dark = appMenuGroups({ ...base, dark: true }).flat()
    expect(light.find((i) => i.id === 'theme')!.label).toBe('어두운 화면으로')
    expect(dark.find((i) => i.id === 'theme')!.label).toBe('밝은 화면으로')
    expect(light.find((i) => i.id === 'new')!.hint).toBe('Ctrl+N')
    expect(light.find((i) => i.id === 'copy')!.hint).toBe('Ctrl+Shift+C')
    expect(light.find((i) => i.id === 'shortcuts')!.hint).toBe('?')
  })
})

describe('app menu on the start screen', () => {
  it('disables export and copy image when no document is shown', () => {
    const f = () => undefined
    const groups = (noDocument: boolean) => appMenuGroups({ recent: [], dark: false, noDocument, onNew: f, onOpen: f, onExport: f, onCopyImage: f, onShortcuts: f, onManual: f, onToggleTheme: f, onUpdates: f, onSettings: f, onAbout: f })
    const off = (noDocument: boolean) => groups(noDocument).flat().filter((i) => i.disabled && i.id !== 'recent').map((i) => i.id)
    expect(off(true)).toEqual(['export', 'copy'])
    expect(off(false)).toEqual([])
  })
})
