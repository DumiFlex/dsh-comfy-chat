// The browser half talks to these addresses only; it never reaches ComfyUI itself.

import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Context } from '@deepseek-ai/cordis'
import { ComfyError, type Comfy } from './comfy.ts'
import { service } from './dsh.ts'
import { readPicture, zip } from './files.ts'
import { isRecord } from './graph.ts'
import type { Library } from './library.ts'
import type { Presets } from './presets.ts'
import type { Studio } from './studio.ts'
import { Previews } from './previews.ts'
import { WorkflowError } from './workflow.ts'
import { SIDES, ID, MAX_FILES, ROUTE, type Action, type Area, type Connection } from '../wire.ts'

export interface RouteContext { presets: Presets; comfy: Comfy; studio: Studio; library: Library; previews: Previews }

const MAX_BODY = 40 * 1024 * 1024

class Refused extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

/** Used when DSH itself offers no check. A hostile page can point its own name at 127.0.0.1, but the Host header gives it away. */
export function hostAllowed(header: string | undefined): boolean {
  let host: string
  try { host = new URL(`http://${header ?? ''}`).hostname } catch { return false }
  return host.startsWith('[') || /^\d+(\.\d+){3}$/.test(host) || host === 'localhost' || host.endsWith('.localhost')
}

function guard(ctx: Context, req: IncomingMessage): void {
  const connection = service<{ requestRejection?: (req: IncomingMessage) => number | undefined }>(ctx, 'connection')
  const denied = typeof connection?.requestRejection === 'function' ? connection.requestRejection(req) : hostAllowed(req.headers.host) ? undefined : 403
  if (denied !== undefined) throw new Refused(denied, 'Not allowed.')
  if (req.headers['sec-fetch-site'] === 'cross-site') throw new Refused(403, 'Not allowed.')
  // Forms on other sites cannot send this type, so no other page can press our buttons.
  if (req.method === 'POST' && !String(req.headers['content-type']).startsWith('application/json')) throw new Refused(415, 'Send JSON.')
}

async function readBody(req: IncomingMessage): Promise<any> {
  const parts: Buffer[] = []
  let size = 0
  for await (const part of req) {
    size += (part as Buffer).length
    if (size > MAX_BODY) throw new Refused(413, 'This is too large.')
    parts.push(part as Buffer)
  }
  try { return JSON.parse(Buffer.concat(parts).toString('utf8')) } catch { throw new Refused(400, 'This is not JSON.') }
}

/** The browser tries a picture again later when ComfyUI is away (503), and not when the file is gone (404). */
const statusOf = (error: unknown): number => (error instanceof Refused ? error.status : !(error instanceof ComfyError) ? 422 : error.status === 404 ? 404 : error.status === undefined || error.status === 401 || error.status === 403 || error.status >= 500 ? 503 : 422)

export async function handle(ctx: Context, { comfy, studio, library, presets, previews }: RouteContext, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const json = (body: unknown, status = 200): void => {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
    res.end(JSON.stringify(body))
  }
  try {
    guard(ctx, req)
    const url = new URL(req.url ?? '/', 'http://localhost')
    const name = url.pathname.slice(ROUTE.length + 1)
    const ask = (key: string): string => url.searchParams.get(key) ?? ''
    await studio.ready
    if (req.method === 'GET') {
      switch (name) {
        case 'session': {
          const view = studio.view(ask('id'))
          return json(String(view.revision) === ask('revision') ? { revision: view.revision } : view)
        }
        case 'shelf': return json(studio.shelf(ask('revision')))
        case 'finished': return json(studio.finished(ask('at')))
        case 'image': return await sendImage(comfy, studio, previews, url, res)
        case 'images': return await sendImages(studio, ask('ids').split(',').filter(Boolean), res)
        case 'choices': return json(await studio.choices())
        case 'presets': await presets.ready; return json(presets.all)
        case 'loras': return json(await library.loras())
        case 'words': return json({ words: await presets.suggest(ask('lora')) })
        case 'workflows': return json(await library.list())
        case 'workflow': return json(await library.detail(ask('id')))
        default: throw new Refused(404, 'Unknown address.')
      }
    }
    if (req.method !== 'POST') throw new Refused(405, 'Use GET or POST.')
    const body = await readBody(req)
    const session = String(body.session ?? '')
    switch (name) {
      case 'pick': studio.pick(session, typeof body.toggle === 'string' ? body.toggle : null); return json(studio.view(session))
      case 'hide': studio.hide(session, String(body.image)); return json(studio.view(session))
      case 'wish': studio.wish(session, isRecord(body.wishes) ? body.wishes : {}); return json(studio.view(session))
      case 'approve': await approve(studio, session, String(body.group), body.prompts); return json(studio.view(session))
      case 'cancel': await studio.cancel(session, String(body.image)); return json(studio.view(session))
      case 'act': await act(studio, session, body); return json(studio.view(session))
      case 'open': {
        const { id, reason } = await studio.open(session, String(body.name ?? 'picture').slice(0, 200), Buffer.from(String(body.picture).replace(/^data:[^,]*,/, ''), 'base64'))
        return json({ image: id, reason, view: studio.view(session) })
      }
      case 'find': {
        const words = typeof body.words === 'string' ? body.words.trim().slice(0, 200) : ''
        const point = Array.isArray(body.point) && body.point.length === 2 && body.point.every((part: unknown) => typeof part === 'number' && part >= 0 && part <= 1) ? body.point as [number, number] : undefined
        if (words === '' && point === undefined) throw new WorkflowError('Say what to find.')
        const mask = await studio.find(session, String(body.image), point === undefined ? { words } : { point })
        return json({ mask: `data:image/png;base64,${mask.toString('base64')}` })
      }
      case 'discard': return json({ kept: await studio.discard(Array.isArray(body.images) ? body.images.map(String) : []) })
      case 'connection': return json(await test(comfy, library))
      case 'free': await comfy.freeMemory(); return json({})
      case 'configure': await library.configure(String(body.id), body.setup ?? {}); return json(await library.detail(String(body.id)))
      case 'import': return json({ id: await library.import(String(body.name ?? 'workflow'), body.workflow) })
      case 'preset': {
        const picture = typeof body.image === 'string' ? (await studio.download(body.image))?.bytes : undefined
        return json(await presets.save(isRecord(body.preset) ? body.preset : {}, picture))
      }
      case 'forget': await presets.remove(String(body.id)); return json({})
      case 'remove': await library.remove(String(body.id)); return json({})
      default: throw new Refused(404, 'Unknown address.')
    }
  } catch (error) {
    if (res.headersSent) { res.destroy(); return }
    json({ error: error instanceof Error ? error.message : String(error) }, statusOf(error))
  }
}

