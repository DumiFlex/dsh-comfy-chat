// Turns a workflow as ComfyUI saves it (the canvas: nodes, links, widgets) into
// the form ComfyUI runs (node id -> class and inputs). It follows what
// ComfyUI's own frontend does in graphToPrompt, subgraphs included, because the
// server only has the canvas form of the workflows a user saved.

import type { ApiWorkflow, ObjectInfo } from './types.ts'

interface RawInput { name: string; type?: unknown; link?: number | null; widget?: { name?: string } }
interface RawNode {
  id: number | string
  type: string
  mode?: number
  inputs?: RawInput[]
  outputs?: { name?: string; type?: unknown }[]
  widgets_values?: unknown[] | Record<string, unknown>
  properties?: Record<string, unknown>
}
interface Link { origin: number | string; slot: number; target: number | string; targetSlot: number }
interface Subgraph { id: string; nodes: RawNode[]; links: unknown[]; inputs?: { name: string }[]; outputs?: { name: string }[]; inputNode?: { id: number }; outputNode?: { id: number } }
interface Scope {
  prefix: string
  nodes: Map<string, RawNode>
  links: Map<number, Link>
  def?: Subgraph
  parent?: { scope: Scope; node: RawNode }
}
/** A link to a node output, a plain value, or nothing (the input keeps its own widget value). */
type Source = { ref: [string, number] } | { value: unknown } | null

const MUTED = 2
const BYPASSED = 4
const UI_ONLY = new Set(['Note', 'MarkdownNote', 'Reroute', 'PrimitiveNode', 'SetNode', 'GetNode', 'Label (rgthree)', 'Bookmark (rgthree)', 'Fast Groups Muter (rgthree)', 'Fast Groups Bypasser (rgthree)', 'Fast Muter (rgthree)', 'Fast Bypasser (rgthree)', 'Mute / Bypass Repeater (rgthree)', 'Mute / Bypass Relay (rgthree)'])
const PRIMITIVE = new Set(['INT', 'FLOAT', 'STRING', 'BOOLEAN', 'COMBO', 'COLOR', 'COMFY_DYNAMICCOMBO_V3'])

/** Wildcard Pipeline's toggles and sliders have links that switch other nodes on and off in the editor. Its own script takes them out before a run. */
const switchesNodes = (type: string, input: string): boolean => /^WP_(Toggles|Slider)/.test(type) && input.startsWith('ctl_')

export class GraphError extends Error {}

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Whether a parsed JSON file is a canvas workflow. */
export const isGraph = (value: unknown): boolean => isRecord(value) && Array.isArray(value.nodes) && Array.isArray(value.links)

/** Whether a parsed JSON file is already in the form ComfyUI runs. */
export const isApiWorkflow = (value: unknown): value is ApiWorkflow =>
  isRecord(value) && Object.keys(value).length > 0
  && Object.values(value).every((node) => isRecord(node) && typeof node.class_type === 'string' && isRecord(node.inputs))

function readLinks(raw: unknown[]): Map<number, Link> {
  const links = new Map<number, Link>()
  for (const row of raw) {
    if (Array.isArray(row)) links.set(row[0], { origin: row[1], slot: row[2], target: row[3], targetSlot: row[4] })
    else if (isRecord(row)) links.set(row.id as number, { origin: row.origin_id as number, slot: row.origin_slot as number, target: row.target_id as number, targetSlot: row.target_slot as number })
  }
  return links
}

const makeScope = (nodes: RawNode[], links: unknown[], prefix: string, extra: Partial<Scope> = {}): Scope =>
  ({ prefix, nodes: new Map(nodes.map((node) => [String(node.id), node])), links: readLinks(links), ...extra })

/** Input definitions of a node class in the order the frontend creates its widgets. */
export function inputSpecs(info: ObjectInfo, classType: string): [string, unknown[]][] {
  const def = info[classType]
  if (def === undefined) return []
  const out: [string, unknown[]][] = []
  for (const group of ['required', 'optional'] as const) {
    const fields = def.input?.[group] ?? {}
    const names = [...new Set([...(def.input_order?.[group] ?? []), ...Object.keys(fields)])]
    for (const name of names) if (Array.isArray(fields[name])) out.push([name, fields[name] as unknown[]])
  }
  return out
}

/** Like inputSpecs, with the inputs that belong to the choices made in this node ("model.prompt"). */
export function activeSpecs(info: ObjectInfo, node: ApiWorkflow[string]): [string, unknown[]][] {
  const out: [string, unknown[]][] = []
  const add = (name: string, spec: unknown[]): void => {
    out.push([name, spec])
    if (spec[0] === 'COMFY_DYNAMICCOMBO_V3') for (const [child, childSpec] of childSpecs(spec, node.inputs[name])) add(`${name}.${child}`, childSpec)
  }
  for (const [name, spec] of inputSpecs(info, node.class_type)) add(name, spec)
  return out
}

