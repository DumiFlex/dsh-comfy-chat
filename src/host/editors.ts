// Built-in workflows for edit models. Each is offered only when this ComfyUI
// has every file and node it needs, so nothing is assumed and nothing downloaded.

import { choicesOf, inputSpecs } from './graph.ts'
import type { ApiWorkflow, ObjectInfo } from './types.ts'
import { fill, roundSize, withPictures, WorkflowError, type Analysis, type Values } from './workflow.ts'
import type { Area } from '../wire.ts'

export interface Editor { id: string; name: string; workflow: ApiWorkflow }

/** The first file that fits, the well-tested one if it is there. */
function pick(info: ObjectInfo, [node, input]: [string, string], best: string, fits: RegExp, not?: RegExp): string | undefined {
  const spec = inputSpecs(info, node).find(([name]) => name === input)?.[1]
  const files = (spec === undefined ? [] : choicesOf(spec) ?? []).filter((file): file is string => typeof file === 'string')
  return files.find((file) => file.replace(/^.*[\\/]/, '') === best) ?? files.find((file) => fits.test(file) && not?.test(file) !== true)
}

const UNET: [string, string] = ['UNETLoader', 'unet_name']
const CLIP: [string, string] = ['CLIPLoader', 'clip_name']
const VAE: [string, string] = ['VAELoader', 'vae_name']
const LORA: [string, string] = ['LoraLoaderModelOnly', 'lora_name']

/** Both models work at about one megapixel. Sides that are multiples of 16 keep the picture from shifting. */
const source = (): ApiWorkflow => ({
  1: { class_type: 'LoadImage', inputs: { image: '' } },
  2: { class_type: 'ImageScaleToTotalPixels', inputs: { image: ['1', 0], upscale_method: 'lanczos', megapixels: 1, resolution_steps: 16 } },
})
const result = (samples: [string, number], vae: [string, number]): ApiWorkflow => ({
  20: { class_type: 'VAEDecode', inputs: { samples, vae } },
  21: { class_type: 'SaveImage', inputs: { images: ['20', 0], filename_prefix: 'dsh-comfy-chat/image' } },
})

/** The distilled model. The "base" one needs other settings and three times the steps. */
function flux3Klein(info: ObjectInfo): ApiWorkflow | undefined {
  const unet = pick(info, UNET, 'flux3-image-klein-int8-convrot.safetensors', /flux.?3.*klein/i, /base/i)
  const clip = pick(info, CLIP, 'qwen3vl_4b_int8_convrot.safetensors', /qwen.?3.?vl.*4b/i)
  const vae = pick(info, VAE, 'flux2-vae.safetensors', /flux.?2.*vae/i)
  if (unet === undefined || clip === undefined || vae === undefined) return undefined
  return {
    ...source(),
    3: { class_type: 'UNETLoader', inputs: { unet_name: unet, weight_dtype: 'default' } },
    4: { class_type: 'CLIPLoader', inputs: { clip_name: clip, type: 'flux3', device: 'default' } },
    5: { class_type: 'VAELoader', inputs: { vae_name: vae } },
    6: { class_type: 'CLIPTextEncode', inputs: { text: '', clip: ['4', 0] } },
    7: { class_type: 'ConditioningZeroOut', inputs: { conditioning: ['6', 0] } },
    8: { class_type: 'ReferenceMultiLatent', inputs: { positive: ['6', 0], negative: ['7', 0], vae: ['5', 0], resolution: 'keep resolution', 'images.image0': ['2', 0] } },
    9: { class_type: 'KSampler', inputs: { model: ['3', 0], seed: 0, steps: 16, cfg: 1, sampler_name: 'euler', scheduler: 'simple', positive: ['8', 0], negative: ['8', 1], latent_image: ['8', 2], denoise: 1 } },
    ...result(['9', 0], ['5', 0]),
  }
}