function areaOf(area: Area | undefined): Area | undefined {
  if (!isRecord(area)) return undefined
  const { x, y, width, height } = area
  return [x, y, width, height].every((part) => typeof part === 'number' && part >= 0 && part <= 1) && width > 0 && height > 0 ? { x, y, width, height } : undefined
}

async function approve(studio: Studio, session: string, group: string, prompts: unknown): Promise<void> {
  const before = studio.view(session).groups.find((one) => one.id === group)
  if (before?.asking === undefined) return
  const made = before.images.map((image) => image.n).join(', ')
  const wanted = Array.isArray(prompts) ? prompts.map(String) : undefined
  await studio.approve(session, group, wanted)
  const changed = wanted?.filter((prompt, at) => prompt.trim() !== '' && prompt.trim() !== before.asking![at]) ?? []
  studio.note(session, wanted === undefined ? `The user read the prompt and decided against making ${made}.`
    : `The user agreed to the prompt, and ${made} started.${changed.length === 0 ? '' : ` They changed it to: ${changed.map((prompt) => JSON.stringify(prompt.trim().slice(0, 600))).join(', ')}.`}`)
}

function maskOf(value: unknown): Buffer | undefined {
  if (typeof value !== 'string') return undefined
  const mask = Buffer.from(value.replace(/^data:image\/png;base64,/, ''), 'base64')
  if (readPicture(mask)?.mediaType !== 'image/png') throw new WorkflowError('The marked area could not be read.')
  return mask
}

