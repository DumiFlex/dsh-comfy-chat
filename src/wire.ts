// What the browser half and the host half say to each other.

export const ID = 'dsh-comfy-chat'
export const ROUTE = `/plugins/${ID}`
/** Key under which a chat turn carries the ids of its tool calls. */
export const TURN_KEY = 'comfyChat'

export type Status = 'queued' | 'running' | 'done' | 'failed' | 'cancelled'
export type GroupKind = 'generate' | 'upscale' | 'variation' | 'edit'
export type ImageKind = GroupKind | 'source'

export interface ImageView {
  id: string
  /** The number people and the chat model use for this image; unique in a chat. */
  n: number
  kind: ImageKind
  /** The image this one was made from. */
  from?: string
  status: Status
  /** 0 to 1 while running. */
  progress?: number
  /** Counts live previews, so the browser knows when to load the next one. */
  preview?: number
  error?: string
  prompt: string
  /** What was asked for in an edit. */
  change?: string
  width?: number
  height?: number
  seed?: number
  workflow: string
}

export interface GroupView {
  id: string
  /** The tool call this group is shown under. */
  callId: string
  kind: GroupKind
  /** Numbers of the images this group was made from. */
  sources: number[]
  strength?: 'small' | 'big'
  change?: string
  images: ImageView[]
}

export interface SessionView {
  revision: number
  groups: GroupView[]
  /** Pictures the user brought along, which images were made from. */
  sources: ImageView[]
  picks: string[]
  /** Whether editing goes through an instruction-following workflow or repaints from a description. */
  editing: 'instruction' | 'description'
}

export type Action =
  | { action: 'upscale' }
  | { action: 'vary'; strength: 'small' | 'big' }
  | { action: 'edit'; image: string; change: string; mask?: string }
  | { action: 'retry'; image: string }

export type WorkflowKind = 'generate' | 'edit' | 'upscale' | 'other'

export interface WorkflowSummary { id: string; name: string; source: 'built-in' | 'comfyui' | 'imported' }

/** A place in a workflow where a value goes: "node id.input name". */
export type Spot = string
export interface SpotView { spot: Spot; label: string; type: 'text' | 'number' | 'choice' | 'switch' | 'image'; value: unknown }

export interface WorkflowSetup {
  notes?: string
  prompt?: Spot
  negative?: Spot
  image?: Spot
  output?: string
  /** Extra inputs the chat model may change. */
  options?: Spot[]
}

export interface WorkflowDetail extends WorkflowSummary {
  kind: WorkflowKind
  /** What the plugin found by itself; setup overrides it. */
  found: { prompt?: Spot; negative?: Spot; image?: Spot; output?: string; options: Spot[]; size?: [number, number] }
  setup: WorkflowSetup
  spots: SpotView[]
  outputs: { id: string; label: string }[]
}

export interface Connection { ok: boolean; message?: string; version?: string; device?: string; workflows?: number }

export interface Settings {
  baseUrl: string
  apiKeyEnv: string
  imagesPerRequest: number
  showImagesToModel: 'ask' | 'always' | 'never'
  livePreviews: boolean
  generateWorkflow: string
  upscaleWorkflow: string
  variationWorkflow: string
  editWorkflow: string
}

export const DEFAULTS: Settings = {
  baseUrl: 'http://127.0.0.1:8188',
  apiKeyEnv: '',
  imagesPerRequest: 4,
  showImagesToModel: 'ask',
  livePreviews: true,
  generateWorkflow: '',
  upscaleWorkflow: '',
  variationWorkflow: '',
  editWorkflow: '',
}
export const MAX_IMAGES = 16
