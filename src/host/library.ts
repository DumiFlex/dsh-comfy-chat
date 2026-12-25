// The workflows a user can choose from: the built-in one, those saved in
// ComfyUI, and imported files. Also what the user set for each of them.

import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { ComfyError, type Comfy } from './comfy.ts'
import { editors } from './editors.ts'
import { readJson, writeJson } from './files.ts'
import { backgroundModel, canExtend, finder } from './fixes.ts'
import { choicesOf, graphToWorkflow, inputSpecs, isApiWorkflow, isGraph, isRecord } from './graph.ts'
import type { ApiWorkflow, ObjectInfo } from './types.ts'
import { analyze, missingFiles, modelChoices, outputsOf, spotOf, spotsOf, starter, styleOf, WorkflowError, type Analysis } from './workflow.ts'
import type { SessionView, WorkflowDetail, WorkflowKind, WorkflowSetup, WorkflowSummary } from '../wire.ts'

export const BUILT_IN = 'built-in'
/** Workflows that came inside of pictures. They are used by those pictures only and are in no list. */
const PICTURE = 'picture:'
const EDITABLE = 'You can edit it like any other.'

export interface Loaded { id: string; name: string; full: ApiWorkflow; titles: Record<string, string>; analysis: Analysis; setup: WorkflowSetup; info: ObjectInfo }

export interface Overview extends WorkflowSummary { kind: WorkflowKind; problem?: string }
const OVERVIEW_MS = 30_000

export class Library {
  #comfy: Comfy
  #dir: string
  #setups: Promise<Record<string, WorkflowSetup>> | undefined
  #overview: { at: number; items: Overview[] } | undefined

