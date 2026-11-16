import {
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Clock, DotsSixVertical, Plus, Trash } from '@phosphor-icons/react'
import {
  type Grain,
  type Value,
  type WaveDoc,
  addArrow,
  addDomain,
  deleteArrow,
  deleteDomain,
  deleteRow,
  grainRange,
  hasClock,
  insertRow,
  moveRow,
  newId,
  normalizeBusInput,
  type RowPreset,
  setRange,
  setDomainClock,
  setRowKind,
  updateArrow,
  updateDomain,
  updateRow,
  valueAt,
} from '../core/model'
import {
  type AnchorPoint,
  type EdgeStyle,
  NAME_W,
  ROW_H,
  allAnchors,
  anchorPoint,
  arrowGeom,
  bandOf,
  itemAtY,
  itemById,
  layoutDoc,
  nearestAnchor,
} from '../core/geometry'
import { ArrowsBody, SCREEN_PAL, WaveBody, WaveDefs } from './WaveLayers'
import { InlineText } from './InlineText'
import { Floating, Menu, type MenuItem } from './Floating'

export type Tool = 'hand' | 'point'

export const ZOOM_MIN = 10
export const ZOOM_MAX = 240

/** 두 테마 모두에서 읽히는 중간 밝기 색 */
export const ROW_COLORS = ['#3b82c4', '#14949a', '#3a9a5f', '#c27a12', '#d0507f', '#7c62d6', '#d14b3c', '#7a8794']

const RIGHT_PAD = 48
/** 마지막 행 아래 여백(클럭 도메인 추가 단추 자리) */
export const CONTENT_PAD = 48
const SNAP = 12

interface Props {
  doc: WaveDoc
  tool: Tool
  grain: Grain
  edgeStyle: EdgeStyle
  zoom: number
  onZoom: (zoom: number) => void
  apply: (fn: (doc: WaveDoc) => WaveDoc) => void
  begin: () => void
  end: () => void
  selectedArrow: string | null
  onSelectArrow: (id: string | null) => void
}

interface Cell {
  rowId: string
  domainId: string
  start: number
  end: number
}

export function freqLabel(periodNs: number): string {
  const mhz = 1000 / periodNs
  const r = (n: number) => (Math.round(n * 10) / 10).toString()
  if (mhz >= 1000) return `${r(mhz / 1000)} GHz`
  if (mhz < 1) return `${r(mhz * 1000)} kHz`
  return `${r(mhz)} MHz`
}

