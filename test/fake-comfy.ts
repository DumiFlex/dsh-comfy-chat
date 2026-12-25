// A stand-in for ComfyUI: takes jobs, never draws, and answers as told.
import { join } from 'node:path'
import { createServer, type IncomingMessage } from 'node:http'
import type { AddressInfo } from 'node:net'
import { readFileSync } from 'node:fs'
import type { ApiWorkflow, ObjectInfo } from '../src/host/types.ts'

export const objectInfo = JSON.parse(readFileSync(new URL('fixtures/object-info.json', import.meta.url), 'utf8')) as ObjectInfo

/** The start of a PNG is all the plugin reads. */
export function png(width: number, height: number): Buffer {
  const bytes = Buffer.alloc(40)
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes)
  bytes.writeUInt32BE(width, 16)
  bytes.writeUInt32BE(height, 20)
  return bytes
}

export interface FakeComfy {
  /** The size of every picture it hands out. */
  size: number
  /** Its output folder, when it is on this computer. */
  output?: string
  url: string
  jobs: { id: string; workflow: ApiWorkflow }[]
  saved: Record<string, unknown>
  history: Record<string, unknown>
  requests: { path: string; headers: IncomingMessage['headers']; body: string; search: string }[]
  /** Next answer to a new job, instead of taking it. */
  refuse?: object
  /** Jobs of other programs, in front of ours. */
  others: string[]
  /** What a LoRA file says about itself. */
  metadata?: Record<string, string>
  /** Answers only without the /api prefix, like very old versions. */
  old?: boolean
  /** The files of finished images were deleted. */
  gone?: boolean
  info: ObjectInfo
  finish(id: string): void
  close(): Promise<void>
}

export async function fakeComfy(): Promise<FakeComfy> {
  const server = createServer(async (req, res) => {
    const parts: Buffer[] = []
    for await (const part of req) parts.push(part as Buffer)
    const body = Buffer.concat(parts).toString('latin1')
    const send = (value: unknown, status = 200): void => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)) }
    const url = new URL(req.url!, 'http://x')
    if (!url.pathname.startsWith('/internal') && url.pathname.startsWith('/api') === (fake.old === true)) return send({}, 404)
    const path = url.pathname.replace(/^\/api/, '')
    fake.requests.push({ path, headers: req.headers, body, search: url.search })
    if (path === '/object_info') return send(fake.info)
    if (path === '/system_stats') return send({ system: { comfyui_version: '0.50.0' }, devices: [{ name: 'cuda:0 Test GPU : native' }] })
    if (path === '/userdata') return Object.keys(fake.saved).length === 0 ? send({}, 404) : send(Object.keys(fake.saved))
    if (path.startsWith('/userdata/')) {
      const found = fake.saved[decodeURIComponent(path.slice(10)).replace('workflows/', '')]
      return found === undefined ? send({}, 404) : send(found)
    }
    if (path === '/prompt') {
      if (fake.refuse !== undefined) return send(fake.refuse, 400)
      const id = `job-${fake.jobs.length + 1}`
      fake.jobs.push({ id, workflow: JSON.parse(body).prompt })
      return send({ prompt_id: id })
    }
    if (path.startsWith('/history/')) return send(fake.history)
    if (path === '/queue') return send({ queue_running: fake.others.slice(0, 1).map((id) => [0, id]), queue_pending: [...fake.others.slice(1).map((id) => ({ id })), ...fake.jobs].filter(({ id }) => fake.history[id] === undefined).map(({ id }, index) => [index, id]) })
    if (path === '/internal/folder_paths') return send({ checkpoints: ['/models/checkpoints', ...fake.output === undefined ? [] : [join(fake.output, 'checkpoints')]] })
    if (path.startsWith('/view_metadata/')) return fake.metadata === undefined ? send({}, 404) : send(fake.metadata)
    if (path === '/view' && fake.gone === true) return send({}, 404)
    if (path === '/view') { res.writeHead(200); res.end(png(fake.size, fake.size)); return }
    if (path.startsWith('/upload/')) return send({ name: 'stored.png', subfolder: 'dsh-comfy-chat', type: 'input' })
    return send({})
  })
  await new Promise<void>((done) => { server.listen(0, '127.0.0.1', done) })
  const fake: FakeComfy = {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    size: 512, info: objectInfo, jobs: [], saved: {}, history: {}, requests: [], others: [],
    finish(id) { fake.history[id] = { status: { status_str: 'success' }, outputs: { 7: { images: [{ filename: `${id}.png`, subfolder: '', type: 'output' }] } } } },
    close: () => new Promise((done) => { server.closeAllConnections(); server.close(() => { done() }) }),
  }
  return fake
}

/** The same ComfyUI with these files in its model folders. */
export function withFiles(files: { unet?: string[]; clip?: string[]; vae?: string[]; lora?: string[] }): ObjectInfo {
  const info = structuredClone(objectInfo)
  const put = (node: string, input: string, names: string[] = []): void => { info[node]!.input!.required![input] = [names] }
  put('UNETLoader', 'unet_name', files.unet)
  put('CLIPLoader', 'clip_name', files.clip)
  put('VAELoader', 'vae_name', files.vae)
  put('LoraLoaderModelOnly', 'lora_name', files.lora)
  info.LoraLoader = { input: { required: { model: ['MODEL'], clip: ['CLIP'], lora_name: [files.lora ?? []], strength_model: ['FLOAT'], strength_clip: ['FLOAT'] } }, output: ['MODEL', 'CLIP'] }
  return info
}

/** Adds nodes and files that find things and cut out backgrounds. */
export function withTools(info: ObjectInfo, files: { sam3?: string; background?: string }): ObjectInfo {
  const more = structuredClone(info)
  for (const node of ['SAM3_Detect', 'GrowMask', 'MaskToImage', 'RemoveBackground', 'InvertMask', 'JoinImageWithAlpha', 'ImagePadForOutpaint']) more[node] = { input: { required: {} }, output: [] }
  const names = (more.CheckpointLoaderSimple!.input!.required as Record<string, unknown[]>).ckpt_name![0] as string[]
  if (files.sam3 !== undefined) names.push(files.sam3)
  more.LoadBackgroundRemovalModel = { input: { required: { bg_removal_name: ['COMBO', { options: files.background === undefined ? [] : [files.background] }] } }, output: [] }
  return more
}
