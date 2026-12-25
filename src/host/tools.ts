// What the chat model can do. Jobs start and the reply goes on: the images show
// up in the chat by themselves, so no model time is spent waiting.

import { readFile, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, isAbsolute, join, relative, resolve } from 'node:path'
import type { Attachment, Attachments, Content, Execution, Tool } from './dsh.ts'
import { sessionIdOf } from './dsh.ts'
import { readPicture } from './files.ts'
import { BUILT_IN, type Library } from './library.ts'
import { type Item, type Started, type Studio } from './studio.ts'
import { modelName, optionNames, WorkflowError } from './workflow.ts'
import { MAX_IMAGES, type ModelChoice, type Settings } from '../wire.ts'

export interface ToolContext { studio: Studio; library: Library; settings(): Settings; attachments(): Attachments | undefined }

interface Result { text: string; images?: Attachment[] }

const MAX_SOURCE_BYTES = 50 * 1024 * 1024
const WAIT_MS = 10 * 60_000

const output: Tool['output'] = {
  schema: {
    type: 'object',
    properties: { text: { type: 'string' }, images: { type: 'array', items: { type: 'object', additionalProperties: true } } },
    required: ['text'],
  },
  render: (_args, value: Result): Content[] => [{ type: 'text', text: value.text }, ...(value.images ?? []).map((attachment): Content => ({ type: 'image', attachment }))],
}

const list = (numbers: number[]): string => {
  const run = numbers.length > 2 && numbers.every((n, i) => i === 0 || n === numbers[i - 1]! + 1)
  return `${numbers.length === 1 ? 'image' : 'images'} ${run ? `${numbers[0]} to ${numbers.at(-1)}` : numbers.join(', ')}`
}

/** Reads a picture from the chat's folder or from the pictures attached in DSH, and from nowhere else. */
export async function readSource(path: string, cwd: string | undefined): Promise<{ path: string; bytes: Buffer }> {
  const plain = path.trim().replace(/^@/, '')
  const attached = join(process.env.DSH_HOME ?? join(homedir(), '.dsh'), 'attachments')
  const refused = new WorkflowError(`${basename(plain)} cannot be used. Give the path of a picture attached to this chat or inside its folder.`)
  if (!isAbsolute(plain) && cwd === undefined) throw refused
  let real: string
  try { real = await realpath(resolve(cwd ?? '/', plain)) } catch { throw new WorkflowError(`There is no file at ${plain}.`) }
  const inside = async (root: string | undefined): Promise<boolean> => {
    if (root === undefined) return false
    const way = relative(await realpath(root).catch(() => root), real)
    return way !== '' && !way.startsWith('..') && !isAbsolute(way)
  }
  if (!await inside(cwd) && !await inside(attached)) throw refused
  const info = await stat(real)
  if (!info.isFile() || info.size > MAX_SOURCE_BYTES) throw refused
  const bytes = await readFile(real)
  if (readPicture(bytes) === undefined) throw new WorkflowError(`${basename(plain)} is not a PNG, JPEG, WebP or GIF picture.`)
  return { path: real, bytes }
}

const describeModel = ({ name, note }: ModelChoice): string => `${modelName(name)}${note === undefined ? '' : ` (${note})`}`