function childSpecs(spec: unknown[], key: unknown): [string, unknown[]][] {
  const listed = options(spec).options
  const chosen = (Array.isArray(listed) ? listed : []).find((option) => isRecord(option) && option.key === key) as { inputs?: Record<string, Record<string, unknown>> } | undefined
  return ['required', 'optional'].flatMap((group) => Object.entries(chosen?.inputs?.[group] ?? {})).filter((entry): entry is [string, unknown[]] => Array.isArray(entry[1]))
}

const options = (spec: unknown[]): Record<string, unknown> => (isRecord(spec[1]) ? spec[1] : {})
const sameType = (a: unknown, b: unknown): boolean => a === b || a === '*' || b === '*'

export function choicesOf(spec: unknown[]): unknown[] | undefined {
  if (Array.isArray(spec[0])) return spec[0]
  const listed = options(spec).options
  if (!Array.isArray(listed)) return undefined
  return spec[0] === 'COMFY_DYNAMICCOMBO_V3' ? listed.map((option) => (isRecord(option) ? option.key : option)) : listed
}

const defaultOf = (spec: unknown[]): unknown => options(spec).default ?? choicesOf(spec)?.[0]

/** Pairs widgets_values with input names. Values of frontend-only widgets are stepped over. */
function widgetValues(node: RawNode, info: ObjectInfo): Record<string, unknown> {
  const values = node.widgets_values ?? []
  if (!Array.isArray(values)) return { ...values }
  const out: Record<string, unknown> = {}
  const asWidget = new Set((node.inputs ?? []).flatMap((input) => (input.widget?.name === undefined ? [] : [input.widget.name])))
  let at = 0
  const take = (name: string, spec: unknown[]): void => {
    const opts = options(spec)
    const type = Array.isArray(spec[0]) ? 'COMBO' : String(spec[0])
    // Node packs draw widgets for types of their own; only those say whether they are "socketless".
    if (opts.forceInput === true || !(PRIMITIVE.has(type) || opts.socketless !== undefined || asWidget.has(name))) return
    // A node saved by an older ComfyUI has no value for inputs added since: those get their default.
    const saved = at < values.length
    const value = saved ? values[at++] : defaultOf(spec)
    if (value === undefined || (!saved && opts.hidden === true)) return
    // A bare list would be read as a link to another node.
    out[name] = Array.isArray(value) ? { __value__: value } : value
    if (type === 'COMFY_DYNAMICCOMBO_V3') {
      for (const [child, childSpec] of childSpecs(spec, value)) take(`${name}.${child}`, childSpec)
      return
    }
    // Widgets the frontend adds next to an input. They hold a slot but are not inputs.
    if (opts.control_after_generate !== undefined && opts.control_after_generate !== false) at += type === 'COMBO' ? 2 : 1
    else if (type === 'INT' && (name === 'seed' || name === 'noise_seed') && opts.control_after_generate === undefined) at += 1
    if (opts.image_upload === true || opts.video_upload === true || opts.audio_upload === true) at += 1
  }
  for (const [name, spec] of inputSpecs(info, node.type)) take(name, spec)
  return out
}

export interface Converted { workflow: ApiWorkflow; titles: Record<string, string> }

