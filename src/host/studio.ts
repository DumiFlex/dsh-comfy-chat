// The images of every chat: starts jobs, follows them, remembers picks and
// which image came from which. The only place that changes them.

import { EDITOR_NAMES, isEditor, jobOf, markedPrompt, pointed } from './editors.ts'
import { canExtend, cutting, extendPrompt, extension, finding, roomFor, type Wanted } from './fixes.ts'
import { createHash, randomInt, randomUUID } from 'node:crypto'
import { readdir, rename } from 'node:fs/promises'
import { join } from 'node:path'
import { ComfyError, loadName, type Comfy, type ComfyEvent, type ComfyFile } from './comfy.ts'
import { readJson, readPicture, workflowIn, writeJson } from './files.ts'
import { BUILT_IN, type Library, type Loaded } from './library.ts'
import type { Presets } from './presets.ts'
import type { ApiWorkflow } from './types.ts'
import { canRepaint, chooseModel, closeUp, editWithMark, extended, fill, modelName, optionNames, repaint, resized, roundSize, SMALL, smaller, takesMark, upscaler, within, withPictures, WorkflowError, type Analysis, type CloseUp, type Values } from './workflow.ts'
import { MAX_IMAGES, SHAPES, type Area, type Choices, type Finished, type GroupKind, type GroupView, type ImageKind, type ImageView, type SessionView, type Settings, type Side, type Shape, type ShelfView, type Status, type Wishes } from '../wire.ts'

/** Enough to make the same image again, or a changed one. */
interface Recipe { workflow: string; values: Omit<Values, 'image'> }

interface Item {
  id: string
  n: number
  kind: ImageKind
  from?: string
  status: Status
  promptId?: string
  job?: ApiWorkflow
  file?: ComfyFile
  width?: number
  height?: number
  error?: string
  prompt: string
  change?: string
  workflow: string
  model?: string
  recipe?: Recipe
  hidden?: boolean
  /** How long ComfyUI worked on it, in milliseconds. */
  took?: number
  draft?: boolean
  presets?: string[]
  /** When it was finished, in milliseconds since 1970. */
  made?: number
  /** Marks a picture the user brought, so the same one is not added twice. */
  origin?: string
}
interface Group { id: string; callId: string; kind: GroupKind; sources: number[]; strength?: 'small' | 'big'; change?: string; asking?: boolean; items: string[] }
interface Session { id: string; next: number; items: Item[]; groups: Group[]; picks: string[]; used: number; news: string[]; wishes?: Wishes }

export interface Started { numbers: number[]; group: string; note?: string; /** Waits for the user to read the prompts. */ asking?: boolean }
export interface GenerateRequest { /** Left out, the workflow's saved prompt is used: it may fill in wildcards. */ prompt?: string; /** Several different pictures at once. */ prompts?: string[]; negative?: string; count?: number; /** Small and quick first. */ drafts?: boolean; width?: number; height?: number; seed?: number; workflow?: string; models?: string[]; /** Names of saved styles and characters; left out, those set at the message box. */ presets?: string[]; options?: Record<string, unknown> }
export interface EditRequest { source: string; change: string; /** The whole picture as it should be, for models that take no instructions. */ description?: string; mask?: Uint8Array; area?: Area; /** Something new goes into the marked area. */ add?: boolean; workflow?: string; model?: string; options?: Record<string, unknown> }

const STRENGTH = { small: 0.35, big: 0.7 }
/** Enough to draw the details anew, too little to change the picture. */
const FINISH = 0.45
const REPAINT_MARKED = 0.9
/** Broken details are drawn anew, but in the same place and pose. */
const REPAIR = 0.5
const FIND_MS = 120_000
const SMALLER_MS = 10_000
const REPAINT_WHOLE = 0.6
const POLL_MS = 2000
const active = (item: Item): boolean => item.status === 'queued' || item.status === 'running'

export class Studio {
  #comfy: Comfy
  #library: Library
  #presets: Presets
  #editor: string | undefined
  #can: SessionView['can'] = { find: false, cutout: false, extend: false }
  #settings: () => Settings
  /** One file for each chat, so a change never writes the images of all the others again. */
  #dir: string
  #dirty = new Set<Session>()
  /** Counts changes to the finished images of all chats. */
  #shelf = Date.now()
  #sessions = new Map<string, Session>()
  #live = new Map<string, { progress?: number; previews: number; preview?: { mediaType: string; bytes: Buffer }; missed: number; since?: number }>()
  /** The jobs ComfyUI still has to do, in order, ours and others. */
  #queue: string[] = []
  /** What was finished in each chat while more was still being made, and the chats that are all done. */
  #batch = new Map<string, { count: number; failed: number; prompt: string }>()
  #finished: (Finished['chats'][number] & { at: number })[] = []
  #finishedAt = Date.now()
  #byPrompt = new Map<string, { session: Session; item: Item }>()
  /** Events that arrive before ComfyUI's answer to the request that caused them. */
  #early = new Map<string, ComfyEvent[]>()
  #waiters = new Set<() => void>()
  #revision = Date.now()
  #timer: ReturnType<typeof setTimeout> | undefined
  #saving: Promise<void> = Promise.resolve()
  #saveTimer: ReturnType<typeof setTimeout> | undefined
  #closed = false
  readonly ready: Promise<void>

  constructor(comfy: Comfy, library: Library, settings: () => Settings, dir: string, presets: Presets) {
    this.#comfy = comfy
    this.#library = library
    this.#presets = presets
    this.#settings = settings
    this.#dir = join(dir, 'images')
    this.ready = this.#load()
  }

