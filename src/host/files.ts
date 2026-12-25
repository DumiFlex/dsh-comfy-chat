// Small JSON files, and reading what kind of picture some bytes are.

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { crc32 } from 'node:zlib'

export const dataDir = (): string => join(process.env.DSH_HOME ?? join(homedir(), '.dsh'), 'data', 'dsh-comfy-chat')

export async function readJson<T>(path: string, fallback: T): Promise<T> {
  let text: string
  try { text = await readFile(path, 'utf8') } catch { return fallback }
  try { return JSON.parse(text) as T } catch {
    // Keep what cannot be read, so a later save does not erase it.
    await rename(path, `${path}.unreadable`).catch(() => {})
    return fallback
  }
}

/** Writes next to the file and swaps, so a crash never leaves half a file. */
export async function writeJson(path: string, value: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  const draft = `${path}.${randomUUID().slice(0, 8)}.tmp`
  await writeFile(draft, JSON.stringify(value))
  await rename(draft, path)
}

export interface Picture { mediaType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif'; width: number; height: number }

/** Recognises a picture by its first bytes. File names are not trusted. */
export function readPicture(bytes: Uint8Array): Picture | undefined {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (b.length < 30) return undefined
  if (b.readUInt32BE(0) === 0x89504e47) return { mediaType: 'image/png', width: b.readUInt32BE(16), height: b.readUInt32BE(20) }
  if (b.toString('latin1', 0, 4) === 'GIF8') return { mediaType: 'image/gif', width: b.readUInt16LE(6), height: b.readUInt16LE(8) }
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') {
    const form = b.toString('latin1', 12, 16)
    if (form === 'VP8X') return { mediaType: 'image/webp', width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) }
    if (form === 'VP8L') { const bits = b.readUInt32LE(21); return { mediaType: 'image/webp', width: 1 + (bits & 0x3fff), height: 1 + ((bits >>> 14) & 0x3fff) } }
    return { mediaType: 'image/webp', width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff }
  }
  if (b.readUInt16BE(0) !== 0xffd8) return undefined
  for (let at = 2; at + 9 < b.length;) {
    if (b[at] !== 0xff) return undefined
    const marker = b[at + 1]!
    if (marker === 0xff) { at++; continue }
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { mediaType: 'image/jpeg', width: b.readUInt16BE(at + 7), height: b.readUInt16BE(at + 5) }
    at += 2 + b.readUInt16BE(at + 2)
  }
  return undefined
}

/** Puts files into one zip as they are: pictures do not get smaller. */
export function zip(files: { name: string; bytes: Uint8Array }[]): Buffer {
  const parts: Buffer[] = []
  const directory: Buffer[] = []
  let at = 0
  for (const { name, bytes } of files) {
    const title = Buffer.from(name)
    // Version 2.0, names in UTF-8, not compressed, dated 1 January 1980, checksum, both sizes, length of the name.
    const about = Buffer.alloc(26)
    about.writeUInt16LE(20, 0)
    about.writeUInt16LE(0x0800, 2)
    about.writeUInt16LE(0x21, 8)
    about.writeUInt32LE(crc32(bytes), 10)
    about.writeUInt32LE(bytes.length, 14)
    about.writeUInt32LE(bytes.length, 18)
    about.writeUInt16LE(title.length, 22)
    const place = Buffer.alloc(14)
    place.writeUInt32LE(at, 10)
    parts.push(Buffer.from('PK\x03\x04', 'latin1'), about, title, Buffer.from(bytes))
    directory.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), about, place, title)
    at += 30 + title.length + bytes.length
  }
  const list = Buffer.concat(directory)
  const end = Buffer.alloc(22)
  end.write('PK\x05\x06', 'latin1')
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(list.length, 12)
  end.writeUInt32LE(at, 16)
  return Buffer.concat([...parts, list, end])
}

/** The workflow ComfyUI writes into the PNGs it saves: as it ran, or else as it was drawn. */
export function workflowIn(bytes: Uint8Array): unknown {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (readPicture(b)?.mediaType !== 'image/png') return undefined
  const found: Record<string, unknown> = {}
  for (let at = 8; at + 12 <= b.length;) {
    const size = b.readUInt32BE(at)
    const data = b.subarray(at + 8, at + 8 + size)
    if (data.length < size) break
    if (b.toString('latin1', at + 4, at + 8) === 'tEXt') {
      const cut = data.indexOf(0)
      const key = data.toString('latin1', 0, Math.max(0, cut))
      if (key === 'prompt' || key === 'workflow') try { found[key] = JSON.parse(data.toString('latin1', cut + 1)) } catch { /* not written by ComfyUI */ }
    }
    at += 12 + size
  }
  return found.prompt ?? found.workflow
}
