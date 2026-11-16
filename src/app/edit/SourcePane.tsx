import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Eye, EyeSlash, WarningCircle, X } from '@phosphor-icons/react'
import type { WaveDoc } from '../../core/model'
import { mapCursor, parseSource, sourceText } from '../../core/source'
import { useT } from '../../i18n/react'

const KEY = 'waveformer.sourcePane'
const MIN_W = 260
const DEBOUNCE_MS = 350
/** 이 시간 동안 더 고치지 않으면 한 묶음(되돌리기 한 단계)을 닫는다 */
const BURST_MS = 900

interface Prefs {
  width: number
  ext: boolean
}

function loadPrefs(): Prefs {
  try {
    const o = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Prefs>
    return { width: typeof o.width === 'number' && o.width >= MIN_W ? o.width : 420, ext: o.ext === true }
  } catch {
    return { width: 420, ext: false }
  }
}

function savePrefs(p: Prefs): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(p))
  } catch {}
}

/**
 * 오른쪽에 붙는 WaveJSON 소스 창. 글자를 고치면 잠깐 뒤 문서에 적용하고(틀리면 오류만 보여 준다),
 * 화면에서 문서를 고치면 글자가 따라 바뀐다(커서는 같은 자리에 머문다).
 * 이어서 고친 글자는 되돌리기 한 단계로 묶는다.
 */
