/** Localised messages for the repeat syntax errors (see repeat.ts). */
import { t } from '../i18n'
import { MAX_CYCLES } from './model'
import { type RepeatDataResult, type RepeatError, REPEAT_MAX_DEPTH } from './repeat'

export function repeatErrorMessage(e: RepeatError): string {
  const key = `repeat.err.${e.code}` as const
  return t(key, { pos: e.pos, max: e.code === 'depth' ? REPEAT_MAX_DEPTH : MAX_CYCLES })
}

export function repeatDataMessage(r: Exclude<RepeatDataResult, { ok: true }>): string {
  if ('error' in r) return repeatErrorMessage(r.error)
  return t('repeat.err.data', r.dataMismatch)
}