export function WaveEditor({ doc, tool, grain, edgeStyle, zoom, onZoom, apply, begin, end, selectedArrow, onSelectArrow }: Props) {
  const layout = useMemo(() => layoutDoc(doc, zoom, edgeStyle), [doc, zoom, edgeStyle])
  const anchors = useMemo(() => (tool === 'point' ? allAnchors(layout) : []), [layout, tool])
  const scrollRef = useRef<HTMLDivElement>(null)
  const svgRef = useRef<SVGSVGElement>(null)

  const [hoverCell, setHoverCell] = useState<Cell | null>(null)
  const [hoverRow, setHoverRow] = useState<string | null>(null)
  const [hoverAnchor, setHoverAnchor] = useState<AnchorPoint | null>(null)
  const [connect, setConnect] = useState<{ from: AnchorPoint; x: number; y: number } | null>(null)
  const paint = useRef<{ rowId: string; domainId: string; value: Value; last: number } | null>(null)
  const [busSel, setBusSel] = useState<{ rowId: string; domainId: string; a: number; b: number } | null>(null)
  const [busEdit, setBusEdit] = useState<Cell | null>(null)
  const [insertHover, setInsertHover] = useState<{ domainId: string; index: number; y: number } | null>(null)
  const [drag, setDrag] = useState<{ rowId: string; domainId: string; target: number; y: number } | null>(null)
  const [labelEdit, setLabelEdit] = useState<{ arrowId: string; x: number; y: number } | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; items: (MenuItem | 'sep')[] } | null>(null)
  const [pop, setPop] = useState<{ kind: 'color' | 'type'; rowId: string; x: number; y: number } | null>(null)
  const [editName, setEditName] = useState<string | null>(null)

  const svgW = layout.width + RIGHT_PAD

  /* ── 좌표 ── */
  const local = useCallback((e: { clientX: number; clientY: number }) => {
    const r = svgRef.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }, [])

  const cellAt = useCallback(
    (rowId: string, domainId: string, x: number): Cell | null => {
      const band = bandOf(layout, domainId)
      if (!band) return null
      const slot = Math.max(0, Math.min(band.slots - 1, Math.floor(x / band.slotW)))
      const [start, e] = grainRange(slot, grain)
      return { rowId, domainId, start, end: Math.min(e, band.slots) }
    },
    [layout, grain],
  )

  const cellRect = (c: Cell) => {
    const band = bandOf(layout, c.domainId)
    const it = itemById(layout, c.rowId)
    if (!band || !it) return null
    return { x: c.start * band.slotW, w: (c.end - c.start) * band.slotW, y: it.y, h: it.h }
  }

  /* ── 줌(Ctrl+휠)과 가로 스크롤 ── */
  const zoomRef = useRef(zoom)
  zoomRef.current = zoom
  const pendingScroll = useRef<{ contentX: number; viewX: number; oldZoom: number } | null>(null)

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey) {
        e.preventDefault()
        const old = zoomRef.current
        const next = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, old * (e.deltaY < 0 ? 1.15 : 1 / 1.15)))
        if (next === old) return
        const rect = el.getBoundingClientRect()
        const viewX = e.clientX - rect.left
        pendingScroll.current = { contentX: el.scrollLeft + viewX - NAME_W, viewX, oldZoom: old }
        onZoom(Math.round(next * 10) / 10)
        return
      }
      // 세로로 넘칠 게 없으면 휠을 가로 스크롤로 쓴다
      if (!e.shiftKey && el.scrollHeight <= el.clientHeight + 1 && e.deltaY !== 0) {
        e.preventDefault()
        el.scrollLeft += e.deltaY
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [onZoom])

  useLayoutEffect(() => {
    const p = pendingScroll.current
    const el = scrollRef.current
    if (!p || !el) return
    pendingScroll.current = null
    el.scrollLeft = (p.contentX * zoom) / p.oldZoom + NAME_W - p.viewX
  }, [zoom])

  /* ── 파형 영역 포인터 ── */
  function onPointerDown(e: ReactPointerEvent<SVGSVGElement>) {
    if (e.button !== 0) return
    const p = local(e)
    if (tool === 'point') {
      const a = nearestAnchor(anchors, p.x, p.y, SNAP)
      if (a) {
        setConnect({ from: a, x: p.x, y: p.y })
        e.currentTarget.setPointerCapture(e.pointerId)
      } else {
        onSelectArrow(null)
      }
      return
    }
    onSelectArrow(null)
    const it = itemAtY(layout, p.y)
    if (!it || it.kind !== 'row') return
    const cell = cellAt(it.id, it.domain.id, p.x)
    if (!cell) return
    e.currentTarget.setPointerCapture(e.pointerId)
    if (it.row.kind === 'bit') {
      const cur = valueAt(it.row, cell.start)
      const value = e.shiftKey ? 'x' : e.altKey ? 'z' : cur === '1' ? '0' : '1'
      begin()
      apply((d) => setRange(d, cell.rowId, cell.start, cell.end, value))
      paint.current = { rowId: it.id, domainId: it.domain.id, value, last: cell.start }
    } else {
      setBusSel({ rowId: it.id, domainId: it.domain.id, a: cell.start, b: cell.start })
    }
  }

  function onPointerMove(e: ReactPointerEvent<SVGSVGElement>) {
    const p = local(e)
    if (connect) {
      const target = nearestAnchor(anchors, p.x, p.y, SNAP)
      setHoverAnchor(target && !(target.rowId === connect.from.rowId && target.b === connect.from.b) ? target : null)
      setConnect({ ...connect, x: p.x, y: p.y })
      return
    }
    if (paint.current) {
      const pr = paint.current
      const cell = cellAt(pr.rowId, pr.domainId, p.x)
      if (cell && cell.start !== pr.last) {
        pr.last = cell.start
        apply((d) => setRange(d, cell.rowId, cell.start, cell.end, pr.value))
      }
      return
    }
    if (busSel) {
      const cell = cellAt(busSel.rowId, busSel.domainId, p.x)
      if (cell && cell.start !== busSel.b) setBusSel({ ...busSel, b: cell.start })
      return
    }
    const it = itemAtY(layout, p.y)
    if (tool === 'point') {
      setHoverAnchor(nearestAnchor(anchors, p.x, p.y, SNAP))
      setHoverRow(it && it.kind !== 'header' ? it.id : null)
      return
    }
    if (it && it.kind === 'row' && p.x < layout.width) {
      const cell = cellAt(it.id, it.domain.id, p.x)
      if (!hoverCell || !cell || cell.rowId !== hoverCell.rowId || cell.start !== hoverCell.start || cell.end !== hoverCell.end) setHoverCell(cell)
    } else if (hoverCell) setHoverCell(null)
  }

  function onPointerUp(e: ReactPointerEvent<SVGSVGElement>) {
    if (connect) {
      const p = local(e)
      const target = nearestAnchor(anchors, p.x, p.y, SNAP)
      const from = connect.from
      setConnect(null)
      if (target && !(target.rowId === from.rowId && target.b === from.b)) {
        // id 는 바깥에서 만든다 — StrictMode 가 갱신 함수를 두 번 부른다
        const id = newId('a')
        apply((d) => addArrow(d, { rowId: from.rowId, b: from.b }, { rowId: target.rowId, b: target.b }, id).doc)
        onSelectArrow(id)
      }
      return
    }
    if (paint.current) {
      paint.current = null
      end()
      return
    }
    if (busSel) {
      const s = busSel
      setBusSel(null)
      const band = bandOf(layout, s.domainId)!
      const lo = grainRange(Math.min(s.a, s.b), grain)[0]
      const hi = Math.min(band.slots, grainRange(Math.max(s.a, s.b), grain)[1])
      setBusEdit({ rowId: s.rowId, domainId: s.domainId, start: lo, end: hi })
    }
  }

  function onPointerLeave() {
    if (!connect) setHoverAnchor(null)
    setHoverCell(null)
    setHoverRow(null)
  }

  function onContextMenu(e: React.MouseEvent<SVGSVGElement>) {
    e.preventDefault()
    if (tool !== 'hand') return
    const p = local(e)
    const it = itemAtY(layout, p.y)
    if (!it || it.kind !== 'row') return
    const cell = cellAt(it.id, it.domain.id, p.x)
    if (!cell) return
    const set = (v: Value) => () => apply((d) => setRange(d, cell.rowId, cell.start, cell.end, v))
    const items: (MenuItem | 'sep')[] =
      it.row.kind === 'bit'
        ? [
            { label: 'High', hint: '1', onSelect: set('1') },
            { label: 'Low', hint: '0', onSelect: set('0') },
            { label: 'Unknown', hint: 'X  ·  Shift+클릭', onSelect: set('x') },
            { label: 'High-Z', hint: 'Z  ·  Alt+클릭', onSelect: set('z') },
          ]
        : [
            { label: '값 입력…', onSelect: () => setBusEdit(cell) },
            { label: 'Unknown', hint: 'X', onSelect: set('x') },
            { label: 'High-Z', hint: 'Z', onSelect: set('z') },
          ]
    items.push('sep', { label: '행 삭제', danger: true, onSelect: () => apply((d) => deleteRow(d, it.id)) })
    setMenu({ x: e.clientX, y: e.clientY, items })
  }

  /* ── 화살표 ── */
  const arrowHandlers = {
    onDown(id: string, e: ReactPointerEvent) {
      // 점 도구로 화살표 끝의 연결점을 잡을 때는 화살표가 가로채지 않는다
      if (tool === 'point' && nearestAnchor(anchors, local(e).x, local(e).y, 9)) return
      e.stopPropagation()
      onSelectArrow(id)
    },
    onDoubleClick(id: string) {
      openLabelEdit(id)
    },
    onContextMenu(id: string, e: React.MouseEvent) {
      e.preventDefault()
      e.stopPropagation()
      onSelectArrow(id)
      const arrow = doc.arrows.find((a) => a.id === id)
      if (!arrow) return
      setMenu({
        x: e.clientX,
        y: e.clientY,
        items: [
          { label: '레이블 편집…', onSelect: () => openLabelEdit(id) },
          {
            label: arrow.shape === 'curve' ? '직선으로' : '곡선으로',
            onSelect: () => apply((d) => updateArrow(d, id, { shape: arrow.shape === 'curve' ? 'straight' : 'curve' })),
          },
          'sep',
          { label: '화살표 삭제', hint: 'Del', danger: true, onSelect: () => apply((d) => deleteArrow(d, id)) },
        ],
      })
    },
  }

  function openLabelEdit(id: string) {
    const arrow = doc.arrows.find((a) => a.id === id)
    if (!arrow) return
    const p1 = anchorPoint(layout, arrow.from)
    const p2 = anchorPoint(layout, arrow.to)
    if (!p1 || !p2) return
    const g = arrowGeom(p1, p2, arrow.shape === 'curve')
    setLabelEdit({ arrowId: id, x: g.mid.x, y: g.mid.y })
  }

  /* ── 행 끌어 옮기기 ── */
  function rowsTop(domainId: string) {
    const band = bandOf(layout, domainId)
    return band ? band.rowsY : 0
  }

  function startDrag(e: ReactPointerEvent, rowId: string, domainId: string, index: number) {
    e.preventDefault()
    e.stopPropagation()
    ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
    setDrag({ rowId, domainId, target: index, y: rowsTop(domainId) + index * ROW_H })
  }

  function moveDrag(e: ReactPointerEvent) {
    if (!drag) return
    const domain = doc.domains.find((d) => d.id === drag.domainId)
    if (!domain) return
    const top = rowsTop(drag.domainId)
    const idx = Math.max(0, Math.min(domain.rows.length, Math.round((local(e).y - top) / ROW_H)))
    if (idx !== drag.target) setDrag({ ...drag, target: idx, y: top + idx * ROW_H })
  }

  function endDrag() {
    if (!drag) return
    const d0 = drag
    setDrag(null)
    apply((d) => moveRow(d, d0.rowId, d0.target))
  }

  /* ── 삽입 자리(행 사이의 + ───) ── */
  const zones = useMemo(
    () =>
      layout.bands.flatMap((band) =>
        Array.from({ length: band.domain.rows.length + 1 }, (_, index) => ({
          domainId: band.domain.id,
          index,
          y: band.rowsY + index * ROW_H,
        })),
      ),
    [layout],
  )

  function insertAt(domainId: string, index: number, preset: RowPreset) {
    const id = newId('r')
    apply((d) => insertRow(d, domainId, index, preset, id).doc)
    setInsertHover(null)
    setEditName(id)
  }

  // 편집기가 바뀐 문서에서 사라진 행을 가리키면 닫는다
  useEffect(() => {
    if (busEdit && !itemById(layout, busEdit.rowId)) setBusEdit(null)
    if (labelEdit && !doc.arrows.some((a) => a.id === labelEdit.arrowId)) setLabelEdit(null)
  }, [layout, doc.arrows, busEdit, labelEdit])

  /* ── 그리기 ── */
  const busEditRect = busEdit ? cellRect(busEdit) : null
  const busEditRow = busEdit ? itemById(layout, busEdit.rowId) : null
  const busSelRect = busSel
    ? (() => {
        const band = bandOf(layout, busSel.domainId)!
        const lo = grainRange(Math.min(busSel.a, busSel.b), grain)[0]
        const hi = Math.min(band.slots, grainRange(Math.max(busSel.a, busSel.b), grain)[1])
        return cellRect({ rowId: busSel.rowId, domainId: busSel.domainId, start: lo, end: hi })
      })()
    : null
  const hoverRect = hoverCell && !busSel && !busEdit ? cellRect(hoverCell) : null
  const popRow = pop ? doc.domains.flatMap((d) => d.rows).find((r) => r.id === pop.rowId) : undefined

  return (
    <div className={`wave-scroll tool-${tool}${connect ? ' connecting' : ''}${hoverAnchor ? ' on-anchor' : ''}`} ref={scrollRef}>
      <div className="wave-inner" style={{ width: NAME_W + svgW, height: layout.height + CONTENT_PAD }}>
        {/* 이름 열 — 가로 스크롤해도 왼쪽에 붙어 있다 */}
        <div className="name-col" style={{ height: layout.height + CONTENT_PAD }}>
          {layout.items.map((it) => {
            if (it.kind === 'header') {
              return (
                <div key={it.id} className="nm-head" style={{ top: it.y, height: it.h }}>
                  <InlineText
                    className="nm-domain"
                    value={it.domain.name}
                    title="눌러서 클럭 이름 고치기"
                    onCommit={(v) => v && apply((d) => updateDomain(d, it.domain.id, { name: v }))}
                  />
                  <PeriodInput
                    value={it.domain.period}
                    title={hasClock(it.domain) ? '클럭 주기(ns)' : '시간 격자 간격(ns)'}
                    onCommit={(p) => apply((d) => updateDomain(d, it.domain.id, { period: p }))}
                  />
                  {!hasClock(it.domain) && (
                    <>
                      <span className="nm-async" title="클럭 없는 비동기 신호 묶음">async</span>
                      <button
                        type="button"
                        className="icon-btn nm-addclk"
                        title="클럭 줄 다시 표시"
                        onClick={() => apply((d) => setDomainClock(d, it.domain.id, true))}
                      >
                        <Clock size={13} />
                      </button>
                    </>
                  )}
                  {doc.domains.length > 1 && (
                    <button
                      type="button"
                      className="icon-btn nm-del"
                      title="클럭 도메인 삭제"
                      onClick={() => apply((d) => deleteDomain(d, it.domain.id))}
                    >
                      <Trash size={13} />
                    </button>
                  )}
                </div>
              )
            }
            if (it.kind === 'clock') {
              return (
                <div key={it.id} className="nm-row nm-clock" style={{ top: it.y, height: it.h }}>
                  <ClockGlyph />
                  <span className="nm-clkname">{it.domain.name}</span>
                  <span className="nm-clkfreq">{freqLabel(it.domain.period)}</span>
                  <button
                    type="button"
                    className="icon-btn nm-del"
                    title="클럭 줄 지우기 (async — 클럭 없는 신호)"
                    onClick={() => apply((d) => setDomainClock(d, it.domain.id, false))}
                  >
                    <Trash size={13} />
                  </button>
                </div>
              )
            }
            const row = it.row
            return (
              <div key={it.id} className={`nm-row${drag?.rowId === it.id ? ' nm-dragging' : ''}`} style={{ top: it.y, height: it.h }}>
                <span
                  className="nm-handle"
                  title="끌어서 순서 바꾸기"
                  onPointerDown={(e) => startDrag(e, it.id, it.domain.id, it.index)}
                  onPointerMove={moveDrag}
                  onPointerUp={endDrag}
                >
                  <DotsSixVertical size={14} weight="bold" />
                </span>
                <button
                  type="button"
                  className="nm-color"
                  title="색 바꾸기"
                  style={{ background: row.color ?? 'var(--wave)' }}
                  onClick={(e) => {
                    const r = e.currentTarget.getBoundingClientRect()
                    setPop({ kind: 'color', rowId: row.id, x: r.left, y: r.bottom + 4 })
                  }}
                />
                <InlineText
                  className="nm-name"
                  value={row.name}
                  placeholder="이름"
                  editing={editName === row.id}
                  onEditingChange={(v) => !v && setEditName(null)}
                  onCommit={(v) => apply((d) => updateRow(d, row.id, { name: v }))}
                />
                <button
                  type="button"
                  className="nm-kind"
                  title="신호 종류(bit / bus)"
                  onClick={(e) => {
                    const r = e.currentTarget.getBoundingClientRect()
                    setPop({ kind: 'type', rowId: row.id, x: r.left, y: r.bottom + 4 })
                  }}
                >
                  {row.kind === 'bit' ? '1b' : `[${row.width - 1}:0]`}
                </button>
                <button type="button" className="icon-btn nm-del" title="행 삭제" onClick={() => apply((d) => deleteRow(d, row.id))}>
                  <Trash size={13} />
                </button>
              </div>
            )
          })}

          {!drag &&
            zones.map((z) => (
              <div
                key={`${z.domainId}:${z.index}`}
                className="ins-zone"
                style={{ top: z.y - 6 }}
                onMouseEnter={() => setInsertHover(z)}
                onMouseLeave={() => setInsertHover(null)}
                onClick={() => insertAt(z.domainId, z.index, 'bit')}
              >
                <span className="ins-chips" onClick={(e) => e.stopPropagation()}>
                  <button type="button" title="1-bit 신호 추가" onClick={() => insertAt(z.domainId, z.index, 'bit')}>
                    <Plus size={10} weight="bold" /> 신호
                  </button>
                  <button type="button" title="버스(값) 추가" onClick={() => insertAt(z.domainId, z.index, 'bus')}>
                    <Plus size={10} weight="bold" /> 버스
                  </button>
                  <button type="button" title="클럭 모양 신호 추가 — 손으로 고쳐 gated clock 등을 그릴 수 있다" onClick={() => insertAt(z.domainId, z.index, 'clock')}>
                    <Plus size={10} weight="bold" /> 클럭
                  </button>
                </span>
              </div>
            ))}

          {insertHover && <div className="ins-line-name" style={{ top: insertHover.y - 1 }} />}
          {drag && <div className="ins-line-name" style={{ top: drag.y - 1 }} />}

          <button type="button" className="add-domain" style={{ top: layout.height + 11 }} onClick={() => apply(addDomain)}>
            <Plus size={12} weight="bold" /> 클럭 도메인
          </button>
        </div>

        <svg
          ref={svgRef}
          className="wave-svg"
          width={svgW}
          height={layout.height}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerLeave={onPointerLeave}
          onContextMenu={onContextMenu}
        >
          <WaveDefs pal={SCREEN_PAL} prefix="wf" />
          <WaveBody doc={doc} layout={layout} pal={SCREEN_PAL} prefix="wf" showHalf={grain === 'half'} />
          {hoverRect && <rect className="cell-hover" x={hoverRect.x} y={hoverRect.y + 3} width={hoverRect.w} height={hoverRect.h - 6} rx={3} />}
          {busSelRect && <rect className="cell-select" x={busSelRect.x} y={busSelRect.y + 3} width={busSelRect.w} height={busSelRect.h - 6} rx={3} />}
          <ArrowsBody doc={doc} layout={layout} pal={SCREEN_PAL} selectedId={selectedArrow} handlers={arrowHandlers} />

          {tool === 'point' &&
            anchors
              .filter((a) => a.rowId === hoverRow || a.rowId === connect?.from.rowId)
              .map((a) => <circle key={`${a.rowId}@${a.b}`} className="anchor-dot" cx={a.x} cy={a.y} r={3} />)}
          {tool === 'point' && hoverAnchor && <circle className="anchor-hot" cx={hoverAnchor.x} cy={hoverAnchor.y} r={5.5} />}
          {connect && (
            <ConnectPreview from={connect.from} to={hoverAnchor ?? { x: connect.x, y: connect.y }} />
          )}

          {insertHover && <line className="ins-line" x1={0} x2={layout.width} y1={insertHover.y} y2={insertHover.y} />}
          {drag && <line className="ins-line" x1={0} x2={layout.width} y1={drag.y} y2={drag.y} />}
        </svg>


        {busEdit && busEditRect && busEditRow?.kind === 'row' && (
          <BusEditor
            key={`${busEdit.rowId}:${busEdit.start}:${busEdit.end}`}
            x={NAME_W + busEditRect.x}
            y={busEditRect.y + 6}
            w={Math.max(64, busEditRect.w)}
            h={busEditRect.h - 12}
            initial={(() => {
              const v = valueAt(busEditRow.row, busEdit.start)
              return v === 'x' || v === 'z' ? '' : v
            })()}
            onCommit={(text, advance) => {
              const cell = busEdit
              apply((d) => setRange(d, cell.rowId, cell.start, cell.end, normalizeBusInput(text)))
              const band = bandOf(layout, cell.domainId)
              if (advance && band && cell.end < band.slots) {
                const len = cell.end - cell.start
                setBusEdit({ ...cell, start: cell.end, end: Math.min(band.slots, cell.end + len) })
              } else setBusEdit(null)
            }}
            onCancel={() => setBusEdit(null)}
          />
        )}

        {labelEdit && (
          <LabelEditor
            x={NAME_W + labelEdit.x}
            y={labelEdit.y}
            initial={doc.arrows.find((a) => a.id === labelEdit.arrowId)?.label ?? ''}
            onDone={(text) => {
              if (text !== null) apply((d) => updateArrow(d, labelEdit.arrowId, { label: text.trim() }))
              setLabelEdit(null)
            }}
          />
        )}
      </div>

      {menu && <Menu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}

      {pop && popRow && pop.kind === 'color' && (
        <Floating x={pop.x} y={pop.y} onClose={() => setPop(null)} className="pop">
          <div className="pop-title">선 색</div>
          <div className="swatches">
            <button
              type="button"
              className={`swatch swatch-default${popRow.color === null ? ' on' : ''}`}
              title="기본색"
              onClick={() => {
                apply((d) => updateRow(d, popRow.id, { color: null }))
                setPop(null)
              }}
            />
            {ROW_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                className={`swatch${popRow.color === c ? ' on' : ''}`}
                style={{ background: c }}
                title={c}
                onClick={() => {
                  apply((d) => updateRow(d, popRow.id, { color: c }))
                  setPop(null)
                }}
              />
            ))}
          </div>
          <label className="pop-custom">
            <span>직접 고르기</span>
            <input
              type="color"
              value={popRow.color ?? '#3b82c4'}
              onChange={(e) => apply((d) => updateRow(d, popRow.id, { color: e.target.value }))}
            />
          </label>
        </Floating>
      )}

      {pop && popRow && pop.kind === 'type' && (
        <Floating x={pop.x} y={pop.y} onClose={() => setPop(null)} className="pop">
          <div className="pop-title">신호 종류</div>
          <div className="seg seg-wide">
            <button
              type="button"
              className={popRow.kind === 'bit' ? 'on' : ''}
              onClick={() => apply((d) => setRowKind(d, popRow.id, 'bit'))}
            >
              Bit
            </button>
            <button
              type="button"
              className={popRow.kind === 'bus' ? 'on' : ''}
              onClick={() => apply((d) => setRowKind(d, popRow.id, 'bus'))}
            >
              Bus
            </button>
          </div>
          {popRow.kind === 'bus' && (
            <label className="pop-field">
              <span>폭(bit)</span>
              <input
                type="number"
                min={2}
                max={1024}
                value={popRow.width}
                onChange={(e) => {
                  const w = Math.max(2, Math.min(1024, Number(e.target.value) || 2))
                  apply((d) => updateRow(d, popRow.id, { width: w }))
                }}
              />
            </label>
          )}
        </Floating>
      )}
    </div>
  )
}