async function act(studio: Studio, session: string, action: Action): Promise<void> {
  const picks = studio.view(session).picks
  const numbers = (ids: string[]): string => studio.resolveIds(session, ids).join(', ')
  switch (action.action) {
    case 'upscale': {
      const from = numbers(picks)
      const { numbers: made } = await studio.upscale(session, picks)
      return studio.note(session, `The user upscaled ${from} into ${made.join(', ')}.`)
    }
    case 'finish': {
      const ids = Array.isArray(action.images) ? action.images.map(String) : picks
      const from = numbers(ids)
      const { numbers: made } = await studio.finish(session, ids)
      return studio.note(session, `The user had ${from} finished at full size: ${made.join(', ')}.`)
    }
    case 'vary': {
      const from = numbers(picks)
      const { numbers: made } = await studio.vary(session, picks, action.strength === 'big' ? 'big' : 'small')
      return studio.note(session, `The user asked for variations of ${from}: ${made.join(', ')}.`)
    }
    case 'edit': {
      if (typeof action.change !== 'string' || action.change.trim() === '') throw new WorkflowError('Say what should change.')
      const mask = maskOf(action.mask)
      const from = numbers([action.image])
      const { numbers: made } = await studio.edit(session, [{ source: action.image, change: action.change.trim(), mask, area: mask === undefined ? undefined : areaOf(action.area), add: action.add === true }])
      return studio.note(session, `The user edited ${from} into ${made.join(', ')} ("${action.change.trim().slice(0, 200)}"${mask === undefined ? '' : `, ${action.add === true ? 'added' : 'only'} in an area they marked`}).`)
    }
    case 'combine': {
      if (typeof action.change !== 'string' || action.change.trim() === '') throw new WorkflowError('Say what should change.')
      const from = numbers(picks)
      const { numbers: made } = await studio.combine(session, picks, action.change.trim())
      return studio.note(session, `The user combined ${from} into ${made.join(', ')} ("${action.change.trim().slice(0, 200)}").`)
    }
    case 'extend': {
      if (!SIDES.includes(action.side)) throw new WorkflowError('Say on which side.')
      const from = numbers([action.image])
      const { numbers: made } = await studio.extend(session, String(action.image), action.side)
      return studio.note(session, `The user extended ${from} into ${made.join(', ')}, which shows more of the scene around it.`)
    }
    case 'cutout': {
      const from = numbers([action.image])
      const { numbers: made } = await studio.cutout(session, [String(action.image)])
      return studio.note(session, `The user removed the background of ${from}: ${made.join(', ')}.`)
    }
    case 'repair': {
      const [mask, area] = [maskOf(action.mask), areaOf(action.area)]
      if (mask === undefined || area === undefined) throw new WorkflowError('The marked area could not be read.')
      const from = numbers([action.image])
      const { numbers: made } = await studio.repair(session, String(action.image), mask, area)
      return studio.note(session, `The user repaired a marked part of ${from}: ${made.join(', ')}.`)
    }
    case 'again': {
      const prompt = typeof action.prompt === 'string' && action.prompt.trim() !== '' ? action.prompt.trim() : undefined
      const { numbers: made } = await studio.again(session, String(action.image), { prompt, sameSeed: action.sameSeed === true })
      return studio.note(session, `The user made ${made.join(', ')} from ${numbers([String(action.image)])} again, with ${prompt === undefined ? 'the same settings' : `the prompt ${JSON.stringify(prompt.slice(0, 600))}`}.`)
    }
    case 'retry': return studio.retry(session, String(action.image))
    default: throw new WorkflowError('Unknown action.')
  }
}

async function test(comfy: Comfy, library: Library): Promise<Connection> {
  try {
    const { version, device } = await comfy.stats()
    await comfy.info(true)
    const workflows = (await library.list()).filter((item) => item.source === 'comfyui').length
    return { ok: true, version, device, workflows }
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) }
  }
}

/** Old programs read the plain name, all others the one with every letter. */
const attached = (name: string): Record<string, string> => ({ 'content-disposition': `attachment; filename="${name.replace(/[^\w.-]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}` })

async function sendImages(studio: Studio, ids: string[], res: ServerResponse): Promise<void> {
  if (ids.length > MAX_FILES) throw new WorkflowError(`At most ${MAX_FILES} images at a time.`)
  const files = (await Promise.all(ids.map((id) => studio.download(id).catch(() => undefined)))).filter((file) => file !== undefined)
  if (files.length === 0) throw new Refused(404, 'ComfyUI no longer has this image file.')
  // Images of different chats can have the same number.
  const taken = new Set<string>()
  const named = files.map(({ name, bytes }) => {
    let free = name
    for (let copy = 2; taken.has(free); copy++) free = name.replace(/(\.\w+)$/, ` (${copy})$1`)
    taken.add(free)
    return { name: free, bytes }
  })
  const body = zip(named)
  res.writeHead(200, { 'content-type': 'application/zip', 'content-length': body.length, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...attached('images.zip') })
  res.end(body)
}

async function sendImage(comfy: Comfy, studio: Studio, previews: Previews, url: URL, res: ServerResponse): Promise<void> {
  const id = url.searchParams.get('id') ?? ''
  const image = studio.image(id)
  if (image === undefined) throw new Refused(404, 'This image does not exist.')
  const safe = { 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox" }
  if ('bytes' in image) {
    res.writeHead(200, { ...safe, 'content-type': image.mediaType, 'cache-control': 'no-store' })
    res.end(image.bytes)
    return
  }
  const bytes = url.searchParams.has('small') ? await previews.get(id, image.file) : await comfy.bytes(image.file)
  const picture = readPicture(bytes)
  if (picture === undefined) throw new WorkflowError('ComfyUI sent something that is not a picture.')
  res.writeHead(200, {
    ...safe, 'content-type': picture.mediaType, 'content-length': bytes.length,
    // The address holds the image's own id, so the picture behind it never changes.
    'cache-control': 'private, max-age=31536000, immutable',
    ...(url.searchParams.has('download') ? attached(studio.nameOf(url.searchParams.get('id')!, picture.mediaType)) : {}),
  })
  res.end(bytes)
}

export function registerRoutes(ctx: Context, context: RouteContext): void {
  const server = (ctx as unknown as { webServer: { register(route: unknown): () => void } }).webServer
  ctx.effect(() => {
    try {
      return server.register({ kind: 'prefix', path: ROUTE, handler: (req: IncomingMessage, res: ServerResponse) => handle(ctx, context, req, res) })
    } catch (error) {
      if (!/duplicate/i.test(String(error))) throw error
      console.warn(`[${ID}] an older copy of the plugin still answers. Restart DSH.`)
      return () => {}
    }
  }, `${ID}: routes`)
}
