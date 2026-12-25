// Finds the places in a workflow that matter for chat (prompt, size, seed, the
// source image) and builds the workflow for one image from them.

import { activeSpecs, choicesOf, inputSpecs, isLink, isRecord, prune } from './graph.ts'
import type { ApiWorkflow, ObjectInfo } from './types.ts'
import type { Area, ModelChoice, PromptStyle, Spot, SpotView, WorkflowKind, WorkflowSetup } from '../wire.ts'

export type SpotRef = [node: string, input: string]

export interface Analysis {
  /** Only what the chosen result needs, so previews of steps in between are not made. */
  workflow: ApiWorkflow
  kind: WorkflowKind
  output: string
  sampler?: string
  prompt?: SpotRef
  negative?: SpotRef
  image?: SpotRef
  /** Every place the source picture goes: other pictures saved in an edit workflow would show up in the result. */
  pictures: SpotRef[]
  /** Every width and height pair that sets the picture size. */
  sizes: { width: SpotRef; height: SpotRef }[]
  size?: [number, number]
  /** Outputs of a node that works the size out; a chosen size takes their place. */
  sizeLinks?: [[string, number], [string, number]]
  seeds: SpotRef[]
  options: SpotRef[]
  model?: SpotRef
  models?: Models
  /** The user's own words for every prompt and every negative prompt. */
  start?: string
  avoid?: string
}

export interface Models { own: string; usual: string; allowed: ModelChoice[] }

export interface Values {
  prompt?: string
  negative?: string
  width?: number
  height?: number
  seed: number
  /** Name of the source picture as a load node takes it. */
  image?: string
  options?: Record<string, unknown>
  model?: string
  /** Small and with fewer steps. */
  draft?: boolean
  /** What saved styles and characters add. */
  words?: string
  loras?: { name: string; strength: number }[]
  /** Pictures of characters, for an edit model that draws them into something new. */
  portraits?: { name: string; picture: string }[]
}

export class WorkflowError extends Error {}

export const spotOf = ([node, input]: SpotRef): Spot => `${node}.${input}`
export function refOf(spot: Spot): SpotRef {
  const at = spot.indexOf('.')
  return [spot.slice(0, at), spot.slice(at + 1)]
}

const PREVIEW_ONLY = new Set(['PreviewImage', 'ImageCompare', 'Image Comparer (rgthree)'])

function specOf(info: ObjectInfo, workflow: ApiWorkflow, [node, input]: SpotRef): unknown[] | undefined {
  const at = workflow[node]
  return at === undefined ? undefined : activeSpecs(info, at).find(([name]) => name === input)?.[1]
}

const optionsOf = (spec: unknown[] | undefined): Record<string, unknown> => (isRecord(spec?.[1]) ? spec[1] : {})

function typeOf(spec: unknown[] | undefined): SpotView['type'] | undefined {
  if (spec === undefined) return undefined
  const opts = optionsOf(spec)
  if (opts.image_upload === true) return 'image'
  if (Array.isArray(spec[0]) || spec[0] === 'COMBO') return 'choice'
  return ({ STRING: 'text', INT: 'number', FLOAT: 'number', BOOLEAN: 'switch' } as Record<string, SpotView['type']>)[String(spec[0])]
}

/** Nodes reachable upstream, nearest first. `skip` stops a branch. */
function upstream(workflow: ApiWorkflow, start: string, skip: (from: string, input: string, to: string) => boolean = () => false): string[] {
  const order = [start]
  const seen = new Set(order)
  for (const id of order) {
    for (const [input, value] of Object.entries(workflow[id]?.inputs ?? {})) {
      if (!isLink(value) || seen.has(value[0]) || workflow[value[0]] === undefined || skip(id, input, value[0])) continue
      seen.add(value[0])
      order.push(value[0])
    }
  }
  return order
}

/** Follows a linked input to the node that holds the plain value, when there is exactly one such value. */
function holder(workflow: ApiWorkflow, info: ObjectInfo, ref: SpotRef, type: SpotView['type']): SpotRef | undefined {
  let at = ref
  for (let hop = 0; hop < 20; hop++) {
    const value = workflow[at[0]]?.inputs[at[1]]
    if (!isLink(value)) return value === undefined ? undefined : at
    const next = value[0]
    const inputs = Object.keys(workflow[next]?.inputs ?? {})
    const fitting = inputs.filter((name) => typeOf(specOf(info, workflow, [next, name])) === type)
    // A node with several values computes something; writing into it would guess.
    if (inputs.length !== 1 || fitting.length !== 1) return undefined
    at = [next, fitting[0]!]
  }
  return undefined
}

const TEXT_NAMES = /^(text|prompt|template|value|string|positive|negative|text_g|t5xxl|clip_l|user_prompt|instruction)$/i
/** Standing instructions for a prompt-writing model, not the prompt itself. */
const INSTRUCTIONS = /^\s*you are an? /i

