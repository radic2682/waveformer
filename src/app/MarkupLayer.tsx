/**
 * 마크업 레이어. 파형 위에 같은 좌표(내용 좌표)로 얹힌다.
 * 항목은 시간(ns)과 행에 묶여 저장되므로 확대·스크롤을 따라가고, 보이는 범위 근처의 것만 그린다.
 * 마크업 모드에서만 고칠 수 있다: 그 밖에서는 항목을 보여 주기만 하고 포인터를 가로채지 않는다.
 * 도구 상태는 useMarkupTools 가 들고, 도구 모음(MarkupBar)과 이 레이어가 나눠 쓴다.
 * 한 제스처(그리기, 옮기기, 크기 바꾸기)는 놓는 순간 한 번 apply 하므로 되돌리기 한 단계다.
 */
import { type RefObject, createElement, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { type MarkupItem, type MarkupKind, type WaveDoc, addMarkup, markupDefaults, removeMarkup, replaceMarkup, updateMarkup } from '../core/model'
import { screenRowColor } from '../core/laneColor'
import type { Layout } from '../core/geometry'
import {
  type Box,
  type HandleId,
  type MarkupPaint,
  type MarkupStyle,
  type Prim,
  type Px,
  boxOf,
  boxesIntersect,
  dragHandle,
  duplicateMarkup,
  hitMarkup,
  isTinyDrag,
  makeMarkup,
  markupBox,
  markupHandles,
  markupHits,
  markupInBox,
  markupPrims,
  markupPx,
  moveMarkup,
  pressureScale,
  snapMoveDelta,
  snapPoint,
  textBox,
  unionBox,
  constrain45,
} from '../core/markup'
import { useT } from '../i18n/react'
import { markupMenuItems } from './edit/markupMenu'
import type { MenuEntry } from './menu/model'
import { matches } from './shortcuts'

export type MarkupMode = 'select' | 'eraser' | MarkupKind

export interface MarkupTools {
  mode: MarkupMode
  setMode: (m: MarkupMode) => void
  /** 종류별로 기억하는 새 항목의 스타일 */
  styles: Record<MarkupKind, MarkupStyle>
  patchStyles: (kinds: readonly MarkupKind[], patch: Partial<MarkupStyle>) => void
  snap: boolean
  setSnap: (v: boolean) => void
  selected: string[]
  setSelected: (ids: string[]) => void
}

const KINDS: MarkupKind[] = ['pen', 'highlighter', 'rect', 'round', 'ellipse', 'line', 'arrow', 'text', 'span']

function initialStyles(): Record<MarkupKind, MarkupStyle> {
  return Object.fromEntries(KINDS.map((k) => [k, markupDefaults(k)])) as Record<MarkupKind, MarkupStyle>
}

export function useMarkupTools(): MarkupTools {
  const [mode, setMode] = useState<MarkupMode>('select')
  const [styles, setStyles] = useState(initialStyles)
  const [snap, setSnap] = useState(true)
  const [selected, setSelectedState] = useState<string[]>([])
  const patchStyles = useCallback((kinds: readonly MarkupKind[], patch: Partial<MarkupStyle>) => {
    setStyles((cur) => {
      const next = { ...cur }
      // 색은 모든 종류가 같이 쓴다
      for (const k of patch.color ? KINDS : kinds) next[k] = { ...next[k], ...(patch.color ? { color: patch.color } : {}), ...(kinds.includes(k) ? patch : {}) }
      return next
    })
  }, [])
  const setSelected = useCallback((ids: string[]) => setSelectedState((cur) => (cur.length === ids.length && cur.every((v, i) => v === ids[i]) ? cur : ids)), [])
  return { mode, setMode, styles, patchStyles, snap, setSnap, selected, setSelected }
}

/** 붙여넣기용 마크업 클립보드(마크업 모드 안에서). 앱 안에서만 산다. */
let markupClip: MarkupItem[] = []
let pasteCount = 0
export const hasMarkupClip = () => markupClip.length > 0

/** 스크롤 영역에서 보이는 가로 범위(내용 좌표)의 양옆을 넉넉히 잡은 창. 격자에 맞춰 바뀌어서 스크롤마다 다시 그리지 않는다. */
function useScrollWindow(ref: RefObject<HTMLElement | null>, nameW: number): { x0: number; x1: number } | null {
  const [win, setWin] = useState<{ x0: number; x1: number } | null>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let raf = 0
    const SNAP = 600
    const update = () => {
      raf = 0
      const left = el.scrollLeft - nameW
      const w = el.clientWidth
      const x0 = Math.floor((left - w * 0.6) / SNAP) * SNAP
      const x1 = Math.ceil((left + w * 1.6) / SNAP) * SNAP
      setWin((cur) => (cur && cur.x0 === x0 && cur.x1 === x1 ? cur : { x0, x1 }))
    }
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update)
    }
    update()
    el.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      el.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
      if (raf) cancelAnimationFrame(raf)
    }
  }, [ref, nameW])
  return win
}