export function makeTools({ studio, library, settings, attachments }: ToolContext): Tool[] {
  const callOf = (exec: Execution): string => String(exec.rootCallId ?? exec.callId)

  const show = async (items: Item[]): Promise<{ images: Attachment[]; problem?: string }> => {
    const store = attachments()
    if (store === undefined) return { images: [], problem: 'This DSH cannot pass images to you.' }
    const images: Attachment[] = []
    for (const item of items) {
      const data = await studio.bytes(item)
      images.push(await store.saveImage({ data, mediaType: readPicture(data)?.mediaType ?? 'image/png', name: `image-${item.n}` }))
    }
    // A plain copy: tool results must be simple data.
    return { images: JSON.parse(JSON.stringify(images)) as Attachment[] }
  }

  const answer = async (started: Started, verb: string, exec: Execution): Promise<Result> => {
    const note = started.note === undefined ? '' : ` ${started.note}`
    const what = `${verb} ${list(started.numbers)}.${note}`
    if (settings().showImagesToModel !== 'always') {
      return { text: `${what} They appear under your reply as they finish, and the user can pick them there. You have not seen them: do not describe how they look, do not wait or check, and do not paste links. Reply in one short sentence.` }
    }
    const limit = AbortSignal.timeout(WAIT_MS)
    let items: Item[]
    try { items = await studio.settled(sessionIdOf(exec.agent), started.numbers, AbortSignal.any([exec.signal, limit])) } catch (error) {
      if (!limit.aborted || exec.signal.aborted) throw error
      return { text: `${what} They are still being made. The user sees them appear under your reply; you can see them later with comfy_look.` }
    }
    const done = items.filter((item) => item.status === 'done')
    const lost = items.filter((item) => item.status !== 'done').map((item) => `Image ${item.n} ${item.status}${item.error === undefined ? '' : `: ${item.error}`}.`)
    const { images, problem } = await show(done)
    return { text: [what, ...lost, problem ?? (done.length > 0 ? `Attached in order: ${list(done.map((item) => item.n))}. The user already sees them under your reply.` : '')].filter(Boolean).join(' '), images }
  }

  const options = { type: 'object', additionalProperties: true, description: 'Extra settings of the workflow by name, as listed by comfy_workflows. Leave out unless the user asks for something they control.' }
  const workflow = { type: 'string', description: 'Workflow name from comfy_workflows. Leave out to use the one the user chose.' }
  const model = { type: 'string', description: 'Model name from comfy_workflows. Leave out unless the user asks for another model or style.' }
  const numbers = { type: 'array', items: { type: 'integer' }, description: 'Image numbers as shown in the chat. Leave out to use the images the user picked.' }

  return [{
    name: 'comfy_generate',
    description: 'Make new images from a description with the user\'s ComfyUI. Use it whenever the user asks for a picture. Several images of one description are made by "count", and several models by "models", not by several calls. For changes to an existing image use comfy_edit.',
    host: 'independent',
    parameters: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'What the picture shows: subject, setting, style, light. Write it out in the language image models know best, English, unless the picture must contain other text.' },
        negative_prompt: { type: 'string', description: 'What to avoid. Only if the user mentions it.' },
        count: { type: 'integer', minimum: 1, maximum: MAX_IMAGES, description: 'How many versions. Leave out for the user\'s usual number.' },
        width: { type: 'integer', description: 'In pixels. Leave out unless a size or shape is wanted; keep the total near one megapixel.' },
        height: { type: 'integer' },
        seed: { type: 'integer', minimum: 0, description: 'Only to repeat an earlier result.' },
        workflow, options,
        models: { type: 'array', items: { type: 'string' }, maxItems: MAX_IMAGES, description: 'Model names from comfy_workflows. Leave out to use the usual model. Only when the user asks for another model or style, or wants to compare; then "count" is for each model.' },
      },
      required: ['prompt'],
    },
    output,
    async execute(args, exec) {
      if (typeof args.prompt !== 'string' || args.prompt.trim() === '') throw new WorkflowError('Give a prompt.')
      const started = await studio.generate(sessionIdOf(exec.agent), callOf(exec), {
        prompt: args.prompt, negative: args.negative_prompt, count: args.count, width: args.width, height: args.height, seed: args.seed, options: args.options, models: Array.isArray(args.models) ? args.models.map(String) : undefined,
        workflow: typeof args.workflow === 'string' && args.workflow !== '' ? (await library.find(args.workflow)).id : undefined,
      })
      return answer(started, 'Started', exec)
    },
  }, {
    name: 'comfy_edit',
    description: 'Work on existing images: change something in them ("edit"), make them larger ("upscale"), or make similar ones ("vary"). Works on images from this chat by number, on the images the user picked, and on pictures the user attached.',
    host: 'independent',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['edit', 'upscale', 'vary'] },
        images: numbers,
        files: { type: 'array', items: { type: 'string' }, description: 'Paths of pictures the user attached or that are in the chat\'s folder, when they are not numbered images.' },
        change: { type: 'string', description: 'For "edit": what should be different, in English. Name the result, for example "the same scene at night under a full moon".' },
        strength: { type: 'string', enum: ['small', 'big'], description: 'For "vary": how different the new ones may be. Default small.' },
        count: { type: 'integer', minimum: 1, maximum: MAX_IMAGES, description: 'For "vary": how many of each. Default 2.' },
        workflow, options, model,
      },
      required: ['action'],
    },
    output,
    async execute(args, exec) {
      const session = sessionIdOf(exec.agent)
      const cwd = exec.agent?.session.header?.cwd
      const brought: string[] = []
      for (const path of Array.isArray(args.files) ? args.files : []) {
        const { path: real, bytes } = await readSource(String(path), typeof cwd === 'string' ? cwd : undefined)
        brought.push(await studio.bring(session, real, basename(real), bytes))
      }
      const chosen = Array.isArray(args.images) && args.images.length > 0 || brought.length === 0 ? studio.resolve(session, args.images).map((item) => item.id) : []
      const ids = [...chosen, ...brought]
      if (args.action === 'upscale') return answer(await studio.upscale(session, ids, callOf(exec)), 'Upscaling to', exec)
      if (args.action === 'vary') return answer(await studio.vary(session, ids, args.strength === 'big' ? 'big' : 'small', callOf(exec), args.count ?? 2), 'Started', exec)
      if (args.action !== 'edit') throw new WorkflowError('action must be edit, upscale or vary.')
      if (typeof args.change !== 'string' || args.change.trim() === '') throw new WorkflowError('Say what should change.')
      const id = typeof args.workflow === 'string' && args.workflow !== '' ? (await library.find(args.workflow)).id : undefined
      return answer(await studio.edit(session, ids.map((source) => ({ source, change: args.change, workflow: id, model: typeof args.model === 'string' ? args.model : undefined, options: args.options })), callOf(exec)), 'Started', exec)
    },
  }, {
    name: 'comfy_look',
    description: 'See finished images from this chat with your own eyes. Each one costs context, so use it only when the user asks for your opinion, or when you must see an image to answer.',
    host: 'independent',
    parameters: { type: 'object', properties: { images: numbers } },
    output,
    async execute(args, exec) {
      if (settings().showImagesToModel === 'never') throw new WorkflowError('The user has turned off showing images to you. Ask them to describe the image instead.')
      const items = studio.resolve(sessionIdOf(exec.agent), args.images).slice(0, 8)
      const { images, problem } = await show(items)
      return { text: problem ?? `${list(items.map((item) => item.n))}, in order.`, images }
    },
  }, {
    name: 'comfy_workflows',
    description: 'List the user\'s ComfyUI workflows and their models, or show what one of them can adjust. Only needed when the user wants another model, style or setting than usual.',
    host: 'independent',
    parameters: { type: 'object', properties: { workflow: { type: 'string', description: 'Name of one workflow, to see its settings and notes.' } } },
    output,
    async execute(args) {
      const chosen = settings().generateWorkflow || BUILT_IN
      if (typeof args.workflow !== 'string' || args.workflow === '') {
        const [all, setups] = [await library.list(), await library.setups()]
        const lines = all.slice(0, 100).map((item) => {
          const note = setups[item.id]?.notes?.split('\n')[0]?.slice(0, 160)
          const models = setups[item.id]?.models ?? []
          return `- ${item.name}${item.id === chosen ? ' (used now for new images)' : ''}${note === undefined ? '' : `: ${note}`}${models.length === 0 ? '' : `\n  Models: ${models.map(describeModel).join('; ')}`}`
        })
        return { text: lines.join('\n') }
      }
      const loaded = await library.load(args.workflow)
      const { analysis, titles, setup, name } = loaded
      const uses = { generate: 'makes new images', edit: 'changes an existing image', upscale: 'works on an existing image without text', other: 'makes images without text' }[analysis.kind]
      const adjustable = [...optionNames(analysis, titles)].map(([key, [node, input]]) => `${key} = ${JSON.stringify(analysis.workflow[node]!.inputs[input])}`)
      return { text: [
        `${name}: ${uses}.`,
        analysis.size === undefined ? '' : `Usual size: ${analysis.size.join(' x ')}.`,
        adjustable.length === 0 ? 'No extra options.' : `Options and their usual values: ${adjustable.join('; ')}.`,
        analysis.models === undefined ? '' : `Models: ${analysis.models.allowed.map((one) => `${describeModel(one)}${one.name === analysis.models!.usual ? ' [usual]' : ''}`).join('; ')}.`,
        setup.notes === undefined ? '' : `Notes from the user:\n${setup.notes}`,
      ].filter(Boolean).join('\n') }
    },
  }]
}
