// Styles and characters the user saved: words, a LoRA, and for a character a
// picture of them. They are added to a request by name, or for a whole chat.

import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import type { Comfy } from './comfy.ts'
import { readJson, writeJson } from './files.ts'
import { isRecord } from './graph.ts'
import { WorkflowError } from './workflow.ts'
import type { Preset } from '../wire.ts'

export class Presets {
  #comfy: Comfy
  #file: string
  all: Preset[] = []
  readonly ready: Promise<void>

  constructor(comfy: Comfy, dir: string) {
    this.#comfy = comfy
    this.#file = join(dir, 'presets.json')
    this.ready = readJson<Preset[]>(this.#file, []).then((all) => { this.all = all })
  }

  /** Finds each by its name, in the order given. */
  named(names: string[]): Preset[] {
    return names.map((name) => {
      const hit = this.all.find((one) => one.name.toLowerCase() === name.trim().toLowerCase())
      if (hit === undefined) throw new WorkflowError(`There is no style or character called "${name}". ${this.all.length === 0 ? 'None are saved.' : `Saved: ${this.all.map((one) => one.name).join(', ')}.`}`)
      return hit
    })
  }

  /** Saves a new one, or changes the one with the same id. A picture is copied, so the original may be deleted. */
  async save(wanted: Partial<Preset>, picture?: Uint8Array): Promise<Preset> {
    await this.ready
    const text = (value: unknown, most: number): string | undefined => (typeof value === 'string' && value.trim() !== '' ? value.trim().slice(0, most) : undefined)
    const name = text(wanted.name, 60)
    if (name === undefined) throw new WorkflowError('It needs a name.')
    const before = this.all.find((one) => one.id === wanted.id)
    if (this.all.some((one) => one !== before && one.name.toLowerCase() === name.toLowerCase())) throw new WorkflowError(`There is already a style or character called "${name}".`)
    const kind = wanted.kind === 'character' ? 'character' : 'style'
    const strength = typeof wanted.strength === 'number' && Number.isFinite(wanted.strength) ? Math.min(2, Math.max(-2, wanted.strength)) : undefined
    const lora = text(wanted.lora, 400)
    const next: Preset = { id: before?.id ?? randomUUID(), name, kind, words: text(wanted.words, 2000), lora, strength: lora === undefined ? undefined : strength, picture: kind === 'character' ? before?.picture : undefined }
    if (picture !== undefined) next.picture = await this.#comfy.upload(picture, `character-${next.id.slice(0, 8)}.png`)
    if (next.words === undefined && next.lora === undefined && next.picture === undefined) throw new WorkflowError('It needs words or a LoRA.')
    await this.#store(before === undefined ? [...this.all, next] : this.all.map((one) => (one === before ? next : one)))
    return next
  }

  async remove(id: string): Promise<void> {
    await this.ready
    await this.#store(this.all.filter((one) => one.id !== id))
  }

  async #store(all: Preset[]): Promise<void> {
    this.all = JSON.parse(JSON.stringify(all)) as Preset[]
    await writeJson(this.#file, this.all)
  }

  /** The words a LoRA was trained on, if its file tells. */
  async suggest(lora: string): Promise<string | undefined> {
    const about = await this.#comfy.request(`/view_metadata/loras?${new URLSearchParams({ filename: lora })}`).then((response) => response.json(), () => undefined) as unknown
    if (!isRecord(about)) return undefined
    const phrase = about['modelspec.trigger_phrase']
    if (typeof phrase === 'string' && phrase.trim() !== '') return phrase.trim()
    let folders: unknown
    try { folders = JSON.parse(String(about.ss_tag_frequency)) } catch { return undefined }
    if (!isRecord(folders)) return undefined
    const counts = new Map<string, number>()
    for (const tags of Object.values(folders)) {
      if (isRecord(tags)) for (const [tag, count] of Object.entries(tags)) if (typeof count === 'number') counts.set(tag.trim(), (counts.get(tag.trim()) ?? 0) + count)
    }
    const sorted = [...counts].filter(([tag]) => tag !== '').sort((a, b) => b[1] - a[1])
    // Tags on nearly every picture are what the LoRA is about; the rest only describes single pictures.
    return sorted.filter(([, count]) => count >= sorted[0]![1] * 0.9).slice(0, 4).map(([tag]) => tag).join(', ') || undefined
  }
}