const camel = (k: string) => k.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())

function primEl(p: Prim, key: number) {
  const props: Record<string, string | number> = { key }
  for (const [k, v] of Object.entries(p.a)) props[camel(k)] = v
  return p.tag === 'text' ? createElement('text', props, p.text) : createElement(p.tag, props)
}

/** 화면에서 저장된 색을 테마 색으로 */
export function screenMarkupPaint(color: string): MarkupPaint {
  return { color: color === 'text' ? 'var(--text)' : (screenRowColor(color) ?? color), paper: 'var(--paper)', ink: 'var(--text)', solidText: 'var(--paper)' }
}

function ItemView({ item, pts, dim = 1 }: { item: MarkupItem; pts: readonly Px[]; dim?: number }) {
  const prims = markupPrims(item, pts, screenMarkupPaint(item.color))
  const op = item.opacity * dim
  return (
    <g className={`mk-item mk-${item.kind}`} data-id={item.id} opacity={op < 1 ? op : undefined}>
      {prims.map(primEl)}
    </g>
  )
}

type Gesture =
  | { t: 'draw'; kind: MarkupKind; pts: Px[]; pressures: number[]; snap: boolean }
  | { t: 'move'; start: Px; orig: MarkupItem[]; box: Box | null; moved: boolean; snap: boolean }
  | { t: 'resize'; handle: HandleId; orig: MarkupItem }
  | { t: 'marquee'; start: Px; base: string[] }
  | { t: 'erase' }

interface EditState {
  /** 고치는 항목. 새 글자 상자는 null */
  id: string | null
  kind: 'text' | 'span'
  x: number
  y: number
  w: number
  h: number
  initial: string
  size: number
  color: string
  /** 새 글자 상자의 위치와 가리키는 끝 */
  start?: Px
  pointer?: Px
}

interface Props {
  doc: WaveDoc
  layout: Layout
  /** 마크업 모드: 고칠 수 있다. 아니면 보여 주기만 한다. */
  active: boolean
  tools: MarkupTools
  apply: (fn: (doc: WaveDoc) => WaveDoc) => void
  scrollRef: RefObject<HTMLElement | null>
  /** 이름 열 너비. 스크롤 위치를 내용 좌표로 바꿀 때 쓴다. */
  nameW: number
  onMenu: (x: number, y: number, items: MenuEntry[]) => void
  /** Esc 로 모드를 끝낼 때 */
  onDone: () => void
}

const HANDLE = 8
const HIT_HANDLE = 8

