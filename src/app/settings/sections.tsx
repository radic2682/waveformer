import { useState } from 'react'
import { useLang, useLangSetting, useT } from '../../i18n/react'
import { type LangSetting, setLangSetting } from '../../i18n'
import type { ThemePreference } from '../../core/theme'
import { LANE_NAMES } from '../../core/laneColor'
import type { EdgeStyle, RowDensity } from '../../core/geometry'
import { MAX_CYCLES, MIN_CYCLES, NAME_WIDTH_MAX, NAME_WIDTH_MIN, clampNameWidth } from '../../core/model'
import { isDesktop } from '../../bridge/window'
import { pickFolder } from '../../bridge/files'
import { loadDraft } from '../../core/draft'
import { type DocDefaults, PERIOD_MAX, PERIOD_MIN, clampCycles, saveImageTheme, saveRowDensity, saveSaveFolder, useImageTheme, useRowDensity, useSaveFolder } from '../shell/settings'
import { type OverviewPref } from '../shell/viewPrefs'
import { STYLES, STYLE_ORDER } from '../export/styles'
import { ThemeSwatch } from '../export/ThemeSwatch'
import { Button, Group, NumberField, type Option, Row, Select } from './controls'

export interface SectionProps {
  theme: ThemePreference
  onTheme: (t: ThemePreference) => void
  edgeStyle: EdgeStyle
  onEdgeStyle: (s: EdgeStyle) => void
  defaults: DocDefaults
  onDefaults: (d: DocDefaults) => void
  ovPref: OverviewPref
  onOvPref: (p: OverviewPref) => void
  onNotify: (msg: string) => void
  recentCount: number
  onClearRecent: () => void
  onResetAll: () => void
}

export function AppearanceSection({ theme, onTheme }: SectionProps) {
  const t = useT()
  const langSetting = useLangSetting()
  const themes: Option<ThemePreference>[] = [
    { value: 'system', label: t('set.theme.system') },
    { value: 'light', label: t('set.theme.light') },
    { value: 'dark', label: t('set.theme.dark') },
  ]
  const languages: Option<LangSetting>[] = [
    { value: 'system', label: t('set.theme.system') },
    { value: 'ko', label: t('set.language.ko') },
    { value: 'en', label: t('set.language.en') },
  ]
  const lanes = LANE_NAMES.filter((n) => n !== 'grey')
  return (
    <>
      <Group title={t('st.grp.look')}>
        <Row title={t('set.theme')} desc={t('set.themeDesc')}>
          <Select value={theme} options={themes} onChange={onTheme} label={t('set.theme')} />
        </Row>
        <Row title={t('set.language')} desc={t('set.languageDesc')}>
          <Select value={langSetting} options={languages} onChange={setLangSetting} label={t('set.language')} />
        </Row>
      </Group>
      <Group title={t('st.grp.palette')}>
        <Row title={t('st.palette')} desc={t('st.paletteDesc')}>
          <div className="st-swatches" role="img" aria-label={lanes.join(', ')}>
            {lanes.map((n) => (
              <span key={n} title={n} style={{ background: `var(--lane-${n})` }} />
            ))}
          </div>
        </Row>
      </Group>
    </>
  )
}

export function NewDocSection({ edgeStyle, onEdgeStyle, defaults, onDefaults }: SectionProps) {
  const t = useT()
  const edges: Option<EdgeStyle>[] = [
    { value: 'square', label: t('set.square') },
    { value: 'slope', label: t('set.slanted') },
  ]
  return (
    <>
      <Group title={t('st.grp.clock')}>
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
          <NumberField value={defaults.period} min={PERIOD_MIN} max={PERIOD_MAX} unit="ns" label={t('set.periodLabel')} onCommit={(period) => onDefaults({ ...defaults, period })} />
        </Row>
      </Group>
      <Group title={t('st.grp.shape')}>
        <Row title={t('set.edge')} desc={t('st.edgeDesc')}>
          <Select value={edgeStyle} options={edges} onChange={onEdgeStyle} label={t('set.edge')} width={132} />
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
      </Group>
    </>
  )
}

