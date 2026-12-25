// Small jobs around a picture that need no words from the user: finding a thing
// in it, cutting out its background, giving it more room. Each is offered only
// when this ComfyUI has what it needs.

import { choicesOf, inputSpecs } from './graph.ts'
import type { ApiWorkflow, ObjectInfo } from './types.ts'
import { FINDER, checkpointFiles, WorkflowError } from './workflow.ts'
import type { Side } from '../wire.ts'

const has = (info: ObjectInfo, ...nodes: string[]): boolean => nodes.every((node) => info[node] !== undefined)

/** SAM 3, which finds what a word names or what is at a point. */
export const finder = (info: ObjectInfo): string | undefined =>
  has(info, 'SAM3_Detect', 'GrowMask', 'MaskToImage', 'PreviewImage') ? checkpointFiles(info).find((file) => FINDER.test(file)) : undefined

export const backgroundModel = (info: ObjectInfo): string | undefined => {
  if (!has(info, 'RemoveBackground', 'InvertMask', 'JoinImageWithAlpha')) return undefined
  const spec = inputSpecs(info, 'LoadBackgroundRemovalModel').find(([name]) => name === 'bg_removal_name')?.[1]
  return (spec === undefined ? [] : choicesOf(spec) ?? []).find((file): file is string => typeof file === 'string')
}

export const canExtend = (info: ObjectInfo): boolean => has(info, 'ImagePadForOutpaint', 'ImageCompositeMasked')

export type Wanted = { words: string } | { /** In parts of the picture's sides. */ point: [number, number] }

/** A picture that is white where the thing is. It reaches a little further, because edges cut close to a thing leave a rim of it. */
export function finding(info: ObjectInfo, image: string, width: number, height: number, wanted: Wanted): ApiWorkflow {
  const model = finder(info)
  if (model === undefined) throw new WorkflowError('Finding things needs the SAM 3 model in the checkpoints folder of ComfyUI.')
  const detect: Record<string, unknown> = { model: ['2', 0], image: ['1', 0], threshold: 0.5, refine_iterations: 2, individual_masks: false }
  const workflow: ApiWorkflow = {
    1: { class_type: 'LoadImage', inputs: { image } },
    2: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: model } },
  }
  if ('words' in wanted) {
    workflow[3] = { class_type: 'CLIPTextEncode', inputs: { text: wanted.words, clip: ['2', 1] } }
    detect.conditioning = ['3', 0]
  } else {
    const [x, y] = [Math.round(wanted.point[0] * width), Math.round(wanted.point[1] * height)]
    detect.positive_coords = JSON.stringify([{ x, y }])
  }
  return {
    ...workflow,
    4: { class_type: 'SAM3_Detect', inputs: detect },
    5: { class_type: 'GrowMask', inputs: { mask: ['4', 0], expand: Math.max(2, Math.round(Math.max(width, height) * 0.01)), tapered_corners: true } },
    6: { class_type: 'MaskToImage', inputs: { mask: ['5', 0] } },
    7: { class_type: 'PreviewImage', inputs: { images: ['6', 0] } },
  }
}

export function cutting(info: ObjectInfo, image: string): ApiWorkflow {
  const model = backgroundModel(info)
  if (model === undefined) throw new WorkflowError('Removing the background needs a model such as BiRefNet in the background_removal folder of ComfyUI.')
  return {
    1: { class_type: 'LoadImage', inputs: { image } },
    2: { class_type: 'LoadBackgroundRemovalModel', inputs: { bg_removal_name: model } },
    3: { class_type: 'RemoveBackground', inputs: { bg_removal_model: ['2', 0], image: ['1', 0] } },
    4: { class_type: 'InvertMask', inputs: { mask: ['3', 0] } },
    5: { class_type: 'JoinImageWithAlpha', inputs: { image: ['1', 0], alpha: ['4', 0] } },
    6: { class_type: 'SaveImage', inputs: { images: ['5', 0], filename_prefix: 'dsh-comfy-chat/cutout' } },
  }
}

/** How much is added on each side, in pixels. Multiples of 16, so edit models do not shift the picture. */
export function roomFor(side: Side, width: number, height: number): { left: number; right: number; top: number; bottom: number } {
  const part = (size: number, share: number): number => Math.max(16, Math.round((size * share) / 16) * 16)
  const across = side === 'wide' ? part(width, 0.25) : side === 'around' ? part(width, 0.15) : 0
  const down = side === 'tall' ? part(height, 0.25) : side === 'around' ? part(height, 0.15) : 0
  return { left: across, right: across, top: down, bottom: down }
}

const WHERE: Record<Side, string> = { wide: 'on the left and right side', tall: 'at the top and bottom', around: 'on all four sides' }

/** The new room is gray until the edit model fills it. Said as what has to go, both edit models do it without a seam. */
export const extendPrompt = (side: Side): string =>
  `Replace the plain gray areas ${WHERE[side]} of the picture with a natural continuation of the scene. The gray must be gone completely. Keep everything else exactly as it is.`

/**
 * Room on all four sides looks like a frame to FLUX 3 Klein: it enlarges the
 * picture into it or leaves it gray. Qwen fills it well, so it goes first here.
 * Without Qwen the sides come first, and then up and down.
 */
export function extension(side: Side, installed: string[]): { editor: string; steps: Side[] } | undefined {
  const [first] = installed
  if (first === undefined) return undefined
  if (side !== 'around') return { editor: first, steps: [side] }
  const frames = installed.find((id) => id === 'edit:qwen-2511')
  return frames === undefined ? { editor: first, steps: ['wide', 'tall'] } : { editor: frames, steps: [side] }
}