/** The nearest text box feeding `start`, which is where a person would type the prompt. */
function textBox(workflow: ApiWorkflow, info: ObjectInfo, start: string, side: 'positive' | 'negative' = 'positive'): SpotRef | undefined {
  const order = upstream(workflow, start, (from, input) => {
    const type = specOf(info, workflow, [from, input])?.[0]
    // An emptied side says nothing about the prompt.
    if (/ZeroOut/i.test(workflow[from]!.class_type)) return true
    // One node can take both sides; stay on the one that was asked for.
    if (/negative/i.test(input) !== (side === 'negative') && Object.keys(workflow[from]!.inputs).some((name) => /^negative/i.test(name)) && (type === 'STRING' || /^(positive|negative)$/i.test(input))) return true
    return type === 'IMAGE' || type === 'LATENT' || type === 'MODEL' || type === 'CLIP' || type === 'VAE' || type === 'MASK' || type === 'CONTROL_NET'
  })
  const named: SpotRef[] = []
  const others: SpotRef[] = []
  for (const id of order) {
    const inputs = workflow[id]!.inputs
    const negative = side === 'negative' ? Object.keys(inputs).find((name) => /^negative/i.test(name) && typeof inputs[name] === 'string') : undefined
    if (negative !== undefined) return [id, negative]
    for (const [name, value] of Object.entries(inputs)) {
      if (typeof value !== 'string' || typeOf(specOf(info, workflow, [id, name])) !== 'text') continue
      if (side === 'positive' && /negative/i.test(name)) continue
      if (TEXT_NAMES.test(name)) named.push([id, name])
      else if (optionsOf(specOf(info, workflow, [id, name])).multiline === true) others.push([id, name])
    }
  }
  const all = [...named, ...others]
  return all.find(([id, name]) => !INSTRUCTIONS.test(String(workflow[id]!.inputs[name]))) ?? all[0]
}

const isSampler = (node: ApiWorkflow[string]): boolean =>
  isLink(node.inputs.latent_image) && (isLink(node.inputs.guider) || isLink(node.inputs.positive))

/** Samplers that start from an empty picture or a source picture, not from another sampler. */
function firstSampler(workflow: ApiWorkflow, output: string): string | undefined {
  const samplers = upstream(workflow, output).filter((id) => isSampler(workflow[id]!))
  return samplers.find((id) => !upstream(workflow, (workflow[id]!.inputs.latent_image as [string, number])[0]).some((up) => isSampler(workflow[up]!)))
}

export function outputsOf(workflow: ApiWorkflow, info: ObjectInfo): string[] {
  const depth = new Map<string, number>()
  const takesImages = (id: string): boolean => activeSpecs(info, workflow[id]!).some(([name, spec]) => spec[0] === 'IMAGE' && isLink(workflow[id]!.inputs[name]))
  const ids = Object.keys(workflow).filter((id) => info[workflow[id]!.class_type]?.output_node === true && takesImages(id))
  for (const id of ids) depth.set(id, upstream(workflow, id).length - (PREVIEW_ONLY.has(workflow[id]!.class_type) ? 10_000 : 0))
  return ids.sort((a, b) => depth.get(b)! - depth.get(a)!)
}

export function analyze(full: ApiWorkflow, info: ObjectInfo, setup: WorkflowSetup = {}): Analysis {
  const outputs = outputsOf(full, info)
  const output = setup.output !== undefined && outputs.includes(setup.output) ? setup.output : outputs[0]
  if (output === undefined) throw new WorkflowError('This workflow does not save an image.')
  const kept = new Set(upstream(full, output))
  const workflow: ApiWorkflow = Object.fromEntries(Object.entries(full).filter(([id]) => kept.has(id)))
  const has = (spot: Spot | undefined): SpotRef | undefined => {
    if (spot === undefined) return undefined
    const ref = refOf(spot)
    return workflow[ref[0]]?.inputs[ref[1]] === undefined ? undefined : ref
  }

  const sampler = firstSampler(workflow, output)
  const side = (name: 'positive' | 'negative'): SpotRef | undefined => {
    if (sampler === undefined) return undefined
    const inputs = workflow[sampler]!.inputs
    const at = isLink(inputs.guider) ? inputs.guider[0] : sampler
    const from = workflow[at]!.inputs[name] ?? (name === 'positive' ? workflow[at]!.inputs.conditioning : undefined)
    return isLink(from) ? textBox(workflow, info, from[0], name) : undefined
  }
  // Without a sampler this is a hosted model or a custom node: take the nearest text box.
  const anyBox = (): SpotRef | undefined => {
    for (const id of upstream(workflow, output)) {
      if (id === output) continue
      const box = Object.entries(workflow[id]!.inputs).find(([name, value]) => typeof value === 'string' && /prompt|text/i.test(name) && typeOf(specOf(info, workflow, [id, name])) === 'text')
      if (box !== undefined) return [id, box[0]]
    }
    return undefined
  }
  const prompt = has(setup.prompt) ?? side('positive') ?? (sampler === undefined ? anyBox() : undefined)
  let negative = has(setup.negative) ?? side('negative')
  if (negative !== undefined && prompt !== undefined && spotOf(negative) === spotOf(prompt)) negative = undefined

  const images = Object.keys(workflow).flatMap((id) => activeSpecs(info, workflow[id]!)
    .filter(([name, spec]) => typeOf(spec) === 'image' && typeof workflow[id]!.inputs[name] === 'string')
    .map(([name]): SpotRef => [id, name]))
  const chosen = has(setup.image)
  const image = chosen ?? images[0]
  const pictures = chosen !== undefined ? [chosen] : images.filter(([id]) => info[workflow[id]!.class_type]?.output?.includes('IMAGE') === true || id === image![0])

  const read = (ref: SpotRef): unknown => workflow[ref[0]]!.inputs[ref[1]]
  const pairs = upstream(workflow, sampler ?? output)
    .filter((id) => 'width' in workflow[id]!.inputs && 'height' in workflow[id]!.inputs)
    .map((id) => ({ width: holder(workflow, info, [id, 'width'], 'number'), height: holder(workflow, info, [id, 'height'], 'number') }))
    .filter((pair): pair is { width: SpotRef; height: SpotRef } => pair.width !== undefined && pair.height !== undefined && spotOf(pair.width) !== spotOf(pair.height) && typeof read(pair.width) === 'number' && typeof read(pair.height) === 'number')
  const first = pairs[0]
  const sizes = first === undefined ? [] : pairs.filter((pair) => read(pair.width) === read(first.width) && read(pair.height) === read(first.height))
  const size = first === undefined ? undefined : [Number(read(first.width)), Number(read(first.height))] as [number, number]

  let sizeLinks: Analysis['sizeLinks']
  const latent = sampler === undefined ? undefined : workflow[sampler]!.inputs.latent_image
  if (first === undefined && isLink(latent)) {
    const from = upstream(workflow, latent[0]).map((id) => workflow[id]!.inputs).find((inputs) => isLink(inputs.width) && isLink(inputs.height))
    const [width, height] = [from?.width, from?.height]
    // A size taken from a source picture has to keep following that picture.
    const followsPicture = (id: string): boolean => upstream(workflow, id).some((up) => images.some(([node]) => node === up))
    if (isLink(width) && isLink(height) && !followsPicture(width[0]) && !followsPicture(height[0])) sizeLinks = [width, height]
  }

  const seeds = new Map<Spot, SpotRef>()
  for (const [id, node] of Object.entries(workflow)) {
    // A seed of a text model only rewrites the prompt; leave it alone.
    if (info[node.class_type]?.output?.[0] === 'STRING') continue
    for (const name of Object.keys(node.inputs)) {
      if (!/^(noise_|base_)?seed$/i.test(name)) continue
      const ref = holder(workflow, info, [id, name], 'number')
      if (ref !== undefined) seeds.set(spotOf(ref), ref)
    }
  }

  const model = has(setup.model) ?? findModel(workflow, info, sampler)

  const kind: WorkflowKind = image === undefined ? (prompt === undefined ? 'other' : 'generate') : prompt === undefined ? 'upscale' : 'edit'
  const result: Analysis = { workflow, kind, output, sampler, prompt, negative, image, pictures, sizes, size, sizeLinks, seeds: [...seeds.values()], options: [], model, models: model && modelsOf(workflow, info, model, setup), start: setup.start, avoid: setup.avoid }
  result.options = setup.options !== undefined
    ? setup.options.map(has).filter((ref): ref is SpotRef => ref !== undefined)
    : defaultOptions(result, info)
  return result
}

