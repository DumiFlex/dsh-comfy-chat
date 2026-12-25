// Why a picture does not show. A deleted file stays away; ComfyUI that is only
// closed comes back, and then the pictures do too, without a reload.

import { useCallback, useEffect, useState } from 'react'

const EVERY_MS = 10_000

/** "away": nothing is wrong with the picture, ComfyUI or DSH does not answer. */
interface Trouble { message?: string; away: boolean }

async function ask(source: string): Promise<Trouble | undefined> {
  try {
    const response = await fetch(source)
    if (response.ok) { await response.blob(); return undefined }
    const { error } = await response.json().catch(() => ({})) as { error?: string }
    return { message: error ?? `DSH answered with error ${response.status}.`, away: response.status === 503 }
  } catch { return { away: true } }
}

// A page can hold hundreds of pictures. While ComfyUI is away one of them asks for all.
let outage: Trouble | undefined
let line: Promise<unknown> = Promise.resolve()
let timer: ReturnType<typeof setTimeout> | undefined
const waiting = new Map<() => void, string>()

function reason(source: string): Promise<Trouble | undefined> {
  const answer = line.then(async () => {
    if (outage !== undefined) return outage
    const trouble = await ask(source)
    if (trouble?.away === true) outage = trouble
    return trouble
  })
  line = answer
  return answer
}

async function look(): Promise<void> {
  const source = [...waiting.values()][0]
  timer = undefined
  if (source === undefined) { outage = undefined; return }
  if (!document.hidden && (await ask(source))?.away !== true) {
    outage = undefined
    const retries = [...waiting.keys()]
    waiting.clear()
    for (const retry of retries) retry()
  }
  if (waiting.size > 0) timer ??= setTimeout(() => void look(), EVERY_MS)
}

function whenBack(source: string, retry: () => void): () => void {
  waiting.set(retry, source)
  timer ??= setTimeout(() => void look(), EVERY_MS)
  return () => {
    waiting.delete(retry)
    if (waiting.size === 0) { clearTimeout(timer); timer = undefined; outage = undefined }
  }
}

/** What is wrong with the picture at this address, and what to call when it does not load. */
export function usePicture(source: string | undefined): { broken: boolean; problem?: string; failed(): void } {
  const [trouble, setTrouble] = useState<Trouble & { source: string }>()
  const now = trouble?.source === source ? trouble : undefined
  const failed = useCallback(() => {
    if (source === undefined) return
    // An address that answers holds something the browser cannot show.
    void reason(source).then((found) => { setTrouble({ source, ...(found ?? { message: 'The picture could not be read.', away: false }) }) })
  }, [source])
  useEffect(() => (now?.away === true ? whenBack(now.source, () => { setTrouble(undefined) }) : undefined), [now])
  return { broken: now !== undefined, problem: now?.message, failed }
}