export function graphToWorkflow(graph: unknown, info: ObjectInfo): Converted {
  if (!isRecord(graph) || !Array.isArray(graph.nodes) || !Array.isArray(graph.links)) throw new GraphError('This file is not a ComfyUI workflow.')
  const definitions = isRecord(graph.definitions) && Array.isArray(graph.definitions.subgraphs) ? graph.definitions.subgraphs as Subgraph[] : []
  const subgraphs = new Map(definitions.map((def) => [def.id, def]))
  const children = new Map<RawNode, Map<Scope, Scope>>()

  const childScope = (scope: Scope, node: RawNode, def: Subgraph): Scope => {
    const known = children.get(node) ?? new Map<Scope, Scope>()
    children.set(node, known)
    const made = known.get(scope) ?? makeScope(def.nodes, def.links, `${scope.prefix}${node.id}:`, { def, parent: { scope, node } })
    known.set(scope, made)
    return made
  }

  const firstLinked = (node: RawNode): RawInput | undefined => (node.inputs ?? []).find((input) => input.link !== null && input.link !== undefined)

  /**
   * The value a user typed on the subgraph node itself. Those are saved on the
   * outer node, one for each subgraph input that feeds a widget inside.
   */
  const outerValue = (scope: Scope, slot: number): Source => {
    const def = scope.def
    const values = scope.parent?.node.widgets_values
    if (def === undefined || !Array.isArray(values) || values.length === 0) return null
    const widgets = (def.inputs ?? []).map((_, index) => [...scope.links.values()].some((link) => {
      if (link.origin !== (def.inputNode?.id ?? -10) || link.slot !== index) return false
      return scope.nodes.get(String(link.target))?.inputs?.[link.targetSlot]?.widget !== undefined
    }))
    if (widgets[slot] !== true || widgets.filter(Boolean).length !== values.length) return null
    return { value: values[widgets.slice(0, slot).filter(Boolean).length] }
  }

  const follow = (scope: Scope, linkId: number | null | undefined, depth = 0): Source => {
    if (linkId === null || linkId === undefined || depth > 200) return null
    const link = scope.links.get(linkId)
    if (link === undefined) return null
    if (scope.def !== undefined && link.origin === (scope.def.inputNode?.id ?? -10)) {
      const name = scope.def.inputs?.[link.slot]?.name
      const outer = scope.parent?.node.inputs?.find((input) => input.name === name)
      return scope.parent === undefined ? null : follow(scope.parent.scope, outer?.link, depth + 1) ?? outerValue(scope, link.slot)
    }
    const node = scope.nodes.get(String(link.origin))
    if (node === undefined || node.mode === MUTED) return null
    if (node.mode === BYPASSED) {
      const type = node.outputs?.[link.slot]?.type
      const inputs = node.inputs ?? []
      const same = inputs[link.slot]
      const pass = same !== undefined && sameType(same.type, type) ? same : inputs.find((input) => sameType(input.type, type))
      return follow(scope, pass?.link, depth + 1)
    }
    if (node.type === 'Reroute') return follow(scope, firstLinked(node)?.link, depth + 1)
    if (node.type === 'PrimitiveNode') return { value: Array.isArray(node.widgets_values) ? node.widgets_values[0] : undefined }
    if (node.type === 'GetNode') {
      const name = Array.isArray(node.widgets_values) ? node.widgets_values[0] : undefined
      for (let at: Scope | undefined = scope; at !== undefined; at = at.parent?.scope) {
        const setter = [...at.nodes.values()].find((other) => other.type === 'SetNode' && Array.isArray(other.widgets_values) && other.widgets_values[0] === name)
        if (setter !== undefined) return follow(at, firstLinked(setter)?.link, depth + 1)
      }
      return null
    }
    if (node.type === 'SetNode') return follow(scope, firstLinked(node)?.link, depth + 1)
    const def = subgraphs.get(node.type)
    if (def !== undefined) {
      const inner = childScope(scope, node, def)
      const end = def.outputNode?.id ?? -20
      const out = [...inner.links.entries()].find(([, l]) => l.target === end && l.targetSlot === link.slot)
      return out === undefined ? null : follow(inner, out[0], depth + 1)
    }
    return { ref: [`${scope.prefix}${node.id}`, link.slot] }
  }

  const workflow: ApiWorkflow = {}
  const titles: Record<string, string> = {}
  const missing = new Set<string>()
  const visit = (scope: Scope): void => {
    for (const node of scope.nodes.values()) {
      if (node.mode === MUTED || node.mode === BYPASSED || UI_ONLY.has(node.type)) continue
      const def = subgraphs.get(node.type)
      if (def !== undefined) { visit(childScope(scope, node, def)); continue }
      if (info[node.type] === undefined) { missing.add(node.type); continue }
      const inputs = widgetValues(node, info)
      for (const input of node.inputs ?? []) {
        const source = follow(scope, input.link)
        const name = input.widget?.name ?? input.name
        if (source === null || switchesNodes(node.type, name)) continue
        inputs[name] = 'ref' in source ? source.ref : source.value
      }
      const id = `${scope.prefix}${node.id}`
      workflow[id] = { class_type: node.type, inputs }
      const title = (node as { title?: unknown }).title
      if (typeof title === 'string' && title !== '') titles[id] = title
    }
  }
  visit(makeScope(graph.nodes as RawNode[], graph.links, ''))

  const kept = prune(workflow, info)
  // A node type this ComfyUI lacks only matters when a kept node needs it.
  const needs = Object.values(kept).flatMap((node) => Object.values(node.inputs)).some((value) => isLink(value) && kept[value[0]] === undefined)
  if (missing.size > 0 && (needs || Object.keys(kept).length === 0)) throw new GraphError(`This ComfyUI does not have the node ${[...missing].join(', ')}.`)
  if (Object.keys(kept).length === 0) throw new GraphError('This workflow has no node that saves or shows a result.')
  return { workflow: kept, titles }
}

export const isLink = (value: unknown): value is [string, number] =>
  Array.isArray(value) && value.length === 2 && typeof value[0] === 'string' && typeof value[1] === 'number'

/** Keeps only what the output nodes need. */
export function prune(workflow: ApiWorkflow, info: ObjectInfo): ApiWorkflow {
  const keep = new Set<string>()
  const add = (id: string): void => {
    const node = workflow[id]
    if (node === undefined || keep.has(id)) return
    keep.add(id)
    for (const value of Object.values(node.inputs)) if (isLink(value)) add(value[0])
  }
  for (const [id, node] of Object.entries(workflow)) if (info[node.class_type]?.output_node === true) add(id)
  return Object.fromEntries(Object.entries(workflow).filter(([id]) => keep.has(id)))
}