/** Inputs that lead away from the model. Switches have types of their own and are followed. */
const OTHER_LINES = new Set(['IMAGE', 'LATENT', 'CLIP', 'VAE', 'CONDITIONING', 'MASK', 'CONTROL_NET', 'INT', 'FLOAT', 'BOOLEAN', 'STRING'])

/** The loader at the start of the model line. LoRA loaders and patches take a model and pass it on, so they are stepped over. */
function findModel(workflow: ApiWorkflow, info: ObjectInfo, sampler: string | undefined): SpotRef | undefined {
  if (sampler === undefined) return undefined
  const inputs = workflow[sampler]!.inputs
  const from = isLink(inputs.guider) ? workflow[inputs.guider[0]]?.inputs.model : inputs.model
  if (!isLink(from)) return undefined
  for (const id of upstream(workflow, from[0], (at, name) => OTHER_LINES.has(String(specOf(info, workflow, [at, name])?.[0])))) {
    const specs = activeSpecs(info, workflow[id]!)
    if (info[workflow[id]!.class_type]?.output?.includes('MODEL') !== true || specs.some(([, spec]) => spec[0] === 'MODEL')) continue
    const hit = specs.find(([name, spec]) => /ckpt|unet|model|gguf|diffusion/i.test(name) && typeOf(spec) === 'choice' && typeof workflow[id]!.inputs[name] === 'string')
    if (hit !== undefined) return [id, hit[0]]
  }
  return undefined
}

const modelFiles = (workflow: ApiWorkflow, info: ObjectInfo, ref: SpotRef): string[] =>
  (choicesOf(specOf(info, workflow, ref) ?? []) ?? []).filter((name): name is string => typeof name === 'string' && !FINDER.test(name))

function modelsOf(workflow: ApiWorkflow, info: ObjectInfo, ref: SpotRef, setup: WorkflowSetup): Models {
  const own = String(workflow[ref[0]]!.inputs[ref[1]])
  const files = modelFiles(workflow, info, ref)
  const ticked = (setup.models ?? []).filter(({ name }) => files.includes(name))
  const allowed = ticked.some(({ name }) => name === own) ? ticked : [{ name: own }, ...ticked]
  return { own, usual: allowed.some(({ name }) => name === setup.usualModel) ? setup.usualModel! : own, allowed }
}

/** For the settings page: every file the model input takes. */
export const modelChoices = ({ workflow, model, models }: Analysis, info: ObjectInfo): { own: string; all: string[] } | undefined =>
  model === undefined || models === undefined ? undefined : { own: models.own, all: modelFiles(workflow, info, model) }

const MODEL_FILE = /\.(safetensors|ckpt|pt|pth|bin|gguf|sft|onnx)$/i

/** A model file without its folder and ending, as people say it. */
export const modelName = (file: string): string => file.replace(/^.*[\\/]/, '').replace(/\.(safetensors|ckpt|pt|pth|bin|gguf|sft)$/i, '')

