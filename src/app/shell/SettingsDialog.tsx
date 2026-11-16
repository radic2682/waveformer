import { type ReactNode, useEffect, useState } from 'react'
import { Dialog } from './Dialog'
import { type DocDefaults, PERIOD_MAX, PERIOD_MIN, clampCycles, saveRowDensity, useRowDensity } from './settings'
import type { ThemePreference } from '../../core/theme'
import type { EdgeStyle, RowDensity } from '../../core/geometry'
import { MAX_CYCLES, MIN_CYCLES, NAME_WIDTH_MAX, NAME_WIDTH_MIN, clampNameWidth } from '../../core/model'
import { isDesktop } from '../../bridge/window'
import { UpdateSettings, type UpdateSettingsProps } from './UpdateSettings'
import pkg from '../../../package.json'

export const REPO_URL = 'https://github.com/radic2682/waveformer'
export const BLOG_URL = 'https://sunhong.dev'

function Row({ title, desc, children }: { title: string; desc?: string; children: ReactNode }) {
  return (
    <div className="set-row">
      <div className="set-text">
        <div className="set-title">{title}</div>
        {desc && <div className="set-desc">{desc}</div>}
      </div>
      <div className="set-ctl">{children}</div>
    </div>
  )
}

function NumberField({
  value,
  min,
  max,
  unit,
  label,
  parse,
  onCommit,
}: {
  value: number
  min: number
  max: number
  unit: string
  label: string
  parse: (n: number) => number
  onCommit: (n: number) => void
}) {
  const [draft, setDraft] = useState(String(value))
  useEffect(() => setDraft(String(value)), [value])
  const commit = () => {
    const n = Number(draft)
    if (draft.trim() !== '' && Number.isFinite(n) && n >= min && n <= max) onCommit(parse(n))
    else setDraft(String(value))
  }
  return (
    <label className="set-num">
      <input
        value={draft}
        aria-label={label}
        inputMode="decimal"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
        }}
      />
      <span>{unit}</span>
    </label>
  )
}

function Link({ href, onNotify }: { href: string; onNotify: (msg: string) => void }) {
  return (
    <a
      className="set-link"
      href={href}
      target="_blank"
      rel="noreferrer"
      title={isDesktop() ? '주소를 복사합니다.' : '새 탭에서 엽니다.'}
      onClick={(e) => {
        if (!isDesktop()) return
        e.preventDefault()
        void navigator.clipboard.writeText(href).then(() => onNotify('주소를 복사했습니다'), () => undefined)
      }}
    >
      {href.replace('https://', '')}
    </a>
  )
}

export function SettingsDialog({
  theme,
  onTheme,
  edgeStyle,
  onEdgeStyle,
  defaults,
  onDefaults,
  onNotify,
  updates,
  onClose,
}: {
  theme: ThemePreference
  onTheme: (t: ThemePreference) => void
  edgeStyle: EdgeStyle
  onEdgeStyle: (s: EdgeStyle) => void
  defaults: DocDefaults
  onDefaults: (d: DocDefaults) => void
  onNotify: (msg: string) => void
  /** 데스크톱에서만 넘긴다. 없으면 업데이트 구역을 숨긴다. */
  updates?: UpdateSettingsProps
  onClose: () => void
}) {
  const themes: [ThemePreference, string][] = [
    ['system', '시스템'],
    ['dark', '어둡게'],
    ['light', '밝게'],
  ]
  const density = useRowDensity()
  const densities: [RowDensity, string][] = [
    ['compact', '좁게'],
    ['normal', '보통'],
    ['roomy', '넓게'],
  ]
  return (
    <Dialog title="설정" width={480} onClose={onClose}>
      <section className="set-section">
        <h3>화면</h3>
        <Row title="테마" desc="시스템을 고르면 Windows 설정을 따릅니다.">
          <div className="seg" role="group" aria-label="테마">
            {themes.map(([v, label]) => (
              <button key={v} type="button" className={theme === v ? 'on' : ''} aria-pressed={theme === v} onClick={() => onTheme(v)}>
                {label}
              </button>
            ))}
          </div>
        </Row>
      </section>
      <section className="set-section">
        <h3>새 문서</h3>
        <Row title="사이클 수" desc="새로 만들 때의 기준 클럭 사이클 수입니다.">
          <NumberField
            value={defaults.cycles}
            min={MIN_CYCLES}
            max={MAX_CYCLES}
            unit="사이클"
            label="기본 사이클 수"
            parse={clampCycles}
            onCommit={(cycles) => onDefaults({ ...defaults, cycles })}
          />
        </Row>
        <Row title="클럭 주기" desc="기준 클럭의 주기입니다.">
          <NumberField
            value={defaults.period}
            min={PERIOD_MIN}
            max={PERIOD_MAX}
            unit="ns"
            label="기본 클럭 주기"
            parse={(n) => n}
            onCommit={(period) => onDefaults({ ...defaults, period })}
          />
        </Row>
        <Row title="전이 모양" desc="직각은 edge에서 바로, 사선은 edge 직후에 바뀝니다.">
          <div className="seg" role="group" aria-label="전이 모양">
            <button type="button" className={edgeStyle === 'square' ? 'on' : ''} aria-pressed={edgeStyle === 'square'} onClick={() => onEdgeStyle('square')}>
              직각
            </button>
            <button type="button" className={edgeStyle === 'slope' ? 'on' : ''} aria-pressed={edgeStyle === 'slope'} onClick={() => onEdgeStyle('slope')}>
              사선
            </button>
          </div>
        </Row>
      </section>
      <section className="set-section">
        <h3>행</h3>
        <Row title="행 높이" desc="신호 행 하나의 높이입니다. 모든 문서에 적용됩니다.">
          <div className="seg" role="group" aria-label="행 높이">
            {densities.map(([v, label]) => (
              <button key={v} type="button" className={density === v ? 'on' : ''} aria-pressed={density === v} onClick={() => saveRowDensity(v)}>
                {label}
              </button>
            ))}
          </div>
        </Row>
        <Row title="이름 열 너비" desc="새 문서의 기본 너비입니다.">
          <NumberField
            value={defaults.nameWidth}
            min={NAME_WIDTH_MIN}
            max={NAME_WIDTH_MAX}
            unit="px"
            label="기본 이름 열 너비"
            parse={clampNameWidth}
            onCommit={(nameWidth) => onDefaults({ ...defaults, nameWidth })}
          />
        </Row>
      </section>
      {updates && <UpdateSettings {...updates} />}
      <section className="set-section">
        <h3>정보</h3>
        <div className="about">
          <div className="about-row">
            <span>버전</span>
            <span>{pkg.version}</span>
          </div>
          <div className="about-row">
            <span>라이선스</span>
            <span>MIT</span>
          </div>
          <div className="about-row">
            <span>GitHub</span>
            <Link href={REPO_URL} onNotify={onNotify} />
          </div>
          <div className="about-row">
            <span>제작자 블로그</span>
            <Link href={BLOG_URL} onNotify={onNotify} />
          </div>
        </div>
      </section>
    </Dialog>
  )
}
