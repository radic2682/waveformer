import { type ReactNode, useEffect, useState } from 'react'
import { Dialog } from './Dialog'
import { type DocDefaults, PERIOD_MAX, PERIOD_MIN, clampCycles, saveRowDensity, saveSaveFolder, useRowDensity, useSaveFolder } from './settings'
import type { ThemePreference } from '../../core/theme'
import type { EdgeStyle, RowDensity } from '../../core/geometry'
import { MAX_CYCLES, MIN_CYCLES, NAME_WIDTH_MAX, NAME_WIDTH_MIN, clampNameWidth } from '../../core/model'
import { isDesktop } from '../../bridge/window'
import { pickFolder } from '../../bridge/files'
import { UpdateSettings, type UpdateSettingsProps } from './UpdateSettings'
import { AiSettings } from './AiSettings'
import { mcpAvailable } from '../../bridge/mcp'
import pkg from '../../../package.json'
import { useLangSetting, useT } from '../../i18n/react'
import { type LangSetting, setLangSetting } from '../../i18n'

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
  const t = useT()
  return (
    <a
      className="set-link"
      href={href}
      target="_blank"
      rel="noreferrer"
      title={isDesktop() ? t('set.linkCopyTip') : t('set.linkOpenTip')}
      onClick={(e) => {
        if (!isDesktop()) return
        e.preventDefault()
        void navigator.clipboard.writeText(href).then(() => onNotify(t('set.linkCopied')), () => undefined)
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
  const t = useT()
  const themes: [ThemePreference, string][] = [
    ['system', t('set.theme.system')],
    ['dark', t('set.theme.dark')],
    ['light', t('set.theme.light')],
  ]
  const langSetting = useLangSetting()
  const languages: [LangSetting, string][] = [
    ['system', t('set.theme.system')],
    ['ko', t('set.language.ko')],
    ['en', t('set.language.en')],
  ]
  const density = useRowDensity()
  const saveFolder = useSaveFolder()
  const desktop = isDesktop()
  const densities: [RowDensity, string][] = [
    ['compact', t('set.density.compact')],
    ['normal', t('set.density.normal')],
    ['roomy', t('set.density.roomy')],
  ]
  return (
    <Dialog title={t('set.title')} width={480} onClose={onClose}>
      <section className="set-section">
        <h3>{t('set.display')}</h3>
        <Row title={t('set.language')} desc={t('set.languageDesc')}>
          <div className="seg" role="group" aria-label={t('set.language')}>
            {languages.map(([v, label]) => (
              <button key={v} type="button" className={langSetting === v ? 'on' : ''} aria-pressed={langSetting === v} onClick={() => setLangSetting(v)}>
                {label}
              </button>
            ))}
          </div>
        </Row>
        <Row title={t('set.theme')} desc={t('set.themeDesc')}>
          <div className="seg" role="group" aria-label={t('set.theme')}>
            {themes.map(([v, label]) => (
              <button key={v} type="button" className={theme === v ? 'on' : ''} aria-pressed={theme === v} onClick={() => onTheme(v)}>
                {label}
              </button>
            ))}
          </div>
        </Row>
      </section>
      <section className="set-section">
        <h3>{t('set.newDoc')}</h3>
        <Row title={t('set.cycles')} desc={t('set.cyclesDesc')}>
          <NumberField
            value={defaults.cycles}
            min={MIN_CYCLES}
            max={MAX_CYCLES}
            unit={t('set.cyclesUnit')}
            label={t('set.cyclesLabel')}
            parse={clampCycles}
            onCommit={(cycles) => onDefaults({ ...defaults, cycles })}
          />
        </Row>
        <Row title={t('set.period')} desc={t('set.periodDesc')}>
          <NumberField
            value={defaults.period}
            min={PERIOD_MIN}
            max={PERIOD_MAX}
            unit="ns"
            label={t('set.periodLabel')}
            parse={(n) => n}
            onCommit={(period) => onDefaults({ ...defaults, period })}
          />
        </Row>
        <Row title={t('set.edge')} desc={t('set.edgeDesc')}>
          <div className="seg" role="group" aria-label={t('set.edge')}>
            <button type="button" className={edgeStyle === 'square' ? 'on' : ''} aria-pressed={edgeStyle === 'square'} onClick={() => onEdgeStyle('square')}>
              {t('set.square')}
            </button>
            <button type="button" className={edgeStyle === 'slope' ? 'on' : ''} aria-pressed={edgeStyle === 'slope'} onClick={() => onEdgeStyle('slope')}>
              {t('set.slanted')}
            </button>
          </div>
        </Row>
        <div className="set-row">
          <div className="set-text">
            <div className="set-title">{t('set.saveFolder')}</div>
            <div className="set-desc">{t('set.saveFolderDesc')}</div>
            <div className={'set-path' + (saveFolder ? '' : ' none')} title={saveFolder ?? undefined}>
              {saveFolder ?? t('set.saveFolderNone')}
            </div>
          </div>
          <div className="set-ctl set-btns">
            <button
              type="button"
              className="btn sm"
              disabled={!desktop}
              onClick={() => void pickFolder(saveFolder).then((p) => p && saveSaveFolder(p), () => undefined)}
            >
              {t('set.saveFolderPick')}
            </button>
            <button type="button" className="btn sm" disabled={!saveFolder} onClick={() => saveSaveFolder(null)}>
              {t('set.saveFolderClear')}
            </button>
          </div>
        </div>
      </section>
      <section className="set-section">
        <h3>{t('set.rows')}</h3>
        <Row title={t('set.rowHeight')} desc={t('set.rowHeightDesc')}>
          <div className="seg" role="group" aria-label={t('set.rowHeight')}>
            {densities.map(([v, label]) => (
              <button key={v} type="button" className={density === v ? 'on' : ''} aria-pressed={density === v} onClick={() => saveRowDensity(v)}>
                {label}
              </button>
            ))}
          </div>
        </Row>
        <Row title={t('set.nameWidth')} desc={t('set.nameWidthDesc')}>
          <NumberField
            value={defaults.nameWidth}
            min={NAME_WIDTH_MIN}
            max={NAME_WIDTH_MAX}
            unit="px"
            label={t('set.nameWidthLabel')}
            parse={clampNameWidth}
            onCommit={(nameWidth) => onDefaults({ ...defaults, nameWidth })}
          />
        </Row>
      </section>
      {updates && <UpdateSettings {...updates} />}
      {mcpAvailable() && <AiSettings onNotify={onNotify} />}
      <section className="set-section">
        <h3>{t('set.about')}</h3>
        <div className="about">
          <div className="about-row">
            <span>{t('set.version')}</span>
            <span>{pkg.version}</span>
          </div>
          <div className="about-row">
            <span>{t('set.license')}</span>
            <span>MIT</span>
          </div>
          <div className="about-row">
            <span>GitHub</span>
            <Link href={REPO_URL} onNotify={onNotify} />
          </div>
          <div className="about-row">
            <span>{t('set.blog')}</span>
            <Link href={BLOG_URL} onNotify={onNotify} />
          </div>
        </div>
      </section>
    </Dialog>
  )
}