export function SourcePane({
  doc,
  apply,
  begin,
  end,
  onClose,
}: {
  doc: WaveDoc
  apply: (fn: (doc: WaveDoc) => WaveDoc) => void
  begin: () => void
  end: () => void
  onClose: () => void
}) {
  const t = useT()
  const [prefs, setPrefs] = useState(loadPrefs)
  const [text, setText] = useState(() => sourceText(doc, prefs.ext))
  const [error, setError] = useState<{ message: string; line: number | null } | null>(null)
  const [scrollTop, setScrollTop] = useState(0)
  const root = useRef<HTMLElement>(null)
  const area = useRef<HTMLTextAreaElement>(null)
  const textRef = useRef(text)
  const docRef = useRef(doc)
  docRef.current = doc
  const prefsRef = useRef(prefs)
  prefsRef.current = prefs
  const timer = useRef<number | undefined>(undefined)
  const burstTimer = useRef<number | undefined>(undefined)
  const burst = useRef(false)
  /** 다음 렌더 뒤에 되돌려 놓을 커서와 스크롤 */
  const restore = useRef<{ start: number; end: number; top: number } | null>(null)

  // 부모(.editor)가 파형 영역을 이 창 너비만큼 줄이도록 너비를 알린다
  useLayoutEffect(() => {
    const parent = root.current?.parentElement
    parent?.style.setProperty('--src-w', `${prefs.width}px`)
    return () => {
      parent?.style.removeProperty('--src-w')
    }
  }, [prefs.width])

  const closeBurst = useCallback(() => {
    window.clearTimeout(burstTimer.current)
    if (burst.current) {
      burst.current = false
      end()
    }
  }, [end])
  useEffect(() => closeBurst, [closeBurst])

  const run = useCallback(
    (value: string) => {
      const res = parseSource(value, docRef.current, prefsRef.current.ext)
      if (!res.ok) {
        setError({ message: res.message, line: res.line })
        return
      }
      setError(null)
      if (res.doc === docRef.current) return
      if (!burst.current) {
        burst.current = true
        begin()
      }
      apply((d) => {
        const r = parseSource(value, d, prefsRef.current.ext)
        return r.ok ? r.doc : d
      })
      window.clearTimeout(burstTimer.current)
      burstTimer.current = window.setTimeout(closeBurst, BURST_MS)
    },
    [apply, begin, closeBurst],
  )

  // 화면에서 문서가 바뀌었는데 글자가 그 문서를 설명하지 못하면 글자를 새로 만든다
  useEffect(() => {
    const cur = textRef.current
    const res = parseSource(cur, doc, prefsRef.current.ext)
    if (res.ok && res.doc === doc) return
    const next = sourceText(doc, prefsRef.current.ext)
    if (next === cur) return
    window.clearTimeout(timer.current)
    const el = area.current
    if (el && document.activeElement === el) {
      restore.current = { start: mapCursor(cur, next, el.selectionStart), end: mapCursor(cur, next, el.selectionEnd), top: el.scrollTop }
    } else if (el) restore.current = { start: -1, end: -1, top: el.scrollTop }
    textRef.current = next
    setText(next)
    setError(null)
  }, [doc])

  useLayoutEffect(() => {
    const r = restore.current
    const el = area.current
    if (!r || !el) return
    restore.current = null
    if (r.start >= 0) el.setSelectionRange(r.start, r.end)
    el.scrollTop = r.top
  }, [text])

  const onChange = (value: string) => {
    textRef.current = value
    setText(value)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => run(value), DEBOUNCE_MS)
  }
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const toggleExt = () => {
    window.clearTimeout(timer.current)
    const next = { ...prefs, ext: !prefs.ext }
    prefsRef.current = next
    setPrefs(next)
    savePrefs(next)
    const value = sourceText(docRef.current, next.ext)
    textRef.current = value
    setText(value)
    setError(null)
  }

  /* 왼쪽 가장자리를 끌어 너비 바꾸기 */
  const drag = useRef<{ x: number; w: number } | null>(null)
  const maxWidth = () => Math.max(MIN_W, Math.round(window.innerWidth * 0.7))
  const resize = (w: number) => {
    const next = { ...prefsRef.current, width: Math.round(Math.max(MIN_W, Math.min(maxWidth(), w))) }
    setPrefs(next)
    savePrefs(next)
  }

  const lineCount = text.split('\n').length
  const lines = Array.from({ length: lineCount }, (_, i) => i + 1)

  return (
    <aside className="src-pane" ref={root} aria-label={t('src.label')}>
      <div
        className="src-split"
        role="separator"
        aria-orientation="vertical"
        aria-label={t('src.widthLabel')}
        tabIndex={0}
        title={t('src.widthTip')}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          e.preventDefault()
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current = { x: e.clientX, w: prefs.width }
        }}
        onPointerMove={(e) => {
          if (drag.current) resize(drag.current.w - (e.clientX - drag.current.x))
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') resize(prefs.width + (e.shiftKey ? 40 : 8))
          else if (e.key === 'ArrowRight') resize(prefs.width - (e.shiftKey ? 40 : 8))
          else return
          e.preventDefault()
        }}
      />
      <header className="src-head">
        <span className="src-title">WaveJSON</span>
        <button
          type="button"
          className={`src-btn src-ext${prefs.ext ? ' on' : ''}`}
          title={t('src.extTip')}
          aria-pressed={prefs.ext}
          onClick={toggleExt}
        >
          {prefs.ext ? <Eye size={14} /> : <EyeSlash size={14} />} waveformer
        </button>
        <button type="button" className="src-btn src-close" title={t('src.closeTip')} aria-label={t('common.close')} onClick={onClose}>
          <X size={14} weight="bold" />
        </button>
      </header>
      <div className="src-body">
        <div className="src-gutter" aria-hidden="true">
          <div style={{ transform: `translateY(${-scrollTop}px)` }}>
            {lines.map((n) => (
              <div key={n} className={`src-ln${error?.line === n ? ' src-ln-err' : ''}`}>
                {n}
              </div>
            ))}
          </div>
        </div>
        <textarea
          ref={area}
          className={`src-area${error ? ' src-area-err' : ''}`}
          value={text}
          spellCheck={false}
          wrap="off"
          aria-label="WaveJSON"
          aria-invalid={error !== null}
          onChange={(e) => onChange(e.target.value)}
          onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
          onBlur={closeBurst}
          onKeyDown={(e) => {
            e.stopPropagation()
            if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'j') {
              e.preventDefault()
              onClose()
            }
          }}
        />
      </div>
      <footer className={`src-foot${error ? ' src-foot-err' : ''}`} role="status">
        {error ? (
          <>
            <WarningCircle size={14} weight="fill" /> <span>{error.message}</span>
          </>
        ) : (
          <span>{t('src.live')}</span>
        )}
      </footer>
    </aside>
  )
}