function ClockGlyph() {
  return (
    <svg className="clk-glyph" viewBox="0 0 16 10" aria-hidden="true">
      <path d="M1 8.5H4V1.5H8V8.5H12V1.5H15" />
    </svg>
  )
}

function ConnectPreview({ from, to }: { from: { x: number; y: number }; to: { x: number; y: number } }) {
  const g = arrowGeom(from, to, true)
  return (
    <g className="connect-preview">
      <path d={g.d} fill="none" />
      <polygon points={g.head} />
      <circle cx={from.x} cy={from.y} r={3} />
    </g>
  )
}

function PeriodInput({ value, title, onCommit }: { value: number; title: string; onCommit: (v: number) => void }) {
  const [draft, setDraft] = useState(String(value))
  useEffect(() => setDraft(String(value)), [value])
  const commit = () => {
    const v = Number(draft)
    if (Number.isFinite(v) && v > 0 && v !== value) onCommit(Math.round(v * 1000) / 1000)
    else setDraft(String(value))
  }
  return (
    <label className="nm-period" title={title}>
      <input
        value={draft}
        inputMode="decimal"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          if (e.key === 'Escape') {
            setDraft(String(value))
            ;(e.target as HTMLInputElement).blur()
          }
        }}
      />
      <span>ns</span>
    </label>
  )
}