/** Models trained on picture tags, by the names their makers give them. */
const TAGS = /illustrious|noob|animagine|(?<![a-z])(pony|wai(?!t))/i
const SENTENCES = /flux|qwen|z.?image|krea|chroma|hidream|sd3|lumina|hunyuan/i
/** Only a guess from the file and its folder; the user can say otherwise. */
export const styleOf = (file: string | undefined): PromptStyle | undefined =>
  file === undefined ? undefined : TAGS.test(file) ? 'tags' : SENTENCES.test(file) ? 'sentences' : undefined

/** Whether a prompt is a list of short tags rather than sentences. */
export function looksTagged(prompt: string): boolean {
  const pieces = prompt.split(',').map((piece) => piece.trim()).filter(Boolean)
  return pieces.length >= 3 && prompt.trim().split(/\s+/).length / pieces.length <= 3.5
}

/** Two parts of a prompt. A part that is already there is not said twice. */
function joined(first: string | undefined, second: string): string {
  const start = (first ?? '').trim().replace(/[\s,]+$/, '')
  if (start === '' || second.toLowerCase().includes(start.toLowerCase())) return second
  return second.trim() === '' ? start : `${start}, ${second}`
}

/** The model file someone means. Only models the user allowed for this workflow count. */
export function chooseModel({ models }: Analysis, wanted: string | undefined, workflow: string): string | undefined {
  if (wanted === undefined || wanted.trim() === '') return models?.usual
  if (models === undefined) throw new WorkflowError(`The workflow "${workflow}" has no model that can be changed.`)
  const names = models.allowed.map(({ name }) => name)
  const plain = modelName(wanted.trim()).toLowerCase()
  const part = names.filter((name) => modelName(name).toLowerCase().includes(plain))
  const hit = names.find((name) => name === wanted) ?? names.find((name) => modelName(name).toLowerCase() === plain) ?? (part.length === 1 ? part[0] : undefined)
  if (hit === undefined) throw new WorkflowError(`"${wanted}" is not one of the models for "${workflow}". Available: ${names.map(modelName).join(', ')}. The user can allow more under "Set up a workflow" in the plugin settings.`)
  return hit
}

/** Where a number the sampler works with is written, closest to the sampler. */
function nearest(workflow: ApiWorkflow, info: ObjectInfo, sampler: string, name: string): SpotRef | undefined {
  for (const id of upstream(workflow, sampler)) {
    const ref = name in workflow[id]!.inputs ? holder(workflow, info, [id, name], 'number') : undefined
    if (ref !== undefined) return ref
  }
  return undefined
}

/** Steps and guidance are the two settings people adjust most. */
function defaultOptions({ workflow, sampler }: Analysis, info: ObjectInfo): SpotRef[] {
  if (sampler === undefined) return []
  const out: SpotRef[] = []
  for (const name of ['steps', 'cfg', 'guidance']) {
    const ref = nearest(workflow, info, sampler, name)
    if (ref !== undefined) out.push(ref)
  }
  return out
}

/** Names the chat model uses for the extra options. */
export function optionNames({ options }: Analysis, titles: Record<string, string> = {}): Map<string, SpotRef> {
  const out = new Map<string, SpotRef>()
  for (const ref of options) {
    const plain = ref[1] === 'value' && titles[ref[0]] !== undefined ? titles[ref[0]]!.toLowerCase().replace(/\W+/g, '_').replace(/^_|_$/g, '') || ref[1] : ref[1]
    out.set(out.has(plain) ? `${plain}_${ref[0].replace(/\W/g, '_')}` : plain, ref)
  }
  return out
}

/** Every value a person could want to adjust, for the settings page. */
export function spotsOf({ workflow, prompt, negative, model, sizes, seeds }: Analysis, info: ObjectInfo, titles: Record<string, string>): SpotView[] {
  const out: SpotView[] = []
  const own = new Set([prompt, negative, model, ...seeds, ...sizes.flatMap(({ width, height }) => [width, height])].flatMap((ref) => (ref === undefined ? [] : [spotOf(ref)])))
  for (const [id, node] of Object.entries(workflow)) {
    for (const [name, spec] of activeSpecs(info, node)) {
      const type = typeOf(spec)
      const value = node.inputs[name]
      if (type === undefined || value === undefined || isLink(value) || optionsOf(spec).hidden === true) continue
      out.push({ spot: spotOf([id, name]), label: `${titles[id] ?? node.class_type}: ${name}`, type, value, handled: own.has(spotOf([id, name])) || name === 'batch_size' || name === 'filename_prefix' || undefined })
    }
  }
  return out
}

/** Checks one value against what the node accepts, and says what would be accepted. */
export function checkOption(name: string, value: unknown, spec: unknown[] | undefined): unknown {
  const opts = optionsOf(spec)
  switch (typeOf(spec)) {
    case 'number': {
      const number = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : Number.NaN
      const { min, max } = opts as { min?: number; max?: number }
      if (!Number.isFinite(number) || (min !== undefined && number < min) || (max !== undefined && number > max)) throw new WorkflowError(`${name} must be a number${min === undefined ? '' : ` from ${min}`}${max === undefined ? '' : ` to ${max}`}.`)
      return spec?.[0] === 'INT' ? Math.round(number) : number
    }
    case 'choice': {
      const choices = choicesOf(spec!) ?? []
      if (choices.length > 0 && !choices.includes(value)) throw new WorkflowError(`${name} must be one of: ${choices.slice(0, 40).join(', ')}.`)
      return value
    }
    case 'switch':
      if (typeof value !== 'boolean') throw new WorkflowError(`${name} must be true or false.`)
      return value
    default:
      if (typeof value !== 'string') throw new WorkflowError(`${name} must be text.`)
      return value
  }
}

