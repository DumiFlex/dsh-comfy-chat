// Small files for the galleries. ComfyUI makes them one after the other, and DSH's
// desktop app does not keep them, so they are asked for in a fast format and kept here.

import type { Comfy, ComfyFile } from './comfy.ts'

const LIMIT = 64 * 1024 * 1024

/** JPEG takes ComfyUI a few milliseconds, WebP about 200. Only WebP can hold see-through parts. */
export function formatFor(start: Uint8Array): 'jpeg;85' | 'webp;82' {
  const png = start[0] === 0x89 && start[1] === 0x50
  // Byte 25 of a PNG file says how colours are stored: 0 is grey and 2 is red, green, blue, both without see-through parts.
  return start[0] === 0xff || (png && (start[25] === 0 || start[25] === 2)) ? 'jpeg;85' : 'webp;82'
}

export class Previews {
  #comfy: Comfy
  #limit: number
  #size = 0
  /** Oldest use first. By image, not by file name: ComfyUI gives the name of a deleted file to the next image. */
  #kept = new Map<string, Buffer>()
  #coming = new Map<string, Promise<Buffer>>()

  constructor(comfy: Comfy, limit = LIMIT) {
    this.#comfy = comfy
    this.#limit = limit
  }

  async get(id: string, file: ComfyFile): Promise<Buffer> {
    const kept = this.#kept.get(id)
    if (kept !== undefined) {
      this.#kept.delete(id)
      this.#kept.set(id, kept)
      return kept
    }
    let coming = this.#coming.get(id)
    if (coming === undefined) {
      coming = this.#make(id, file).finally(() => { this.#coming.delete(id) })
      this.#coming.set(id, coming)
    }
    return coming
  }

  async #make(id: string, file: ComfyFile): Promise<Buffer> {
    const start = new Uint8Array(await (await this.#comfy.view(file, 'bytes=0-25')).arrayBuffer())
    const bytes = Buffer.from(await (await this.#comfy.view(file, undefined, formatFor(start))).arrayBuffer())
    this.#kept.set(id, bytes)
    this.#size += bytes.length
    for (const [old, { length }] of this.#kept) {
      if (this.#size <= this.#limit) break
      this.#kept.delete(old)
      this.#size -= length
    }
    return bytes
  }
}
