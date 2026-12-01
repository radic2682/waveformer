import { useEffect, useRef, useState } from 'react'
import { Plus, Waveform } from '@phosphor-icons/react'
import { dropIndex } from './tabsState'
import { useT } from '../../i18n/react'
import { displayName } from '../../core/untitled'
import { ContextMenu } from '../menu/ContextMenu'
import { type MenuEntry, menuLabel } from '../menu/model'
import { tabMenuItems } from '../edit/contextMenus'

export interface TabItem {
  id: string
  name: string
  path: string | null
  dirty: boolean
  /** VCD 탭에는 파형 아이콘이 붙는다 */
  kind?: 'diagram' | 'vcd'
}


interface DragState {
  id: string
  from: number
  startX: number
  dx: number
  moved: boolean
  rects: { left: number; width: number }[]
}

const GAP = 4
const THRESHOLD = 4

/**
 * 상단바에 들어가는 탭 줄. 탭이 많아지면 줄어들다가 가로로 스크롤된다.
 * 순서 바꾸기는 HTML5 끌어놓기 대신 포인터로 직접 처리한다(Tauri 가 웹뷰의 끌어놓기를 가로채기 때문).
 */
export function TabBar({
  tabs,
  activeId,
  onFocus,
  onClose,
  onNew,
  onReorder,
  onCloseOthers,
  onCloseRight,
  onCloseAll,
  onOpenSource,
}: {
  tabs: TabItem[]
  activeId: string | null
  onFocus: (id: string) => void
  onClose: (id: string) => void
  onNew: () => void
  onReorder: (from: number, to: number) => void
  onCloseOthers?: (id: string) => void
  onCloseRight?: (id: string) => void
  onCloseAll?: () => void
  onOpenSource?: (id: string) => void
}) {
  const tr = useT()
  const [drag, setDrag] = useState<DragState | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuEntry[] } | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const refs = useRef(new Map<string, HTMLDivElement>())

  // 고른 탭이 가려져 있으면 보이는 곳까지 민다
  useEffect(() => {
    if (activeId) refs.current.get(activeId)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [activeId, tabs.length])

  const openMenu = (e: React.MouseEvent, tab: TabItem, index: number) => {
    e.preventDefault()
    setDrag(null)
    setMenu({
      x: e.clientX,
      y: e.clientY,
      items: tabMenuItems({
        index,
        count: tabs.length,
        hasPath: !!tab.path,
        openSource: tab.kind === 'vcd' && onOpenSource ? () => onOpenSource(tab.id) : undefined,
        act: {
          close: () => onClose(tab.id),
          closeOthers: () => onCloseOthers?.(tab.id),
          closeRight: () => onCloseRight?.(tab.id),
          closeAll: () => onCloseAll?.(),
          copyPath: () => {
            if (tab.path) void navigator.clipboard?.writeText(tab.path).catch(() => undefined)
          },
        },
      }),
    })
  }

  const onWheel = (e: React.WheelEvent) => {
    const el = scroller.current
    if (el && Math.abs(e.deltaY) > Math.abs(e.deltaX)) el.scrollLeft += e.deltaY
  }

  const startDrag = (e: React.PointerEvent<HTMLDivElement>, id: string, index: number) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('.tab-x')) return
    onFocus(id)
    const rects = tabs.map((t) => {
      const r = refs.current.get(t.id)?.getBoundingClientRect()
      return { left: r?.left ?? 0, width: r?.width ?? 0 }
    })
    e.currentTarget.setPointerCapture(e.pointerId)
    setDrag({ id, from: index, startX: e.clientX, dx: 0, moved: false, rects })
  }
  const moveDrag = (e: React.PointerEvent) => {
    setDrag((d) => {
      if (!d) return d
      const dx = e.clientX - d.startX
      return { ...d, dx, moved: d.moved || Math.abs(dx) > THRESHOLD }
    })
  }
  const endDrag = () => {
    if (drag?.moved) {
      const to = dropIndex(drag.rects, drag.from, drag.dx)
      if (to !== drag.from) onReorder(drag.from, to)
    }
    setDrag(null)
  }

  const target = drag?.moved ? dropIndex(drag.rects, drag.from, drag.dx) : -1
  const shiftOf = (i: number): number => {
    if (!drag?.moved || i === drag.from) return 0
    const w = (drag.rects[drag.from]?.width ?? 0) + GAP
    if (i > drag.from && i <= target) return -w
    if (i < drag.from && i >= target) return w
    return 0
  }

  return (
    <>
      <div className="tabs" role="tablist" aria-label={tr('tabs.label')} ref={scroller} onWheel={onWheel}>
        {tabs.map((t, i) => {
          const on = t.id === activeId
          const dragging = drag?.moved && drag.id === t.id
          return (
            <div
              key={t.id}
              ref={(el) => {
                if (el) refs.current.set(t.id, el)
                else refs.current.delete(t.id)
              }}
              role="tab"
              aria-selected={on}
              tabIndex={on ? 0 : -1}
              className={`tab${on ? ' on' : ''}${t.dirty ? ' dirty' : ''}${dragging ? ' dragging' : ''}`}
              title={t.path ?? t.name}
              style={dragging ? { transform: `translateX(${drag.dx}px)` } : shiftOf(i) ? { transform: `translateX(${shiftOf(i)}px)` } : undefined}
              onContextMenu={(e) => openMenu(e, t, i)}
              onPointerDown={(e) => startDrag(e, t.id, i)}
              onPointerMove={moveDrag}
              onPointerUp={endDrag}
              onPointerCancel={() => setDrag(null)}
              onMouseDown={(e) => {
                if (e.button === 1) e.preventDefault() // 가운데 단추의 자동 스크롤을 막는다
              }}
              onAuxClick={(e) => {
                if (e.button === 1) {
                  e.preventDefault()
                  onClose(t.id)
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  onFocus(t.id)
                } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                  const next = tabs[i + (e.key === 'ArrowRight' ? 1 : -1)]
                  if (next) {
                    e.preventDefault()
                    onFocus(next.id)
                    refs.current.get(next.id)?.focus()
                  }
                }
              }}
            >
              {t.kind === 'vcd' && <Waveform size={13} className="tab-icon" aria-hidden="true" />}
              <span className="tab-name">{displayName(t)}</span>
              <button type="button" className="tab-x" title={tr('tabs.closeTip')} aria-label={tr('tabs.close', { name: displayName(t) })} tabIndex={-1} onClick={() => onClose(t.id)}>
                <svg viewBox="0 0 10 10" aria-hidden="true" className="tab-x-icon">
                  <path d="M2 2l6 6M8 2L2 8" />
                </svg>
                {t.dirty && <span className="tab-dot" title={tr('tabs.dirty')} />}
              </button>
            </div>
          )
        })}
      </div>
      <button type="button" className="tab-new" title={tr('tabs.newTip')} aria-label={tr('tabs.new')} onClick={onNew}>
        <Plus size={14} weight="bold" />
      </button>
      {menu && <ContextMenu x={menu.x} y={menu.y} label={menuLabel(tr('ctx.t.tab'))} entries={menu.items} onClose={() => setMenu(null)} />}
    </>
  )
}
