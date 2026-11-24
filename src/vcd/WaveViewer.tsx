/**
 * 큰 파형 보기. 파형은 canvas 3장(눈금자, 파형, 위 층)에 그리고, 이름 열만 DOM 이다.
 * 보기 상태(시간 창, 세로 스크롤, 커서)는 ref 에 두고 requestAnimationFrame 으로 다시 그려서
 * 마우스를 움직이는 동안 React 가 다시 그려지지 않게 한다.
 */
import { type Ref, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { DotsSixVertical, Plus, X } from '@phosphor-icons/react'
import type { TrackData, VcdHeader } from './types'
import { type VecRadix, formatTime, indexAt, valueText } from './query'
import { type TimeRange, type View, clampPan, fitView, panBy, timeAtX, viewOfSpan, zoomAt } from './view'
import { HIGHLIGHT_KEYS, type HighlightKey, type ShownRow, type VcdMarker, type VcdRegion, varPath } from './session'
import { type DrawRow, type Palette, RULER_H, type Scene, drawOverlay, drawRuler, drawWave, readPalette } from './render'
import { NAME_W } from '../core/geometry'
import { Floating } from '../app/Floating'
import { ContextMenu } from '../app/menu/ContextMenu'
import { type MenuEntry, menuLabel } from '../app/menu/model'
import type { MessageKey } from '../i18n'
import { plotMenuItems, viewerRowMenuItems } from './menus'
import { busViewMenuItems } from '../app/edit/busViewMenu'
import { HoverReadout, type HoverReadoutHandle } from '../app/HoverReadout'
import { type ValueMap } from '../core/model'
import { mapById, nameFor } from '../core/valuemap'
import { dutyBetween, vecNumber } from './series'
import { insertIndexAt, rowAtY, rowMult, rowTops, visibleRows } from './rowlayout'
import { lowerBound } from './query'
import { useLang, useT } from '../i18n/react'

let idSeq = 0
export const newVid = (p: string) => `${p}${(idSeq += 1).toString(36)}${Math.random().toString(36).slice(2, 5)}`

export interface WaveViewerHandle {
  fit: () => void
  zoomTo: (t0: number, t1: number) => void
  zoomBy: (factor: number) => void
  getView: () => { t0: number; t1: number }
  setView: (t0: number, t1: number) => void
  scrollToRow: (index: number) => void
}

export interface WaveViewerProps {
  ref?: Ref<WaveViewerHandle>
  header: VcdHeader
  tracks: Map<number, TrackData>
  /** 아직 불러오는 중인 저장소 번호 */
  pending: Set<number>
  range: TimeRange
  rows: ShownRow[]
  radix: VecRadix
  regions: VcdRegion[]
  markers: VcdMarker[]
  selectedRegion: string | null
  onRows: (rows: ShownRow[]) => void
  onRegions: (r: VcdRegion[]) => void
  onMarkers: (m: VcdMarker[]) => void
  onSelectRegion: (id: string | null) => void
  /** 보기 창이 바뀔 때 부른다(맞춤 버튼 상태 등) */
  onViewChange?: () => void
  /** 행 높이(설정의 좁게/보통/넓게). 편집 화면과 같은 값이다. */
  rowH: number
  /** 값 이름표들 */
  valueMaps: ValueMap[]
  /** 값 이름표 창을 연다(이 표를 고른 채로) */
  onOpenValueMaps: (mapId?: string | null) => void
  /** 이름 열 머리줄에 쓰는 파일 이름과 전체 길이 */
  fileName: string
  spanText: string
  /** 이름 열 맨 아래 "+ 신호" 칩. 신호 목록을 연다. */
  onPickSignals: (anchor: { x: number; y: number }) => void
}

const PERF_RING = 240

export function WaveViewer(props: WaveViewerProps) {
  const t = useT()
  const { header, tracks, pending, range, rows, radix, regions, markers, selectedRegion, rowH } = props
  const rowHRef = useRef(rowH)
  rowHRef.current = rowH
  // 그래프 행은 더 높아서 행 윗변은 높이를 차례로 더한 값이다
  const tops = useMemo(() => rowTops(rows.map((r) => rowH * rowMult(r, header.vars[r.varIndex]?.kind))), [rows, rowH, header])
  const topsRef = useRef(tops)
  topsRef.current = tops
  const readoutRef = useRef<HoverReadoutHandle>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const rulerRef = useRef<HTMLCanvasElement>(null)
  const waveRef = useRef<HTMLCanvasElement>(null)
  const overlayRef = useRef<HTMLCanvasElement>(null)
  const [size, setSize] = useState({ w: 800, h: 400 })
  const sizeRef = useRef(size)
  sizeRef.current = size
  const viewRef = useRef<View>({ t0: 0, scale: 1 })
  const scrollRef = useRef(0)
  const [scrollTop, setScrollTopState] = useState(0)
  const cursorRef = useRef<number | null>(null)
  const hoverRef = useRef<number | null>(null)
  const draftRef = useRef<{ t0: number; t1: number } | null>(null)
  const [cursor, setCursor] = useState<number | null>(null)
  const [hover, setHover] = useState<number | null>(null)
  const [cursorStyle, setCursorStyle] = useState<'grab' | 'grabbing' | 'crosshair'>('grab')
  const moved = useRef(false)
  const userMoved = useRef(false)
  const paletteRef = useRef<Palette | null>(null)
  const dirty = useRef({ wave: true, ruler: true, overlay: true })
  const raf = useRef(0)
  const anim = useRef(0)
  const propsRef = useRef(props)
  propsRef.current = props
  const perf = useRef<number[]>([])

  const secondsPerTick = header.timescale.seconds

  const drawRows = useMemo<DrawRow[]>(
    () =>
      rows.map((r) => {
        const v = header.vars[r.varIndex]
        const store = v?.store ?? -1
        return {
          track: tracks.get(store) ?? null,
          pending: pending.has(store),
          radix: r.radix ?? radix,
          color: r.color,
          analog: v?.kind === 'vec' ? (r.analog ?? null) : null,
          colorByValue: r.colorByValue === true,
          map: mapById({ valueMaps: props.valueMaps }, r.mapId),
        }
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, header, tracks, pending, radix, props.valueMaps],
  )

  const sceneRef = useRef<Scene | null>(null)
  const contentH = tops[tops.length - 1] ?? 0
  const maxScroll = Math.max(0, contentH - size.h)

  const schedule = useCallback((layers: Partial<typeof dirty.current>) => {
    Object.assign(dirty.current, layers)
    if (raf.current) return
    raf.current = requestAnimationFrame(() => {
      raf.current = 0
      const sc = sceneRef.current
      const palette = paletteRef.current
      if (!sc || !palette) return
      const d = dirty.current
      dirty.current = { wave: false, ruler: false, overlay: false }
      const extra = { cursor: cursorRef.current, hover: hoverRef.current, draft: draftRef.current, regionDraft: draftRef.current !== null }
      const scene: Scene = { ...sc, view: viewRef.current, scrollTop: scrollRef.current }
      if (d.wave) {
        const ctx = waveRef.current?.getContext('2d')
        if (ctx) {
          const t = performance.now()
          drawWave(ctx, scene)
          const ring = perf.current
          ring.push(performance.now() - t)
          if (ring.length > PERF_RING) ring.shift()
        }
      }
      if (d.ruler) {
        const ctx = rulerRef.current?.getContext('2d')
        if (ctx) drawRuler(ctx, scene, extra)
      }
      if (d.overlay) {
        const ctx = overlayRef.current?.getContext('2d')
        if (ctx) drawOverlay(ctx, scene, extra)
      }
    })
  }, [])

  const setView = useCallback(
    (v: View, user = true) => {
      viewRef.current = v
      if (user) userMoved.current = true
      schedule({ wave: true, ruler: true, overlay: true })
      propsRef.current.onViewChange?.()
    },
    [schedule],
  )

  const setScroll = useCallback(
    (y: number) => {
      const max = Math.max(0, (topsRef.current[topsRef.current.length - 1] ?? 0) - sizeRef.current.h)
      const next = Math.min(max, Math.max(0, y))
      if (next === scrollRef.current) return
      scrollRef.current = next
      setScrollTopState(next)
      schedule({ wave: true })
    },
    [schedule],
  )

  const animateTo = useCallback(
    (to: View, ms = 200) => {
      cancelAnimationFrame(anim.current)
      const from = viewRef.current
      const start = performance.now()
      const tick = (now: number) => {
        const k = Math.min(1, (now - start) / ms)
        const e = 1 - Math.pow(1 - k, 3)
        // 확대 비율은 로그로 섞어야 가운데가 일정하게 움직인다
        const scale = Math.exp(Math.log(from.scale) + (Math.log(to.scale) - Math.log(from.scale)) * e)
        const cx = sizeRef.current.w / 2
        const tc = from.t0 + cx / from.scale
        const tcTo = to.t0 + cx / to.scale
        const tm = tc + (tcTo - tc) * e
        setView({ t0: tm - cx / scale, scale })
        if (k < 1) anim.current = requestAnimationFrame(tick)
      }
      anim.current = requestAnimationFrame(tick)
    },
    [setView],
  )

  const plotW = Math.max(40, size.w)
  const fit = useCallback(
    (animate = false) => {
      const to = fitView(propsRef.current.range, sizeRef.current.w)
      userMoved.current = false
      if (animate) animateTo(to)
      else setView(to, false)
    },
    [animateTo, setView],
  )

  useImperativeHandle(
    props.ref,
    () => ({
      fit: () => fit(true),
      zoomTo: (a, b) => {
        userMoved.current = true
        animateTo(viewOfSpan(a, b, sizeRef.current.w))
      },
      zoomBy: (factor) => {
        userMoved.current = true
        const w = sizeRef.current.w
        animateTo(zoomAt(viewRef.current, w / 2, factor, propsRef.current.range, w), 140)
      },
      getView: () => ({ t0: viewRef.current.t0, t1: viewRef.current.t0 + sizeRef.current.w / viewRef.current.scale }),
      setView: (a, b) => {
        userMoved.current = true
        setView(viewOfSpan(a, b, sizeRef.current.w, 0))
      },
      scrollToRow: (i) => setScroll((topsRef.current[i] ?? 0) - rowHRef.current),
    }),
    [animateTo, fit, setScroll, setView],
  )

  /* ── 크기와 테마 ── */
  useLayoutEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect()
      // 가려 둔 탭은 크기가 0이다. 그때 값을 받아 가로 보기와 세로 스크롤이 틀어지지 않게 한다.
      if (r.width === 0 || r.height === 0) return
      setSize({ w: Math.max(40, Math.round(r.width)), h: Math.max(40, Math.round(r.height)) })
    })
    ro.observe(el)
    const r = el.getBoundingClientRect()
    setSize({ w: Math.max(40, Math.round(r.width)), h: Math.max(40, Math.round(r.height)) })
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    const el = rootRef.current
    if (!el) return
    const refresh = () => {
      paletteRef.current = readPalette(el)
      schedule({ wave: true, ruler: true, overlay: true })
    }
    refresh()
    const mo = new MutationObserver(refresh)
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    mq.addEventListener('change', refresh)
    return () => {
      mo.disconnect()
      mq.removeEventListener('change', refresh)
    }
  }, [schedule])

  const dpr = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1
  useEffect(() => {
    const palette = paletteRef.current
    if (!palette) return
    sceneRef.current = {
      width: plotW,
      height: size.h,
      dpr,
      view: viewRef.current,
      scrollTop: scrollRef.current,
      rowH,
      tops,
      rows: drawRows,
      regions,
      markers,
      palette,
      secondsPerTick,
      selectedRegion,
    }
    // 신호를 지워 스크롤 범위가 줄면 맞춘다
    if (scrollRef.current > maxScroll) setScroll(maxScroll)
    schedule({ wave: true, ruler: true, overlay: true })
  }, [drawRows, regions, markers, secondsPerTick, selectedRegion, plotW, size.h, dpr, maxScroll, rowH, tops, schedule, setScroll])

  // 구간 길이가 처음 정해지거나 바뀌면, 사용자가 만지기 전까지는 전체 맞춤을 유지한다
  useEffect(() => {
    if (!userMoved.current) fit(false)
  }, [range.start, range.end, plotW, fit])

  // 개발 확인용: 마지막 그리기 시간
  useEffect(() => {
    ;(window as unknown as { __vcdPerf?: () => number[] }).__vcdPerf = () => perf.current.slice()
  }, [])

  /* ── 좌표 ── */
  const localX = (e: { clientX: number }) => e.clientX - (wrapRef.current?.getBoundingClientRect().left ?? 0)
  const timeOf = (e: { clientX: number }) => timeAtX(viewRef.current, localX(e))

  const updateHover = (t: number | null) => {
    hoverRef.current = t
    schedule({ overlay: true, ruler: true })
    setHover(t)
  }

  const setCursorTime = (t: number | null) => {
    cursorRef.current = t
    setCursor(t)
    schedule({ overlay: true, ruler: true })
  }

  const commitRegion = (a: number, b: number) => {
    const lo = Math.min(a, b)
    const hi = Math.max(a, b)
    const used = new Set(propsRef.current.regions.map((r) => r.color))
    const color = HIGHLIGHT_KEYS.find((k) => !used.has(k)) ?? HIGHLIGHT_KEYS[propsRef.current.regions.length % HIGHLIGHT_KEYS.length]!
    const region: VcdRegion = { id: newVid('g'), t0: lo, t1: hi, color, label: '' }
    propsRef.current.onRegions([...propsRef.current.regions, region])
    propsRef.current.onSelectRegion(region.id)
  }

  /* ── 파형 위 마우스 ── */
  const drag = useRef<null | { kind: 'pan' | 'region'; x: number; y: number; startT: number; id: number }>(null)

  const onPlotDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    moved.current = false
    const startT = timeOf(e)
    if (e.altKey) {
      drag.current = { kind: 'region', x: e.clientX, y: e.clientY, startT, id: e.pointerId }
      draftRef.current = { t0: startT, t1: startT }
      setCursorStyle('crosshair')
    } else {
      drag.current = { kind: 'pan', x: e.clientX, y: e.clientY, startT, id: e.pointerId }
      cancelAnimationFrame(anim.current)
      setCursorStyle('grabbing')
    }
  }

  /** the hover tooltip: time and the value of the row under the pointer, in every radix for a vector */
  const showReadout = (e: React.PointerEvent) => {
    const p = propsRef.current
    const box = wrapRef.current?.getBoundingClientRect()
    if (!box) return
    const t = timeAtX(viewRef.current, e.clientX - box.left)
    const sec = header.timescale.seconds
    const base = { time: formatTime(Math.round(t), sec) }
    const i = rowAtY(topsRef.current, e.clientY - box.top + scrollRef.current)
    const r = p.rows[i]
    const v = r ? header.vars[r.varIndex] : undefined
    const tk = v ? p.tracks.get(v.store) : undefined
    if (!r || !v || !tk || e.clientY - box.top + scrollRef.current > (topsRef.current[topsRef.current.length - 1] ?? 0)) {
      readoutRef.current?.show(e.clientX, e.clientY, base)
      return
    }
    const idx = indexAt(tk.times, tk.n, t)
    const rdx = r.radix ?? p.radix
    // changes inside the pixel column under the pointer
    const scale = viewRef.current.scale
    const colA = viewRef.current.t0 + Math.floor((e.clientX - box.left)) / scale
    const colB = colA + 1 / scale
    const changes = Math.max(0, lowerBound(tk.times, tk.n, colB) - lowerBound(tk.times, tk.n, colA))
    let value: string | null = idx < 0 ? null : valueText(tk, idx, rdx)
    let name: string | null = null
    let radixes: { hex: string; dec: string; bin: string; signed?: string } | null = null
    if (tk.kind === 'vec' && idx >= 0) {
      const dec = valueText(tk, idx, 'dec')
      name = nameFor(mapById({ valueMaps: p.valueMaps }, r.mapId), dec) ?? null
      if (!/[xz]/i.test(dec)) {
        radixes = { hex: '0x' + valueText(tk, idx, 'hex').toUpperCase(), dec, bin: '0b' + valueText(tk, idx, 'bin') }
        if (r.analog?.signed) radixes.signed = String(vecNumber(tk, idx, true))
      } else value = dec
    }
    const duty = tk.kind === 'bit' && changes > 1 ? dutyBetween(tk, colA, colB) : null
    readoutRef.current?.show(e.clientX, e.clientY, { ...base, row: v.name, value: tk.kind === 'bit' && value ? value.toUpperCase() : value, name, radixes, changes, duty })
  }

  const onPlotMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) {
      updateHover(timeOf(e))
      showReadout(e)
      setCursorStyle(e.altKey ? 'crosshair' : 'grab')
      return
    }
    readoutRef.current?.hide()
    const dx = e.clientX - d.x
    const dy = e.clientY - d.y
    if (Math.abs(dx) + Math.abs(dy) > 3) moved.current = true
    if (d.kind === 'pan') {
      d.x = e.clientX
      d.y = e.clientY
      if (dx) setView(panBy(viewRef.current, dx, propsRef.current.range, sizeRef.current.w))
      if (dy) setScroll(scrollRef.current - dy)
      updateHover(timeOf(e))
    } else {
      draftRef.current = { t0: d.startT, t1: timeOf(e) }
      hoverRef.current = timeOf(e)
      schedule({ overlay: true, ruler: true })
    }
  }

  const onPlotUp = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) return
    drag.current = null
    try {
      ;(e.currentTarget as HTMLElement).releasePointerCapture(d.id)
    } catch {
      /* 이미 놓았다 */
    }
    setCursorStyle(e.altKey ? 'crosshair' : 'grab')
    if (d.kind === 'region') {
      const t = timeOf(e)
      draftRef.current = null
      if (Math.abs(t - d.startT) * viewRef.current.scale >= 3) commitRegion(d.startT, t)
      schedule({ overlay: true, ruler: true })
      return
    }
    if (!moved.current) {
      const t = Math.round(timeOf(e))
      if (e.shiftKey) {
        propsRef.current.onMarkers([...propsRef.current.markers, { id: newVid('m'), t }])
      } else setCursorTime(t)
    }
  }

  /* ── 눈금자 마우스 ── */
  const onRulerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    moved.current = false
    const startT = timeOf(e)
    // 구간 띠를 누르면 그 구간을 고른다
    if (e.nativeEvent.offsetY <= 18) {
      const hit = propsRef.current.regions.find((r) => startT >= r.t0 && startT <= r.t1)
      if (hit) {
        propsRef.current.onSelectRegion(hit.id)
        return
      }
    }
    drag.current = { kind: 'region', x: e.clientX, y: e.clientY, startT, id: e.pointerId }
    draftRef.current = { t0: startT, t1: startT }
  }
  const onRulerMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) {
      updateHover(timeOf(e))
      return
    }
    if (Math.abs(e.clientX - d.x) > 3) moved.current = true
    draftRef.current = { t0: d.startT, t1: timeOf(e) }
    hoverRef.current = timeOf(e)
    schedule({ overlay: true, ruler: true })
  }
  const onRulerUp = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) return
    drag.current = null
    const t = timeOf(e)
    draftRef.current = null
    if (Math.abs(t - d.startT) * viewRef.current.scale >= 3) commitRegion(d.startT, t)
    else setCursorTime(Math.round(t))
    schedule({ overlay: true, ruler: true })
  }

  /* ── 휠: 확대·가로 이동, 이름 열은 세로 스크롤 ── */
  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1
      const dy = e.deltaY * unit
      const dx = e.deltaX * unit
      const w = sizeRef.current.w
      const rangeNow = propsRef.current.range
      if (e.shiftKey || Math.abs(dx) > Math.abs(dy)) {
        setView(panBy(viewRef.current, -(dx || dy), rangeNow, w))
        return
      }
      cancelAnimationFrame(anim.current)
      const factor = Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0018))
      const x = e.clientX - el.getBoundingClientRect().left
      setView(zoomAt(viewRef.current, x, factor, rangeNow, w))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [setView])

  /* ── 오른쪽 클릭 메뉴 ── */
  const openPlotMenu = (clientX: number, clientY: number, time: number) => {
    const p = propsRef.current
    const scale = viewRef.current.scale
    const t = Math.round(time)
    const region = p.regions.find((r) => t >= r.t0 && t <= r.t1)
    const marker = p.markers.find((m) => Math.abs(m.t - t) * scale <= 5)
    const w = sizeRef.current.w
    const items = plotMenuItems({
      inRegion: !!region,
      onMarker: !!marker,
      canFit: true,
      act: {
        addMarker: () => p.onMarkers([...p.markers, { id: newVid('m'), t }]),
        addRegion: () => {
          const half = (w / scale) * 0.05
          commitRegion(Math.max(p.range.start, t - half), Math.min(p.range.end, t + half))
        },
        zoomRegion: () => {
          if (!region) return
          userMoved.current = true
          animateTo(viewOfSpan(region.t0, region.t1, w))
        },
        deleteRegion: () => {
          if (!region) return
          p.onRegions(p.regions.filter((r) => r.id !== region.id))
          if (p.selectedRegion === region.id) p.onSelectRegion(null)
        },
        deleteMarker: () => marker && p.onMarkers(p.markers.filter((m) => m.id !== marker.id)),
        fit: () => fit(true),
        zoomIn: () => zoomStep(1.6),
        zoomOut: () => zoomStep(1 / 1.6),
      },
    })
    setMenu({ x: clientX, y: clientY, items, target: 'ctx.t.plot' })
  }
  const onPlotMenu = (e: React.MouseEvent) => {
    e.preventDefault()
    openPlotMenu(e.clientX, e.clientY, timeOf(e))
  }
  const openRowMenu = (e: { clientX: number; clientY: number }, r: ShownRow) => {
    const v = header.vars[r.varIndex]
    if (!v) return
    const patchRow = (change: Partial<ShownRow>) => props.onRows(rowsRef.current.map((x) => (x.id === r.id ? { ...x, ...change } : x)))
    setMenu({ target: 'ctx.t.signal',
      x: e.clientX,
      y: e.clientY,
      items: viewerRowMenuItems({
        radix: r.radix,
        color: r.color,
        isBus: v.kind !== 'bit' && v.kind !== 'real',
        extra:
          v.kind === 'vec'
            ? busViewMenuItems({
                analog: r.analog?.mode ?? null,
                colorByValue: r.colorByValue === true,
                onAnalog: (m) => patchRow({ analog: m === null ? null : { mode: m, scale: r.analog?.scale ?? 'visible', height: r.analog?.height ?? 1, ...(r.analog?.signed ? { signed: true } : {}) } }),
                onColorByValue: () => patchRow({ colorByValue: !r.colorByValue }),
                onNames: () => props.onOpenValueMaps(r.mapId ?? null),
              })
            : undefined,
        act: {
          setRadix: (radixValue) => patchRow({ radix: radixValue }),
          setColor: (k) => patchRow({ color: k }),
          remove: () => props.onRows(rowsRef.current.filter((x) => x.id !== r.id)),
          copyPath: () => void navigator.clipboard?.writeText(varPath(header, v)).catch(() => undefined),
        },
      }),
    })
  }

  /* ── 키보드 ── */
  const onKeyDown = (e: React.KeyboardEvent) => {
    const t = e.target as HTMLElement
    if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable) return
    if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
      const box = wrapRef.current?.getBoundingClientRect()
      if (!box) return
      const tm = cursorRef.current ?? Math.round(timeAtX(viewRef.current, sizeRef.current.w / 2))
      const x = Math.max(0, Math.min(sizeRef.current.w, (tm - viewRef.current.t0) * viewRef.current.scale))
      openPlotMenu(box.left + x, box.top + 40, tm)
      e.preventDefault()
      e.stopPropagation()
      return
    }
    const k = e.key.toLowerCase()
    const w = sizeRef.current.w
    const pan = (frac: number) => setView(panBy(viewRef.current, frac * w, propsRef.current.range, w))
    if (e.ctrlKey || e.metaKey) return
    if (k === 'f') fit(true)
    else if (k === '=' || k === '+') zoomStep(1.6)
    else if (k === '-') zoomStep(1 / 1.6)
    else if (k === 'arrowleft') pan(e.shiftKey ? 0.5 : 0.1)
    else if (k === 'arrowright') pan(e.shiftKey ? -0.5 : -0.1)
    else if (k === 'home') setView(clampPan({ t0: range.start, scale: viewRef.current.scale }, range, w))
    else if (k === 'end') setView(clampPan({ t0: range.end - w / viewRef.current.scale, scale: viewRef.current.scale }, range, w))
    else if (k === 'm') {
      const t0 = cursorRef.current ?? Math.round(timeAtX(viewRef.current, w / 2))
      props.onMarkers([...markers, { id: newVid('m'), t: t0 }])
    } else if (k === 'escape') {
      setCursorTime(null)
      props.onSelectRegion(null)
    } else if (k === 'pageup') setScroll(scrollRef.current - sizeRef.current.h * 0.8)
    else if (k === 'pagedown') setScroll(scrollRef.current + sizeRef.current.h * 0.8)
    else return
    e.preventDefault()
    e.stopPropagation()
  }
  const zoomStep = (factor: number) => {
    const w = sizeRef.current.w
    userMoved.current = true
    animateTo(zoomAt(viewRef.current, w / 2, factor, propsRef.current.range, w), 140)
  }

  /* ── 이름 열 ── */
  const probeT = cursor ?? hover
  const [vis0, vis1] = visibleRows(tops, scrollTop, scrollTop + size.h)
  const first = Math.max(0, vis0 - 1)
  const last = Math.min(rows.length - 1, vis1 + 1)
  const values = useMemo(() => {
    const out: string[] = []
    if (probeT == null) return out
    for (let i = first; i <= last; i += 1) {
      const row = drawRows[i]
      if (!row?.track) continue
      const idx = indexAt(row.track.times, row.track.n, probeT)
      out[i] = valueText(row.track, idx, row.radix)
    }
    return out
  }, [probeT, first, last, drawRows])

  const [dragRow, setDragRow] = useState<{ id: string; over: number } | null>(null)
  const [palette, setPalette] = useState<{ id: string; x: number; y: number } | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuEntry[]; target: MessageKey } | null>(null)
  const rowsRef = useRef(rows)
  rowsRef.current = rows

  const startRowDrag = (e: React.PointerEvent, id: string) => {
    e.preventDefault()
    const body = e.currentTarget.closest('.vw-names-body') as HTMLElement
    const top = body.getBoundingClientRect().top
    const target = e.currentTarget as HTMLElement
    target.setPointerCapture(e.pointerId)
    const overOf = (ev: PointerEvent) => {
      const y = ev.clientY - top + scrollRef.current
      return insertIndexAt(topsRef.current, y)
    }
    setDragRow({ id, over: overOf(e.nativeEvent) })
    const move = (ev: PointerEvent) => setDragRow({ id, over: overOf(ev) })
    const up = (ev: PointerEvent) => {
      target.removeEventListener('pointermove', move)
      target.removeEventListener('pointerup', up)
      const over = overOf(ev)
      setDragRow(null)
      const cur = rowsRef.current
      const from = cur.findIndex((r) => r.id === id)
      if (from < 0) return
      const next = cur.slice()
      const [item] = next.splice(from, 1)
      next.splice(over > from ? over - 1 : over, 0, item!)
      props.onRows(next)
    }
    target.addEventListener('pointermove', move)
    target.addEventListener('pointerup', up)
  }

  const onNamesWheel = (e: React.WheelEvent) => setScroll(scrollRef.current + e.deltaY)

  // 세로 스크롤 막대
  const thumbH = contentH > size.h ? Math.max(28, (size.h / contentH) * size.h) : 0
  const thumbTop = maxScroll > 0 ? (scrollTop / maxScroll) * (size.h - thumbH) : 0
  const onThumbDown = (e: React.PointerEvent) => {
    e.preventDefault()
    const el = e.currentTarget as HTMLElement
    el.setPointerCapture(e.pointerId)
    const y0 = e.clientY
    const s0 = scrollRef.current
    const move = (ev: PointerEvent) => setScroll(s0 + ((ev.clientY - y0) / Math.max(1, size.h - thumbH)) * maxScroll)
    const up = () => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
  }

  /* ── 읽는 값 줄 ── */
  const lang = useLang()
  const readout = useMemo(() => {
    const parts: { key: string; text: string }[] = []
    if (probeT != null) parts.push({ key: 'c', text: t(cursor != null ? 'vcd.view.cursor' : 'vcd.view.position', { time: formatTime(probeT, secondsPerTick) }) })
    markers.slice(0, 6).forEach((m, i) => {
      if (probeT != null) parts.push({ key: m.id, text: t('vcd.view.rel', { i: i + 1, sign: sign(probeT - m.t), d: formatTime(Math.abs(probeT - m.t), secondsPerTick) }) })
    })
    if (markers.length >= 2) {
      const a = markers[markers.length - 2]!
      const b = markers[markers.length - 1]!
      parts.push({ key: 'ab', text: `M${markers.length - 1}~M${markers.length} ${formatTime(Math.abs(b.t - a.t), secondsPerTick)}` })
    }
    return parts
  }, [probeT, cursor, markers, secondsPerTick])

  const emptyHint = rows.length === 0

  return (
    <div className="vw" ref={rootRef} tabIndex={-1} onKeyDown={onKeyDown}>
      <div className="name-col vw-namecol" style={{ width: NAME_W, flexBasis: NAME_W }}>
        <div className="nm-head" style={{ top: 0, height: RULER_H }}>
          <span className="nm-domain" title={props.fileName}>
            {props.fileName}
          </span>
          <span className="nm-period">{props.spanText}</span>
        </div>
        <div className="vw-names-body" style={{ top: RULER_H }} onWheel={onNamesWheel}>
          {rows.slice(first, last + 1).map((r, k) => {
            const i = first + k
            const v = header.vars[r.varIndex]
            if (!v) return null
            const path = varPath(header, v)
            const text = values[i]
            const chip = v.kind === 'real' ? 'real' : v.width > 1 ? v.range || `[${v.width - 1}:0]` : '1bit'
            return (
              <div
                key={r.id}
                className={`nm-row vw-row${dragRow?.id === r.id ? ' nm-dragging' : ''}`}
                style={{ top: tops[i]! - scrollTop, height: tops[i + 1]! - tops[i]! }}
                title={path}
                onContextMenu={(e) => {
                  e.preventDefault()
                  openRowMenu(e, r)
                }}
              >
                <span className="nm-handle" title={t('vcd.view.reorderTip')} onPointerDown={(e) => startRowDrag(e, r.id)}>
                  <DotsSixVertical size={14} weight="bold" />
                </span>
                <button
                  type="button"
                  className="nm-color"
                  style={{ background: r.color ? `var(--vcd-hl-${r.color})` : 'var(--wave)' }}
                  title={t('vcd.rowHighlight')}
                  aria-label={t('vcd.rowHighlight')}
                  onClick={(e) => {
                    const bb = e.currentTarget.getBoundingClientRect()
                    setPalette({ id: r.id, x: bb.left, y: bb.bottom + 4 })
                  }}
                />
                <button
                  type="button"
                  className="icon-btn nm-del"
                  title={t('vcd.view.removeSignal')}
                  aria-label={t('vcd.view.removeSignal')}
                  onClick={() => props.onRows(rows.filter((x) => x.id !== r.id))}
                >
                  <X size={12} />
                </button>
                <span className="nm-name">{v.name}</span>
                {text ? <span className={`nm-val${/[xz]/i.test(text) ? ' bad' : ''}`}>{text}</span> : null}
                <span className="nm-kind vw-chip-kind">{chip}</span>
              </div>
            )
          })}
          {dragRow ? <div className="vw-ins" style={{ top: (tops[dragRow.over] ?? contentH) - scrollTop - 1 }} /> : null}
          <div className="add-chips" role="group" style={{ top: contentH - scrollTop + 8 }}>
            <button
              type="button"
              className="add-chip"
              title={t('vcd.addSignalTip')}
              onClick={(e) => {
                const bb = e.currentTarget.getBoundingClientRect()
                props.onPickSignals({ x: bb.left, y: bb.bottom + 6 })
              }}
            >
              <Plus size={10} weight="bold" /> {t('bulk.signal')}
            </button>
          </div>
        </div>
      </div>

      <div className="vw-plot">
        <canvas
          ref={rulerRef}
          className="vw-ruler"
          style={{ width: plotW, height: RULER_H }}
          onPointerDown={onRulerDown}
          onPointerMove={onRulerMove}
          onPointerUp={onRulerUp}
          onPointerLeave={() => !drag.current && updateHover(null)}
          onContextMenu={onPlotMenu}
        />
        <div className="vw-body">
          <div
            ref={wrapRef}
            className="vw-canvas-wrap"
            style={{ cursor: cursorStyle }}
            onContextMenu={onPlotMenu}
            onPointerDown={onPlotDown}
            onPointerMove={onPlotMove}
            onPointerUp={onPlotUp}
            onPointerLeave={() => {
              readoutRef.current?.hide()
              if (!drag.current) updateHover(null)
            }}
            onDoubleClick={(e) => {
              if (e.shiftKey) return
              const w = sizeRef.current.w
              userMoved.current = true
              animateTo(zoomAt(viewRef.current, localX(e), 2.5, propsRef.current.range, w), 160)
            }}
          >
            <canvas ref={waveRef} className="vw-layer" style={{ width: plotW, height: size.h }} />
            <canvas ref={overlayRef} className="vw-layer" style={{ width: plotW, height: size.h }} />
            {emptyHint ? <div className="vw-empty">{t('vcd.view.emptyHint')}</div> : null}
            {readout.length ? (
              <div className="range-chip vw-readout">
                {readout.map((p) => (
                  <span key={p.key}>{p.text}</span>
                ))}
              </div>
            ) : null}
          </div>
          <div className="vw-scroll" onPointerDown={(e) => e.stopPropagation()}>
            {thumbH > 0 ? <div className="vw-thumb" style={{ height: thumbH, transform: `translateY(${thumbTop}px)` }} onPointerDown={onThumbDown} /> : null}
          </div>
        </div>
      </div>

      <HoverReadout ref={readoutRef} />
      {menu ? <ContextMenu x={menu.x} y={menu.y} label={menuLabel(t(menu.target))} entries={menu.items} onClose={() => setMenu(null)} /> : null}
      {palette ? (
        <Floating x={palette.x} y={palette.y} onClose={() => setPalette(null)} className="pop">
          <div className="pop-title">{t('vcd.rowHighlight')}</div>
          <div className="swatches">
            <button
              type="button"
              className="swatch swatch-default"
              title={t('vcd.noHighlight')}
              onClick={() => {
                props.onRows(rows.map((r) => (r.id === palette.id ? { ...r, color: null } : r)))
                setPalette(null)
              }}
            />
            {HIGHLIGHT_KEYS.map((k: HighlightKey) => (
              <button
                key={k}
                type="button"
                className={`swatch hl-${k}`}
                title={t(COLOR_KEY[k])}
                onClick={() => {
                  props.onRows(rows.map((r) => (r.id === palette.id ? { ...r, color: k } : r)))
                  setPalette(null)
                }}
              />
            ))}
          </div>
        </Floating>
      ) : null}
    </div>
  )
}

export const COLOR_KEY: Record<HighlightKey, MessageKey> = {
  yellow: 'vcd.color.yellow',
  green: 'vcd.color.green',
  blue: 'vcd.color.blue',
  pink: 'vcd.color.pink',
  orange: 'vcd.color.orange',
  violet: 'vcd.color.violet',
}

const sign = (n: number) => (n < 0 ? '-' : '+')