/** Sizes are rounded to a multiple of 16, which image models need. */
export const roundSize = (value: number): number => Math.min(4096, Math.max(64, Math.round(value / 16) * 16))

/** Two fifths of the area is done in well under half the time. Much less, and models draw something else. */
function draftSize(size: [number, number] | undefined): [number, number] | undefined {
  if (size === undefined) return undefined
  const area = size[0] * size[1]
  const scale = Math.min(1, Math.sqrt(Math.max(area * 0.4, 448 * 448) / area))
  return [size[0] * scale, size[1] * scale]
}

/** Puts LoRAs right behind the model, so that everything after it uses them. */
function addLoras(workflow: ApiWorkflow, { model }: Analysis, info: ObjectInfo, loras: NonNullable<Values['loras']>): void {
  let from = model?.[0]
  const makes = from === undefined ? [] : info[workflow[from]!.class_type]?.output ?? []
  const text = makes[1] === 'CLIP'
  const type = text ? 'LoraLoader' : 'LoraLoaderModelOnly'
  if (from === undefined || makes[0] !== 'MODEL' || info[type] === undefined) throw new WorkflowError('This workflow has no place for a LoRA.')
  for (const { name, strength } of loras) {
    const before = from
    const id: string = add(workflow, type, { model: [before, 0], lora_name: name, strength_model: strength, ...(text ? { clip: [before, 1], strength_clip: strength } : {}) })
    for (const [at, node] of Object.entries(workflow)) {
      if (at === id) continue
      for (const [input, value] of Object.entries(node.inputs)) if (isLink(value) && value[0] === before && (value[1] === 0 || (text && value[1] === 1))) node.inputs[input] = [id, value[1]]
    }
    from = id
  }
}

/** The workflow for one image. */
export function fill(analysis: Analysis, values: Values, info: ObjectInfo, titles: Record<string, string> = {}): ApiWorkflow {
  const workflow = structuredClone(analysis.workflow)
  const set = ([node, input]: SpotRef, value: unknown): void => { workflow[node]!.inputs[input] = value }
  if (values.prompt !== undefined) {
    if (analysis.prompt === undefined) throw new WorkflowError('This workflow has no place for a prompt. Choose it in the plugin settings.')
    set(analysis.prompt, joined(analysis.start, joined(values.words, values.prompt)))
  }
  const model = values.model ?? analysis.models?.usual
  if (model !== undefined && analysis.model !== undefined && model !== analysis.models?.own) set(analysis.model, checkOption('model', model, specOf(info, workflow, analysis.model)))
  if (values.loras !== undefined && values.loras.length > 0) addLoras(workflow, analysis, info, values.loras)
  if (analysis.negative !== undefined && (values.negative !== undefined || analysis.avoid !== undefined)) {
    const [node, input] = analysis.negative
    set(analysis.negative, joined(analysis.avoid ?? String(workflow[node]!.inputs[input] ?? ''), values.negative ?? ''))
  }
  if (values.image !== undefined) {
    if (analysis.image === undefined) throw new WorkflowError('This workflow does not load an image.')
    for (const ref of analysis.pictures) set(ref, values.image)
  }
  let size: [number, number] | undefined = values.width !== undefined && values.height !== undefined ? [values.width, values.height] : undefined
  if (values.draft === true) size = draftSize(size ?? analysis.size)
  if (size !== undefined) {
    const [across, down] = size.map(roundSize) as [number, number]
    for (const pair of analysis.sizes) { set(pair.width, across); set(pair.height, down) }
    if (analysis.sizeLinks !== undefined) {
      const [width, height] = analysis.sizeLinks.map((link) => link.join())
      for (const node of Object.values(workflow)) {
        for (const [name, value] of Object.entries(node.inputs)) {
          if (!isLink(value)) continue
          if (value.join() === width) node.inputs[name] = across
          else if (value.join() === height) node.inputs[name] = down
        }
      }
    }
  }
  const names = optionNames(analysis, titles)
  for (const [name, value] of Object.entries(values.options ?? {})) {
    const ref = names.get(name)
    if (ref === undefined) throw new WorkflowError(`This workflow has no option "${name}". ${names.size === 0 ? 'It has no adjustable options.' : `Its options are: ${[...names.keys()].join(', ')}.`}`)
    set(ref, checkOption(name, value, specOf(info, workflow, ref)))
  }
  if (values.draft === true && analysis.sampler !== undefined) {
    const at = nearest(workflow, info, analysis.sampler, 'steps')
    const steps = at === undefined ? undefined : workflow[at[0]]!.inputs[at[1]]
    // A model made for few steps falls apart with fewer.
    if (at !== undefined && typeof steps === 'number' && steps > 12) set(at, Math.round(steps * 0.6))
  }
  for (const [node, input] of analysis.seeds) {
    const max = optionsOf(specOf(info, workflow, [node, input])).max
    set([node, input], typeof max === 'number' ? values.seed % (max + 1) : values.seed)
  }
  // ComfyUI throws previews away when it restarts; a picture in a chat has to stay.
  const last = workflow[analysis.output]!
  if (last.class_type === 'PreviewImage' && info.SaveImage !== undefined) {
    last.class_type = 'SaveImage'
    last.inputs.filename_prefix = ''
  }
  // The folders a workflow saves to are for work done in ComfyUI itself.
  if ('filename_prefix' in last.inputs) last.inputs.filename_prefix = 'dsh-comfy-chat/image'
  // One job makes one image: each gets its own seed, preview and cancel button.
  for (const node of Object.values(workflow)) if (typeof node.inputs.batch_size === 'number') node.inputs.batch_size = 1
  const missing = missingFiles(workflow, info)
  if (missing.length > 0) throw new WorkflowError(`This ComfyUI does not have ${missing.join(', ')}, which the workflow needs.`)
  return workflow
}

