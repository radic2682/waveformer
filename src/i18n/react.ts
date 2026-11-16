import { Fragment, type ReactNode, createElement, useSyncExternalStore } from 'react'
import { type Lang, type LangSetting, type MessageKey, getLang, getLangSetting, message, subscribeLang, t } from './index'

/** Subscribes the component to language changes and returns `t`. Call it at the top of every component that shows text. */
export function useT(): typeof t {
  useSyncExternalStore(subscribeLang, getLang, getLang)
  return t
}

export function useLangSetting(): LangSetting {
  return useSyncExternalStore(subscribeLang, getLangSetting, getLangSetting)
}

export function useLang(): Lang {
  return useSyncExternalStore(subscribeLang, getLang, getLang)
}

/** Like `t`, but placeholders may be React nodes (e.g. a bold file name). Particles are not supported here. */
export function tRich(key: MessageKey, params: Record<string, ReactNode>): ReactNode {
  const parts = message(key).split(/(\{\w+\})/)
  return parts.map((p, i) => {
    const m = /^\{(\w+)\}$/.exec(p)
    const v = m ? params[m[1] as string] : undefined
    return m && v !== undefined ? createElement(Fragment, { key: i }, v) : p
  })
}
