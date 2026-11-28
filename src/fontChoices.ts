import { createContext, useContext } from 'react'
import type { SystemFont } from './host'
import type { Translate } from './i18n'

/** Font family choices (system fonts are loaded on demand) */
export interface FontChoices {
  system: SystemFont[] | null
  status: 'idle' | 'loading' | 'ready' | 'error' | 'unsupported'
  error?: string
  /** Load the list (browsers ask for permission, so call this from a user action) */
  load(): void
}

export const FontChoicesContext = createContext<FontChoices>({ system: null, status: 'unsupported', load() {} })
export const useFontChoices = () => useContext(FontChoicesContext)

/** Display name */
export function familyLabel(family: string | undefined, system: SystemFont[] | null | undefined, tr: Translate): string {
  if (!family) return tr('（既定）')
  if (family === 'gothic') return tr('ゴシック（同梱：BIZ UDPゴシック）')
  if (family === 'mincho') return tr('明朝（同梱：BIZ UDP明朝）')
  const f = system?.find((x) => x.family === family)
  return f?.label && f.label !== family ? `${f.label}（${family}）` : family
}