/** With the Lightning LoRA it needs 4 steps, without it 20. */
function qwenEdit(info: ObjectInfo): ApiWorkflow | undefined {
  const unet = pick(info, UNET, 'qwen_image_edit_2511_fp8mixed.safetensors', /qwen.?image.?edit.?2511/i, /lightning|rapid/i)
  const clip = pick(info, CLIP, 'qwen_2.5_vl_7b_fp8_scaled.safetensors', /qwen.?2\.?5.?vl.*7b/i, /mmproj/i)
  const vae = pick(info, VAE, 'qwen_image_vae.safetensors', /qwen.?image.*vae/i)
  if (unet === undefined || clip === undefined || vae === undefined) return undefined
  const fast = pick(info, LORA, 'Qwen-Image-Edit-2511-Lightning-4steps-V1.0-bf16.safetensors', /qwen.?image.?edit.?2511.*lightning.*4.?step/i)
  const text = (prompt: string): ApiWorkflow[string] => ({ class_type: 'TextEncodeQwenImageEditPlus', inputs: { prompt, clip: ['4', 0], vae: ['5', 0], image1: ['2', 0] } })
  const placed = (conditioning: string): ApiWorkflow[string] => ({ class_type: 'FluxKontextMultiReferenceLatentMethod', inputs: { conditioning: [conditioning, 0], reference_latents_method: 'index_timestep_zero' } })
  return {
    ...source(),
    3: { class_type: 'UNETLoader', inputs: { unet_name: unet, weight_dtype: 'default' } },
    4: { class_type: 'CLIPLoader', inputs: { clip_name: clip, type: 'qwen_image', device: 'default' } },
    5: { class_type: 'VAELoader', inputs: { vae_name: vae } },
    6: text(''),
    7: text(''),
    8: placed('6'),
    9: placed('7'),
    10: { class_type: 'ModelSamplingAuraFlow', inputs: { model: ['3', 0], shift: 3.1 } },
    11: { class_type: 'CFGNorm', inputs: { model: ['10', 0], strength: 1 } },
    ...(fast === undefined ? {} : { 12: { class_type: 'LoraLoaderModelOnly', inputs: { model: ['11', 0], lora_name: fast, strength_model: 1 } } }),
    13: { class_type: 'VAEEncode', inputs: { pixels: ['2', 0], vae: ['5', 0] } },
    14: { class_type: 'KSampler', inputs: { model: [fast === undefined ? '11' : '12', 0], seed: 0, steps: fast === undefined ? 20 : 4, cfg: fast === undefined ? 4 : 1, sampler_name: 'euler', scheduler: 'simple', positive: ['8', 0], negative: ['9', 0], latent_image: ['13', 0], denoise: 1 } },
    ...result(['14', 0], ['5', 0]),
  }
}

const KNOWN: [id: string, name: string, build: (info: ObjectInfo) => ApiWorkflow | undefined][] = [
  ['edit:flux3-klein', 'FLUX 3 Klein', flux3Klein],
  ['edit:qwen-2511', 'Qwen Image Edit 2511', qwenEdit],
]

/** A value the loader does not list yet means ComfyUI is too old for the model. */
const runs = (workflow: ApiWorkflow, info: ObjectInfo): boolean => Object.values(workflow).every((node) => {
  if (info[node.class_type] === undefined) return false
  const types = node.class_type === 'CLIPLoader' ? inputSpecs(info, 'CLIPLoader').find(([name]) => name === 'type')?.[1] : undefined
  return types === undefined || choicesOf(types)?.includes(node.inputs.type) !== false
})

/** The edit models this ComfyUI can use right now, best first. */
export const editors = (info: ObjectInfo): Editor[] => KNOWN.flatMap(([id, name, build]) => {
  const workflow = build(info)
  return workflow !== undefined && runs(workflow, info) ? [{ id, name, workflow }] : []
})
export const isEditor = (id: string): boolean => KNOWN.some(([one]) => one === id)

const INSET = 0.12

