// The connection to ComfyUI: plain requests, plus one WebSocket for progress and previews.

import { lstat, readFile, unlink } from 'node:fs/promises'
import { basename, dirname, isAbsolute, relative, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { isRecord } from './graph.ts'
import type { ApiWorkflow, ObjectInfo } from './types.ts'

export interface ComfyFile { filename: string; subfolder: string; type: string }
export interface Job { state: 'queued' | 'running' | 'done' | 'failed' | 'cancelled' | 'unknown'; files: ComfyFile[]; error?: string }

/** How a load node names a picture that is already in one of ComfyUI's folders. */
export const loadName = (file: ComfyFile): string =>
  `${file.subfolder === '' ? '' : `${file.subfolder.replaceAll('\\', '/')}/`}${file.filename}${file.type === 'input' ? '' : ` [${file.type}]`}`

export type ComfyEvent =
  | { type: 'start' | 'finished' | 'cancelled'; prompt: string }
  | { type: 'progress'; prompt: string; value: number }
  | { type: 'failed'; prompt: string; error: string }
  | { type: 'preview'; prompt: string; mediaType: string; bytes: Buffer }

/** An error whose message is written for the person or the chat model. */
export class ComfyError extends Error {
  /** The HTTP status, when ComfyUI answered. */
  status: number | undefined
  constructor(message: string, status?: number) { super(message); this.status = status }
}

export interface ComfyOptions {
  baseUrl(): string
  apiKey(): Promise<string | undefined>
  onEvent(event: ComfyEvent): void
}

const INFO_TTL_MS = 60_000

export class Comfy {
  readonly clientId: string = randomUUID()
  #options: ComfyOptions
  #socket: WebSocket | undefined
  #retry: ReturnType<typeof setTimeout> | undefined
  #delay = 1000
  #wanted = false
  #listeningTo: string | undefined
  #info: { url: string; at: number; data: Promise<ObjectInfo> } | undefined
  /** Some proxies only pass /api on. Learned per address. */
  #prefix = new Map<string, '' | '/api'>()

  constructor(options: ComfyOptions) { this.#options = options }

  async #headers(): Promise<Record<string, string>> {
    const key = await this.#options.apiKey()
    return key === undefined ? {} : { authorization: `Bearer ${key}` }
  }

  async request(path: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<Response> {
    const base = this.#options.baseUrl()
    const { timeoutMs = 30_000, ...rest } = init
    const headers = { ...await this.#headers(), ...(rest.headers as Record<string, string> | undefined) }
    const send = async (prefix: string): Promise<Response> => {
      try {
        return await fetch(`${base}${prefix}${path}`, { ...rest, headers, signal: AbortSignal.timeout(timeoutMs) })
      } catch (error) {
        const slow = error instanceof Error && error.name === 'TimeoutError'
        throw new ComfyError(slow ? `ComfyUI at ${base} did not answer in time.` : `ComfyUI is not reachable at ${base}. Start ComfyUI, or change the address in the plugin settings.`)
      }
    }
    const known = this.#prefix.get(base)
    const first = await send(known ?? '/api')
    if (known !== undefined || first.status !== 404) {
      if (first.ok) this.#prefix.set(base, known ?? '/api')
      return first
    }
    const second = await send('')
    if (second.ok) this.#prefix.set(base, '')
    return second
  }

  /** Where ComfyUI keeps its output, if it says so. It counts a folder in there among its model folders. */
  async #outputFolders(): Promise<string[]> {
    // This address exists only without /api in front.
    const response = await fetch(`${this.#options.baseUrl()}/internal/folder_paths`, { headers: await this.#headers(), signal: AbortSignal.timeout(8000) }).catch(() => undefined)
    const folders = response?.ok === true ? await response.json().catch(() => undefined) : undefined
    const models = isRecord(folders) && Array.isArray(folders.checkpoints) ? folders.checkpoints : []
    return models.filter((path): path is string => typeof path === 'string' && isAbsolute(path) && basename(path) === 'checkpoints').map((path) => dirname(path))
  }

  /**
   * Deletes one image file. ComfyUI cannot do that itself, so it only works when its
   * folder is on this computer. Returns whether the file is gone.
   */
  async remove(file: ComfyFile): Promise<boolean> {
    let shown: Buffer
    try { shown = await this.bytes(file) } catch (error) {
      if (error instanceof ComfyError && error.status === 404) return true
      throw error
    }
    if (file.type !== 'output') return false
    for (const folder of await this.#outputFolders()) {
      const path = resolve(folder, file.subfolder, file.filename)
      const inside = relative(folder, path)
      if (inside === '' || inside.startsWith('..') || isAbsolute(inside)) continue
      try {
        // Only the very picture ComfyUI shows, never another file that happens to have its name.
        if (!(await lstat(path)).isFile() || !(await readFile(path)).equals(shown)) continue
        await unlink(path)
        return true
      } catch { /* not in this folder, or not ours to delete */ }
    }
    return false
  }

  async #json(path: string, init?: RequestInit & { timeoutMs?: number }): Promise<any> {
    const response = await this.request(path, init)
    const text = await response.text()
    let body: any
    try { body = JSON.parse(text) } catch { body = undefined }
    if (response.status === 401 || response.status === 403) throw new ComfyError('ComfyUI refused the request. Check the API key in the plugin settings.')
    if (!response.ok) throw new ComfyError(describeRefusal(body) ?? `ComfyUI answered with error ${response.status}.`, response.status)
    if (body === undefined) throw new ComfyError(`${this.#options.baseUrl()} answered, but not like ComfyUI does.`)
    return body
  }

  async stats(): Promise<{ version?: string; device?: string }> {
    const body = await this.#json('/system_stats', { timeoutMs: 8000 })
    if (!isRecord(body) || !isRecord(body.system)) throw new ComfyError(`${this.#options.baseUrl()} answered, but not like ComfyUI does.`)
    const device = Array.isArray(body.devices) ? body.devices[0]?.name : undefined
    return { version: body.system.comfyui_version as string | undefined, device: typeof device === 'string' ? device.replace(/^cuda:\d+ /, '').replace(/ : .*$/, '') : undefined }
  }

  /** Every node this ComfyUI has. It is a few megabytes, so it is kept for a minute. */
  info(fresh = false): Promise<ObjectInfo> {
    const url = this.#options.baseUrl()
    if (!fresh && this.#info?.url === url && Date.now() - this.#info.at < INFO_TTL_MS) return this.#info.data
    const entry = { url, at: Date.now(), data: this.#json('/object_info', { timeoutMs: 60_000 }) as Promise<ObjectInfo> }
    entry.data.catch(() => { if (this.#info === entry) this.#info = undefined })
    this.#info = entry
    return entry.data
  }

  /** Paths of the workflows saved in ComfyUI, relative to its workflows folder. */
  async savedWorkflows(): Promise<string[]> {
    const list = await this.#json('/userdata?dir=workflows&recurse=true&split=false&full_info=false').catch((error) => {
      // The folder only appears once something was saved.
      if (error instanceof ComfyError && error.status === 404) return []
      throw error
    })
    return Array.isArray(list) ? list.filter((path): path is string => typeof path === 'string' && path.endsWith('.json')).map((path) => path.replaceAll('\\', '/')) : []
  }

  savedWorkflow(path: string): Promise<unknown> { return this.#json(`/userdata/${encodeURIComponent(`workflows/${path}`)}`) }

  async submit(workflow: ApiWorkflow, previews: boolean): Promise<string> {
    const body = await this.#json('/prompt', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ prompt: workflow, client_id: this.clientId, extra_data: { preview_method: previews ? 'auto' : 'none' } }),
    })
    if (typeof body.prompt_id !== 'string') throw new ComfyError('ComfyUI did not accept the workflow.')
    return body.prompt_id
  }

  /** Runs a small job whose result is needed right away. */
  async once(workflow: ApiWorkflow, timeoutMs: number): Promise<ComfyFile> {
    const prompt = await this.submit(workflow, false)
    const end = Date.now() + timeoutMs
    for (;;) {
      const { state, files, error } = await this.job(prompt)
      if (state === 'done' && files[0] !== undefined) return files[0]
      if (state === 'failed' || state === 'cancelled') throw new ComfyError(error ?? 'ComfyUI stopped with an error.')
      if (Date.now() > end) {
        await this.cancel(prompt).catch(() => {})
        throw new ComfyError('ComfyUI is busy with other work. Try again later.')
      }
      await new Promise((done) => { setTimeout(done, 250) })
    }
  }

  /** Stops one job only. A plain interrupt would stop whatever is running, also work started elsewhere. */
  async cancel(prompt: string): Promise<void> {
    const response = await this.request(`/jobs/${encodeURIComponent(prompt)}/cancel`, { method: 'POST' })
    if (response.ok || (response.status !== 404 && response.status !== 405)) return
    const post = (path: string, body: unknown): Promise<Response> => this.request(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const queue = await this.#json('/queue')
    if (inQueue(queue.queue_pending, prompt)) await post('/queue', { delete: [prompt] })
    else if (inQueue(queue.queue_running, prompt)) await post('/interrupt', { prompt_id: prompt })
  }

  async job(prompt: string): Promise<Job> {
    const history = await this.#json(`/history/${encodeURIComponent(prompt)}`)
    const entry = history?.[prompt]
    if (isRecord(entry)) return readHistory(entry)
    const queue = await this.#json('/queue')
    if (inQueue(queue.queue_running, prompt)) return { state: 'running', files: [] }
    return { state: inQueue(queue.queue_pending, prompt) ? 'queued' : 'unknown', files: [] }
  }

  /** Every job ComfyUI still has to do, the running one first. */
  async queue(): Promise<string[]> {
    const { queue_running: running, queue_pending: pending } = await this.#json('/queue') as Record<string, unknown>
    const rows = (value: unknown): [number, string][] => (Array.isArray(value) ? value.filter((row) => Array.isArray(row) && typeof row[1] === 'string') : [])
    return [...rows(running), ...rows(pending).sort((a, b) => a[0] - b[0])].map(([, prompt]) => prompt)
  }

  async view(file: ComfyFile, range?: string, preview?: string): Promise<Response> {
    const response = await this.request(`/view?${new URLSearchParams({ ...file, ...(preview === undefined ? {} : { preview }) })}`, { timeoutMs: 120_000, headers: range === undefined ? {} : { range } })
    if (!response.ok) throw new ComfyError(response.status === 404 ? 'ComfyUI no longer has this image file.' : `ComfyUI answered with error ${response.status}.`, response.status)
    return response
  }

  async bytes(file: ComfyFile): Promise<Buffer> { return Buffer.from(await (await this.view(file)).arrayBuffer()) }

  /** Puts a picture in ComfyUI's input folder. Returns the name a load node takes. */
  async upload(bytes: Uint8Array, name: string): Promise<string> {
    const form = new FormData()
    form.append('image', new Blob([new Uint8Array(bytes)]), name)
    form.append('subfolder', 'dsh-comfy-chat')
    form.append('type', 'input')
    const body = await this.#json('/upload/image', { method: 'POST', body: form, timeoutMs: 120_000 })
    return body.subfolder ? `${body.subfolder}/${body.name}` : String(body.name)
  }

  /** Stores a copy of a picture whose transparent part is the marked area. Returns the name a load node takes. */
  async uploadMarked(mask: Uint8Array, original: ComfyFile, name: string): Promise<string> {
    const form = new FormData()
    form.append('image', new Blob([new Uint8Array(mask)]), name)
    form.append('subfolder', 'dsh-comfy-chat')
    form.append('type', 'input')
    form.append('original_ref', JSON.stringify(original))
    const body = await this.#json('/upload/mask', { method: 'POST', body: form, timeoutMs: 120_000 })
    return body.subfolder ? `${body.subfolder}/${body.name}` : String(body.name)
  }

  async freeMemory(): Promise<void> {
    await this.request('/free', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ unload_models: true, free_memory: true }) })
  }

  get connected(): boolean { return this.#socket?.readyState === WebSocket.OPEN }

  /** Keeps the progress connection open. Without it, results still arrive by asking. */
  listen(): void {
    this.#wanted = true
    if (this.#listeningTo !== undefined && this.#listeningTo !== this.#options.baseUrl()) { this.reconnect(); return }
    if (this.#socket === undefined && this.#retry === undefined) void this.#open()
  }

  /** The address changed in the settings. */
  reconnect(): void {
    this.#listeningTo = undefined
    this.#info = undefined
    const again = this.#wanted
    this.close()
    if (again) this.listen()
  }

  close(): void {
    this.#wanted = false
    clearTimeout(this.#retry)
    this.#retry = undefined
    const socket = this.#socket
    this.#socket = undefined
    socket?.close()
  }

  async #open(): Promise<void> {
    const again = (): void => {
      if (!this.#wanted || this.#retry !== undefined) return
      this.#retry = setTimeout(() => { this.#retry = undefined; if (this.#wanted) void this.#open() }, this.#delay)
      this.#retry.unref?.()
      this.#delay = Math.min(this.#delay * 2, 30_000)
    }
    let socket: WebSocket
    const base = this.#options.baseUrl()
    this.#listeningTo = base
    try {
      const url = `${base.replace(/^http/, 'ws')}${this.#prefix.get(base) ?? ''}/ws?clientId=${this.clientId}`
      // Node's WebSocket takes request headers; the browser type does not list them.
      socket = new WebSocket(url, { headers: await this.#headers() } as unknown as string[])
    } catch { again(); return }
    if (!this.#wanted || this.#socket !== undefined) { socket.close(); return }
    this.#socket = socket
    socket.binaryType = 'arraybuffer'
    socket.onopen = () => {
      this.#delay = 1000
      socket.send(JSON.stringify({ type: 'feature_flags', data: { supports_preview_metadata: true } }))
    }
    socket.onerror = () => { /* onclose follows */ }
    socket.onclose = () => { if (this.#socket === socket) { this.#socket = undefined; again() } }
    socket.onmessage = (message) => {
      if (this.#socket !== socket) return
      const event = typeof message.data === 'string' ? readText(message.data) : readPreview(Buffer.from(message.data as ArrayBuffer))
      if (event !== undefined) this.#options.onEvent(event)
    }
  }
}

const inQueue = (rows: unknown, prompt: string): boolean => Array.isArray(rows) && rows.some((row) => Array.isArray(row) && row[1] === prompt)

/** Says which node ComfyUI objected to and why. */
export function describeRefusal(body: unknown): string | undefined {
  if (!isRecord(body)) return undefined
  const reasons: string[] = []
  if (isRecord(body.node_errors)) {
    for (const node of Object.values(body.node_errors)) {
      if (!isRecord(node) || !Array.isArray(node.errors)) continue
      for (const error of node.errors) if (isRecord(error)) reasons.push(`${String(node.class_type)}: ${[error.message, error.details].filter(Boolean).join(' ')}`)
    }
  }
  const main = isRecord(body.error) ? String(body.error.message ?? '') : typeof body.error === 'string' ? body.error : ''
  const text = reasons.length > 0 ? reasons.slice(0, 4).join('; ') : main
  return text === '' ? undefined : `ComfyUI did not accept the workflow. ${text}`.slice(0, 900)
}

export function readHistory(entry: Record<string, unknown>): Job {
  const files: ComfyFile[] = []
  for (const output of Object.values(isRecord(entry.outputs) ? entry.outputs : {})) {
    if (!isRecord(output) || !Array.isArray(output.images)) continue
    for (const file of output.images) if (isRecord(file) && typeof file.filename === 'string') files.push({ filename: file.filename, subfolder: String(file.subfolder ?? ''), type: String(file.type ?? 'output') })
  }
  // Nodes along the way also report previews, which ComfyUI throws away when it restarts.
  files.sort((a, b) => Number(b.type === 'output') - Number(a.type === 'output'))
  const status = isRecord(entry.status) ? entry.status : {}
  if (status.status_str === 'error') {
    const messages = Array.isArray(status.messages) ? status.messages : []
    if (messages.some((row) => Array.isArray(row) && row[0] === 'execution_interrupted')) return { state: 'cancelled', files }
    const failure = messages.find((row) => Array.isArray(row) && row[0] === 'execution_error')?.[1]
    return { state: 'failed', files, error: explain(failure) }
  }
  return { state: 'done', files }
}

function explain(data: unknown): string {
  if (!isRecord(data)) return 'ComfyUI stopped with an error.'
  const message = String(data.exception_message ?? '').trim().split('\n')[0] ?? ''
  if (/out of memory|OutOfMemory/i.test(`${String(data.exception_type)} ${message}`)) return 'The graphics card ran out of memory. Try a smaller size, or free memory in the plugin settings.'
  return `${String(data.node_type ?? 'A node')}: ${message || 'failed'}`.slice(0, 400)
}

function readText(raw: string): ComfyEvent | undefined {
  let message: any
  try { message = JSON.parse(raw) } catch { return undefined }
  const data = message?.data
  const prompt = data?.prompt_id
  if (typeof prompt !== 'string') return undefined
  switch (message.type) {
    case 'execution_start': return { type: 'start', prompt }
    case 'progress': return typeof data.value === 'number' && data.max > 0 ? { type: 'progress', prompt, value: data.value / data.max } : undefined
    case 'execution_success': return { type: 'finished', prompt }
    case 'execution_interrupted': return { type: 'cancelled', prompt }
    case 'execution_error': return { type: 'failed', prompt, error: explain(data) }
    default: return undefined
  }
}

/** Binary message 4: a picture with a JSON note saying which job it belongs to. */
function readPreview(bytes: Buffer): ComfyEvent | undefined {
  if (bytes.length < 8 || bytes.readUInt32BE(0) !== 4) return undefined
  const size = bytes.readUInt32BE(4)
  try {
    const note = JSON.parse(bytes.subarray(8, 8 + size).toString('utf8'))
    if (typeof note.prompt_id !== 'string') return undefined
    const mediaType = note.image_type === 'image/png' ? 'image/png' : 'image/jpeg'
    return { type: 'preview', prompt: note.prompt_id, mediaType, bytes: bytes.subarray(8 + size) }
  } catch { return undefined }
}