export function EditingSection({ ovPref, onOvPref }: SectionProps) {
  const t = useT()
  const density = useRowDensity()
  const imageTheme = useImageTheme()
  const densities: Option<RowDensity>[] = [
    { value: 'compact', label: t('set.density.compact') },
    { value: 'normal', label: t('set.density.normal') },
    { value: 'roomy', label: t('set.density.roomy') },
  ]
  const overviews: Option<OverviewPref>[] = [
    { value: 'auto', label: t('st.overview.auto') },
    { value: 'on', label: t('st.overview.on') },
    { value: 'off', label: t('st.overview.off') },
  ]
  const themes: Option<string>[] = STYLE_ORDER.map((id) => ({ value: id, label: t(STYLES[id].labelKey), lead: <ThemeSwatch id={id} /> }))
  return (
    <>
      <Group title={t('set.rows')}>
        <Row title={t('set.rowHeight')} desc={t('set.rowHeightDesc')}>
          <Select value={density} options={densities} onChange={saveRowDensity} label={t('set.rowHeight')} width={132} />
        </Row>
        <Row title={t('st.overview')} desc={t('st.overviewDesc')}>
          <Select value={ovPref} options={overviews} onChange={onOvPref} label={t('st.overview')} width={132} />
        </Row>
      </Group>
      <Group title={t('st.grp.copy')}>
        <Row title={t('export.imageTheme')} desc={t('st.imageThemeDesc')}>
          <Select value={imageTheme} options={themes} onChange={(id) => saveImageTheme(id as typeof imageTheme)} label={t('export.imageTheme')} width={188} />
        </Row>
      </Group>
    </>
  )
}

/** A danger button that asks once more in the same row before it acts. */
function DangerAction({ label, confirmText, yes, onConfirm, disabled }: { label: string; confirmText: string; yes: string; onConfirm: () => void; disabled?: boolean }) {
  const t = useT()
  const [asking, setAsking] = useState(false)
  if (!asking) {
    return (
      <Button tone="danger" disabled={disabled} onClick={() => setAsking(true)}>
        {label}
      </Button>
    )
  }
  return (
    <div className="st-confirm" role="alertdialog" aria-label={confirmText}>
      <span className="st-confirm-text">{confirmText}</span>
      <Button onClick={() => setAsking(false)}>{t('common.cancel')}</Button>
      <button
        type="button"
        className="st-btn danger solid"
        onClick={() => {
          setAsking(false)
          onConfirm()
        }}
      >
        {yes}
      </button>
    </div>
  )
}

export function DataSection({ recentCount, onClearRecent, onResetAll }: SectionProps) {
  const t = useT()
  const lang = useLang()
  const saveFolder = useSaveFolder()
  const desktop = isDesktop()
  const draft = loadDraft()
  const when = draft ? new Date(draft.at).toLocaleString(lang === 'ko' ? 'ko-KR' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' }) : null
  return (
    <>
      <Group title={t('st.data.draft')}>
        <Row title={t('st.data.draftRow')} desc={t('st.data.draftDesc')}>
          <span className="st-value">{when ? t('st.data.draftLast', { time: when }) : t('st.data.draftNone')}</span>
        </Row>
      </Group>
      <Group title={t('st.data.grp.files')}>
        <Row
          title={t('set.saveFolder')}
          desc={t('set.saveFolderDesc')}
          stack={
            <div className={'st-path' + (saveFolder ? '' : ' none')} title={saveFolder ?? undefined}>
              {saveFolder ?? t('set.saveFolderNone')}
            </div>
          }
        >
          <div className="st-ctl-group">
            <Button disabled={!desktop} onClick={() => void pickFolder(saveFolder).then((p) => p && saveSaveFolder(p), () => undefined)}>
              {t('set.saveFolderPick')}
            </Button>
            <Button disabled={!saveFolder} onClick={() => saveSaveFolder(null)}>
              {t('set.saveFolderClear')}
            </Button>
          </div>
        </Row>
      </Group>
      <Group title={t('st.data.grp.reset')}>
        <Row title={t('st.data.recent')} desc={t('st.data.recentDesc', { n: recentCount })}>
          <DangerAction label={t('start.clear')} confirmText={t('st.data.recentConfirm')} yes={t('st.data.clear')} disabled={recentCount === 0} onConfirm={onClearRecent} />
        </Row>
        <Row title={t('st.data.resetAll')} desc={t('st.data.resetDesc')}>
          <DangerAction label={t('st.data.resetAll')} confirmText={t('st.data.resetConfirm')} yes={t('st.data.reset')} onConfirm={onResetAll} />
        </Row>
      </Group>
    </>
  )
}