/** The request for a marked area. FLUX 3 is trained on boxes: [top, left, bottom, right] in thousandths, written behind the prompt as its layout nodes do. */
export function markedPrompt(id: string, change: string, add: boolean, { x, y, width, height }: Area): string {
  const wish = change.trim().replace(/[.!]+$/, '')
  if (id !== 'edit:flux3-klein') return add ? `Add this to the picture: ${wish}.` : change
  // New things fill the box to its border, where the mark is soft and would fade them out, so they get a smaller one.
  // Anything that is there already needs the whole box, or parts of it stay. At the picture's own edges nothing fades.
  const inset = add ? INSET : 0
  const edge = (at: number, inwards: number): number => Math.min(1000, Math.max(0, Math.round((at < 0.01 || at > 0.99 ? at : at + inwards * inset) * 1000)))
  const bbox = [edge(y, height), edge(x, width), edge(y + height, -height), edge(x + width, -width)]
  const what = add
    ? `Add something new to <ref_image_0>, only inside the box <obj_1>: ${wish}. It fits completely inside <obj_1>, with matching light, shadows and style.`
    : `Edit <ref_image_0> only inside the box <obj_1>: ${wish}. Match the light, shadows and style.`
  return `${what} Keep all other parts of the image completely unchanged. ${JSON.stringify([{ id: 'obj_1', bbox, desc: change.trim() }])}`
}

/** People and chat models say "image 3" as the chat numbers them. An edit model only knows the order it gets them in. */
export function pointed(id: string, change: string, numbers: number[]): string {
  const place = (at: number): string => (id === 'edit:flux3-klein' ? `<ref_image_${at}>` : `image ${at + 1}`)
  const ordered = change.replace(/\b(?:the )?(first|second|third|fourth) (?:image|picture|photo)\b/gi, (whole, word: string) => {
    const at = ['first', 'second', 'third', 'fourth'].indexOf(word.toLowerCase())
    return at < numbers.length ? place(at) : whole
  })
  // Both ways of pointing in one sentence would point twice.
  if (ordered !== change) return ordered
  return change.replace(/(?:\b(?:image|picture|photo|bild|foto|imagen|imagem)|изображени\p{L}*|画像|写真|图片|图像|图|図)\s*#?(\d+)(?!\d)/giu, (whole, n: string) => {
    const at = numbers.indexOf(Number(n))
    return at < 0 ? whole : place(at)
  })
}

/** What an empty picture for this model is made with. */
const BLANK: Record<string, string> = { 'edit:flux3-klein': 'EmptyFlux2LatentImage', 'edit:qwen-2511': 'EmptySD3LatentImage' }

/** The job for one image from everything that is known about it. With portraits an edit model draws those characters into a new picture. */
export function jobOf({ id, analysis, info, titles }: { id: string; analysis: Analysis; info: ObjectInfo; titles: Record<string, string> }, values: Values): ApiWorkflow {
  const { portraits, width, height } = values
  if (portraits === undefined || portraits.length === 0) return fill(analysis, values, info, titles)
  const place = (at: number): string => (id === 'edit:flux3-klein' ? `<ref_image_${at}>` : `image ${at + 1}`)
  const cast = portraits.map(({ name }, at) => `${name} is the character in ${place(at)}.`).join(' ')
  const filled = fill(analysis, { ...values, prompt: values.prompt, image: portraits[0]!.picture }, info, titles)
  const text = filled[analysis.prompt![0]]!.inputs
  text[analysis.prompt![1]] = `${cast} Draw a completely new picture with the same face, hair and clothes: ${String(text[analysis.prompt![1]])}`
  const workflow = withPictures(analysis, filled, portraits.map(({ picture }) => picture))
  if (workflow === undefined) throw new WorkflowError(`At most 3 characters at a time.`)
  const blank = BLANK[id]
  if (blank !== undefined && info[blank] !== undefined && width !== undefined && height !== undefined) {
    workflow.blank = { class_type: blank, inputs: { width: roundSize(width), height: roundSize(height), batch_size: 1 } }
    workflow[analysis.sampler!]!.inputs.latent_image = ['blank', 0]
  }
  return workflow
}

export const EDITOR_NAMES = KNOWN.map(([, name]) => name).join(' or ')
