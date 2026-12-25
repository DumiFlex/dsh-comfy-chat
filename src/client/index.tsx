// Browser half: the gallery under a reply, the bar on the message box, the image
// panel in the sidebar, and the settings page.

import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { Context } from '@deepseek-ai/cordis'
import { ID, TURN_KEY } from '../wire.ts'
import { Gallery, type GalleryProps } from './gallery.tsx'
import { Icon } from './icons.tsx'
import { dictionaries, translator, type Key, type Translate } from './locales.ts'
import { notify } from './notify.ts'
import { mascots } from './mascots.ts'
import { ImagePanel } from './panel.tsx'
import { SettingsPage, type Form } from './settings.tsx'
import { Shelf } from './shelf.tsx'
import { showImage } from './store.ts'
import { CSS } from './styles.ts'
import { Tray } from './tray.tsx'
import { WishButton } from './wishes.tsx'

export const inject = ['slots', 'locale', 'uiConversation', 'configForms']

const SPACE = 'comfyChat'
const ADDRESS = `dsh-resource://${ID}`

/** What is used of DSH's browser services. The full types change between versions. */
export interface Host {
  effect(run: () => () => void, label?: string): void
  get(name: string): any
  inject(names: string[], use: (ctx: Host) => void): void
  locale: {
    register(space: string, dictionaries: Record<string, Record<Key, string>>): () => void
    bind(space: string): (key: Key) => string
    getLocale?(): { active: string }
    subscribe?(listener: () => void): () => void
  }
  slots: { inject(slot: string, use: () => unknown): () => void; register(options: Record<string, unknown>, view: (props: any) => ReactNode): () => void }
  uiConversation: { events: { register(definition: unknown): unknown } }
  configForms: { get(space: string): Form }
}

interface TurnState { turn: number; calls: string[] }

/** Collects the ids of the tool calls of each turn, so a gallery knows which images are its own. */
const turnCalls = {
  kind: TURN_KEY,
  match: (event: { type: string; data: { turn: number } }) =>
    event.type === 'turn/start' ? { id: String(event.data.turn), role: 'start' } : event.type === 'tool/call' ? { id: String(event.data.turn), role: 'update' } : null,
  start: (_context: unknown, matched: { event: { data: { turn: number } } }): TurnState => ({ turn: matched.event.data.turn, calls: [] }),
  update: (context: { state: TurnState }, matched: { event: { type: string; data: { callId: unknown } } }): TurnState =>
    matched.event.type === 'tool/call' ? { ...context.state, calls: [...context.state.calls, String(matched.event.data.callId)] } : context.state,
  buildLocationData: (context: { state?: TurnState }, scope: string, previous?: { value?: { calls?: string[] } }) => {
    if (scope !== 'turn' || context.state === undefined) return null
    if (previous?.value?.calls === context.state.calls) return previous
    return { kind: 'turn', turn: context.state.turn, key: TURN_KEY, value: { calls: context.state.calls } }
  },
}