function BusEditor({
  x,
  y,
  w,
  h,
  initial,
  onCommit,
  onCancel,
}: {
  x: number
  y: number
  w: number
  h: number
  initial: string
  onCommit: (text: string, advance: boolean) => void
  onCancel: () => void
}) {
  const [draft, setDraft] = useState(initial)
  const done = useRef(false)
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    ref.current?.focus()
    ref.current?.select()
  }, [])
  const finish = (advance: boolean) => {
    if (done.current) return
    done.current = true
    onCommit(draft, advance)
  }
  return (
    <input
      ref={ref}
      className="bus-editor"
      style={{ left: x, top: y, width: w, height: h }}
      value={draft}
      placeholder="값 (빈칸=Z, x=X)"
      spellCheck={false}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => finish(false)}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter' || e.key === 'Tab') {
          e.preventDefault()
          finish(true)
        } else if (e.key === 'Escape') {
          done.current = true
          onCancel()
        }
      }}
    />
  )
}

function LabelEditor({ x, y, initial, onDone }: { x: number; y: number; initial: string; onDone: (text: string | null) => void }) {
  const [draft, setDraft] = useState(initial)
  const done = useRef(false)
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    ref.current?.focus()
    ref.current?.select()
  }, [])
  const finish = (text: string | null) => {
    if (done.current) return
    done.current = true
    onDone(text)
  }
  return (
    <input
      ref={ref}
      className="label-editor"
      style={{ left: x - 70, top: y - 13 }}
      value={draft}
      placeholder="레이블"
      spellCheck={false}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => finish(draft)}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') finish(draft)
        if (e.key === 'Escape') finish(null)
      }}
    />
  )
}
