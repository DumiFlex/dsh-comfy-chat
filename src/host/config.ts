// Settings live in the user's DSH profile. Fields marked volatile can be changed
// on the Plugins page without a restart; they are read through get().

import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { DEFAULTS, MAX_IMAGES, type Settings } from '../wire.ts'

/** Resolves a package DSH ships. A linked plugin folder does not always see it, DSH's own start file does. */
export function fromDsh(name: string): string | undefined {
  const anchors = [process.argv[1] === undefined ? undefined : pathToFileURL(process.argv[1]).href, import.meta.url]
  for (const anchor of anchors) {
    if (anchor === undefined) continue
    try { return createRequire(anchor).resolve(name) } catch { /* try the next */ }
  }
  return undefined
}

function buildSchema(): unknown {
  const path = fromDsh('@deepseek-ai/schemastery')
  if (path === undefined) return undefined
  const loaded = createRequire(import.meta.url)(path)
  const S = loaded.default ?? loaded
  const live = (schema: any): any => (typeof schema.volatile === 'function' ? schema.volatile() : schema)
  return S.object({
    baseUrl: live(S.string().default(DEFAULTS.baseUrl)),
    apiKeyEnv: live(S.string().default(DEFAULTS.apiKeyEnv)),
    imagesPerRequest: live(S.number().min(1).max(MAX_IMAGES).step(1).default(DEFAULTS.imagesPerRequest)),
    showImagesToModel: live(S.union([S.const('ask'), S.const('always'), S.const('never')]).default(DEFAULTS.showImagesToModel)),
    livePreviews: live(S.boolean().default(DEFAULTS.livePreviews)),
    draftsFirst: live(S.boolean().default(DEFAULTS.draftsFirst)),
    notify: live(S.boolean().default(DEFAULTS.notify)),
    checkPrompt: live(S.boolean().default(DEFAULTS.checkPrompt)),
    generateWorkflow: live(S.string().default('')),
    upscaleWorkflow: live(S.string().default('')),
    variationWorkflow: live(S.string().default('')),
    editWorkflow: live(S.string().default('')),
  })
}

export const Config = buildSchema()

/** Reads the settings as they are now, whether DSH hands over live fields or plain values. */
export function readSettings(config: Record<string, unknown> | undefined): Settings {
  const out: Record<string, unknown> = { ...DEFAULTS }
  for (const key of Object.keys(DEFAULTS)) {
    const field = config?.[key] as { get?: () => unknown } | undefined
    const value = typeof field?.get === 'function' ? field.get() : field
    if (value !== undefined && value !== null) out[key] = value
  }
  const settings = out as unknown as Settings
  const address = settings.baseUrl.trim().replace(/\/+$/, '') || DEFAULTS.baseUrl
  // People type "127.0.0.1:8188" as ComfyUI prints it in some places.
  return { ...settings, baseUrl: /^https?:\/\//i.test(address) ? address : `http://${address}` }
}
