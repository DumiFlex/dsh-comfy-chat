// The shipped browser bundle, loaded the way DSH loads it, in jsdom.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { afterEach, test } from 'node:test'
import { JSDOM } from 'jsdom'
import type { ReactNode } from 'react'
import { en, zh } from '../src/client/locales.ts'
import { DEFAULTS, ID, ROUTE, type ImageView, type SessionView } from '../src/wire.ts'

const require = createRequire(import.meta.url)
const bundle = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
const { window } = new JSDOM('<!doctype html><body><div id="root"></div></body>', { url: 'http://localhost/', pretendToBeVisual: true })
const { document } = window
Object.assign(globalThis, { window, document, requestAnimationFrame: window.requestAnimationFrame.bind(window), IS_REACT_ACT_ENVIRONMENT: true })

const image = (n: number, more: Partial<ImageView> = {}): ImageView => ({ id: `i${n}`, n, kind: 'generate', status: 'done', prompt: 'a fox', workflow: 'Built-in', width: 512, height: 512, ...more })
let view: SessionView
let revision = 0
const sent: { path: string; body: any }[] = []
const show = (next: Partial<SessionView>): void => { view = { revision: ++revision, groups: [], sources: [], picks: [], editing: 'description', ...next } }
globalThis.fetch = (async (address: string, init?: RequestInit) => {
  const path = address.slice(ROUTE.length + 1).split('?')[0]!
  let answer: unknown = { ...view, revision: ++revision }
  if (init !== undefined) sent.push({ path, body: JSON.parse(String(init.body)) })
  if (path === 'workflows') answer = [{ id: 'built-in', name: 'Built-in', source: 'built-in' }, { id: 'comfyui:qwen.json', name: 'qwen', source: 'comfyui' }]
  if (path === 'connection') answer = { ok: true, version: '0.50.0', device: 'Test GPU', workflows: 1 }
  return { ok: true, json: async () => answer }
}) as unknown as typeof fetch

const { act, createElement } = require('react') as typeof import('react')
const { createPortal } = require('react-dom') as typeof import('react-dom')
const { createRoot } = require('react-dom/client') as typeof import('react-dom/client')

// DSH's own image viewer, reduced to what this plugin hands it.
const provided = (name: string): unknown => name === '@deepseek-ai/dsh-client-ui-primitives/client' ? { ImageLightbox: ({ src, alt }: { src: string; alt: string }) => createPortal(createElement('img', { className: 'viewer', src, alt }), document.body) } : require(name)

const views: Record<string, (props: any) => ReactNode> = {}
const disposers: (() => void)[] = []
const opened: string[] = []
const saved: unknown[] = []
const form = { getSnapshot: () => snapshot, subscribe: () => () => {}, set: async (...args: unknown[]) => { saved.push(args); return true } }
const snapshot = { status: 'ready', value: DEFAULTS, base: {}, user: DEFAULTS, revision: 1, writable: true }
const ctx = {
  effect: (run: () => () => void) => { disposers.push(run()) },
  get: (name: string) => (name === 'sidebarRight' ? { openResource: (address: string) => { opened.push(address) } } : undefined),
  inject: () => {},
  locale: { register: () => () => {} },
  slots: {
    inject: (_: string, use: () => unknown) => { use(); return () => {} },
    register: (options: { name: string }, component: (props: any) => ReactNode) => { views[options.name] = component; return () => {} },
  },
  uiConversation: { events: { register: () => {} } },
  configForms: { get: () => form },
}
;(window as any).__ModuleLoader__ = { load: ({ id, factory }: any) => { assert.equal(id, ID); factory(provided).apply(ctx) } }
new Function(bundle)()

let root: ReturnType<typeof createRoot> | undefined
let session = 0
const container = document.getElementById('root')!
const settle = (): Promise<void> => act(async () => { await new Promise((done) => { setTimeout(done, 20) }) })
async function render(slot: string, props: object = {}): Promise<void> {
  root = createRoot(container)
  await act(async () => { root!.render(createElement(views[slot]!, { t: (key: keyof typeof en) => en[key], sessionId: `s${++session}`, ...props })) })
  await settle()
}
const press = async (label: string): Promise<void> => {
  const button = [...container.querySelectorAll('button')].find((one) => one.getAttribute('aria-label') === label || one.textContent === label)
  assert.ok(button, `button "${label}"`)
  await act(async () => { button.click() })
  await settle()
}
afterEach(async () => { await act(async () => { root?.unmount() }); root = undefined; sent.length = 0 })
const turn = (...calls: string[]) => ({ turn: { data: { get: () => ({ calls }) } } })

