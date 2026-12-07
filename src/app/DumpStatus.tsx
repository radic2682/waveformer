/** What the status bar says about the dump of the active tab: reading, loading signals, size, errors. */
import { useSyncExternalStore } from 'react'
import { X } from '@phosphor-icons/react'
import { formatTime } from '../vcd/query'
import type { DumpSource } from '../vcd/dumpSource'
import { useT } from '../i18n/react'

function formatBytes(n: number): string {
  if (n >= 1 << 30) return `${(n / (1 << 30)).toFixed(1)} GB`
  if (n >= 1 << 20) return `${(n / (1 << 20)).toFixed(n >= 100 << 20 ? 0 : 1)} MB`
  return `${Math.max(1, Math.round(n / 1024))} KB`
}

function compact(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}k`
  return String(n)
}

export function DumpStatus({ source }: { source: DumpSource }) {
  const t = useT()
  useSyncExternalStore(source.subscribe, source.getVersion)
  const { header, index, scan, loading, error } = source.state
  const sec = header?.timescale.seconds ?? 1e-9
  return (
    <>
      {error && (
        <span className="status-chip static vcd-error-chip" role="alert">
          {error === t('vcd.err.header') ? t('vcd.errHeader') : error}
          <button type="button" className="icon-btn vcd-stop" title={t('common.close')} aria-label={t('common.close')} onClick={() => source.clearError()}>
            <X size={12} />
          </button>
        </span>
      )}
      {loading !== null ? (
        <span className="status-chip static">
          {t('vcd.loadingSignals', { pct: Math.round(loading * 100) })}
          <button type="button" className="icon-btn vcd-stop" title={t('vcd.stopLoading')} aria-label={t('vcd.stopLoading')} onClick={() => source.cancelLoading()}>
            <X size={12} />
          </button>
        </span>
      ) : scan !== null ? (
        <span className="status-chip static">{t('vcd.reading', { pct: Math.round(scan * 100) })}</span>
      ) : index ? (
        <span className="status-chip static">{t('vcd.stats', { vars: header?.vars.length.toLocaleString() ?? '0', changes: compact(index.changes), time: formatTime(index.endTime, sec) })}</span>
      ) : header ? (
        <span className="status-chip static">{t('vcd.readingPlain')}</span>
      ) : null}
      <span className="status-chip static">{formatBytes(source.source.size)}</span>
    </>
  )
}
