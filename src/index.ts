// Host half: connects ComfyUI, the chat model's tools and the browser half.

import type { Context } from '@deepseek-ai/cordis'
import { Comfy } from './host/comfy.ts'
import { Config, readSettings } from './host/config.ts'
import { service, type Attachments, type Credentials, type Tools } from './host/dsh.ts'
import { dataDir } from './host/files.ts'
import { Library } from './host/library.ts'
import { registerNotice } from './host/notice.ts'
import { Previews } from './host/previews.ts'
import { registerRoutes } from './host/routes.ts'
import { Presets } from './host/presets.ts'
import { Studio } from './host/studio.ts'
import { makeTools } from './host/tools.ts'
import { ID } from './wire.ts'

export const name = ID
export const inject = ['webServer', 'tools']
export { Config }

export function apply(ctx: Context, config?: Record<string, unknown>): void {
  const settings = () => readSettings(config)

  const comfy = new Comfy({
    baseUrl: () => settings().baseUrl,
    apiKey: async () => {
      const name = settings().apiKeyEnv.trim()
      if (name === '') return undefined
      const stored = await Promise.resolve(service<Credentials>(ctx, 'credentials')?.resolve(name)).catch(() => undefined)
      const value = stored?.value ?? process.env[name]
      return typeof value === 'string' && value !== '' ? value : undefined
    },
    onEvent: (event) => { studio.onEvent(event) },
  })
  const dir = dataDir()
  const library = new Library(comfy, dir)
  const presets = new Presets(comfy, dir)
  const studio = new Studio(comfy, library, settings, dir, presets)

  ctx.effect(() => async () => { comfy.close(); await studio.close() }, `${ID}: ComfyUI connection`)
  // The settings page is ours; without this DSH would add a plain form of its own.
  ;(ctx as unknown as { inject(names: string[], use: (inner: Context) => void): void }).inject(['settings'], (inner) => {
    const settingsService = service<{ configure?: (options: { auto: boolean }, fiber: unknown) => unknown }>(inner, 'settings')
    settingsService?.configure?.({ auto: false }, (ctx as unknown as { fiber: unknown }).fiber)
  })
  const tools = (ctx as unknown as { tools: Tools }).tools
  for (const tool of makeTools({ presets, studio, library, settings, attachments: () => service<Attachments>(ctx, 'attachments') })) {
    ctx.effect(() => tools.register(tool), `${ID}: ${tool.name}`)
  }
  registerNotice(ctx, studio)
  registerRoutes(ctx, { comfy, studio, library, presets, previews: new Previews(comfy) })
}
