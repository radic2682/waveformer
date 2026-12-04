/**
 * Lightweight i18n. `ko.ts` is the source of truth; `en.ts` must have exactly the same keys.
 * Template syntax inside a message:
 *   {name}          value of params.name
 *   {name@을/를}    Korean particle chosen by the last sound of the value (with batchim / without)
 *   {n#cell|cells}  English-style plural: first form when n is 1, otherwise the second
 */
import { ko, type MessageKey } from './ko'
import { en } from './en'

export type { MessageKey }
export type Lang = 'ko' | 'en'
export type LangSetting = 'system' | Lang
export type Params = Record<string, string | number>

const catalogs: Record<Lang, Record<MessageKey, string>> = { ko, en }
const KEY = 'waveformer.language'

/** Tells whether the Korean syllable-final consonant (batchim) exists: 1 yes, 0 no, 2 ㄹ batchim. */
function batchim(word: string): 0 | 1 | 2 {
  const s = word.trim().replace(/[)\]}"'’”.,!?%\s]+$/, '')
  const ch = s.charAt(s.length - 1)
  if (!ch) return 0
  const code = ch.charCodeAt(0)
  if (code >= 0xac00 && code <= 0xd7a3) {
    const j = (code - 0xac00) % 28
    return j === 0 ? 0 : j === 8 ? 2 : 1
  }
  if (/[0-9]/.test(ch)) return ({ 0: 1, 1: 2, 3: 1, 6: 1, 7: 2, 8: 2 } as Record<string, 0 | 1 | 2>)[ch] ?? 0
  // Latin letters by the Korean name of the letter (엘 엠 엔 알 have a batchim)
  if (/[lmnrLMNR]/.test(ch)) return /[lL]|[rR]/.test(ch) ? 2 : 1
  return 0
}

/** Picks a Korean particle: josa('clk', '을/를') → '를'. Pair is "with batchim/without". '으로/로' treats ㄹ as no batchim. */
export function josa(word: string, pair: string): string {
  const [withB, withoutB = ''] = pair.split('/')
  const b = batchim(word)
  if (b === 2 && withB === '으로') return withoutB
  return b === 0 ? withoutB : (withB ?? '')
}

let shortcutLabel: (id: string) => string = () => ''
/** The shortcut registry tells the catalog how to print the current keys of a shortcut id. */
export function setShortcutLabelResolver(fn: (id: string) => string): void {
  shortcutLabel = fn
}

/** `{sc:file.save}` becomes the current keys; inside " ({sc:id})" the whole parenthesis goes when the shortcut is unbound. */
function withShortcuts(msg: string): string {
  if (!msg.includes('{sc:')) return msg
  return msg
    .replace(/(\s?)\(\{sc:([\w.]+)\}\)/g, (_w, sp: string, id: string) => {
      const keys = shortcutLabel(id)
      return keys ? `${sp}(${keys})` : ''
    })
    .replace(/\{sc:([\w.]+)\}/g, (_w, id: string) => shortcutLabel(id))
}

function format(raw: string, params?: Params): string {
  const msg = withShortcuts(raw)
  if (!params) return msg
  return msg.replace(/\{(\w+)(?:@([^}]+)|#([^}]+))?\}/g, (whole, name: string, pair?: string, plural?: string) => {
    const v = params[name]
    if (v === undefined) return whole
    if (pair) return josa(String(v), pair)
    if (plural) {
      const [one = '', many = ''] = plural.split('|')
      return Number(v) === 1 ? one : many
    }
    return String(v)
  })
}

export function resolveLang(setting: LangSetting, navLang?: string): Lang {
  if (setting === 'ko' || setting === 'en') return setting
  const nav = navLang ?? (typeof navigator !== 'undefined' ? navigator.language : '')
  return (nav ?? '').toLowerCase().startsWith('ko') ? 'ko' : 'en'
}

function readSetting(): LangSetting {
  if (typeof window === 'undefined') return 'system'
  try {
    const v = localStorage.getItem(KEY)
    return v === 'ko' || v === 'en' ? v : 'system'
  } catch {
    return 'system'
  }
}

let setting: LangSetting = readSetting()
let lang: Lang = resolveLang(setting)
const listeners = new Set<() => void>()

function apply(): void {
  if (typeof document !== 'undefined') document.documentElement.lang = lang
}
apply()

export function getLangSetting(): LangSetting {
  return setting
}
export function getLang(): Lang {
  return lang
}

export function setLangSetting(next: LangSetting): void {
  setting = next
  try {
    if (typeof window === 'undefined') throw new Error('no storage')
    if (next === 'system') localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, next)
  } catch {}
  lang = resolveLang(next)
  apply()
  listeners.forEach((fn) => fn())
}

/** Translate with the current language. Safe outside React; use useT() inside components so they re-render on a switch. */
export function t(key: MessageKey, params?: Params): string {
  return format(catalogs[lang][key] ?? catalogs.ko[key] ?? key, params)
}

/** Translate into a fixed language (tests, docs). */
export function tIn(l: Lang, key: MessageKey, params?: Params): string {
  return format(catalogs[l][key] ?? key, params)
}

export const formatMessage = format

export function subscribeLang(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export { catalogs }

/** The raw message template for the current language. */
export function message(key: MessageKey): string {
  return catalogs[lang][key] ?? catalogs.ko[key] ?? key
}