export function MarkupLayer({ doc, layout, active, tools, apply, scrollRef, nameW, onMenu, onDone }: Props) {
  const tr = useT()
  const items = useMemo(() => doc.markup ?? [], [doc.markup])
  const win = useScrollWindow(scrollRef, nameW)
  const gesture = useRef<Gesture | null>(null)
  const [preview, setPreview] = useState<MarkupItem[] | null>(null)
  const [live, setLive] = useState<MarkupItem | null>(null)
  const [marquee, setMarquee] = useState<Box | null>(null)
  const [erasing, setErasing] = useState<Set<string>>(new Set())
  const [edit, setEdit] = useState<EditState | null>(null)
  const [cursor, setCursor] = useState('')
  const erased = useRef<Set<string>>(new Set())
  const selected = tools.selected
  const selSet = useMemo(() => new Set(selected), [selected])

  // 문서에서 사라진 항목은 선택에서 뺀다
  useEffect(() => {
    if (selected.length === 0) return
    const have = new Set(items.map((i) => i.id))
    const kept = selected.filter((id) => have.has(id))
    if (kept.length !== selected.length) tools.setSelected(kept)
  }, [items, selected, tools])
  /** Forget the gesture in progress without committing anything. */
  const dropGesture = () => {
    gesture.current = null
    erased.current = new Set()
    setErasing((cur) => (cur.size ? new Set() : cur))
    setPreview(null)
    setLive(null)
    setMarquee(null)
  }
  // 모드를 떠나면 선택과 입력을 닫는다
  useEffect(() => {
    if (!active) {
      if (tools.selected.length) tools.setSelected([])
      setEdit(null)
      dropGesture()
    }
  }, [active, tools])

  const shown = useMemo(() => {
    const over = new Map((preview ?? []).map((i) => [i.id, i]))
    return items.map((i) => over.get(i.id) ?? i)
  }, [items, preview])

  // 보이는 범위 근처의 항목만 점으로 바꿔 그린다
  const drawn = useMemo(() => {
    const out: { item: MarkupItem; pts: Px[]; box: Box }[] = []
    for (const item of shown) {
      if (edit?.id === item.id) continue
      const pts = markupPx(layout, item)
      const box = markupBox(layout, item, pts)
      if (win && (box.x + box.w < win.x0 || box.x > win.x1)) continue
      out.push({ item, pts, box })
    }
    return out
  }, [shown, layout, win, edit?.id])

  const local = (e: { clientX: number; clientY: number; currentTarget: Element }): Px => {
    const r = e.currentTarget.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  const selItems = useMemo(() => shown.filter((i) => selSet.has(i.id)), [shown, selSet])

  const handleAt = (p: Px): { id: HandleId; item: MarkupItem } | null => {
    if (selItems.length !== 1) return null
    const item = selItems[0]!
    for (const h of markupHandles(layout, item)) if (Math.abs(h.x - p.x) <= HIT_HANDLE / 2 + 2 && Math.abs(h.y - p.y) <= HIT_HANDLE / 2 + 2) return { id: h.id, item }
    return null
  }

  const styleFor = (k: MarkupKind): MarkupStyle => tools.styles[k]

  const openEdit = (item: MarkupItem) => {
    const pts = markupPx(layout, item)
    if (item.kind === 'text') {
      const b = textBox(item, pts)
      setEdit({ id: item.id, kind: 'text', x: b.x, y: b.y, w: Math.max(120, b.w), h: Math.max(b.h, item.size + 12), initial: item.text ?? '', size: item.size, color: item.color })
    } else if (item.kind === 'span') {
      const cx = (pts[0]!.x + pts[1]!.x) / 2
      setEdit({ id: item.id, kind: 'span', x: cx - 80, y: pts[0]!.y - 14 - item.size * 1.6, w: 160, h: item.size + 12, initial: item.text ?? '', size: item.size, color: item.color })
    }
  }

  const onDown = (e: React.PointerEvent<SVGRectElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return
    e.stopPropagation()
    // 열려 있던 입력은 먼저 넣고 닫는다
    if (document.activeElement instanceof HTMLTextAreaElement) document.activeElement.blur()
    const p = local(e)
    const snapOn = tools.snap && !e.altKey
    const mode = tools.mode
    e.currentTarget.setPointerCapture(e.pointerId)

    if (mode === 'eraser') {
      erased.current = new Set(markupHits(layout, items, p.x, p.y))
      setErasing(new Set(erased.current))
      gesture.current = { t: 'erase' }
      return
    }
    if (mode === 'select') {
      const h = handleAt(p)
      if (h) {
        gesture.current = { t: 'resize', handle: h.id, orig: h.item }
        return
      }
      const hit = hitMarkup(layout, shown, p.x, p.y)
      if (hit) {
        let ids = selected
        if (e.shiftKey || e.ctrlKey || e.metaKey) {
          ids = selSet.has(hit.id) ? selected.filter((x) => x !== hit.id) : [...selected, hit.id]
          tools.setSelected(ids)
          if (!ids.includes(hit.id)) {
            gesture.current = null
            return
          }
        } else if (!selSet.has(hit.id)) {
          ids = [hit.id]
          tools.setSelected(ids)
        }
        const orig = shown.filter((i) => ids.includes(i.id))
        gesture.current = { t: 'move', start: p, orig, box: unionBox(orig.map((i) => markupBox(layout, i))), moved: false, snap: snapOn }
        return
      }
      const base = e.shiftKey ? selected : []
      if (!e.shiftKey) tools.setSelected([])
      gesture.current = { t: 'marquee', start: p, base }
      return
    }
    // 그리기 도구: 새 항목을 만든다
    tools.setSelected([])
    const first = snapOn && mode !== 'pen' && mode !== 'highlighter' ? snapPoint(layout, p) : p
    gesture.current = { t: 'draw', kind: mode, pts: [first], pressures: [e.pressure], snap: snapOn }
    if (mode === 'text') setLive(null)
    else setLive(makeMarkup(layout, mode, styleFor(mode), [first, first], mode === 'span' ? '' : undefined, 'live'))
  }

  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const g = gesture.current
    const p = local(e)
    if (!g) {
      // 손잡이나 항목 위에서 모양을 바꾼다
      if (tools.mode === 'select') {
        const h = handleAt(p)
        const c = h ? (h.id === 'p0' || h.id === 'p1' ? 'crosshair' : `${h.id}-resize`) : hitMarkup(layout, shown, p.x, p.y) ? 'move' : ''
        if (c !== cursor) setCursor(c)
      }
      return
    }
    e.stopPropagation()
    const native = e.nativeEvent as PointerEvent
    const events = typeof native.getCoalescedEvents === 'function' && native.getCoalescedEvents().length ? native.getCoalescedEvents() : [native]
    const snapOn = tools.snap && !e.altKey
    if (g.t === 'erase') {
      let grew = false
      for (const ev of events) {
        const q = local({ clientX: ev.clientX, clientY: ev.clientY, currentTarget: e.currentTarget })
        for (const id of markupHits(layout, items, q.x, q.y)) {
          if (!erased.current.has(id)) {
            erased.current.add(id)
            grew = true
          }
        }
      }
      if (grew) setErasing(new Set(erased.current))
      return
    }
    if (g.t === 'draw') {
      if (g.kind === 'pen' || g.kind === 'highlighter') {
        for (const ev of events) {
          g.pts.push(local({ clientX: ev.clientX, clientY: ev.clientY, currentTarget: e.currentTarget }))
          g.pressures.push(ev.pressure)
        }
        setLive(makeMarkup(layout, g.kind, styleFor(g.kind), g.pts, undefined, 'live'))
        return
      }
      let q = snapOn ? snapPoint(layout, p) : p
      const a = g.pts[0]!
      if (e.shiftKey) {
        if (g.kind === 'line' || g.kind === 'arrow') q = constrain45(a, q)
        else if (g.kind === 'rect' || g.kind === 'round' || g.kind === 'ellipse') {
          const side = Math.max(Math.abs(q.x - a.x), Math.abs(q.y - a.y))
          q = { x: a.x + Math.sign(q.x - a.x || 1) * side, y: a.y + Math.sign(q.y - a.y || 1) * side }
        }
      }
      g.pts = [a, q]
      if (g.kind === 'text') setLive(isTinyDrag(a, q, 8) ? null : makeMarkup(layout, 'text', styleFor('text'), [a, q], '…', 'live'))
      else setLive(makeMarkup(layout, g.kind, styleFor(g.kind), [a, q], g.kind === 'span' ? '' : undefined, 'live'))
      return
    }
    if (g.t === 'move') {
      let dx = p.x - g.start.x
      let dy = p.y - g.start.y
      if (!g.moved && Math.hypot(dx, dy) < 3) return
      g.moved = true
      if (snapOn && g.box) ({ dx, dy } = snapMoveDelta(layout, g.box, dx, dy))
      setPreview(moveMarkup(layout, g.orig, dx, dy))
      return
    }
    if (g.t === 'resize') {
      const q = snapOn ? snapPoint(layout, p) : p
      setPreview([dragHandle(layout, g.orig, g.handle, q.x, q.y, e.shiftKey)])
      return
    }
    if (g.t === 'marquee') {
      const box = boxOf(g.start, p)
      setMarquee(box)
      const ids = markupInBox(layout, items, box)
      tools.setSelected([...new Set([...g.base, ...ids])])
    }
  }

  const finishDraw = (g: Extract<Gesture, { t: 'draw' }>, e: React.PointerEvent<SVGRectElement>) => {
    const kind = g.kind
    const style = styleFor(kind)
    if (kind === 'pen' || kind === 'highlighter') {
      const meanP = g.pressures.length ? g.pressures.reduce((a, b) => a + b, 0) / g.pressures.length : 0.5
      const width = kind === 'highlighter' ? style.width : Math.round(style.width * pressureScale(meanP, e.pointerType) * 10) / 10
      const item = makeMarkup(layout, kind, { ...style, width }, g.pts)
      if (item) apply((d) => addMarkup(d, item))
      return
    }
    if (kind === 'text') {
      const start = g.pts[0]!
      const end = g.pts[g.pts.length - 1]!
      const pointer = isTinyDrag(start, end, 8) ? undefined : end
      setEdit({ id: null, kind: 'text', x: start.x, y: start.y, w: 190, h: (style.size + 4) * 2 + 12, initial: '', size: style.size, color: style.color, start, pointer })
      return
    }
    const a = g.pts[0]!
    const b = g.pts[g.pts.length - 1]!
    if (isTinyDrag(a, b, 5)) return
    const item = makeMarkup(layout, kind, style, [a, b], kind === 'span' ? '' : undefined)
    if (!item) return
    apply((d) => addMarkup(d, item))
    tools.setSelected([item.id])
    tools.setMode('select')
    if (kind === 'span') openEdit(item)
  }

  const onUp = (e: React.PointerEvent<SVGRectElement>) => {
    const g = gesture.current
    if (!g) return
    e.stopPropagation()
    gesture.current = null
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
    if (g.t === 'erase') {
      const ids = [...erased.current]
      erased.current = new Set()
      setErasing(new Set())
      if (ids.length) apply((d) => removeMarkup(d, ids))
      return
    }
    if (g.t === 'draw') {
      setLive(null)
      finishDraw(g, e)
      return
    }
    if (g.t === 'move' || g.t === 'resize') {
      const done = preview
      setPreview(null)
      if (done && (g.t === 'resize' || g.moved)) apply((d) => replaceMarkup(d, done))
      return
    }
    if (g.t === 'marquee') setMarquee(null)
  }

  const onDouble = (e: React.MouseEvent<SVGRectElement>) => {
    e.stopPropagation()
    const p = local(e)
    const hit = hitMarkup(layout, shown, p.x, p.y)
    if (hit && (hit.kind === 'text' || hit.kind === 'span')) {
      tools.setSelected([hit.id])
      openEdit(hit)
    }
  }

  const commitEdit = (st: EditState, text: string | null) => {
    setEdit((cur) => (cur === st ? null : cur))
    if (text === null) return
    const body = text.replace(/\s+$/g, '')
    if (st.id === null) {
      if (!body.trim() || !st.start) return
      const item = makeMarkup(layout, 'text', styleFor('text'), st.pointer ? [st.start, st.pointer] : [st.start], body)
      if (!item) return
      apply((d) => addMarkup(d, item))
      tools.setSelected([item.id])
      tools.setMode('select')
      return
    }
    const id = st.id
    if (st.kind === 'text' && !body.trim()) {
      apply((d) => removeMarkup(d, [id]))
      tools.setSelected([])
    } else apply((d) => updateMarkup(d, id, { text: body.trim() }))
  }

  /* ── 키보드, 메뉴, 복사 ── */
  const doCopy = () => {
    markupClip = selItems.map((i) => ({ ...i }))
    pasteCount = 0
  }
  const doPaste = () => {
    if (!markupClip.length) return
    pasteCount += 1
    const made = duplicateMarkup(layout, markupClip, 14 * pasteCount, 14 * pasteCount)
    apply((d) => addMarkup(d, ...made))
    tools.setSelected(made.map((i) => i.id))
  }
  const doDuplicate = () => {
    if (!selItems.length) return
    const made = duplicateMarkup(layout, selItems)
    apply((d) => addMarkup(d, ...made))
    tools.setSelected(made.map((i) => i.id))
  }
  const doDelete = () => {
    if (!selected.length) return
    const ids = selected
    apply((d) => removeMarkup(d, ids))
    tools.setSelected([])
  }
  const nudge = (dx: number, dy: number) => {
    const moved = moveMarkup(layout, selItems, dx, dy)
    apply((d) => replaceMarkup(d, moved))
  }

  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {})
  keyRef.current = (e) => {
    const t = e.target as HTMLElement | null
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return
    if (t && t.closest?.('[role="dialog"]')) return
    const k = e.key.toLowerCase()
    if (e.ctrlKey || e.metaKey) {
      if (e.altKey) return
      if (matches('edit.selectAll', e)) tools.setSelected(items.map((i) => i.id))
      else if (matches('edit.duplicate', e)) doDuplicate()
      else if (matches('edit.copy', e) && selItems.length) doCopy()
      else if (matches('edit.cut', e) && selItems.length) {
        doCopy()
        doDelete()
      } else if (matches('edit.paste', e)) doPaste()
      else return
      e.preventDefault()
      return
    }
    if (k === 'escape') {
      if (edit) return
      // in the middle of a drag Esc only calls the drag off
      if (gesture.current) {
        if (gesture.current.t === 'marquee') tools.setSelected(gesture.current.base)
        dropGesture()
      } else if (selected.length) tools.setSelected([])
      else if (tools.mode !== 'select') tools.setMode('select')
      else onDone()
    } else if ((k === 'delete' || k === 'backspace') && selected.length) doDelete()
    else if (selItems.length && k.startsWith('arrow')) {
      const step = e.shiftKey ? 10 : 1
      nudge(k === 'arrowleft' ? -step : k === 'arrowright' ? step : 0, k === 'arrowup' ? -step : k === 'arrowdown' ? step : 0)
    } else return
    e.preventDefault()
  }
  useEffect(() => {
    if (!active) return
    const onKey = (e: KeyboardEvent) => keyRef.current(e)
    // 레이어 밖의 빈 곳(파형 아래 여백)을 누르면 선택을 푼다
    const onDown = (e: PointerEvent) => {
      const t = e.target as HTMLElement | null
      if (e.button === 0 && t?.closest?.('.wave-scroll') && !t.closest('svg, .mk-palette, .name-col, .edit-overlay')) selectRef.current([])
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onDown, true)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onDown, true)
    }
  }, [active])
  const selectRef = useRef(tools.setSelected)
  selectRef.current = tools.setSelected

  const onContext = (e: React.MouseEvent<SVGRectElement>) => {
    e.preventDefault()
    e.stopPropagation()
    const p = local(e)
    const hit = hitMarkup(layout, shown, p.x, p.y)
    let ids = selected
    if (hit && !selSet.has(hit.id)) {
      ids = [hit.id]
      tools.setSelected(ids)
    }
    const picked = hit ? shown.filter((i) => ids.includes(i.id)) : []
    const entries = markupMenuItems({
      items: picked,
      total: items.length,
      canPaste: hasMarkupClip(),
      apply,
      act: {
        edit: () => picked[0] && openEdit(picked[0]),
        duplicate: () => {
          const made = duplicateMarkup(layout, picked)
          apply((d) => addMarkup(d, ...made))
          tools.setSelected(made.map((i) => i.id))
        },
        copy: () => {
          markupClip = picked.map((i) => ({ ...i }))
          pasteCount = 0
        },
        paste: doPaste,
        selectAll: () => tools.setSelected(items.map((i) => i.id)),
        remove: () => {
          const rm = picked.map((i) => i.id)
          apply((d) => removeMarkup(d, rm))
          tools.setSelected([])
        },
        clearAll: () => {
          apply((d) => removeMarkup(d, d.markup?.map((i) => i.id) ?? []))
          tools.setSelected([])
        },
      },
    })
    onMenu(e.clientX, e.clientY, entries)
  }

  // 선택한 항목의 윤곽과 손잡이
  const overlays = active
    ? selItems.map((item) => {
        const pts = markupPx(layout, item)
        return { item, box: markupBox(layout, item, pts), handles: selItems.length === 1 ? markupHandles(layout, item, pts) : [] }
      })
    : []
  const unionSel = overlays.length > 1 ? unionBox(overlays.map((o) => o.box)) : null
  const visible = (b: Box) => !win || boxesIntersect(b, { x: win.x0, y: 0, w: win.x1 - win.x0, h: layout.height })

  return (
    <g className="markup-layer">
      <g pointerEvents="none">
        {drawn.map(({ item, pts }) => (
          <ItemView key={item.id} item={item} pts={pts} dim={erasing.has(item.id) ? 0.25 : 1} />
        ))}
        {live && <ItemView item={live} pts={markupPx(layout, live)} />}
        {overlays.filter((o) => visible(o.box)).map((o) => (
          <g key={`sel-${o.item.id}`} className="mk-sel">
            <rect className="mk-outline" x={o.box.x - 2} y={o.box.y - 2} width={o.box.w + 4} height={o.box.h + 4} rx={3} />
            {o.handles.map((h) => (
              <rect key={h.id} className="mk-handle" x={h.x - HANDLE / 2} y={h.y - HANDLE / 2} width={HANDLE} height={HANDLE} rx={h.id === 'p0' || h.id === 'p1' ? HANDLE / 2 : 2} />
            ))}
          </g>
        ))}
        {unionSel && <rect className="mk-outline mk-union" x={unionSel.x - 5} y={unionSel.y - 5} width={unionSel.w + 10} height={unionSel.h + 10} rx={4} />}
        {marquee && <rect className="mk-marquee" x={marquee.x} y={marquee.y} width={marquee.w} height={marquee.h} />}
      </g>
      {active && (
        <rect
          className={`mk-capture m-${tools.mode}`}
          style={cursor && tools.mode === 'select' ? { cursor } : undefined}
          x={0}
          y={0}
          width={layout.width}
          height={layout.height}
          fill="transparent"
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={dropGesture}
          onLostPointerCapture={dropGesture}
          onMouseDown={(e) => tools.mode === 'text' && e.preventDefault()}
          onContextMenu={onContext}
          onDoubleClick={onDouble}
        />
      )}
      {active && edit && (
        <foreignObject key={`${edit.id ?? 'new'}:${edit.x}:${edit.y}`} x={edit.x} y={edit.y} width={edit.w} height={edit.h}>
          <MarkupInput
            st={edit}
            placeholder={edit.kind === 'span' ? tr('mk.labelPlaceholder') : tr('mk.textPlaceholder')}
            onDone={(text) => commitEdit(edit, text)}
          />
        </foreignObject>
      )}
    </g>
  )
}

/** 글자 입력칸. Enter 로 넣고(Shift+Enter 는 줄바꿈), Esc 로 취소하고, 칸을 벗어나면 넣는다. 한 번만 끝난다. */
function MarkupInput({ st, placeholder, onDone }: { st: EditState; placeholder: string; onDone: (text: string | null) => void }) {
  const done = useRef(false)
  const finish = (text: string | null) => {
    if (done.current) return
    done.current = true
    onDone(text)
  }
  return (
    <textarea
      className="mk-input"
      autoFocus
      rows={st.kind === 'span' ? 1 : 2}
      placeholder={placeholder}
      defaultValue={st.initial}
      style={{ borderColor: screenRowColor(st.color) ?? st.color, fontSize: st.size, lineHeight: `${st.size + 4}px` }}
      onFocus={(e) => e.currentTarget.select()}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Escape') finish(null)
        else if (e.key === 'Enter' && (!e.shiftKey || st.kind === 'span')) {
          e.preventDefault()
          finish(e.currentTarget.value)
        }
      }}
      onBlur={(e) => finish(e.currentTarget.value)}
    />
  )
}
