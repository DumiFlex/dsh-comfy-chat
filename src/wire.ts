// What the browser half and the host half say to each other.

export const ID = 'dsh-comfy-chat'
export const ROUTE = `/plugins/${ID}`
/** Key under which a chat turn carries the ids of its tool calls. */
export const TURN_KEY = 'comfyChat'

/** gone: it was made, and its file was deleted since. */
/** "asking": the user reads the prompt before anything runs. */
export type Status = 'asking' | 'queued' | 'running' | 'done' | 'failed' | 'cancelled' | 'gone'
export type GroupKind = 'generate' | 'again' | 'upscale' | 'variation' | 'edit' | 'combine' | 'finish' | 'extend' | 'cutout' | 'repair'
export type ImageKind = Exclude<GroupKind, 'again' | 'combine'> | 'source'

/** Where a picture gets more room. */
export const SIDES = ['wide', 'tall', 'around'] as const
export type Side = typeof SIDES[number]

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
  /** Made small and quick, to be finished if the user likes it. */
  draft?: boolean
  /** Names of the styles and characters in it. */
  presets?: string[]
  /** It is known how to make more of these. */
  again?: boolean
  /** The user does not want to see it in the chat. */
  hidden?: boolean
  /** The model file that made it, when the workflow has one that is known. */
  model?: string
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
  /** Prompts the user is asked to read first. */
  asking?: string[]
  /** Seconds until all of its images are made, once images like these were timed. */
  left?: number
  /** Jobs of other programs that ComfyUI does first. */
  others?: number
  images: ImageView[]
}

export interface SessionView {
  revision: number
  groups: GroupView[]
  /** Pictures the user brought along, which images were made from. */
  sources: ImageView[]
  picks: string[]
  /** Whether edits follow instructions or repaint from a description. */
  editing: 'instruction' | 'description'
  /** What this ComfyUI has the files for. */
  can: { find: boolean; cutout: boolean; extend: boolean }
  wishes: Wishes
  /** Names of the styles and characters set at the message box. */
  presets: string[]
}

/** Chats whose images are all finished, since the last time a browser asked. */
export interface Finished { at: number; chats: { session: string; count: number; failed: number; prompt: string }[] }

export const SHAPES = { square: [1, 1], portrait: [3, 4], tall: [9, 16], landscape: [4, 3], wide: [16, 9] } as const
export type Shape = keyof typeof SHAPES
/** What the user set at the message box for the new images of one chat. */
export interface Wishes { shape?: Shape; count?: number; model?: string; drafts?: boolean; check?: boolean; /** Ids of styles and characters. */ presets?: string[] }
/** What there is to choose from at the message box. */
export interface Choices { models: ModelChoice[]; usual?: string; drafts: boolean; check: boolean; presets: Pick<Preset, 'id' | 'name' | 'kind'>[] }

/** A style or a character the user saved, to be added to images by name. */
export interface Preset { id: string; name: string; kind: 'style' | 'character'; words?: string; lora?: string; strength?: number; /** Its picture, as a load node takes it. */ picture?: string }

/** An image on the page that shows the images of every chat. */
export interface ShelfImage extends Pick<ImageView, 'id' | 'n' | 'prompt' | 'change' | 'width' | 'height' | 'workflow' | 'model'> {
  session: string
  /** When it was finished, in milliseconds since 1970. Not known for images from before this was kept. */
  made?: number
}
/** Newest first. Without images nothing changed since the revision that was asked about. */
export interface ShelfView { revision: number; images?: ShelfImage[] }

/** A part of a picture: its corner and size as parts of the picture's sides. */
export interface Area { x: number; y: number; width: number; height: number }

export type Action =
  | { action: 'upscale' }
  | { action: 'finish'; images?: string[] }
  | { action: 'vary'; strength: 'small' | 'big' }
  | { action: 'edit'; image: string; change: string; mask?: string; area?: Area; /** Something new goes into the marked area, instead of changing what is there. */ add?: boolean }
  | { action: 'combine'; change: string }
  | { action: 'extend'; image: string; side: Side }
  | { action: 'cutout'; image: string }
  | { action: 'repair'; image: string; mask: string; area: Area }
  | { action: 'again'; image: string; prompt?: string; sameSeed?: boolean }
  | { action: 'retry'; image: string }

export type WorkflowKind = 'generate' | 'edit' | 'upscale' | 'other'

export interface WorkflowSummary { id: string; name: string; source: 'built-in' | 'comfyui' | 'imported'; /** Only for built-in edit models: whether it does the edits when the user chose nothing. */ automatic?: boolean }

/** A place in a workflow where a value goes: "node id.input name". */
export type Spot = string
export interface SpotView { spot: Spot; label: string; type: 'text' | 'number' | 'choice' | 'switch' | 'image'; value: unknown; /** The plugin sets this one itself. */ handled?: boolean }

export interface ModelChoice { name: string; note?: string }

export type PromptStyle = 'tags' | 'sentences'

export interface WorkflowSetup {
  notes?: string
  /** How its model likes to be asked; left out, the model's name decides. */
  style?: PromptStyle
  /** Put in front of every prompt, and what every image should avoid. */
  start?: string
  avoid?: string
  prompt?: Spot
  negative?: Spot
  image?: Spot
  output?: string
  /** The input that names the model file. */
  model?: Spot
  /** Models that fit this workflow. Only these and the workflow's own may be used. */
  models?: ModelChoice[]
  /** Used when nobody asks for another one; otherwise the workflow's own. */
  usualModel?: string
  /** Extra inputs the chat model may change. */
  options?: Spot[]
}

export interface WorkflowDetail extends WorkflowSummary {
  kind: WorkflowKind
  /** What the plugin found by itself; setup overrides it. */
  found: { prompt?: Spot; negative?: Spot; image?: Spot; output?: string; model?: Spot; options: Spot[]; size?: [number, number] }
  setup: WorkflowSetup
  spots: SpotView[]
  outputs: { id: string; label: string }[]
  /** The prompt style its usual model probably wants. */
  style?: PromptStyle
  /** Every model file the model input accepts, and the one saved in the workflow. */
  models: { own: string; all: string[] } | undefined
}

export interface Connection { ok: boolean; message?: string; version?: string; device?: string; workflows?: number }

export interface Settings {
  baseUrl: string
  apiKeyEnv: string
  imagesPerRequest: number
  showImagesToModel: 'ask' | 'always' | 'never'
  livePreviews: boolean
  draftsFirst: boolean
  notify: boolean
  checkPrompt: boolean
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
  draftsFirst: false,
  notify: false,
  checkPrompt: false,
  generateWorkflow: '',
  upscaleWorkflow: '',
  variationWorkflow: '',
  editWorkflow: '',
}
export const MAX_IMAGES = 16
/** Images in one download. */
export const MAX_FILES = 200