/** Model files a workflow names that this ComfyUI does not have. */
export function missingFiles(workflow: ApiWorkflow, info: ObjectInfo): string[] {
  const missing = new Set<string>()
  for (const node of Object.values(workflow)) {
    for (const [name, spec] of activeSpecs(info, node)) {
      const value = node.inputs[name]
      if (typeof value === 'string' && MODEL_FILE.test(value) && choicesOf(spec)?.includes(value) === false) missing.add(value)
    }
  }
  return [...missing]
}

let made = 0
/** Adds a node under an id no saved workflow uses. */
function add(workflow: ApiWorkflow, class_type: string, inputs: Record<string, unknown>): string {
  const id = `dcc${++made}`
  workflow[id] = { class_type, inputs }
  return id
}

export interface Repaint {
  /** Source picture as a load node takes it. With a marked area, its transparent part is the area. */
  image: string
  /** 0 keeps the picture, 1 ignores it. */
  denoise: number
  masked: boolean
  /** Shrink the source to about this many pixels first; big pictures are slow and drift. */
  maxPixels?: number
  /** Work on this part of the picture only, enlarged. Models draw small things badly or not at all. */
  near?: CloseUp
}

export interface CloseUp extends Area { scaledWidth: number; scaledHeight: number }

/** The part of a picture around a mark, in pixels, and the size to work on it. `mark` is in parts of the picture's sides. */
export function closeUp(mark: Area, width: number, height: number, pixels: number): CloseUp | undefined {
  // Along one side: the mark, room to see what is around it, and never narrower than half the other side.
  const room = (part: number, side: number): number => Math.max(part * side * 2, 256)
  let [w, h] = [room(mark.width, width), room(mark.height, height)]
  w = Math.min(width, Math.max(w, h / 2))
  h = Math.min(height, Math.max(h, w / 2))
  ;[w, h] = [Math.floor(w), Math.floor(h)]
  if (w * h > width * height * 0.6) return undefined
  const start = (from: number, part: number, side: number, size: number): number => Math.round(Math.min(side - size, Math.max(0, (from + part / 2) * side - size / 2)))
  const scale = Math.sqrt(pixels / (w * h))
  return { x: start(mark.x, mark.width, width, w), y: start(mark.y, mark.height, height, h), width: w, height: h, scaledWidth: roundSize(w * scale), scaledHeight: roundSize(h * scale) }
}

/** Whether a picture can be fed into this workflow in place of the empty start. */
export function canRepaint(analysis: Analysis): boolean {
  const { workflow, sampler, output } = analysis
  if (sampler === undefined || findVae(workflow, output, sampler) === undefined) return false
  const inputs = workflow[sampler]!.inputs
  if (typeof inputs.denoise === 'number' || isLink(inputs.sigmas)) return true
  return typeof inputs.start_at_step === 'number' && typeof inputs.steps === 'number' && typeof inputs.end_at_step === 'number' && inputs.end_at_step >= inputs.steps
}

/** The VAE that turns this sampler's result into a picture. */
function findVae(workflow: ApiWorkflow, output: string, sampler: string): [string, number] | undefined {
  for (const id of upstream(workflow, output)) {
    const { vae, samples } = workflow[id]!.inputs
    if (isLink(vae) && isLink(samples) && upstream(workflow, samples[0]).includes(sampler)) return vae
  }
  return undefined
}

/** Turns a filled text-to-image workflow into one that starts from a picture. */
export function repaint(analysis: Analysis, filled: ApiWorkflow, how: Repaint): ApiWorkflow {
  const workflow = structuredClone(filled)
  const { sampler, output } = analysis
  const vae = sampler === undefined ? undefined : findVae(workflow, output, sampler)
  if (sampler === undefined || vae === undefined || !canRepaint(analysis)) throw new WorkflowError('This workflow cannot start from a picture.')
  const source = add(workflow, 'LoadImage', { image: how.image })
  let pixels: [string, number] = [source, 0]
  let mask: [string, number] = [source, 1]
  const { near } = how
  if (near !== undefined) {
    const { x, y, width, height } = near
    pixels = [add(workflow, 'ImageScale', { image: [add(workflow, 'ImageCrop', { image: pixels, x, y, width, height }), 0], upscale_method: 'lanczos', width: near.scaledWidth, height: near.scaledHeight, crop: 'disabled' }), 0]
    mask = [add(workflow, 'CropMask', { mask, x, y, width, height }), 0]
  } else if (how.maxPixels !== undefined) {
    pixels = [add(workflow, 'ImageScaleToTotalPixels', { image: pixels, upscale_method: 'lanczos', megapixels: Math.max(0.01, how.maxPixels / (1024 * 1024)), resolution_steps: 16 }), 0]
  }
  let latent: [string, number] = [add(workflow, 'VAEEncode', { pixels, vae }), 0]
  if (how.masked) latent = [add(workflow, 'SetLatentNoiseMask', { samples: latent, mask }), 0]

  const inputs = workflow[sampler]!.inputs
  inputs.latent_image = latent
  if (typeof inputs.denoise === 'number') inputs.denoise = how.denoise
  else if (isLink(inputs.sigmas)) inputs.sigmas = [add(workflow, 'SplitSigmasDenoise', { sigmas: inputs.sigmas, denoise: how.denoise }), 1]
  else {
    inputs.add_noise = 'enable'
    inputs.start_at_step = Math.min(Number(inputs.steps) - 1, Math.round(Number(inputs.steps) * (1 - how.denoise)))
  }
  if (how.masked) keepOutside(workflow, output, [source, 0], mask, near)
  return workflow
}