  constructor(comfy: Comfy, dir: string) { this.#comfy = comfy; this.#dir = dir }

  #folder(): string { return join(this.#dir, 'workflows') }

  setups(): Promise<Record<string, WorkflowSetup>> { return this.#setups ??= readJson(join(this.#dir, 'setups.json'), {}) }

  async list(): Promise<WorkflowSummary[]> {
    const [saved, files, info] = await Promise.all([this.#comfy.savedWorkflows(), readdir(this.#folder()).catch(() => [] as string[]), this.#comfy.info().catch(() => ({}))])
    const name = (path: string): string => path.replace(/\.json$/i, '')
    return [
      { id: BUILT_IN, name: 'Built-in', source: 'built-in' },
      ...editors(info).map(({ id, name }, index): WorkflowSummary => ({ id, name, source: 'built-in', automatic: index === 0 })),
      ...saved.sort().map((path): WorkflowSummary => ({ id: `comfyui:${path}`, name: name(path), source: 'comfyui' })),
      ...files.filter((file) => file.endsWith('.json')).sort().map((file): WorkflowSummary => ({ id: `imported:${file}`, name: name(file), source: 'imported' })),
    ]
  }

  /** The edit model used when the user chose no edit workflow, if ComfyUI has one. */
  async editor(): Promise<string | undefined> { return editors(await this.#comfy.info())[0]?.id }

  /** All edit models ComfyUI has the files for, best first. */
  async editors(): Promise<string[]> { return editors(await this.#comfy.info()).map(({ id }) => id) }

  /** What this ComfyUI has the files for. */
  async abilities(): Promise<{ editor?: string; can: SessionView['can'] }> {
    const info = await this.#comfy.info()
    const editor = editors(info)[0]?.id
    return { editor, can: { find: finder(info) !== undefined, cutout: backgroundModel(info) !== undefined, extend: editor !== undefined && canExtend(info) } }
  }

  /** The LoRA files ComfyUI has. */
  async loras(): Promise<string[]> {
    const info = await this.#comfy.info()
    const spec = inputSpecs(info, 'LoraLoaderModelOnly').find(([name]) => name === 'lora_name')?.[1]
    return (spec === undefined ? [] : choicesOf(spec) ?? []).filter((file): file is string => typeof file === 'string')
  }

  /** Finds a workflow by id, or by the name a person or the chat model used. */
  async find(wanted: string): Promise<WorkflowSummary> {
    if (/^picture:[0-9a-f]+$/.test(wanted)) return { id: wanted, name: 'Workflow of the picture', source: 'imported' }
    const all = await this.list()
    const plain = wanted.trim().toLowerCase()
    const hit = all.find((item) => item.id === wanted) ?? all.find((item) => item.name.toLowerCase() === plain)
    if (hit === undefined) throw new WorkflowError(`There is no workflow called "${wanted}". Available: ${all.map((item) => item.name).slice(0, 40).join(', ')}.`)
    return hit
  }

  async #read(id: string, info: ObjectInfo): Promise<{ full: ApiWorkflow; titles: Record<string, string> }> {
    if (id === BUILT_IN) return { full: starter(info, (await this.setups())[id]?.usualModel), titles: {} }
    const editor = editors(info).find((one) => one.id === id)
    if (editor !== undefined) return { full: editor.workflow, titles: {} }
    let raw: unknown
    if (id.startsWith(PICTURE)) {
      raw = await readJson(this.#pictureFile(id), undefined)
      if (raw === undefined) throw new WorkflowError('This image cannot be made again, because it is not known how it was made.')
    } else if (id.startsWith('comfyui:')) {
      try { raw = await this.#comfy.savedWorkflow(id.slice(8)) } catch (error) {
        if (error instanceof ComfyError && error.status === 404) throw new WorkflowError(`The workflow "${id.slice(8)}" is no longer saved in ComfyUI. Choose another one in the plugin settings.`)
        throw error
      }
    } else {
      try { raw = JSON.parse(await readFile(join(this.#folder(), safeName(id.replace(/^imported:/, ''))), 'utf8')) } catch { throw new WorkflowError(`The imported workflow "${id.replace(/^imported:/, '')}" is missing. Choose another one in the plugin settings.`) }
    }
    return this.#understand(raw, info)
  }

  #understand(raw: unknown, info: ObjectInfo): { full: ApiWorkflow; titles: Record<string, string> } {
    if (isApiWorkflow(raw)) {
      return { full: raw, titles: Object.fromEntries(Object.entries(raw).flatMap(([node, value]) => {
        const title = (value as { _meta?: { title?: unknown } })._meta?.title
        return typeof title === 'string' ? [[node, title]] : []
      })) }
    }
    const { workflow, titles } = graphToWorkflow(raw, info)
    return { full: workflow, titles }
  }

  #pictureFile(id: string): string { return join(this.#dir, 'pictures', `${id.slice(PICTURE.length)}.json`) }

  /** Keeps the workflow a picture was made with, if it can make more of them here. Otherwise says why not. */
  async keep(raw: unknown): Promise<{ id: string } | { reason: string }> {
    if (raw === undefined) return { reason: `This picture does not say how it was made. ${EDITABLE}` }
    const info = await this.#comfy.info()
    let full: ApiWorkflow
    let analysis: Analysis
    try {
      const nodes = isApiWorkflow(raw) ? [...new Set(Object.values(raw).map((node) => node.class_type))].filter((type) => info[type] === undefined) : []
      if (nodes.length > 0) return { reason: `This picture was made with things your ComfyUI does not have: ${nodes.slice(0, 3).join(', ')}. ${EDITABLE}` }
      full = this.#understand(raw, info).full
      analysis = analyze(full, info)
    } catch { return { reason: `This picture does not say how it was made. ${EDITABLE}` } }
    if (analysis.image !== undefined) return { reason: `This picture was made from another picture, so there can be no more like it. ${EDITABLE}` }
    const files = missingFiles(full, info)
    if (files.length > 0) return { reason: `This picture was made with things your ComfyUI does not have: ${files.slice(0, 3).join(', ')}. ${EDITABLE}` }
    const id = `${PICTURE}${createHash('sha256').update(JSON.stringify(full)).digest('hex').slice(0, 16)}`
    await writeJson(this.#pictureFile(id), full)
    return { id }
  }

  async load(id: string): Promise<Loaded> {
    const item = await this.find(id)
    const info = await this.#comfy.info()
    const { full, titles } = await this.#read(item.id, info)
    const missing = [...new Set(Object.values(full).map((node) => node.class_type))].filter((type) => info[type] === undefined)
    if (missing.length > 0) throw new WorkflowError(`ComfyUI lacks nodes that "${item.name}" needs: ${missing.join(', ')}.`)
    const setup = (await this.setups())[item.id] ?? {}
    return { id: item.id, name: item.name, full, titles, analysis: analyze(full, info, setup), setup, info }
  }

  /** All workflows with what they are for, and why one cannot run. Reads every one of them, so the answer is kept for a while. */
  async overview(): Promise<Overview[]> {
    if (this.#overview !== undefined && Date.now() - this.#overview.at < OVERVIEW_MS) return this.#overview.items
    const items = await Promise.all((await this.list()).slice(0, 100).map(async (item): Promise<Overview> => {
      try {
        const { analysis, info } = await this.load(item.id)
        const { model, models, workflow, kind } = analysis
        // Another model can stand in for the workflow's own.
        if (model !== undefined) workflow[model[0]]!.inputs[model[1]] = models!.usual
        const missing = missingFiles(workflow, info)
        return { ...item, kind, problem: missing.length === 0 ? undefined : `needs ${missing.slice(0, 3).join(', ')}` }
      } catch (error) {
        return { ...item, kind: 'other', problem: error instanceof Error ? error.message : String(error) }
      }
    }))
    this.#overview = { at: Date.now(), items }
    return items
  }

  async detail(id: string): Promise<WorkflowDetail> {
    const { full, titles, analysis, setup, info, name, id: found } = await this.load(id)
    const auto = analyze(full, info, setup.output === undefined ? {} : { output: setup.output })
    const summary = (await this.list()).find((item) => item.id === found)!
    return {
      ...summary, name, setup, kind: analysis.kind,
      found: {
        prompt: auto.prompt && spotOf(auto.prompt), negative: auto.negative && spotOf(auto.negative), image: auto.image && spotOf(auto.image),
        output: auto.output, model: auto.model && spotOf(auto.model), options: auto.options.map(spotOf), size: auto.size,
      },
      style: styleOf(analysis.models?.usual),
      models: modelChoices(analysis, info),
      spots: spotsOf(analysis, info, titles),
      outputs: outputsOf(full, info).map((node) => ({ id: node, label: `${titles[node] ?? full[node]!.class_type} (${node})` })),
    }
  }

  async configure(id: string, setup: WorkflowSetup): Promise<void> {
    const setups = { ...await this.setups() }
    const text = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() !== '' ? value.trim().slice(0, 4000) : undefined)
    const clean: WorkflowSetup = {
      notes: text(setup.notes), style: setup.style === 'tags' || setup.style === 'sentences' ? setup.style : undefined, start: text(setup.start), avoid: text(setup.avoid), prompt: text(setup.prompt), negative: text(setup.negative), image: text(setup.image), output: text(setup.output), model: text(setup.model), usualModel: text(setup.usualModel),
      models: Array.isArray(setup.models) && setup.models.length > 0 ? setup.models.filter((one) => isRecord(one) && typeof one.name === 'string').slice(0, 200).map((one) => ({ name: one.name, note: text(one.note)?.slice(0, 200) })) : undefined,
      options: Array.isArray(setup.options) ? setup.options.filter((spot) => typeof spot === 'string').slice(0, 60) : undefined,
    }
    if (Object.values(clean).every((value) => value === undefined)) delete setups[id]
    else setups[id] = JSON.parse(JSON.stringify(clean))
    this.#setups = Promise.resolve(setups)
    this.#overview = undefined
    await writeJson(join(this.#dir, 'setups.json'), setups)
  }

  async import(name: string, content: unknown): Promise<string> {
    if (!isRecord(content) || !(isGraph(content) || isApiWorkflow(content))) throw new WorkflowError('This file is not a ComfyUI workflow.')
    const taken = new Set((await readdir(this.#folder()).catch(() => [] as string[])).map((file) => file.toLowerCase()))
    const base = safeName(name).replace(/\.json$/i, '')
    let file = `${base}.json`
    for (let copy = 2; taken.has(file.toLowerCase()); copy++) file = `${base} ${copy}.json`
    await mkdir(this.#folder(), { recursive: true })
    await writeJson(join(this.#folder(), file), content)
    return `imported:${file}`
  }

  async remove(id: string): Promise<void> {
    if (!id.startsWith('imported:')) throw new WorkflowError('Only imported workflows can be removed here.')
    await rm(join(this.#folder(), safeName(id.slice(9))), { force: true })
    await this.configure(id, {})
  }
}

/** A plain file name: no folders, nothing Windows refuses. */
export const safeName = (name: string): string =>
  name.replace(/^.*[\\/]/, '').replace(/[<>:"|?*\u0000-\u001f]/g, '_').replace(/^\.+/, '').replace(/[. ]+$/, '').slice(0, 120) || 'workflow'
