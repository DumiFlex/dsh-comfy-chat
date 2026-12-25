// One reader per chat, shared by the galleries, the bar and the panel. It asks
// often while images are being made and rarely otherwise.

import { useCallback, useSyncExternalStore } from 'react'
import { ROUTE, type Action, type ImageView, type SessionView, type ShelfImage, type ShelfView, type Status, type Wishes } from '../wire.ts'

export interface ChatState { view: SessionView | undefined; error: string | undefined; busy: boolean }

const FAST_MS = 400
const SLOW_MS = 2500

export async function call<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(`${ROUTE}/${path}`, body === undefined ? undefined : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const answer = await response.json().catch(() => ({ error: `DSH answered with error ${response.status}.` })) as T & { error?: string }
  if (!response.ok) throw new Error(answer.error ?? `DSH answered with error ${response.status}.`)
  return answer
}

const isActive = (image: ImageView): boolean => image.status === 'queued' || image.status === 'running'

/** What became of the images that were being made, told once all of them are through. */
export interface Finished { done: number; failed: number }
const followers = new Set<(finished: Finished) => void>()
export function onFinished(follow: (finished: Finished) => void): () => void {
  followers.add(follow)
  return () => { followers.delete(follow) }
}

class Chat {
  #id: string
  #listeners = new Set<() => void>()
  #timer: ReturnType<typeof setTimeout> | undefined
  #reading = false
  /** Images seen in the making since the last time all were through. */
  #making = new Set<string>()
  state: ChatState = { view: undefined, error: undefined, busy: false }

