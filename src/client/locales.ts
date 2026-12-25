// All texts of the browser half, in every language DSH offers.

import { de } from './locales/de.ts'
import { en, type Dictionary, type Key } from './locales/en.ts'
import { es } from './locales/es.ts'
import { fr } from './locales/fr.ts'
import { ja } from './locales/ja.ts'
import { pt } from './locales/pt.ts'
import { ru } from './locales/ru.ts'
import { zh } from './locales/zh.ts'

export { en, type Key }
export type Translate = (key: Key, values?: Record<string, string | number>) => string

export const dictionaries: Record<string, Dictionary> = { en, zh, ja, es, fr, de, ru, pt }

/** Fills {name} places; dictionaries stay plain strings. */
export const translator = (raw: (key: Key) => string): Translate => (key, values = {}) =>
  raw(key).replace(/\{(\w+)\}/g, (whole, name: string) => (values[name] === undefined ? whole : String(values[name])))

const PROBLEMS = (Object.keys(en) as Key[]).filter((key) => key.startsWith('problem.')).map((key) => ({
  key,
  pattern: new RegExp(`^${en[key].split(/\{(\w+)\}/).map((part, at) => (at % 2 === 1 ? `(?<${part}>.+)` : part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('')}$`, 's'),
}))

/**
 * The DSH side writes its problems in English, for the chat model as much as for
 * the person. The person reads them in their own language: the English texts under
 * "problem." are the ones it sends, places and all. Anything else, such as what a
 * ComfyUI node reports, is shown as it came.
 */
export function explain(message: string, t: Translate): string {
  for (const { key, pattern } of PROBLEMS) {
    const found = pattern.exec(message)
    if (found !== null) return t(key, { ...found.groups })
  }
  return message
}

/** The workflow that comes with the plugin has no name of its own; the others keep theirs. */
export const workflowName = (name: string, t: Translate): string => (name === en['set.builtInName'] ? t('set.builtInName') : name === en['set.pictureName'] ? t('set.pictureName') : name)