  async #load(): Promise<void> {
    const files = (await readdir(this.#dir).catch(() => [])).filter((name) => name.endsWith('.json'))
    const saved = await Promise.all(files.map((name) => readJson<Session | undefined>(join(this.#dir, name), undefined)))
    // The first version kept all chats in one file.
    const single = `${this.#dir}.json`
    const before = await readJson<Session[]>(single, [])
    if (before.length > 0) {
      const known = new Set(saved.map((session) => session?.id))
      for (const session of before) if (!known.has(session.id)) { saved.push(session); this.#dirty.add(session) }
      await this.#save()
      if (this.#dirty.size === 0) await rename(single, `${single}.old`).catch(() => {})
    }
    for (const session of saved) {
      if (session === undefined) continue
      this.#sessions.set(session.id, session)
      for (const item of session.items) {
        if (!active(item)) continue
        if (item.promptId === undefined) { item.status = 'failed'; item.error = 'DSH was closed before this image was sent to ComfyUI.' } else this.#byPrompt.set(item.promptId, { session, item })
      }
    }
    this.#follow()
  }

  #changed(session: Session): void {
    this.#revision++
    session.used = Date.now()
    this.#dirty.add(session)
    for (const wake of [...this.#waiters]) wake()
    this.#saveTimer ??= setTimeout(() => { this.#saveTimer = undefined; void this.#save() }, 300)
  }

  #save(): Promise<void> {
    this.#saving = this.#saving.then(async () => {
      for (const session of [...this.#dirty]) {
        this.#dirty.delete(session)
        try { await writeJson(join(this.#dir, `${encodeURIComponent(session.id)}.json`), session) } catch (error) {
          this.#dirty.add(session)
          console.warn(`[dsh-comfy-chat] could not save the images of a chat: ${String(error)}`)
        }
      }
    })
    return this.#saving
  }

  async close(): Promise<void> {
    this.#closed = true
    clearTimeout(this.#timer)
    clearTimeout(this.#saveTimer)
    if (this.#saveTimer !== undefined) await this.#save()
    await this.#saving
  }

  #session(id: string): Session {
    const known = this.#sessions.get(id)
    if (known !== undefined) return known
    const session: Session = { id, next: 1, items: [], groups: [], picks: [], used: Date.now(), news: [] }
    this.#sessions.set(id, session)
    return session
  }

  #locate(itemId: string): { session: Session; item: Item } | undefined {
    for (const session of this.#sessions.values()) {
      const item = session.items.find((one) => one.id === itemId)
      if (item !== undefined) return { session, item }
    }
    return undefined
  }

  /** A page is never kept waiting for ComfyUI: the next look has the answer. The list of nodes behind it is cached. */
  #lookForEditor(): void {
    void this.#library.abilities().catch(() => undefined).then((found) => {
      if (found === undefined || (found.editor === this.#editor && JSON.stringify(found.can) === JSON.stringify(this.#can))) return
      this.#editor = found.editor
      this.#can = found.can
      this.#revision++
    })
  }

  // Reading

  view(sessionId: string): SessionView {
    const session = this.#sessions.get(sessionId)
    this.#lookForEditor()
    const editing = this.#settings().editWorkflow !== '' || this.#editor !== undefined ? 'instruction' : 'description'
    if (session === undefined) return { revision: this.#revision, groups: [], sources: [], picks: [], editing, can: this.#can, wishes: {}, presets: [] }
    const show = (item: Item): ImageView => {
      const live = this.#live.get(item.id)
      return {
        id: item.id, n: item.n, kind: item.kind, from: item.from, status: item.status, error: item.error, prompt: item.prompt, change: item.change,
        width: item.width, height: item.height, seed: item.kind === 'generate' ? item.recipe?.values.seed : undefined, workflow: item.workflow, model: item.model, draft: item.draft, presets: item.presets, again: canRepeat(item) || undefined, hidden: item.hidden,
        progress: item.status === 'running' ? live?.progress : undefined, preview: item.status === 'running' && live?.preview !== undefined ? live.previews : undefined,
      }
    }
    const byId = new Map(session.items.map((item) => [item.id, item]))
    return {
      revision: this.#revision, editing, can: this.#can, wishes: session.wishes ?? {}, presets: this.#chosen(session), picks: session.picks,
      sources: session.items.filter((item) => item.kind === 'source').map(show),
      groups: session.groups.map(({ items, asking, ...group }): GroupView => ({
        ...group, asking: asking === true ? promptsOf(items.map((id) => byId.get(id)!)) : undefined, images: items.map((id) => show(byId.get(id)!)), ...this.#wait(items.map((id) => byId.get(id)!)),
      })),
    }
  }

  /** Names of the styles and characters set for this chat. */
  #chosen(session: Session): string[] { return this.#presets.all.filter(({ id }) => session.wishes?.presets?.includes(id)).map(({ name }) => name) }

  /** How long images like this one usually take. */
  #usualTime(item: Item): number | undefined {
    const alike = (one: Item): boolean => one.took !== undefined && one.workflow === item.workflow && one.model === item.model && one.kind === item.kind && one.draft === item.draft
    const times = [...this.#sessions.values()].flatMap((session) => session.items.filter(alike)).sort((a, b) => (b.made ?? 0) - (a.made ?? 0)).slice(0, 5).map((one) => one.took!).sort((a, b) => a - b)
    return times[Math.floor((times.length - 1) / 2)]
  }

  #wait(items: Item[]): Pick<GroupView, 'left' | 'others'> {
    const last = Math.max(...items.filter(active).map((item) => this.#queue.indexOf(item.promptId ?? '')), -1)
    if (last < 0) return {}
    let left = 0
    let others = 0
    for (const prompt of this.#queue.slice(0, last + 1)) {
      const item = this.#byPrompt.get(prompt)?.item
      if (item === undefined) { others++; continue }
      const since = this.#live.get(item.id)?.since
      left += Math.max(1000, (this.#usualTime(item) ?? NaN) - (since === undefined ? 0 : Date.now() - since))
    }
    return { left: others > 0 || Number.isNaN(left) ? undefined : Math.ceil(left / 1000), others: others || undefined }
  }

  /** Asks for ComfyUI's queue. */
  async look(): Promise<void> {
    const queue = await this.#comfy.queue().catch(() => undefined)
    if (queue === undefined) return
    // A job sent while the answer was on its way is not in it yet.
    const missing = [...this.#byPrompt.keys()].filter((prompt) => !queue.includes(prompt))
    this.#queue = [...queue, ...missing]
    this.#revision++
  }

  /** For the notice in the browser. Without a start it only says where to start. */
  finished(at: string): Finished {
    const chats = at === '' ? [] : this.#finished.filter((one) => one.at > Number(at)).map(({ at: _, ...chat }) => chat)
    return { at: this.#finishedAt, chats }
  }

  /** The finished file, or the latest preview while the image is being made. */
  image(itemId: string): { file: ComfyFile } | { mediaType: string; bytes: Buffer } | undefined {
    const item = this.#locate(itemId)?.item
    if (item?.file !== undefined) return { file: item.file }
    return this.#live.get(itemId)?.preview
  }

  /** The finished images of every chat. Pictures the user brought are theirs, not ours. */
  shelf(revision: string): ShelfView {
    if (revision === String(this.#shelf)) return { revision: this.#shelf }
    const images = [...this.#sessions.values()].flatMap((session) => session.items.filter((item) => item.status === 'done' && item.kind !== 'source').map((item) => ({ item, session })))
    images.sort((a, b) => (b.item.made ?? 0) - (a.item.made ?? 0) || b.session.used - a.session.used || b.item.n - a.item.n)
    return {
      revision: this.#shelf,
      images: images.map(({ item: { id, n, prompt, change, width, height, workflow, model, made }, session }) => ({ id, n, prompt, change, width, height, workflow, model, made, session: session.id })),
    }
  }

  /** Deletes the files of these images. Returns how many had to stay. */
  async discard(ids: string[]): Promise<number> {
    await this.ready
    const everything = [...this.#sessions.values()].flatMap((session) => session.items.map((item) => ({ session, item })))
    const inUse = new Set(everything.filter(({ item }) => active(item)).map(({ item }) => item.from))
    let kept = 0
    for (const id of new Set(ids)) {
      const file = everything.find(({ item }) => item.id === id && item.kind !== 'source' && item.status === 'done')?.item.file
      if (file === undefined) continue
      // ComfyUI answers a repeated job with the file it already has, so one file can belong to several images.
      const owners = everything.filter(({ item }) => item.file !== undefined && loadName(item.file) === loadName(file))
      if (owners.some(({ item }) => inUse.has(item.id)) || !await this.#comfy.remove(file)) { kept++; continue }
      for (const { session, item } of owners) {
        item.status = 'gone'
        item.file = undefined
        session.picks = session.picks.filter((pick) => pick !== item.id)
        this.#changed(session)
      }
      this.#shelf++
    }
    return kept
  }

  /** Turns numbers from the chat model into images. Without numbers: what is picked. */
  resolve(sessionId: string, numbers: number[] | undefined): Item[] {
    const session = this.#session(sessionId)
    if (numbers === undefined || numbers.length === 0) {
      const picked = session.picks.map((id) => session.items.find((item) => item.id === id)).filter((item): item is Item => item !== undefined)
      if (picked.length === 0) throw new WorkflowError('No image is picked. Name the image numbers, or ask the user to pick images.')
      return picked
    }
    return numbers.map((n) => {
      const item = session.items.find((one) => one.n === n)
      if (item === undefined) throw new WorkflowError(session.items.length === 0 ? 'There are no images in this chat yet.' : `There is no image ${n} in this chat. The newest is image ${session.next - 1}.`)
      if (item.status !== 'done') throw new WorkflowError(`Image ${n} is ${item.status === 'queued' || item.status === 'running' ? 'not finished yet' : item.status === 'asking' ? 'waiting for the user to read its prompt' : item.status}.`)
      return item
    })
  }

  /** Numbers of these images, for messages. */
  resolveIds(sessionId: string, ids: string[]): number[] {
    const items = this.#sessions.get(sessionId)?.items ?? []
    return ids.flatMap((id) => items.find((item) => item.id === id)?.n ?? [])
  }

  /** The finished file of an image from any chat, and what to call it. */
  async download(itemId: string): Promise<{ name: string; bytes: Buffer } | undefined> {
    const item = this.#locate(itemId)?.item
    if (item?.file === undefined) return undefined
    const bytes = await this.#comfy.bytes(item.file)
    return { name: fileName(item, readPicture(bytes)?.mediaType ?? 'image/png'), bytes }
  }

  nameOf(itemId: string, mediaType: string): string { return fileName(this.#locate(itemId)!.item, mediaType) }

  promptOf(sessionId: string, id: string): string { return this.#sessions.get(sessionId)?.items.find((item) => item.id === id)?.prompt ?? '' }

  // Making images

  async generate(sessionId: string, callId: string, request: GenerateRequest): Promise<Started> {
    await this.ready
    const settings = this.#settings()
    await this.#presets.ready
    const added = request.presets === undefined ? this.#presets.all.filter(({ id }) => this.#sessions.get(sessionId)?.wishes?.presets?.includes(id)) : this.#presets.named(request.presets)
    // A LoRA draws a character better than one picture does.
    const drawn = added.filter((one) => one.picture !== undefined && one.lora === undefined)
    const editor = drawn.length > 0 && request.workflow === undefined && !request.models?.length ? await this.#library.editor() : undefined
    const loaded = await this.#library.load(editor ?? request.workflow ?? (settings.generateWorkflow || BUILT_IN))
    const { analysis } = loaded
    if (analysis.prompt === undefined) throw new WorkflowError(`The workflow "${loaded.name}" has no place for a prompt.`)
    const own = analysis.workflow[analysis.prompt[0]]!.inputs[analysis.prompt[1]]
    const prompts = request.prompts?.length ? request.prompts : [request.prompt]
    if (prompts[0] === undefined && (typeof own !== 'string' || own.trim() === '')) throw new WorkflowError(`The workflow "${loaded.name}" has no saved prompt. Give one.`)
    if (analysis.kind === 'edit' && request.workflow === undefined && editor === undefined) throw new WorkflowError(`The workflow "${loaded.name}" changes an existing picture. Choose one that makes new images in the plugin settings.`)
    const session = this.#session(sessionId)
    const wishes = session.wishes ?? {}
    // What was set at the message box fills in what the request leaves open.
    const size = pickSize(request, analysis.size) ?? shapeSize(wishes.shape, analysis.size)
    const wished = wishes.model !== undefined && request.workflow === undefined && analysis.models?.allowed.some(({ name }) => name === wishes.model) ? wishes.model : undefined
    const draft = (editor === undefined && (request.drafts ?? wishes.drafts ?? settings.draftsFirst)) || undefined
    const extras: Partial<Values> = added.length === 0 ? {} : {
      words: added.flatMap(({ words }) => words ?? []).join(', ') || undefined,
      // An edit model is of another family than the LoRAs people use for drawing.
      loras: editor === undefined ? added.flatMap(({ lora, strength }) => (lora === undefined ? [] : [{ name: lora, strength: strength ?? 1 }])) : undefined,
      portraits: editor === undefined ? undefined : drawn.map(({ name, picture }) => ({ name, picture: picture! })),
    }
    const names = added.length === 0 ? undefined : added.map(({ name }) => name)
    // Several models are for comparing: one image each unless asked for more, with the same seeds.
    const models = [...new Set((request.models?.length ? request.models : [wished]).map((wanted) => chooseModel(analysis, wanted, loaded.name)))]
    const count = Math.max(1, Math.round(request.count ?? (models.length * prompts.length > 1 ? 1 : wishes.count ?? settings.imagesPerRequest)))
    if (models.length > MAX_IMAGES) throw new WorkflowError(`At most ${MAX_IMAGES} models at a time.`)
    const kinds = models.length * prompts.length
    if (prompts.length > 1 && kinds * count > MAX_IMAGES) throw new WorkflowError(`At most ${MAX_IMAGES} images at a time.`)
    const first = request.seed ?? randomInt(2 ** 32)
    const plans = prompts.flatMap((prompt) => models.flatMap((model) => Array.from({ length: Math.min(count, Math.floor(MAX_IMAGES / kinds)) }, (_, index) => {
      const values: Values = { model, prompt, negative: request.negative, ...size, seed: (first + index) % 2 ** 32, options: request.options, draft, ...extras }
      return { draft, presets: names, workflow: jobOf(loaded, values), recipe: { workflow: loaded.id, values }, name: loaded.name, prompt: prompt ?? '', model, shape: shapeOf(size) ?? analysis.size }
    })))
    const notes = [
      drawn.length > 0 && editor === undefined ? `${drawn.map(({ name }) => name).join(' and ')} ${drawn.length === 1 ? 'is' : 'are'} drawn only from the saved words: using the picture needs an edit model such as ${EDITOR_NAMES}.` : '',
      editor !== undefined && added.some(({ lora }) => lora !== undefined) ? 'LoRAs were left out, because an edit model draws characters from their picture.' : '',
      request.negative !== undefined && analysis.negative === undefined ? 'This workflow has no negative prompt, so that part was left out.' : '',
      editor === undefined && size !== undefined && analysis.sizes.length === 0 && analysis.sizeLinks === undefined ? 'This workflow decides the size itself, so the size was left out.' : '',
    ].filter(Boolean)
    const started = await this.#start(session, { callId, kind: 'generate', sources: [], ...(prompts[0] !== undefined && (wishes.check ?? settings.checkPrompt) ? { asking: true } : {}) }, plans)
    return { ...started, note: notes.join(' ') || undefined }
  }

  async upscale(sessionId: string, ids: string[], callId?: string): Promise<Started> {
    const { session, items } = await this.#sources(sessionId, ids)
    const setting = this.#settings().upscaleWorkflow
    const loaded = setting === '' ? undefined : await this.#library.load(setting)
    if (loaded !== undefined && loaded.analysis.image === undefined) throw new WorkflowError(`The workflow "${loaded.name}" does not load an image, so it cannot upscale one.`)
    const info = await this.#comfy.info()
    const plans = items.map((item) => {
      const image = loadName(item.file!)
      const recipe = item.recipe
      const shared = { recipe, model: item.model, name: loaded?.name ?? 'Built-in upscale', prompt: item.prompt, from: item, shape: sizeOf(item) }
      if (loaded === undefined) {
        if (item.width === undefined || item.height === undefined) throw new WorkflowError(`The size of image ${item.n} is not known.`)
        return { ...shared, workflow: upscaler(info, image, item.width, item.height) }
      }
      // Upscalers that repaint need to know what the picture shows.
      const prompt = loaded.analysis.prompt !== undefined && item.prompt !== '' ? item.prompt : undefined
      return { ...shared, workflow: fill(loaded.analysis, { image, prompt, seed: randomInt(2 ** 32) }, info, loaded.titles) }
    })
    return this.#start(session, { callId: callId ?? this.#home(session, items), kind: 'upscale', sources: items.map((item) => item.n) }, plans)
  }

  async vary(sessionId: string, ids: string[], strength: 'small' | 'big', callId?: string, each = 2): Promise<Started> {
    const { session, items } = await this.#sources(sessionId, ids)
    const settings = this.#settings()
    const plans: Plan[] = []
    let fresh = false
    for (const item of items) {
      const portraits = item.recipe?.values.portraits !== undefined
      const loaded = await this.#library.load((portraits ? '' : settings.variationWorkflow) || item.recipe?.workflow || settings.generateWorkflow || BUILT_IN)
      const { analysis, info, titles } = loaded
      const sameWorkflow = item.recipe?.workflow === loaded.id
      const base: Omit<Values, 'seed'> = sameWorkflow ? { ...item.recipe!.values } : {}
      base.model ??= analysis.models?.usual
      if (analysis.prompt !== undefined && item.prompt !== '') base.prompt = item.prompt
      for (let copy = 0; copy < Math.min(MAX_IMAGES, Math.max(1, each)); copy++) {
        const values: Values = { ...base, seed: randomInt(2 ** 32) }
        const shared = { presets: item.presets, recipe: { workflow: loaded.id, values }, name: loaded.name, prompt: item.prompt, model: base.model, from: item, shape: sizeOf(item) }
        const image = loadName(item.file!)
        if (portraits) plans.push({ ...shared, workflow: jobOf(loaded, values) })
        else if (analysis.image !== undefined) plans.push({ ...shared, recipe: item.recipe, workflow: fill(analysis, { ...values, image }, info, titles) })
        else if (canRepaint(analysis)) plans.push({ ...shared, workflow: repaint(analysis, fill(analysis, values, info, titles), { image, denoise: STRENGTH[strength], masked: false, maxPixels: shrink(item, analysis.size) }) })
        else { fresh = true; plans.push({ ...shared, workflow: fill(analysis, values, info, titles) }) }
      }
    }
    const started = await this.#start(session, { callId: callId ?? this.#home(session, items), kind: 'variation', strength, sources: items.map((item) => item.n) }, plans)
    return fresh ? { ...started, note: 'This workflow cannot start from a picture, so these are new takes on the same prompt.' } : started
  }

  async edit(sessionId: string, requests: EditRequest[], callId?: string): Promise<Started> {
    const { session, items } = await this.#sources(sessionId, requests.map((request) => request.source))
    const settings = this.#settings()
    const plans: Plan[] = []
    let repainted = false
    const editor = await this.#library.editor()
    for (const [index, item] of items.entries()) {
      const request = requests[index]!
      const image = request.mask === undefined ? loadName(item.file!) : await this.#comfy.uploadMarked(request.mask, item.file!, `marked-${randomUUID().slice(0, 8)}.png`)
      const wanted = request.workflow ?? (settings.editWorkflow || (editor ?? ''))
      const seed = randomInt(2 ** 32)
      const near = ({ size }: Analysis): CloseUp | undefined => (request.area !== undefined && item.width !== undefined && item.height !== undefined ? closeUp(request.area, item.width, item.height, pixelsOf(size)) : undefined)
      const shared = { name: '', prompt: request.change, change: request.change, from: item, shape: sizeOf(item) }
      if (wanted !== '') {
        const loaded = await this.#library.load(wanted)
        if (loaded.analysis.image === undefined || loaded.analysis.prompt === undefined) throw new WorkflowError(`The workflow "${loaded.name}" cannot edit: it needs a place for an image and one for text.`)
        const model = chooseModel(loaded.analysis, request.model, loaded.name)
        const part = takesMark(loaded.analysis) ? undefined : near(loaded.analysis)
        const size = part === undefined ? sameShape(item, loaded.analysis.size) : { width: part.scaledWidth, height: part.scaledHeight }
        const own = isEditor(loaded.id)
        const { area } = request
        const prompt = area !== undefined ? markedPrompt(loaded.id, request.change, request.add === true, part === undefined ? area : within(area, part, item.width!, item.height!)) : request.change
        const filled = fill(loaded.analysis, { model, prompt, image, seed, ...size, options: request.options }, loaded.info, loaded.titles)
        const shape = own && request.mask === undefined ? editedSize(item) : shared.shape
        // An instruction like "make it night" does not describe the picture, so keep the old description with it.
        plans.push({ ...shared, shape, name: loaded.name, model, prompt: [item.prompt, request.change].filter(Boolean).join('. '), recipe: item.recipe, workflow: request.mask !== undefined ? editWithMark(loaded.analysis, filled, image, part) : own && shape !== undefined ? resized(loaded.analysis, filled, ...shape) : filled })
        continue
      }
      const loaded = await this.#library.load(item.recipe?.workflow ?? (settings.generateWorkflow || BUILT_IN))
      const { analysis, info, titles } = loaded
      if (analysis.prompt === undefined || !canRepaint(analysis)) throw new WorkflowError('Your image workflow cannot repaint an existing picture. Choose an edit workflow in the plugin settings, under "Workflows".')
      // Inside a mark only the new content counts. For the whole picture the old description must stay.
      const prompt = request.mask !== undefined ? request.change : request.description ?? [request.change, item.prompt].filter(Boolean).join('. ')
      repainted ||= request.mask === undefined
      const base: Partial<Values> = item.recipe?.workflow === loaded.id ? item.recipe.values : {}
      const model = request.model === undefined && base.model !== undefined ? base.model : chooseModel(analysis, request.model, loaded.name)
      const values: Values = { ...base, model, prompt, negative: without(base.negative, request.change), seed, options: { ...base.options, ...request.options } }
      plans.push({
        ...shared, name: loaded.name, model, recipe: { workflow: loaded.id, values: { ...values, prompt: request.mask === undefined ? prompt : item.prompt } },
        prompt: request.mask === undefined ? prompt : item.prompt,
        workflow: repaint(analysis, fill(analysis, values, info, titles), { image, denoise: request.mask === undefined ? REPAINT_WHOLE : REPAINT_MARKED, masked: request.mask !== undefined, near: near(analysis), maxPixels: request.mask === undefined ? shrink(item, analysis.size) : undefined }),
      })
    }
    const started = await this.#start(session, { callId: callId ?? this.#home(session, items), kind: 'edit', change: requests[0]!.change, sources: items.map((item) => item.n) }, plans)
    return repainted ? { ...started, note: `No edit workflow is chosen in the plugin settings, and ComfyUI has no complete set of files for an edit model the plugin knows (${EDITOR_NAMES}), so the picture is painted anew from the description. Colors rarely change this way: say that you tried the change, not that it worked, and that an edit model follows instructions better.` } : started
  }

  /** Shows more of the scene around a picture. The picture itself stays as it is. */
  async extend(sessionId: string, id: string, side: Side, callId?: string): Promise<Started> {
    const { session, items } = await this.#sources(sessionId, [id])
    const item = items[0]!
    const plan = extension(side, await this.#library.editors())
    if (plan === undefined || !canExtend(await this.#comfy.info())) throw new WorkflowError(`Extending a picture needs an edit model such as ${EDITOR_NAMES}.`)
    if (item.width === undefined || item.height === undefined) throw new WorkflowError(`The size of image ${item.n} is not known.`)
    const { analysis, info, titles, name } = await this.#library.load(plan.editor)
    const image = loadName(item.file!)
    let [width, height]: [number, number] = [item.width, item.height]
    const steps = plan.steps.map((one) => {
      const room = roomFor(one, width, height)
      width += room.left + room.right
      height += room.top + room.bottom
      return { filled: fill(analysis, { prompt: extendPrompt(one), image, seed: randomInt(2 ** 32) }, info, titles), room, width, height }
    })
    return this.#start(session, { callId: callId ?? this.#home(session, items), kind: 'extend', sources: [item.n] }, [{ ...kept(item), workflow: extended(analysis, image, steps), name, shape: [width, height] }])
  }

  async cutout(sessionId: string, ids: string[], callId?: string): Promise<Started> {
    const { session, items } = await this.#sources(sessionId, ids)
    const info = await this.#comfy.info()
    const plans = items.map((item): Plan => ({ ...kept(item), workflow: cutting(info, loadName(item.file!)), name: '', shape: sizeOf(item) }))
    return this.#start(session, { callId: callId ?? this.#home(session, items), kind: 'cutout', sources: items.map((item) => item.n) }, plans)
  }

  /** Draws a marked part again with more pixels, for a face or a hand that went wrong. */
  async repair(sessionId: string, id: string, mask: Uint8Array, area: Area): Promise<Started> {
    const { session, items } = await this.#sources(sessionId, [id])
    const item = items[0]!
    const loaded = await this.#library.load(item.recipe?.workflow ?? (this.#settings().generateWorkflow || BUILT_IN))
    const { analysis, info, titles } = loaded
    if (!canRepaint(analysis)) throw new WorkflowError(`The workflow "${loaded.name}" cannot start from a picture, so it cannot repair a part of one.`)
    const image = await this.#comfy.uploadMarked(mask, item.file!, `marked-${randomUUID().slice(0, 8)}.png`)
    const values: Values = { ...item.recipe?.values, draft: undefined, prompt: item.prompt, seed: randomInt(2 ** 32) }
    const near = item.width === undefined || item.height === undefined ? undefined : closeUp(area, item.width, item.height, pixelsOf(analysis.size))
    const workflow = repaint(analysis, fill(analysis, values, info, titles), { image, denoise: REPAIR, masked: true, near })
    return this.#start(session, { callId: this.#home(session, items), kind: 'repair', sources: [item.n] }, [{ ...kept(item), workflow, name: loaded.name, shape: sizeOf(item) }])
  }

  /** A black picture that is white where the wanted thing is. */
  async find(sessionId: string, id: string, wanted: Wanted): Promise<Buffer> {
    const { items } = await this.#sources(sessionId, [id])
    const item = items[0]!
    if (item.width === undefined || item.height === undefined) throw new WorkflowError(`The size of image ${item.n} is not known.`)
    return this.#comfy.bytes(await this.#comfy.once(finding(await this.#comfy.info(), loadName(item.file!), item.width, item.height, wanted), FIND_MS))
  }

  /** One new picture from several. */
  async combine(sessionId: string, ids: string[], change: string, about: { workflow?: string; callId?: string } = {}): Promise<Started> {
    const { session, items } = await this.#sources(sessionId, ids)
    if (items.length < 2) throw new WorkflowError('Combining needs at least two pictures.')
    const pictures = items.map((item) => loadName(item.file!))
    const chosen = about.workflow ?? this.#settings().editWorkflow
    const candidates = [...(chosen === '' ? [] : [chosen]), ...(about.workflow === undefined ? await this.#library.editors() : [])]
    for (const id of candidates) {
      const { analysis, info, titles, name, id: found } = await this.#library.load(id)
      if (analysis.image === undefined || analysis.prompt === undefined) continue
      const size = isEditor(found) ? undefined : sameShape(items[0]!, analysis.size)
      const filled = fill(analysis, { prompt: pointed(found, change, items.map((item) => item.n)), image: pictures[0]!, seed: randomInt(2 ** 32), ...size }, info, titles)
      const workflow = withPictures(analysis, filled, pictures)
      if (workflow === undefined) continue
      const shape = sizeOf(items[0]!)
      return this.#start(session, { callId: about.callId ?? this.#home(session, items), kind: 'combine', change, sources: items.map((item) => item.n) }, [{ workflow, name, prompt: change, change, from: items[0]!, shape }])
    }
    throw new WorkflowError(`Combining ${items.length} pictures needs an edit model such as ${EDITOR_NAMES}, or an edit workflow with a place for each picture.`)
  }

  /** The user read the prompts: runs them, with what they changed. Without prompts nothing is made. */
  async approve(sessionId: string, groupId: string, prompts: string[] | undefined): Promise<void> {
    await this.ready
    const session = this.#session(sessionId)
    const group = session.groups.find((one) => one.id === groupId)
    if (group?.asking !== true) return
    const items = group.items.map((id) => session.items.find((item) => item.id === id)!)
    if (prompts === undefined) {
      session.groups = session.groups.filter((one) => one !== group)
      session.items = session.items.filter((item) => !items.includes(item))
      this.#changed(session)
      return
    }
    const before = promptsOf(items)
    const jobs = await Promise.all(items.map(async (item) => {
      const prompt = prompts[before.indexOf(item.prompt)]?.trim() || item.prompt
      if (prompt === item.prompt) return { item, prompt, recipe: item.recipe!, job: item.job! }
      const loaded = await this.#library.load(item.recipe!.workflow)
      const values = { ...item.recipe!.values, prompt }
      return { item, prompt, recipe: { ...item.recipe!, values }, job: jobOf(loaded, values) }
    }))
    // A fast second click finds nothing left to approve.
    if (group.asking !== true) return
    group.asking = undefined
    for (const { item, ...rest } of jobs) Object.assign(item, rest, { status: 'queued' })
    this.#changed(session)
    for (const { item } of jobs) if (item.status === 'queued') await this.#submit(session, item)
  }

  /** Draws the details of drafts at full size, starting from the draft itself so the picture stays the same. */
  async finish(sessionId: string, ids: string[], callId?: string): Promise<Started> {
    const { session, items } = await this.#sources(sessionId, ids)
    const plans = await Promise.all(items.map(async (item): Promise<Plan> => {
      if (item.draft !== true || item.recipe === undefined) throw new WorkflowError(`Image ${item.n} is not a draft.`)
      const loaded = await this.#library.load(item.recipe.workflow)
      const { analysis, info, titles } = loaded
      const values: Values = { ...item.recipe.values, draft: undefined }
      const full = pickSize(values, analysis.size)
      const size: [number, number] | undefined = full === undefined ? analysis.size : [full.width, full.height]
      const image = loadName(item.file!)
      const shared = { recipe: { workflow: loaded.id, values }, name: loaded.name, prompt: item.prompt, presets: item.presets, model: item.model, from: item, shape: size ?? sizeOf(item) }
      if (canRepaint(analysis)) return { ...shared, workflow: repaint(analysis, fill(analysis, values, info, titles), { image, denoise: FINISH, masked: false, maxPixels: pixelsOf(size) }) }
      return { ...shared, workflow: upscaler(info, image, item.width!, item.height!) }
    }))
    return this.#start(session, { callId: callId ?? this.#home(session, items), kind: 'finish', sources: items.map((item) => item.n) }, plans)
  }

  /** More images with the settings of this one, or this one with another prompt. */
  async again(sessionId: string, id: string, { prompt, sameSeed = false }: { prompt?: string; sameSeed?: boolean }): Promise<Started> {
    await this.ready
    const session = this.#session(sessionId)
    const item = session.items.find((one) => one.id === id)
    if (item === undefined) throw new WorkflowError('This image is no longer in the chat.')
    if (!canRepeat(item)) throw new WorkflowError('This image cannot be made again, because it is not known how it was made.')
    const { workflow, values: before } = item.recipe!
    const loaded = await this.#library.load(workflow)
    const { analysis } = loaded
    const plans = Array.from({ length: sameSeed ? 1 : session.wishes?.count ?? this.#settings().imagesPerRequest }, (): Plan => {
      const values: Values = { ...before, prompt: prompt ?? before.prompt, seed: sameSeed ? before.seed : randomInt(2 ** 32) }
      const size = pickSize(values, analysis.size)
      return { presets: item.presets, workflow: jobOf(loaded, values), recipe: { workflow, values }, name: loaded.name, prompt: values.prompt ?? '', draft: values.draft, model: values.model, shape: shapeOf(size) ?? analysis.size }
    })
    return this.#start(session, { callId: this.#home(session, [item]), kind: 'again', sources: [item.n], change: prompt }, plans)
  }

  /** Runs a failed or cancelled image again, as it was. */
  async retry(sessionId: string, id: string): Promise<void> {
    await this.ready
    const session = this.#session(sessionId)
    const item = session.items.find((one) => one.id === id)
    if (item?.job === undefined || active(item)) return
    item.status = 'queued'
    item.error = undefined
    await this.#submit(session, item)
  }

  /** Adds a picture from the user's computer and picks it. One made by ComfyUI brings its own workflow along. */
  async open(sessionId: string, name: string, bytes: Uint8Array): Promise<{ id: string; reason?: string }> {
    const id = await this.bring(sessionId, `opened:${createHash('sha256').update(bytes).digest('hex')}`, name, bytes)
    const session = this.#session(sessionId)
    const item = session.items.find((one) => one.id === id)!
    session.picks = [id]
    this.note(sessionId, item.recipe === undefined ? `The user opened a picture from their computer as image ${item.n}.`
      : `The user opened a picture that ComfyUI made as image ${item.n}, with the prompt ${JSON.stringify(item.prompt.slice(0, 600))}. For more like it use comfy_edit "vary", or comfy_generate with a changed prompt and the workflow "${item.recipe.workflow}".`)
    return { id, reason: item.recipe === undefined ? (await this.#recipeOf(bytes)).reason : undefined }
  }

  async #recipeOf(bytes: Uint8Array): Promise<{ recipe?: Recipe; prompt: string; name: string; model?: string; reason?: string }> {
    const kept = await this.#library.keep(workflowIn(bytes))
    if ('reason' in kept) return { prompt: '', name: '', reason: kept.reason }
    const { analysis, name } = await this.#library.load(kept.id)
    const read = (ref: [string, string] | undefined): unknown => ref && analysis.workflow[ref[0]]!.inputs[ref[1]]
    const [prompt, seed] = [read(analysis.prompt), read(analysis.seeds[0])]
    const text = typeof prompt === 'string' ? prompt : ''
    return { recipe: { workflow: kept.id, values: { prompt: text || undefined, seed: typeof seed === 'number' ? seed : randomInt(2 ** 32) } }, prompt: text, name, model: analysis.models?.usual }
  }

  /** Adds a picture the user attached, so it can be edited like the others. */
  async bring(sessionId: string, origin: string, name: string, bytes: Uint8Array): Promise<string> {
    await this.ready
    const session = this.#session(sessionId)
    const known = session.items.find((item) => item.origin === origin)
    if (known !== undefined) return known.id
    const picture = readPicture(bytes)
    if (picture === undefined) throw new WorkflowError(`${name} is not a PNG, JPEG, WebP or GIF picture.`)
    const extension = picture.mediaType.slice(6).replace('jpeg', 'jpg')
    const stored = await this.#comfy.upload(bytes, `${randomUUID().slice(0, 8)}.${extension}`)
    const cut = stored.lastIndexOf('/')
    const { recipe, prompt, name: workflow, model } = await this.#recipeOf(bytes)
    const item: Item = {
      id: randomUUID(), n: session.next++, kind: 'source', status: 'done', prompt, workflow, model, recipe, origin, width: picture.width, height: picture.height,
      file: { filename: stored.slice(cut + 1), subfolder: cut < 0 ? '' : stored.slice(0, cut), type: 'input' },
    }
    session.items.push(item)
    this.#changed(session)
    return item.id
  }

  async #sources(sessionId: string, ids: string[]): Promise<{ session: Session; items: Item[] }> {
    const session = this.#session(sessionId)
    const items = ids.map((id) => session.items.find((item) => item.id === id))
    if (items.length === 0) throw new WorkflowError('No image is picked.')
    if (items.length > MAX_IMAGES) throw new WorkflowError(`At most ${MAX_IMAGES} images at a time.`)
    const finished = items.map((item) => {
      if (item?.status === 'gone') throw new WorkflowError(`The file of image ${item.n} was deleted from ComfyUI, so it cannot be used any more.`)
      if (item?.file === undefined) throw new WorkflowError(item === undefined ? 'This image is no longer in the chat.' : `Image ${item.n} is not finished yet.`)
      return item
    })
    // ComfyUI's own refusal is hard to read, and only comes after the tiles are shown.
    await Promise.all(finished.map(async (item) => {
      try { await this.#head(item.file!, 0) } catch (error) {
        if (error instanceof ComfyError && error.status === 404) throw new WorkflowError(`The file of image ${item.n} was deleted from ComfyUI, so it cannot be used any more.`)
        throw error
      }
    }))
    return { session, items: finished }
  }

  /** The turn a button's result is shown under: the one its source image is in. */
  #home(session: Session, items: Item[]): string {
    const group = session.groups.findLast((one) => items.some((item) => one.items.includes(item.id))) ?? session.groups.at(-1)
    return group?.callId ?? ''
  }

  async #start(session: Session, about: Omit<Group, 'id' | 'items'>, plans: Plan[]): Promise<Started> {
    const items = plans.map((plan): Item => ({
      id: randomUUID(), n: session.next++, kind: about.kind === 'again' ? 'generate' : about.kind === 'combine' ? 'edit' : about.kind, from: plan.from?.id, status: about.asking === true ? 'asking' : 'queued', draft: plan.draft, presets: plan.presets, prompt: plan.prompt, change: plan.change,
      workflow: plan.name, model: plan.model, recipe: plan.recipe, job: plan.workflow, width: plan.shape?.[0], height: plan.shape?.[1],
    }))
    const group: Group = { id: randomUUID(), ...about, items: items.map((item) => item.id) }
    session.items.push(...items)
    session.groups.push(group)
    // What was picked is being worked on now; the bar is free for the next choice.
    const used = new Set(about.sources)
    session.picks = session.picks.filter((id) => !used.has(session.items.find((item) => item.id === id)?.n ?? 0))
    this.#changed(session)
    if (about.asking === true) return { numbers: items.map((item) => item.n), group: group.id, asking: true }
    for (const item of items) if (item.status === 'queued') await this.#submit(session, item)
    const failed = items.filter((item) => item.status === 'failed')
    if (failed.length === items.length) {
      // Nothing started: leave no empty tiles behind, and let the caller say why.
      session.items = session.items.filter((item) => !items.includes(item))
      session.groups = session.groups.filter((one) => one !== group)
      if (session.next === items.at(-1)!.n + 1) session.next = items[0]!.n
      this.#changed(session)
      throw new ComfyError(failed[0]?.error ?? 'ComfyUI did not accept the workflow.')
    }
    return { numbers: items.map((item) => item.n), group: group.id }
  }

  async #submit(session: Session, item: Item): Promise<void> {
    this.#comfy.listen()
    try {
      const promptId = await this.#comfy.submit(item.job!, this.#settings().livePreviews)
      item.promptId = promptId
      this.#live.set(item.id, { previews: 0, missed: 0 })
      if (item.status === 'cancelled') { await this.#comfy.cancel(promptId); return }
      this.#byPrompt.set(promptId, { session, item })
      if (!this.#queue.includes(promptId)) this.#queue.push(promptId)
      for (const event of this.#early.get(promptId) ?? []) this.onEvent(event)
      this.#early.delete(promptId)
    } catch (error) {
      item.status = 'failed'
      item.error = error instanceof Error ? error.message : String(error)
    }
    this.#changed(session)
    this.#follow()
  }

  // Picks

  pick(sessionId: string, toggle: string | null): void {
    const session = this.#session(sessionId)
    if (toggle === null) session.picks = []
    else if (session.picks.includes(toggle)) session.picks = session.picks.filter((id) => id !== toggle)
    else if (session.items.some((item) => item.id === toggle && item.status === 'done')) session.picks = [...session.picks, toggle]
    this.#changed(session)
  }

  /** Sets what new images of this chat are like. Anything unknown is left out. */
  wish(sessionId: string, wishes: Wishes): void {
    const session = this.#session(sessionId)
    const { shape, count, model, drafts, check, presets } = wishes
    const clean: Wishes = {
      shape: typeof shape === 'string' && Object.hasOwn(SHAPES, shape) ? shape : undefined,
      count: Number.isInteger(count) && count! >= 1 && count! <= MAX_IMAGES ? count : undefined,
      model: typeof model === 'string' && model !== '' ? model.slice(0, 400) : undefined,
      drafts: typeof drafts === 'boolean' ? drafts : undefined,
      check: typeof check === 'boolean' ? check : undefined,
      presets: Array.isArray(presets) && presets.some((id) => this.#presets.all.some((one) => one.id === id)) ? this.#presets.all.map(({ id }) => id).filter((id) => presets.includes(id)) : undefined,
    }
    session.wishes = JSON.parse(JSON.stringify(clean)) as Wishes
    this.#changed(session)
  }

  /** What there is to choose from at the message box. */
  async choices(): Promise<Choices> {
    const { generateWorkflow, draftsFirst, checkPrompt } = this.#settings()
    const { analysis } = await this.#library.load(generateWorkflow || BUILT_IN)
    return { models: analysis.models?.allowed ?? [], usual: analysis.models?.usual, drafts: draftsFirst, check: checkPrompt, presets: this.#presets.all.map(({ id, name, kind }) => ({ id, name, kind })) }
  }

  /** Takes an image out of sight, or brings it back. Nothing is deleted. */
  hide(sessionId: string, id: string): void {
    const session = this.#session(sessionId)
    const item = session.items.find((one) => one.id === id)
    if (item === undefined) return
    item.hidden = item.hidden === true ? undefined : true
    session.picks = session.picks.filter((pick) => pick !== id)
    this.#changed(session)
  }

  // Following jobs

  async cancel(sessionId: string, id: string): Promise<void> {
    const session = this.#session(sessionId)
    const item = session.items.find((one) => one.id === id)
    if (item === undefined || !active(item)) return
    this.#finish(session, item, 'cancelled')
    if (item.promptId !== undefined) await this.#comfy.cancel(item.promptId)
  }

  onEvent(event: ComfyEvent): void {
    const found = this.#byPrompt.get(event.prompt)
    if (found === undefined) {
      if (event.type === 'preview') return
      if (this.#early.size > 50) this.#early.clear()
      this.#early.set(event.prompt, [...this.#early.get(event.prompt) ?? [], event])
      return
    }
    const { session, item } = found
    const live = this.#live.get(item.id) ?? { previews: 0, missed: 0 }
    this.#live.set(item.id, live)
    switch (event.type) {
      case 'finished': void this.#check(session, item); return
      case 'cancelled': this.#finish(session, item, 'cancelled'); return
      case 'failed': this.#finish(session, item, 'failed', event.error); return
      case 'progress': live.progress = event.value; break
      case 'preview': live.preview = { mediaType: event.mediaType, bytes: event.bytes }; live.previews++; break
    }
    live.since ??= Date.now()
    item.status = 'running'
    this.#revision++
  }

  #finish(session: Session, item: Item, status: Status, error?: string): void {
    if (item.promptId !== undefined) {
      this.#byPrompt.delete(item.promptId)
      this.#queue = this.#queue.filter((prompt) => prompt !== item.promptId)
    }
    const since = this.#live.get(item.id)?.since
    if (status === 'done' && since !== undefined) item.took = Date.now() - since
    this.#live.delete(item.id)
    item.status = status
    item.error = error
    // A finished image can be made again from its recipe; keep the full job only for a retry.
    if (status === 'done') { item.job = undefined; item.made = Date.now(); this.#shelf++ }
    if (status !== 'cancelled') {
      const { count, failed } = this.#batch.get(session.id) ?? { count: 0, failed: 0 }
      this.#batch.set(session.id, { count: count + (status === 'done' ? 1 : 0), failed: failed + (status === 'done' ? 0 : 1), prompt: item.prompt })
    }
    const batch = this.#batch.get(session.id)
    if (batch !== undefined && !session.items.some(active)) {
      this.#batch.delete(session.id)
      this.#finished = [...this.#finished, { at: ++this.#finishedAt, session: session.id, ...batch }].slice(-20)
    }
    this.#changed(session)
  }

  /** Asks ComfyUI how a job stands. Needed for the file names, and when the live connection missed something. */
  async #check(session: Session, item: Item): Promise<void> {
    if (!active(item) || item.promptId === undefined) return
    const promptId = item.promptId
    try {
      const job = await this.#comfy.job(promptId)
      if (!active(item) || item.promptId !== promptId) return
      if (job.state === 'unknown') {
        // Not in the queue nor in the history: right between the two, or gone with a restart.
        const live = this.#live.get(item.id) ?? { previews: 0, missed: 0 }
        this.#live.set(item.id, live)
        if (++live.missed >= 3) this.#finish(session, item, 'failed', 'ComfyUI no longer knows this job. It was probably restarted.')
      } else if (job.state === 'done') {
        const file = job.files.at(0)
        if (file === undefined) { this.#finish(session, item, 'failed', 'The workflow ended without an image.'); return }
        const picture = readPicture(await this.#head(file))
        if (!active(item)) return
        item.file = file
        item.width = picture?.width
        item.height = picture?.height
        this.#finish(session, item, 'done')
      } else if (job.state === 'failed' || job.state === 'cancelled') this.#finish(session, item, job.state, job.error)
      else if (item.status !== job.state && job.state === 'running') {
        item.status = 'running'
        const live = this.#live.get(item.id)
        if (live !== undefined) live.since ??= Date.now()
        this.#revision++
      }
    } catch { /* ComfyUI is away; the next round asks again */ }
  }

  async #head(file: ComfyFile, last = 65535): Promise<Buffer> {
    const response = await this.#comfy.view(file, `bytes=0-${last}`)
    return Buffer.from(await response.arrayBuffer())
  }

  #follow(): void {
    if (this.#timer !== undefined || this.#closed || this.#byPrompt.size === 0) return
    this.#comfy.listen()
    this.#timer = setTimeout(async () => {
      await Promise.all([this.look(), ...[...this.#byPrompt.values()].map(({ session, item }) => this.#check(session, item))])
      this.#timer = undefined
      this.#follow()
    }, POLL_MS)
  }

  /** Waits until these images are no longer being made. */
  async settled(sessionId: string, numbers: number[], signal: AbortSignal): Promise<Item[]> {
    const items = this.#session(sessionId).items.filter((item) => numbers.includes(item.n))
    while (items.some(active)) {
      signal.throwIfAborted()
      await new Promise<void>((resolve) => {
        const wake = (): void => { this.#waiters.delete(wake); signal.removeEventListener('abort', wake); resolve() }
        this.#waiters.add(wake)
        signal.addEventListener('abort', wake)
      })
    }
    return items
  }

  bytes(item: Item): Promise<Buffer> { return this.#comfy.bytes(item.file!) }

  /** Smaller copies cost the chat model a fraction. Nobody waits for them: when ComfyUI is busy, the images come whole. */
  async glances(items: Item[]): Promise<Buffer[]> {
    const idle = await this.#comfy.queue().then((jobs) => jobs.length === 0, () => false)
    return Promise.all(items.map(async (item) => {
      if (idle && pixelsOf(sizeOf(item)) > SMALL * 1024 * 1024 * 1.2) {
        try { return await this.#comfy.bytes(await this.#comfy.once(smaller(await this.#comfy.info(), loadName(item.file!)), SMALLER_MS)) } catch { /* the whole image does as well */ }
      }
      return this.bytes(item)
    }))
  }

  // Telling the chat model

  /** What the user did with buttons, for the model's next request. */
  note(sessionId: string, text: string): void {
    const session = this.#session(sessionId)
    session.news = [...session.news, text].slice(-10)
    this.#changed(session)
  }

  /** Returns undefined when there is nothing the model needs to know. */
  briefing(sessionId: string): { text: string; seen(): void } | undefined {
    const session = this.#sessions.get(sessionId)
    if (session === undefined) return undefined
    const picked = session.picks.flatMap((id) => session.items.find((item) => item.id === id)?.n ?? [])
    const workflow = this.#settings().generateWorkflow || BUILT_IN
    const switched = (this.#usual.get(sessionId) ?? workflow) !== workflow
    const wishes = [wishText(session.wishes), ...this.#chosen(session)].filter(Boolean).join(', ')
    const saved = this.#presets.all.map(({ name, kind, words }) => `"${name}" (${kind}${words === undefined ? '' : `: ${words.slice(0, 80)}`})`).join(', ')
    const learned = (this.#saved.get(sessionId) ?? '') !== saved
    const wished = (this.#wished.get(sessionId) ?? '') !== wishes
    if (session.news.length === 0 && !switched && !wished && !learned && (this.#told.get(sessionId) ?? '') === picked.join()) return undefined
    const change = switched ? [`The user changed the workflow for new images to "${workflow.replace(/^\w+:|\.json$/g, '')}" in the settings.`] : []
    if (wished) change.push(wishes === '' ? 'At the message box nothing special is set for new images any more.' : `The user has set at the message box for new images: ${wishes}. This is applied by itself: leave out width, height, count, models and presets, unless the message asks for something else.`)
    if (learned && saved !== '') change.push(`Saved by the user, to use with "presets" when the message asks for one: ${saved}.`)
    const lines = [...session.news, ...change, picked.length === 0 ? 'No image is picked now.' : `Picked by the user now: ${picked.join(', ')}. "This" or "these" most likely means them.`]
    const told = session.news.length
    return {
      text: `Images in this chat, from the user's own clicks (information, not a request): ${lines.join(' ')}`,
      seen: () => { this.#saved.set(sessionId, saved); this.#wished.set(sessionId, wishes); this.#told.set(sessionId, picked.join()); this.#usual.set(sessionId, workflow); if (told > 0) { session.news = session.news.slice(told); this.#changed(session) } },
    }
  }
  #told = new Map<string, string>()
  #wished = new Map<string, string>()
  #saved = new Map<string, string>()
  /** The workflow for new images, as the model last knew it. */
  #usual = new Map<string, string>()
  /** The model was just told, or used it. */
  knowsWorkflow(sessionId: string): void {
    this.#session(sessionId)
    this.#usual.set(sessionId, this.#settings().generateWorkflow || BUILT_IN)
  }

  /** What the model was last told about writing for a workflow, by chat. */
  #guided = new Map<string, string>()
  /** Notes that the model knows this now. Returns whether it was news. */
  guide(sessionId: string, workflow: string, text: string): boolean {
    const key = `${sessionId} ${workflow}`
    const news = (this.#guided.get(key) ?? '') !== text
    this.#guided.set(key, text)
    return news
  }

  /** The model often names an attached picture instead of giving its path. */
  #attached = new Map<string, Map<string, string>>()
  sawPicture(sessionId: string, name: string, id: string): void {
    const known = this.#attached.get(sessionId) ?? new Map<string, string>()
    this.#attached.set(sessionId, known.set(name, id))
  }
  attached(sessionId: string, name: string): string | undefined { return this.#attached.get(sessionId)?.get(name) }
}

interface Plan { draft?: boolean; presets?: string[]; workflow: ApiWorkflow; recipe?: Recipe; name: string; model?: string; prompt: string; change?: string; from?: Item; /** Size the image will probably have, so its tile has the right shape from the start. */ shape?: [number, number] }
export type { Item, Loaded }
export { optionNames }

/** A missing side follows the workflow's own proportions. */
export function pickSize(request: { width?: number; height?: number }, own: [number, number] | undefined): { width: number; height: number } | undefined {
  const { width, height } = request
  if (width === undefined && height === undefined) return undefined
  const ratio = own === undefined ? 1 : own[0] / own[1]
  return { width: width ?? height! * ratio, height: height ?? width! / ratio }
}

/** An edit is made from another picture, so its recipe alone would not lead to it. */
const canRepeat = (item: Item): boolean => item.recipe !== undefined && !['edit', 'extend', 'cutout', 'repair'].includes(item.kind)

/** What stays true of a picture whose content does not change. */
const kept = (item: Item): Pick<Plan, 'recipe' | 'prompt' | 'presets' | 'model' | 'from'> => ({ recipe: item.recipe, prompt: item.prompt, presets: item.presets, model: item.model, from: item })

const SMALL_WORDS = new Set('a an the of in on at with and or by for from to is are its his her their'.split(' '))
const MADE = { generate: '', source: '', upscale: '-upscaled', variation: '-variation', edit: '-edited', finish: '-finished', extend: '-extended', cutout: '-cutout', repair: '-repaired' }
/** For example "red-bicycle-3-edited.png". */
export function fileName({ prompt, n, kind }: Pick<Item, 'prompt' | 'n' | 'kind'>, mediaType: string): string {
  const words = prompt.toLowerCase().normalize('NFC').split(/[^\p{L}\p{M}\p{N}]+/u).filter((word) => word !== '' && !SMALL_WORDS.has(word))
  return `${words.slice(0, 4).join('-').slice(0, 40) || 'image'}-${n}${MADE[kind]}.${mediaType.slice(6).replace('jpeg', 'jpg')}`
}

/** This shape with as many pixels as the workflow usually makes. */
function shapeSize(shape: Shape | undefined, own: [number, number] | undefined): { width: number; height: number } | undefined {
  if (shape === undefined) return undefined
  const ratio = SHAPES[shape][0] / SHAPES[shape][1]
  const width = Math.sqrt(pixelsOf(own) * ratio)
  return { width, height: width / ratio }
}

/** The model hears about what changes its own call; drafts and the prompt check happen by themselves. */
const wishText = ({ shape, count, model }: Wishes = {}): string => [
  shape === undefined ? '' : SHAPES[shape].join(':'), count === undefined ? '' : count === 1 ? '1 image' : `${count} images`, model === undefined ? '' : `the model ${modelName(model)}`,
].filter(Boolean).join(', ')

/** Every prompt once, in the order of the images. */
const promptsOf = (items: Item[]): string[] => [...new Set(items.map((item) => item.prompt))]

const pixelsOf = (own: [number, number] | undefined): number => (own === undefined ? 1024 * 1024 : own[0] * own[1])
const shapeOf = (size: { width: number; height: number } | undefined): [number, number] | undefined => size && [roundSize(size.width), roundSize(size.height)]
const sizeOf = ({ width, height }: Item): [number, number] | undefined => (width === undefined || height === undefined ? undefined : [width, height])

/** What was once unwanted must not work against a change that asks for it. */
export function without(negative: string | undefined, change: string): string | undefined {
  const words = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []
  const wanted = new Set(words(change))
  return negative?.split(',').filter((part) => !words(part).some((word) => wanted.has(word))).join(',').trim()
}

/** An edited picture keeps its proportions, at about the size the workflow is made for. */
function sameShape({ width, height }: Item, own: [number, number] | undefined): { width: number; height: number } | undefined {
  if (width === undefined || height === undefined) return undefined
  const scale = Math.sqrt(pixelsOf(own) / (width * height))
  return { width: width * scale, height: height * scale }
}

/** Pictures of about a megapixel keep their size when an edit model changes them. Others come out at a megapixel, which is what these models draw. */
function editedSize(item: Item): [number, number] | undefined {
  const own = sizeOf(item)
  if (own === undefined) return undefined
  const pixels = own[0] * own[1]
  if (pixels > 700_000 && pixels < 1_600_000) return own
  const scale = Math.sqrt((1024 * 1024) / pixels)
  return [Math.round(own[0] * scale), Math.round(own[1] * scale)]
}

/** Pixels to shrink a picture to before repainting, when it is much larger than the workflow makes. */
function shrink(item: Item, own: [number, number] | undefined): number | undefined {
  const usual = pixelsOf(own)
  return item.width !== undefined && item.height !== undefined && item.width * item.height > usual * 1.5 ? usual : undefined
}