export function apply(context: Context): void {
  const ctx = context as unknown as Host
  const on = (label: string, run: () => () => void): void => { ctx.effect(run, `${ID}: ${label}`) }
  const slot = (name: string, options: Record<string, unknown>, view: (props: any) => ReactNode): void => {
    on(name, () => ctx.slots.inject(name, () => ctx.slots.register({ name, locale: SPACE, ...options }, view)))
  }

  on('styles', () => {
    const style = document.createElement('style')
    style.dataset.plugin = ID
    style.textContent = CSS
    document.head.append(style)
    return () => { style.remove() }
  })
  on('dictionaries', () => ctx.locale.register(SPACE, dictionaries))
  ctx.uiConversation.events.register(turnCalls)
  mascots(ctx, SPACE)

  // Without DSH's sidebar the same panel opens over the page.
  let overlay: string | undefined
  const watchers = new Set<() => void>()
  const setOverlay = (session: string | undefined): void => { overlay = session; for (const watch of watchers) watch() }
  const open = (session: string, image: string, other?: string): void => {
    showImage(session, image, other)
    try {
      const sidebar = ctx.get('sidebarRight')
      if (sidebar === undefined) throw new Error('no sidebar')
      sidebar.openResource(`${ADDRESS}/${encodeURIComponent(session)}`)
    } catch { setOverlay(session) }
  }

  slot('conversation.chat.turnTail', { id: ID }, ({ t, ...props }: Omit<GalleryProps, 't' | 'open'> & { t: (key: Key) => string }) => <Gallery {...props} t={translator(t)} open={open} />)
  slot('conversation.input.dock', { id: ID, order: 50 }, ({ sessionId, t }: { sessionId: string; t: (key: Key) => string }) => <Tray sessionId={sessionId} t={translator(t)} open={open} />)

  slot('conversation.input.left', { id: ID, order: 50 }, ({ sessionId, t }: { sessionId: string; t: (key: Key) => string }) => <WishButton sessionId={sessionId} t={translator(t)} show={open} />)

  /** Only chats that DSH still lists can be opened. */
  const visitor = (session: string): (() => void) | undefined => {
    const workspace = ctx.get('uiWorkspace')
    const listed = ctx.get('sessions')?.list?.getSnapshot?.()?.ids?.includes(session) === true
    return workspace === undefined || !listed ? undefined : () => { workspace.openSession(session) }
  }
  const translate = ctx.locale.bind(SPACE)

  on('ready notice', () => notify(ctx.configForms.get(ID), translator(translate), (session) => { visitor(session)?.() }))

  // The entry in the left sidebar and the page it opens find each other by this id.
  slot('sidebar.panellist', { id: ID, order: 60, label: () => translate('shelf.title') }, ({ size }: { size?: number }) => <Icon name="images" size={size} />)
  slot('main', { key: ID }, ({ t }: { t: (key: Key) => string }) => <Shelf t={translator(t)} language={ctx.locale.getLocale?.().active ?? 'en'} visitor={visitor} />)

  slot('shell.overlay', { id: ID }, ({ t }: { t: (key: Key) => string }) => {
    const session = useSyncExternalStore((listener) => { watchers.add(listener); return () => { watchers.delete(listener) } }, () => overlay)
    return session === undefined ? null : <Overlay session={session} close={() => { setOverlay(undefined) }} t={translator(t)} />
  })

  let registered = false
  const tab = (inner: Host): void => {
    const tabs = inner.get('sidebarRightTabs')
    if (tabs === undefined || registered) return
    registered = true
    inner.effect(() => {
      const remove = tabs.register({ id: ID, kind: ID, patterns: [`${ADDRESS}/**`], canOpen: () => true, title: () => 'ComfyUI', keepMounted: false }) as (() => void) | undefined
      return () => { registered = false; remove?.() }
    }, `${ID}: sidebar tab`)
  }
  slot('sidebar.right.pane.tab', { key: ID }, SidebarTab)
  ctx.inject(['sidebarRightTabs'], tab)

  slot('plugins.bundle.config', { key: ID }, ({ t }: { t: (key: Key) => string }) => {
    const [form] = useState(() => ctx.configForms.get(ID))
    return <SettingsPage form={form} t={translator(t)} />
  })
}

/** One tab for each chat; it follows whichever image was opened last. */
function SidebarTab({ useTabInfo, t }: { useTabInfo?: () => { tab?: { contentId?: string } }; t: (key: Key) => string }): ReactNode {
  const address = useTabInfo?.().tab?.contentId ?? ''
  return <ImagePanel session={decodeURIComponent(address.split('/').at(-1) ?? '')} t={translator(t)} />
}

function Overlay({ session, close, t }: { session: string; close(): void; t: Translate }): ReactNode {
  useEffect(() => {
    const key = (event: KeyboardEvent): void => { if (event.key === 'Escape') close() }
    document.addEventListener('keydown', key)
    return () => { document.removeEventListener('keydown', key) }
  }, [close])
  return (
    <aside className="dcc dcc-overlay" aria-label={t('title')}>
      <header><strong>{t('title')}</strong><button type="button" className="dcc-btn" data-quiet aria-label={t('close')} title={t('close')} onClick={close}><Icon name="close" /></button></header>
      <ImagePanel session={session} t={t} />
    </aside>
  )
}
