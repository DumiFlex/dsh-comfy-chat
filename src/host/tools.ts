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
import { MAX_IMAGES, type ModelChoice, type Settings, type WorkflowKind } from '../wire.ts'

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
export async function readSource(path: string, cwd: string | undefined, attachment: (name: string) => string | undefined = () => undefined): Promise<{ path: string; bytes: Buffer }> {
  const plain = path.trim().replace(/^@/, '')
  const attached = join(process.env.DSH_HOME ?? join(homedir(), '.dsh'), 'attachments')
  const refused = new WorkflowError(`${basename(plain)} cannot be used. Give the path of a picture attached to this chat or inside its folder.`)
  if (!isAbsolute(plain) && cwd === undefined && attachment(basename(plain)) === undefined) throw refused
  let real: string
  try { real = await realpath(resolve(cwd ?? '/', plain)) } catch {
    // DSH keeps attached pictures under their checksum.
    const sum = /^sha256:([0-9a-f]{64})$/.exec(attachment(basename(plain)) ?? '')?.[1]
    const stored = sum === undefined ? undefined : await realpath(join(attached, 'v1', 'objects', sum.slice(0, 2), sum)).catch(() => undefined)
    if (stored === undefined) throw new WorkflowError(`There is no file at ${plain}. For an attached picture, give the full path of its stored copy as written next to it.`)
    real = stored
  }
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

const USES: Record<WorkflowKind, string> = { generate: 'makes new images', edit: 'changes an existing image', upscale: 'works on an existing image without text', other: 'makes images without text' }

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

  /** Names of workflows that can change an image right now. */
  const editors = async (): Promise<string> =>
    (await library.overview()).filter((item) => item.kind === 'edit' && item.problem === undefined).slice(0, 8).map((item) => `"${item.name}"`).join(', ')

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
        prompt: { type: 'string', description: 'What the picture shows: subject, setting, style, light. Write it out in the language image models know best, English, unless the picture must contain other text. To run a workflow with its own saved prompt, leave this out and set "own_prompt".' },
        own_prompt: { type: 'boolean', description: 'Use the prompt saved in the workflow, for example one that fills in wildcards.' },
        negative_prompt: { type: 'string', description: 'What to avoid. Only if the user mentions it.' },
        count: { type: 'integer', minimum: 1, maximum: MAX_IMAGES, description: 'How many versions. Set 1 for "one picture" or "run it once". Leave out only when the user gives no number; then their usual number is made.' },
        width: { type: 'integer', description: 'In pixels. Leave out unless a size or shape is wanted; keep the total near one megapixel.' },
        height: { type: 'integer' },
        seed: { type: 'integer', minimum: 0, description: 'Only to repeat an earlier result.' },
        workflow, options,
        models: { type: 'array', items: { type: 'string' }, maxItems: MAX_IMAGES, description: 'Model names from comfy_workflows. Leave out to use the usual model. Only when the user asks for another model or style, or wants to compare; then "count" is for each model.' },
      },
    },
    output,
    async execute(args, exec) {
      const prompt = args.own_prompt !== true && typeof args.prompt === 'string' && args.prompt.trim() !== '' ? args.prompt : undefined
      if (prompt === undefined && args.own_prompt !== true) throw new WorkflowError('Give a prompt, or set own_prompt to use the one saved in the workflow.')
      // ComfyUI would draw this sentence.
      if (prompt !== undefined && prompt.length < 100 && /\b(own|saved)\b.*\bprompt\b/i.test(prompt)) throw new WorkflowError('This prompt is an instruction, not a picture. To use the prompt saved in the workflow, leave out "prompt" and set own_prompt.')
      studio.knowsWorkflow(sessionIdOf(exec.agent))
      const started = await studio.generate(sessionIdOf(exec.agent), callOf(exec), {
        prompt, negative: args.negative_prompt, count: args.count, width: args.width, height: args.height, seed: args.seed, options: args.options, models: Array.isArray(args.models) ? args.models.map(String) : undefined,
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
        files: { type: 'array', items: { type: 'string' }, description: 'Paths of pictures the user attached (the stored copy named next to the picture) or that are in the chat\'s folder, when they are not numbered images.' },
        change: { type: 'string', description: 'For "edit": what should be different, in English, and what must stay. Name the result, for example "Make the wall blue. Keep the bicycle and the light as they are."' },
        description: { type: 'string', description: 'For "edit": the whole picture as it should look afterwards, written like a prompt for a new image. Leave out what no longer applies.' },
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
        const { path: real, bytes } = await readSource(String(path), typeof cwd === 'string' ? cwd : undefined, (name) => studio.attached(session, name))
        brought.push(await studio.bring(session, real, basename(real), bytes))
      }
      const chosen = Array.isArray(args.images) && args.images.length > 0 || brought.length === 0 ? studio.resolve(session, args.images).map((item) => item.id) : []
      const ids = [...chosen, ...brought]
      if (args.action === 'upscale') return answer(await studio.upscale(session, ids, callOf(exec)), 'Upscaling to', exec)
      if (args.action === 'vary') return answer(await studio.vary(session, ids, args.strength === 'big' ? 'big' : 'small', callOf(exec), args.count ?? 2), 'Started', exec)
      if (args.action !== 'edit') throw new WorkflowError('action must be edit, upscale or vary.')
      if (typeof args.change !== 'string' || args.change.trim() === '') throw new WorkflowError('Say what should change.')
      const id = typeof args.workflow === 'string' && args.workflow !== '' ? (await library.find(args.workflow)).id : undefined
      const known = ids.some((one) => studio.promptOf(session, one) !== '')
      if (id === undefined && settings().editWorkflow === '' && known && await library.editor() === undefined && (typeof args.description !== 'string' || args.description.trim() === '')) {
        const fitting = await editors()
        throw new WorkflowError(`The user has not chosen an edit workflow. ${fitting === '' ? '' : `Workflows that change an image: ${fitting}. If one clearly fits, give its name as "workflow", and tell the user which one you used. `}Otherwise give "description", the whole picture as it should look afterwards.`)
      }
      const started = await studio.edit(session, ids.map((source) => ({ source, change: args.change, description: typeof args.description === 'string' && args.description.trim() !== '' ? args.description : undefined, workflow: id, model: typeof args.model === 'string' ? args.model : undefined, options: args.options })), callOf(exec))
      if (started.note !== undefined) {
        const fitting = await editors()
        started.note += fitting === '' ? ' Only the user can choose one, in the plugin settings.' : ` These could do it: ${fitting}. Offer to try one that fits, by giving its name as "workflow". Only the user can change the plugin settings.`
      }
      return answer(started, 'Started', exec)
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
    async execute(args, exec) {
      const chosen = settings().generateWorkflow || BUILT_IN
      const editor = settings().editWorkflow || await library.editor()
      studio.knowsWorkflow(sessionIdOf(exec.agent))
      if (typeof args.workflow !== 'string' || args.workflow === '') {
        const [all, setups] = [await library.overview(), await library.setups()]
        const lines = all.filter((item) => item.problem === undefined).map((item) => {
          const note = setups[item.id]?.notes?.split('\n')[0]?.slice(0, 160)
          const models = setups[item.id]?.models ?? []
          return `- ${item.name} (${USES[item.kind]}${item.id === chosen ? ', used now for new images' : ''}${item.id === editor ? ', used now for edits' : ''})${note === undefined ? '' : `: ${note}`}${models.length === 0 ? '' : `\n  Models: ${models.map(describeModel).join('; ')}`}`
        })
        const broken = all.filter((item) => item.problem !== undefined).map((item) => `- ${item.name}${item.id === chosen ? ' (chosen by the user for new images)' : ''}: ${item.problem}`)
        return { text: [...lines, ...(broken.length === 0 ? [] : ['Cannot run now, do not use:', ...broken])].join('\n') }
      }
      const loaded = await library.load(args.workflow)
      const { analysis, titles, setup, name } = loaded
      const saved = analysis.prompt === undefined ? undefined : analysis.workflow[analysis.prompt[0]]!.inputs[analysis.prompt[1]] as string | undefined
      const adjustable = [...optionNames(analysis, titles)].map(([key, [node, input]]) => `${key} = ${JSON.stringify(analysis.workflow[node]!.inputs[input])}`)
      return { text: [
        `${name}: ${USES[analysis.kind]}.`,
        saved === undefined || saved.trim() === '' ? '' : `Its own prompt: ${JSON.stringify(saved.slice(0, 1500))}. Set own_prompt to use it as it is${/\$\w/.test(saved) ? ', or write one with the same $names, which the workflow fills in' : ''}.`,
        analysis.size === undefined ? '' : `Usual size: ${analysis.size.join(' x ')}.`,
        adjustable.length === 0 ? 'No extra options.' : `Options and their usual values: ${adjustable.join('; ')}.`,
        analysis.models === undefined ? '' : `Models: ${analysis.models.allowed.map((one) => `${describeModel(one)}${one.name === analysis.models!.usual ? ' [usual]' : ''}`).join('; ')}.`,
        setup.notes === undefined ? '' : `Notes from the user:\n${setup.notes}`,
      ].filter(Boolean).join('\n') }
    },
  }]
}