/**
 * Puts the new picture back over the original through the mark, so everything
 * outside stays exactly as it was. The model alone never guarantees that.
 */
export function keepOutside(workflow: ApiWorkflow, output: string, original: [string, number], mask: [string, number], near?: Area): void {
  const node = workflow[output]!
  const name = Object.keys(node.inputs).find((key) => key === 'images' || key === 'image') ?? Object.keys(node.inputs).find((key) => isLink(node.inputs[key]))
  if (name === undefined || !isLink(node.inputs[name])) return
  // "resize_source" stretches to the whole picture, so a part is brought to its size first.
  const made = near === undefined ? node.inputs[name] : [add(workflow, 'ImageScale', { image: node.inputs[name], upscale_method: 'lanczos', width: near.width, height: near.height, crop: 'disabled' }), 0]
  node.inputs[name] = [add(workflow, 'ImageCompositeMasked', { destination: original, source: made, x: near?.x ?? 0, y: near?.y ?? 0, resize_source: near === undefined, mask }), 0]
}

/** Whether the workflow uses the mark itself. Then picture and mark have to arrive whole. */
export const takesMark = ({ workflow, pictures }: Analysis): boolean =>
  Object.values(workflow).some((node) => Object.values(node.inputs).some((value) => isLink(value) && value[1] === 1 && pictures.some(([id]) => id === value[0])))

/** An edit workflow gets the marked area through its load node; the rest of the picture is put back afterwards. */
export function editWithMark(analysis: Analysis, filled: ApiWorkflow, image: string, near?: CloseUp): ApiWorkflow {
  const workflow = structuredClone(filled)
  const source = add(workflow, 'LoadImage', { image })
  let mask: [string, number] = [source, 1]
  if (near !== undefined) {
    // The model sees only the part around the mark, so it cannot change the wrong thing, and small things get enough pixels.
    const { x, y, width, height, scaledWidth, scaledHeight } = near
    const part: [string, number] = [add(workflow, 'ImageScale', { image: [add(workflow, 'ImageCrop', { image: [source, 0], x, y, width, height }), 0], upscale_method: 'lanczos', width: scaledWidth, height: scaledHeight, crop: 'disabled' }), 0]
    const loaders = new Set(analysis.pictures.map(([id]) => id))
    for (const id of Object.keys(filled)) {
      for (const [name, value] of Object.entries(workflow[id]!.inputs)) if (isLink(value) && value[1] === 0 && loaders.has(value[0])) workflow[id]!.inputs[name] = part
    }
    mask = [add(workflow, 'CropMask', { mask, x, y, width, height }), 0]
  }
  keepOutside(workflow, analysis.output, [source, 0], mask, near)
  return workflow
}

/** Nodes that take any number of pictures, with the names of their places. */
const GROWING: Record<string, { name: (at: number) => string; most: number }> = {
  ReferenceMultiLatent: { name: (at) => `images.image${at}`, most: 9 },
  TextEncodeQwenImageEditPlus: { name: (at) => `image${at + 1}`, most: 3 },
}

/** Gives each picture a place of its own, in this order, or returns nothing if the workflow cannot take so many. */
export function withPictures(analysis: Analysis, filled: ApiWorkflow, pictures: string[]): ApiWorkflow | undefined {
  const workflow = structuredClone(filled)
  if (analysis.pictures.length >= pictures.length) {
    pictures.forEach((picture, at) => { const [node, input] = analysis.pictures[at]!; workflow[node]!.inputs[input] = picture })
    return workflow
  }
  const growing = Object.values(workflow).filter((node) => isLink(node.inputs[GROWING[node.class_type]?.name(0) ?? '']))
  if (growing.length === 0 || growing.some((node) => GROWING[node.class_type]!.most < pictures.length)) return undefined
  const [first] = growing[0]!.inputs[GROWING[growing[0]!.class_type]!.name(0)] as [string, number]
  for (const [at, picture] of pictures.entries()) {
    if (at === 0) continue
    // Prepared the same way as the first one, for example scaled.
    let place = add(workflow, 'LoadImage', { image: picture })
    const before = workflow[first]!
    if (before.class_type !== 'LoadImage' && isLink(before.inputs.image)) place = add(workflow, before.class_type, { ...before.inputs, image: [place, 0] })
    for (const node of growing) node.inputs[GROWING[node.class_type]!.name(at)] = [place, 0]
  }
  return workflow
}

/** Edit models work at sizes of their own. This gives the result exactly the proportions of the picture it came from. */
export function resized(analysis: Analysis, filled: ApiWorkflow, width: number, height: number): ApiWorkflow {
  const workflow = structuredClone(filled)
  const inputs = workflow[analysis.output]!.inputs
  inputs.images = [add(workflow, 'ImageScale', { image: inputs.images, upscale_method: 'lanczos', width, height, crop: 'disabled' }), 0]
  return workflow
}

export interface Extension {
  /** The edit workflow, filled for this step. */
  filled: ApiWorkflow
  room: { left: number; right: number; top: number; bottom: number }
  /** With the new room. */
  width: number
  height: number
}