  constructor(id: string) { this.#id = id }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener)
    if (this.#listeners.size === 1) void this.#read()
    return () => {
      this.#listeners.delete(listener)
      if (this.#listeners.size === 0) { clearTimeout(this.#timer); this.#timer = undefined }
    }
  }

  #set(next: Partial<ChatState>): void {
    this.state = { ...this.state, ...next }
    for (const listener of this.#listeners) listener()
  }

  async #read(): Promise<void> {
    clearTimeout(this.#timer)
    if (this.#reading) return
    this.#reading = true
    if (!document.hidden) {
      const revision = this.state.view?.revision
      try {
        const next = await call<SessionView>(`session?id=${encodeURIComponent(this.#id)}&revision=${revision ?? ''}`)
        this.#take(next)
      } catch { /* DSH restarts or the network is away: keep what is shown and ask again */ }
    }
    this.#reading = false
    if (this.#listeners.size > 0) this.#timer = setTimeout(() => void this.#read(), this.state.view?.groups.some((group) => group.images.some(isActive)) ? FAST_MS : SLOW_MS)
  }

  /** Answers can overtake each other; only a newer one counts. */
  #take(next: SessionView): void {
    if (next.groups !== undefined && next.revision > (this.state.view?.revision ?? 0)) {
      this.#set({ view: next })
      this.#follow(next.groups.flatMap((group) => group.images))
    }
  }

  #follow(images: ImageView[]): void {
    for (const image of images) if (isActive(image)) this.#making.add(image.id)
    if (this.#making.size === 0 || images.some(isActive)) return
    const count = (status: string): number => images.filter((image) => image.status === status && this.#making.has(image.id)).length
    const finished = { done: count('done'), failed: count('failed') }
    this.#making.clear()
    for (const follow of followers) follow(finished)
  }

  /** The host changed something for this chat outside of a button, for example a tool call. */
  wake(): void { if (this.#listeners.size > 0) void this.#read() }

  async #post(path: string, body: object): Promise<boolean> {
    try {
      this.#take(await call<SessionView>(path, { session: this.#id, ...body }))
      this.#set({ error: undefined })
      void this.#read()
      return true
    } catch (error) {
      this.#set({ error: error instanceof Error ? error.message : String(error) })
      return false
    }
  }

  pick(toggle: string | null): Promise<boolean> { return this.#post('pick', { toggle }) }
  cancel(image: string): Promise<boolean> { return this.#post('cancel', { image }) }
  hide(image: string): Promise<boolean> { return this.#post('hide', { image }) }
  wish(wishes: Wishes): Promise<boolean> { return this.#post('wish', { wishes }) }
  /** Without prompts the images are not made. */
  approve(group: string, prompts?: string[]): Promise<boolean> { return this.#post('approve', { group, prompts }) }
  /** Hands over a picture from the user's computer. */
  async open(name: string, picture: string): Promise<{ image: string; reason?: string }> {
    const { view, ...opened } = await call<{ image: string; reason?: string; view: SessionView }>('open', { session: this.#id, name, picture })
    this.#take(view)
    return opened
  }
  /** Something went wrong in the browser itself. */
  fail(error: string): void { this.#set({ error }) }
  dismiss(): void { this.#set({ error: undefined }) }

  /** Returns the group the action made, so the caller can bring it into view. */
  async act(action: Action): Promise<string | undefined> {
    if (this.state.busy) return undefined
    const before = new Set(this.state.view?.groups.map((group) => group.id))
    this.#set({ busy: true })
    const ok = await this.#post('act', action)
    this.#set({ busy: false })
    return ok ? this.state.view?.groups.find((group) => !before.has(group.id))?.id : undefined
  }
}

const chats = new Map<string, Chat>()
export function chatOf(id: string): Chat {
  let chat = chats.get(id)
  if (chat === undefined) { chat = new Chat(id); chats.set(id, chat) }
  return chat
}

export function useChat(id: string): ChatState & { chat: Chat } {
  const chat = chatOf(id)
  const read = useCallback(() => chat.state, [chat])
  return { ...useSyncExternalStore(chat.subscribe, read, read), chat }
}

export const imageUrl = (image: { id: string; status?: Status; preview?: number }, small: boolean): string =>
  (image.status ?? 'done') === 'done' ? `${ROUTE}/image?id=${image.id}${small ? '&small' : ''}` : `${ROUTE}/image?id=${image.id}&preview=${image.preview ?? 0}`

/** The DSH side names the files after what the images show. */
export const downloadUrl = (image: { id: string }): string => `${ROUTE}/image?id=${image.id}&download`
export const downloadAllUrl = (ids: string[]): string => (ids.length === 1 ? downloadUrl({ id: ids[0]! }) : `${ROUTE}/images?ids=${ids.join()}`)

/** Only the file name tells models apart; folders and endings take up room. */
export const short = (model: string): string => model.replace(/^.*[\\/]/, '').replace(/\.\w+$/, '')

/** The image people most likely want to compare this one with: what it was made from, or its neighbour. */
export function counterpart(images: ImageView[], image: ImageView): ImageView | undefined {
  const done = images.filter((one) => one.status === 'done')
  const at = done.findIndex((one) => one.id === image.id)
  return done.find((one) => one.id === image.from) ?? done[at - 1] ?? done.find((one) => one.id !== image.id)
}

export const allImages = (view: SessionView | undefined): ImageView[] =>
  view === undefined ? [] : [...view.sources, ...view.groups.flatMap((group) => group.images)]

/** An image together with everything it came from and everything made from it. */
export function family(images: ImageView[], id: string): ImageView[] {
  const byId = new Map(images.map((image) => [image.id, image]))
  const root = (image: ImageView): ImageView => { const from = image.from === undefined ? undefined : byId.get(image.from); return from === undefined ? image : root(from) }
  const self = byId.get(id)
  if (self === undefined) return []
  const top = root(self)
  return images.filter((image) => root(image) === top).sort((a, b) => a.n - b.n)
}

/** The images of every chat, for the page that shows them all. */
class Shelf {
  #listeners = new Set<() => void>()
  #timer: ReturnType<typeof setTimeout> | undefined
  #reading = false
  state: { images: ShelfImage[] | undefined; error: string | undefined } = { images: undefined, error: undefined }
  #revision = 0

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener)
    if (this.#listeners.size === 1) void this.#read()
    return () => {
      this.#listeners.delete(listener)
      if (this.#listeners.size === 0) clearTimeout(this.#timer)
    }
  }

  async #read(): Promise<void> {
    clearTimeout(this.#timer)
    if (this.#reading) return
    this.#reading = true
    if (!document.hidden) {
      try {
        const next = await call<ShelfView>(`shelf?revision=${this.#revision}`)
        this.#revision = next.revision
        if (next.images !== undefined) this.#set({ images: next.images })
      } catch { /* DSH restarts or the network is away: keep what is shown and ask again */ }
    }
    this.#reading = false
    if (this.#listeners.size > 0) this.#timer = setTimeout(() => void this.#read(), SLOW_MS)
  }

  #set(next: Partial<Shelf['state']>): void {
    this.state = { ...this.state, ...next }
    for (const listener of this.#listeners) listener()
  }

  fail(error: string): void { this.#set({ error }) }
  dismiss(): void { this.#set({ error: undefined }) }

  /** Returns how many files had to stay, or undefined when it stopped early. */
  async discard(images: string[], left: (count: number) => void): Promise<number | undefined> {
    let stayed = 0
    try {
      // Each file is checked before it goes, so many take a while. In parts, the person sees it move.
      for (let at = 0; at < images.length; at += 20) {
        left(images.length - at)
        stayed += (await call<{ kept: number }>('discard', { images: images.slice(at, at + 20) })).kept
      }
      this.#set({ error: undefined })
      return stayed
    } catch (error) {
      this.#set({ error: error instanceof Error ? error.message : String(error) })
      return undefined
    } finally { await this.#read() }
  }
}
export const shelf = new Shelf()
export const useShelf = (): Shelf['state'] => useSyncExternalStore(shelf.subscribe, () => shelf.state, () => shelf.state)

/** Which image the panel shows, for each chat. */
export interface Shown { image: string; /** The other image next to it, while two are compared. */ other?: string }
const shown = new Map<string, Shown>()
const watchers = new Set<() => void>()
export const showImage = (session: string, image: string, other?: string): void => { shown.set(session, { image, other }); for (const watch of watchers) watch() }
const watchShown = (listener: () => void): (() => void) => { watchers.add(listener); return () => { watchers.delete(listener) } }
export const useShownImage = (session: string): Shown | undefined => useSyncExternalStore(watchShown, () => shown.get(session), () => shown.get(session))

/** Scrolls to a group once it is on the page. */
export function reveal(group: string | undefined): void {
  if (group === undefined) return
  requestAnimationFrame(() => {
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
    document.querySelector(`[data-dcc-group="${group}"]`)?.scrollIntoView({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' })
  })
}