test('uses its own places in DSH and leaves the attachment strip alone', () => {
  assert.deepEqual(Object.keys(views).sort(), ['conversation.chat.turnTail', 'conversation.input.dock', 'plugins.bundle.config', 'shell.overlay', 'sidebar.right.pane.tab'])
  assert.equal(document.querySelectorAll(`style[data-plugin="${ID}"]`).length, 1)
})

test('every text exists in English and Chinese, with the same blanks', () => {
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort())
  const blanks = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort()
  for (const key of Object.keys(en) as (keyof typeof en)[]) assert.deepEqual(blanks(zh[key]), blanks(en[key]), key)
})

test('gallery: only this turn, with progress, failures and picking', async () => {
  show({ picks: ['i2'], groups: [
    { id: 'g1', callId: 'mine', kind: 'generate', sources: [], images: [image(1), image(2), image(3, { status: 'running', progress: 0.4 }), image(4, { status: 'failed', error: 'Out of memory' })] },
    { id: 'g2', callId: 'other', kind: 'generate', sources: [], images: [image(5)] },
  ] })
  await render('conversation.chat.turnTail', turn('mine'))
  assert.equal(container.querySelectorAll('.dcc-tile').length, 4)
  assert.equal(container.querySelectorAll('[data-picked]').length, 1)
  assert.match(container.textContent!, /3 · 40%.*Out of memory.*4 · failed/)
  await press('Pick image 1')
  assert.deepEqual(sent.at(-1), { path: 'pick', body: { session: `s${session}`, toggle: 'i1' } })
  await press('Cancel image 3')
  await press('Try again')
  assert.deepEqual(sent.slice(-2).map(({ path, body }) => [path, body.image]), [['cancel', 'i3'], ['act', 'i4']])
  await press('Open image 1')
  assert.deepEqual([opened, document.querySelector('.viewer')?.getAttribute('src')], [[], `${ROUTE}/image?id=i1`])
  await press('Open image 1 in the sidebar')
  assert.deepEqual(opened, [`dsh-resource://${ID}/s${session}`])
})

test('gallery: nothing at all under a turn without images', async () => {
  show({})
  await render('conversation.chat.turnTail', turn())
  assert.equal(container.innerHTML, '')
})

test('bar: hidden without picks, otherwise acts on them', async () => {
  show({ groups: [{ id: 'g1', callId: 'c', kind: 'generate', sources: [], images: [image(1), image(2)] }] })
  await render('conversation.input.dock')
  assert.equal(container.innerHTML, '')
  await act(async () => { root?.unmount() })
  show({ ...view, picks: ['i1', 'i2'] })
  await render('conversation.input.dock')
  assert.match(container.textContent!, /2 picked/)
  await press('Variations')
  await press('Big changes')
  assert.deepEqual(sent.at(-1)!.body, { session: `s${session}`, action: 'vary', strength: 'big' })
})

test('settings: connection, workflows, and a change is saved', async () => {
  await render('plugins.bundle.config')
  assert.match(container.textContent!, /Connected\. 1 saved workflows found\..*0\.50\.0.*Test GPU/)
  const edit = [...container.querySelectorAll('select')].find((select) => select.previousElementSibling?.textContent === 'Edit' || select.getAttribute('aria-label') === 'Edit' || select.labels?.[0]?.textContent?.startsWith('Edit'))
  assert.ok(edit, 'the Edit choice has a label')
  await act(async () => { edit.value = 'comfyui:qwen.json'; edit.dispatchEvent(new window.Event('change', { bubbles: true })) })
  await settle()
  assert.match(JSON.stringify(saved), /editWorkflow.*comfyui:qwen\.json/)
})

test('unloading the plugin removes its styles', () => {
  for (const dispose of disposers) dispose()
  assert.equal(document.querySelectorAll('style[data-plugin]').length, 0)
})