/** The picture gets more room, which the edit model fills, step by step. The picture itself is put back over each result. */
export function extended({ pictures, output }: Analysis, image: string, steps: Extension[]): ApiWorkflow {
  const workflow: ApiWorkflow = {}
  let before: [string, number] = [add(workflow, 'LoadImage', { image }), 0]
  const loaders = new Set(pictures.map(([id]) => id))
  steps.forEach(({ filled, room, width, height }, at) => {
    const last = at === steps.length - 1
    const named = (id: string): string => (last ? id : `step${at + 1}-${id}`)
    const feathering = Math.min(40, Math.round(Math.min(width, height) / 16))
    const wider = add(workflow, 'ImagePadForOutpaint', { image: before, ...room, feathering })
    for (const [id, node] of Object.entries(structuredClone(filled))) {
      for (const [name, value] of Object.entries(node.inputs)) if (isLink(value)) node.inputs[name] = value[1] === 0 && loaders.has(value[0]) ? [wider, 0] : [named(value[0]), value[1]]
      workflow[named(id)] = node
    }
    const { inputs } = workflow[named(output)]!
    const made = add(workflow, 'ImageScale', { image: inputs.images, upscale_method: 'lanczos', width, height, crop: 'disabled' })
    before = [add(workflow, 'ImageCompositeMasked', { destination: [wider, 0], source: [made, 0], x: 0, y: 0, resize_source: false, mask: [wider, 1] }), 0]
    if (last) inputs.images = before
    else delete workflow[named(output)]
  })
  return workflow
}

/** Where the mark is in the part of the picture around it, in parts of its sides. */
export const within = (mark: Area, near: Area, width: number, height: number): Area =>
  ({ x: (mark.x * width - near.x) / near.width, y: (mark.y * height - near.y) / near.height, width: (mark.width * width) / near.width, height: (mark.height * height) / near.height })

const FIRST_CHECKPOINT = 'CheckpointLoaderSimple'
const listed = (info: ObjectInfo, node: string, input: string): string[] => {
  const spec = inputSpecs(info, node).find(([name]) => name === input)?.[1]
  return (spec === undefined ? [] : choicesOf(spec) ?? []).filter((name): name is string => typeof name === 'string')
}

/** Lies among the checkpoints, but finds things instead of drawing them. */
export const FINDER = /sam.?3/i
export const checkpointFiles = (info: ObjectInfo): string[] => listed(info, FIRST_CHECKPOINT, 'ckpt_name')
export const checkpoints = (info: ObjectInfo): string[] => checkpointFiles(info).filter((file) => !FINDER.test(file))
export const upscalers = (info: ObjectInfo): string[] => listed(info, 'UpscaleModelLoader', 'model_name')

/** The built-in text-to-image workflow, for a ComfyUI with a checkpoint but no saved workflow. */
export function starter(info: ObjectInfo, usual?: string): ApiWorkflow {
  const all = checkpoints(info)
  const checkpoint = usual !== undefined && all.includes(usual) ? usual : all[0]
  if (checkpoint === undefined) throw new WorkflowError('ComfyUI has no checkpoint model for the built-in workflow. Save a working workflow in ComfyUI, or import one, and choose it in the plugin settings.')
  const side = /xl|pony|illustrious|noob|animagine/i.test(checkpoint) ? 1024 : 512
  return {
    1: { class_type: FIRST_CHECKPOINT, inputs: { ckpt_name: checkpoint } },
    2: { class_type: 'CLIPTextEncode', inputs: { text: '', clip: ['1', 1] } },
    3: { class_type: 'CLIPTextEncode', inputs: { text: '', clip: ['1', 1] } },
    4: { class_type: 'EmptyLatentImage', inputs: { width: side, height: side, batch_size: 1 } },
    5: { class_type: 'KSampler', inputs: { model: ['1', 0], seed: 0, steps: 25, cfg: 6.5, sampler_name: 'dpmpp_2m', scheduler: 'karras', positive: ['2', 0], negative: ['3', 0], latent_image: ['4', 0], denoise: 1 } },
    6: { class_type: 'VAEDecode', inputs: { samples: ['5', 0], vae: ['1', 2] } },
    7: { class_type: 'SaveImage', inputs: { images: ['6', 0], filename_prefix: 'dsh-comfy-chat/image' } },
  }
}

/** A copy with about a quarter of a megapixel, enough to see what a picture shows. */
export const smaller = (info: ObjectInfo, image: string): ApiWorkflow => prune({
  1: { class_type: 'LoadImage', inputs: { image } },
  2: { class_type: 'ImageScaleToTotalPixels', inputs: { image: ['1', 0], upscale_method: 'lanczos', megapixels: SMALL, resolution_steps: 1 } },
  3: { class_type: 'PreviewImage', inputs: { images: ['2', 0] } },
}, info)
export const SMALL = 0.25

/** Twice the size, with an upscale model when ComfyUI has one. */
export function upscaler(info: ObjectInfo, image: string, width: number, height: number): ApiWorkflow {
  const model = upscalers(info)[0]
  const workflow: ApiWorkflow = { 1: { class_type: 'LoadImage', inputs: { image } } }
  let pixels: [string, number] = ['1', 0]
  if (model !== undefined) {
    workflow[2] = { class_type: 'UpscaleModelLoader', inputs: { model_name: model } }
    workflow[3] = { class_type: 'ImageUpscaleWithModel', inputs: { upscale_model: ['2', 0], image: pixels } }
    pixels = ['3', 0]
  }
  workflow[4] = { class_type: 'ImageScale', inputs: { image: pixels, upscale_method: 'lanczos', width: width * 2, height: height * 2, crop: 'disabled' } }
  workflow[5] = { class_type: 'SaveImage', inputs: { images: ['4', 0], filename_prefix: 'dsh-comfy-chat/upscaled' } }
  return prune(workflow, info)
}
