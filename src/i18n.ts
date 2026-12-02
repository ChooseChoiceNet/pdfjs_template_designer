/**
 * UI messages of the designer.
 *
 * Japanese is the source language: a message's key is its Japanese text, so the Japanese
 * catalog is the identity. `en` maps every key to English, and `tr()` only accepts keys of
 * `en`, so a message without an English translation is a type error.
 * `{name}` in a message is replaced by `vars.name`.
 */
import { labels, type Locale, type TemplateLabels } from '@pdfjs-template/core'
import { createContext, useContext } from 'react'
import { en } from './messages.en'

export type { Locale }
export type MessageKey = keyof typeof en
export type Vars = Record<string, string | number>
export type Translate = (key: MessageKey, vars?: Vars) => string

export const LOCALES: readonly Locale[] = ['ja', 'en']

/** Names of the languages in their own language (labels of the language toggle) */
export const LOCALE_NAMES: Record<Locale, string> = { ja: '日本語', en: 'English' }

const LOCALE_KEY = 'pdfjs-template-designer.locale'

/** The language last chosen with the toggle, if any */
export function loadLocaleChoice(): Locale | null {
  try {
    const v = localStorage.getItem(LOCALE_KEY)
    return v && (LOCALES as readonly string[]).includes(v) ? (v as Locale) : null
  } catch {
    return null
  }
}

export function saveLocaleChoice(locale: Locale): void {
  try {
    localStorage.setItem(LOCALE_KEY, locale)
  } catch {
    // Storage may be unavailable (private mode, sandboxed frames)
  }
}

/** Pick a supported locale from a language tag such as `navigator.language` or `vscode.env.language` ('ja' unless it is English) */
export function resolveLocale(lang: string | undefined | null): Locale {
  return lang && /^en\b/i.test(lang) ? 'en' : 'ja'
}

const fill = (s: string, vars?: Vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s)

/** Messages that come from other modules (e.g. the core library) with a variable tail */
const PREFIXES: [string, MessageKey][] = [
  ['テンプレートの JSON を読み取れません: ', 'テンプレートの JSON を読み取れません: '],
  ['未対応のバージョンです: ', '未対応のバージョンです: '],
]

export interface I18n {
  locale: Locale
  /** Translate a message of the catalog */
  tr: Translate
  /** Translate a message that may or may not be in the catalog (error messages etc.); unknown text is returned as is */
  tx: (text: string) => string
  /** Labels of parts, sections, shapes, anchors and arrow heads */
  L: TemplateLabels
}

export function createI18n(locale: Locale): I18n {
  const dict: Record<string, string> | null = locale === 'en' ? en : null
  const tr: Translate = (key, vars) => fill(dict ? dict[key] ?? key : key, vars)
  const tx = (text: string) => {
    if (!dict) return text
    if (text in dict) return dict[text]
    for (const [p, k] of PREFIXES) if (text.startsWith(p)) return dict[k] + text.slice(p.length)
    return text
  }
  return { locale, tr, tx, L: labels(locale) }
}

const cache: Partial<Record<Locale, I18n>> = {}
export const getI18n = (locale: Locale) => (cache[locale] ??= createI18n(locale))

export const I18nContext = createContext<I18n>(getI18n('ja'))
export const useT = () => useContext(I18nContext)
