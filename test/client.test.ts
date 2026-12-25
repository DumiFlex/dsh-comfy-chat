// The shipped browser bundle, loaded the way DSH loads it, in jsdom.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { afterEach, test } from 'node:test'
import { JSDOM } from 'jsdom'
import type { ReactNode } from 'react'
import { dictionaries, en, explain, translator, type Key } from '../src/client/locales.ts'
import { DEFAULTS, ID, ROUTE, type ImageView, type Preset, type SessionView, type ShelfImage } from '../src/wire.ts'

const require = createRequire(import.meta.url)
const bundle = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
const { window } = new JSDOM('<!doctype html><body><div id="root"></div></body>', { url: 'http://localhost/', pretendToBeVisual: true })
const { document } = window
// jsdom has no canvas; marks are not looked at here.
window.HTMLCanvasElement.prototype.getContext = (() => null) as never
Object.assign(globalThis, { window, document, FileReader: window.FileReader, getComputedStyle: window.getComputedStyle.bind(window), requestAnimationFrame: window.requestAnimationFrame.bind(window), IS_REACT_ACT_ENVIRONMENT: true })

const image = (n: number, more: Partial<ImageView> = {}): ImageView => ({ id: `i${n}`, n, kind: 'generate', status: 'done', prompt: 'a fox', workflow: 'Built-in', width: 512, height: 512, ...more })
let view: SessionView
let revision = 0
let shelf: ShelfImage[] = []
let presets: Preset[] = []
const visited: string[] = []
let detail: any
/** What the address of a picture answers; the browser itself is not here to load it. */
let picture: { status: number; error?: string } = { status: 200 }
let looks = 0
const sent: { path: string; body: any }[] = []
const show = (next: Partial<SessionView>): void => { view = { revision: ++revision, groups: [], sources: [], picks: [], editing: 'description', can: { find: false, cutout: false, extend: false }, wishes: {}, presets: [], ...next } }
globalThis.fetch = (async (address: string, init?: RequestInit) => {
  const path = address.slice(ROUTE.length + 1).split('?')[0]!
  let answer: unknown = { ...view, revision: ++revision }
  if (path === 'image') { looks++; return { ok: picture.status === 200, status: picture.status, json: async () => picture, blob: async () => ({}) } }
  if (init !== undefined) sent.push({ path, body: JSON.parse(String(init.body)) })
  if (path === 'workflows') answer = [{ id: 'built-in', name: 'Built-in', source: 'built-in' }, { id: 'comfyui:qwen.json', name: 'qwen', source: 'comfyui' }]
  if (path === 'choices') answer = { models: [{ name: 'sdxl/anime.safetensors' }, { name: 'photo.safetensors', note: 'people' }], usual: 'photo.safetensors', drafts: false, check: true, presets: [{ id: 'p1', name: 'Oil', kind: 'style' }, { id: 'p2', name: 'Mia', kind: 'character' }] }
  if (path === 'presets') answer = presets
  if (path === 'loras') answer = ['sd/oil.safetensors', 'mia.safetensors']
  if (path === 'words') answer = { words: 'oil painting' }
  if (path === 'finished') answer = { at: ++revision, chats: address.endsWith('at=') ? [] : [{ session: 'known', count: 2, failed: 0, prompt: 'a fox' }] }
  if (path === 'connection') answer = { ok: true, version: '0.50.0', device: 'Test GPU', workflows: 1 }
  if (path === 'open') answer = { image: 'i1', reason: sent.at(-1)!.body.name === 'plain.png' ? 'This picture does not say how it was made. You can edit it like any other.' : undefined, view: { ...view, revision: ++revision } }
  if (path === 'find') answer = { mask: 'data:image/png;base64,AAAA' }
  if (path === 'shelf') answer = { revision: ++revision, images: shelf }
  if (path === 'discard') answer = { kept: 1 }
  if (path === 'workflow') answer = detail
  if (path === 'configure') answer = { ...detail, setup: sent.at(-1)!.body.setup }
  return { ok: true, json: async () => answer }
}) as unknown as typeof fetch

const { act, createElement } = require('react') as typeof import('react')
const { createPortal } = require('react-dom') as typeof import('react-dom')
const { createRoot } = require('react-dom/client') as typeof import('react-dom/client')

// DSH's own image viewer, reduced to what this plugin hands it.
const provided = (name: string): unknown => name === '@deepseek-ai/dsh-client-ui-primitives/client' ? {
  ImageLightbox: ({ src, alt }: { src: string; alt: string }) => createPortal(createElement('img', { className: 'viewer', src, alt }), document.body),
  Menu: ({ open, anchor, items, onSelect }: any) => createElement('span', {}, anchor, open && items.filter((item: any) => item.type === undefined).map((item: any) => createElement('button', { key: item.id, role: 'menuitem', onClick: () => { onSelect(item.id) } }, item.label))),
} : require(name)

const views: Record<string, (props: any) => ReactNode> = {}
const disposers: (() => void)[] = []
const opened: string[] = []
const saved: unknown[] = []
const listeners = new Set<() => void>()
const form = { getSnapshot: () => snapshot, subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }, set: async (...args: unknown[]) => { saved.push(args); return true } }
const snapshot = { status: 'ready', value: DEFAULTS, base: {}, user: DEFAULTS, revision: 1, writable: true }
let language = 'en'
let switched = (): void => {}
let meetMascots = (_: unknown): void => {}
const ctx = {
  effect: (run: () => () => void) => { disposers.push(run()) },
  get: (name: string) => ({
    sidebarRight: { openResource: (address: string) => { opened.push(address) } },
    sessions: { list: { getSnapshot: () => ({ ids: ['known'] }) } },
    uiWorkspace: { openSession: (id: string) => { visited.push(id) } },
  } as Record<string, unknown>)[name],
  inject: (names: string[], use: (side: unknown) => void) => { if (names.includes('pixelMascots')) meetMascots = (pixelMascots) => { use({ effect: ctx.effect, pixelMascots }) } },
  locale: { register: () => () => {}, bind: () => (key: Key) => en[key], getLocale: () => ({ active: language }), subscribe: (listener: () => void) => { switched = listener; return () => {} } },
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
  assert.deepEqual(Object.keys(views).sort(), ['conversation.chat.turnTail', 'conversation.input.dock', 'conversation.input.left', 'main', 'plugins.bundle.config', 'shell.overlay', 'sidebar.panellist', 'sidebar.right.pane.tab'])
  assert.equal(document.querySelectorAll(`style[data-plugin="${ID}"]`).length, 1)
})

test('every text exists in every language of DSH, with the same blanks', () => {
  assert.deepEqual(Object.keys(dictionaries), ['en', 'zh', 'ja', 'es', 'fr', 'de', 'ru', 'pt'])
  const blanks = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort()
  for (const [language, texts] of Object.entries(dictionaries)) {
    assert.deepEqual(Object.keys(texts), Object.keys(en), language)
    for (const key of Object.keys(en) as Key[]) assert.deepEqual(blanks(texts[key]), blanks(en[key]), `${language} ${key}`)
  }
})

test('what the DSH side reports is shown in the language of the person', () => {
  const t = translator((key) => dictionaries.de![key])
  assert.equal(explain('ComfyUI is not reachable at http://127.0.0.1:8188. Start ComfyUI, or change the address in the plugin settings.', t),
    'ComfyUI ist unter http://127.0.0.1:8188 nicht erreichbar. Starten Sie ComfyUI, oder ändern Sie die Adresse in den Einstellungen des Plugins.')
  assert.equal(explain('ComfyUI did not accept the workflow.', t), 'ComfyUI hat den Workflow nicht angenommen.')
  assert.equal(explain('ComfyUI did not accept the workflow. KSampler: steps too big', t), 'ComfyUI hat den Workflow nicht angenommen. KSampler: steps too big')
  assert.equal(explain('KSampler: mat1 and mat2 must have the same dtype', t), 'KSampler: mat1 and mat2 must have the same dtype')
})

/** Sentences only the chat model gets to read. */
const FOR_THE_MODEL = [
  'Add this to the picture: {}.',
  'The workflow "{}" has no model that can be changed.', '"{}" is not one of the models for "{}". Available: {}. The user can allow more under "Set up a workflow" in the plugin settings.',
  '{} must be one of: {}.', '{} must be true or false.', '{} must be text.', 'This workflow has no option "{}". {}',
  'No image is picked. Name the image numbers, or ask the user to pick images.', 'There are no images in this chat yet.', 'There is no image {} in this chat. The newest is image {}.', 'Image {} is {}.',
  'The workflow "{}" has no place for a prompt.', 'The workflow "{}" has no saved prompt. Give one.', 'The workflow "{}" changes an existing picture. Choose one that makes new images in the plugin settings.',
  'At most {} models at a time.',
  'It has no adjustable options.', 'Its options are: {}.',
  'This workflow cannot start from a picture, so these are new takes on the same prompt.',
  'No edit workflow is chosen in the plugin settings, and ComfyUI has no complete set of files for an edit model the plugin knows ({}), so the picture is painted anew from the description. Colors rarely change this way: say that you tried the change, not that it worked, and that an edit model follows instructions better.',
  // Answers to requests the plugin's own pages never make.
  'Say what to find.', 'Say on which side.', 'Send JSON.', 'This is not JSON.', 'Unknown address.', 'Use GET or POST.', 'Unknown action.', 'Only imported workflows can be removed here.',
  // Seen in place of an image, never as text.
  'This image does not exist.', 'ComfyUI sent something that is not a picture.',
]

test('every problem the DSH side can report has a translation', () => {
  const bare = (text: string): string => text.replace(/\$?\{(?:[^{}]|\{[^{}]*\})*\}/g, '{}')
  const known = new Set([...Object.entries(en).filter(([key]) => key.startsWith('problem.')).map(([, text]) => bare(text)), ...FOR_THE_MODEL])
  const missing: string[] = []
  let seen = 0
  for (const file of ['comfy', 'graph', 'editors', 'library', 'routes', 'studio', 'workflow']) {
    const source = readFileSync(new URL(`../src/host/${file}.ts`, import.meta.url), 'utf8')
    for (const [, line] of source.matchAll(/(?:new (?:WorkflowError|ComfyError|GraphError|Refused)\(|\.error = |'failed', |return )(.*)/g)) {
      for (const [, plain, filled] of line!.matchAll(/'([A-Z][^']+ [^']+\.)'|`((?:[^`$]|\$\{[^`]*?\})+\.)`/g)) {
        const text = bare(plain ?? filled!)
        // Notes for the model start with what the user did.
        if (/^The user/.test(text) || !/[a-z]{3}/.test(text)) continue
        seen++
        if (!known.has(text)) missing.push(`${file}.ts: ${text}`)
      }
    }
  }
  assert.ok(seen > 40, `only ${seen} found`)
  assert.deepEqual(missing, [], 'add them to every file in src/client/locales as "problem.…", or to FOR_THE_MODEL when only the chat model reads them')
})

test('message box: a picture from the computer is opened next to the chat, or the button says what is missing', async () => {
  show({ sources: [image(1, { kind: 'source', again: true })] })
  await render('conversation.input.left')
  const choose = async (name: string): Promise<void> => {
    if (document.querySelector('.dcc-wishes') === null) await press('Settings for new images')
    const input = document.querySelector<HTMLInputElement>('.dcc-wishes input[type=file]')!
    Object.defineProperty(input, 'files', { configurable: true, value: [new window.File(['x'], name, { type: 'image/png' })] })
    await act(async () => { input.dispatchEvent(new window.Event('change', { bubbles: true })) })
    for (let round = 0; round < 50 && !sent.some(({ path, body }) => path === 'open' && body.name === name); round++) await act(async () => { await new Promise((done) => { setTimeout(done, 5) }) })
    for (let round = 0; round < 3; round++) await settle()
  }
  const before = opened.length
  await choose('plain.png')
  assert.equal(sent.find(({ path }) => path === 'open')!.body.picture, 'data:image/png;base64,eA==')
  assert.match(document.querySelector('.dcc-wishes')!.textContent!, /does not say how it was made/)
  await choose('owl.png')
  assert.equal(document.querySelector('.dcc-wishes'), null)
  assert.equal(opened.length, before + 1)
  opened.length = before
})

test('panel: no fixes where ComfyUI lacks the models for them', async () => {
  show({ groups: [{ id: 'g1', callId: 'mine', kind: 'generate', sources: [], images: [image(1)] }] })
  await render('sidebar.right.pane.tab', { useTabInfo: () => ({ tab: { contentId: `dsh-resource://${ID}/plain` } }) })
  await press('Mark an area')
  assert.doesNotMatch(container.textContent!, /Remove the background|More room|Find/)
})

test('panel: fixes and searches are sent, and an empty search says so', async () => {
  show({ groups: [{ id: 'g1', callId: 'mine', kind: 'generate', sources: [], images: [image(1)] }], can: { find: true, cutout: true, extend: true } })
  await render('sidebar.right.pane.tab', { useTabInfo: () => ({ tab: { contentId: `dsh-resource://${ID}/fixes` } }) })
  await press('Remove the background')
  assert.deepEqual(sent.at(-1), { path: 'act', body: { session: 'fixes', action: 'cutout', image: 'i1' } })
  await press('Left and right')
  assert.deepEqual(sent.at(-1)!.body, { session: 'fixes', action: 'extend', image: 'i1', side: 'wide' })
  await press('Mark an area')
  await type(container.querySelector<HTMLInputElement>('.dcc-find input')!, 'the door')
  await press('Find')
  assert.deepEqual(sent.at(-1), { path: 'find', body: { session: 'fixes', image: 'i1', words: 'the door' } })
  assert.match(container.textContent!, /Nothing like that was found/)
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

test('library: by day, searched, opened, and deleted only after a second question', async () => {
  const one = (n: number, more: Partial<ShelfImage>): ShelfImage => ({ id: `i${n}`, n, session: 'known', prompt: 'a fox', workflow: 'Built-in', width: 512, height: 512, ...more })
  shelf = [one(1, { made: Date.UTC(2026, 11, 25, 12) }), one(2, { made: Date.UTC(2026, 11, 24, 12), prompt: 'an owl', session: 'deleted' }), one(3, { prompt: 'a red fox' })]
  await render('main')
  assert.deepEqual([...container.querySelectorAll('h2')].map((day) => day.textContent), ['Friday, December 25, 2026', 'Thursday, December 24, 2026', 'Earlier'])
  assert.equal(container.querySelectorAll('[aria-label="Open the chat"]').length, 2)
  await press('Open the chat')
  assert.deepEqual(visited, ['known'])
  await press('Open: an owl')
  assert.ok(document.querySelector('.viewer'))
  await press('Select')
  await press('Select all')
  assert.match(container.textContent!, /3 selected/)
  await press('Select none')
  await press('Select: Friday, December 25, 2026')
  assert.match(container.textContent!, /1 selected/)
  const owl = [...container.querySelectorAll('.dcc-pick')].find((tile) => tile.getAttribute('aria-label') === 'Select: an owl')!
  await act(async () => { owl.dispatchEvent(new window.MouseEvent('click', { bubbles: true, shiftKey: true })) })
  assert.match(container.textContent!, /2 selected/)
  await press('Stop selecting')
  await press('Select: an owl')
  const fox = container.querySelectorAll('.dcc-pick')[2]!
  await act(async () => { fox.dispatchEvent(new window.MouseEvent('click', { bubbles: true, shiftKey: true })) })
  await press('Delete')
  assert.equal(sent.length, 0)
  assert.match(container.textContent!, /Delete 2 for good\?/)
  const search = container.querySelector('input')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(search, 'fox RED')
    search.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  // The owl is hidden now, so it is not deleted along with the rest.
  assert.match(container.textContent!, /Delete 1 for good\?/)
  await press('Delete for good')
  assert.deepEqual(sent.at(-1), { path: 'discard', body: { images: ['i3'] } })
  assert.match(container.textContent!, /Not deleted: 1\./)
  await press('Close message')
  assert.equal(container.querySelector('.dcc-error'), null)
})

test('pictures: a closed ComfyUI is not a deleted file, and they come back with it', async (t) => {
  const reach = 'ComfyUI is not reachable at http://127.0.0.1:8188. Start ComfyUI, or change the address in the plugin settings.'
  const fail = async (): Promise<void> => {
    await act(async () => { for (const img of container.querySelectorAll('img')) img.dispatchEvent(new window.Event('error')) })
    await settle()
  }
  const problems = () => [...container.querySelectorAll('.dcc-problem')].map((one) => one.textContent)
  const one = (n: number): ShelfImage => ({ id: `i${n}`, n, session: 'known', prompt: 'a fox', workflow: 'Built-in' })
  shelf = [one(1), one(2), one(3)]
  picture = { status: 503, error: reach }
  looks = 0
  await render('main')
  const real = globalThis.setTimeout
  let later = (): void => {}
  t.mock.method(globalThis, 'setTimeout', ((run: () => void, ms?: number) => { if (ms === 10_000) { later = run; return 0 } return real(run, ms) }) as never)
  await fail()
  assert.deepEqual(problems(), [reach, reach, reach])
  assert.equal(looks, 1, 'one picture asks for all of them')
  await act(async () => { later() })
  await settle()
  assert.equal(container.querySelectorAll('img').length, 0, 'still away')
  picture = { status: 200 }
  await act(async () => { later() })
  await settle()
  assert.deepEqual([problems(), container.querySelectorAll('img').length], [[], 3])
  picture = { status: 404, error: 'ComfyUI no longer has this image file.' }
  await fail()
  assert.deepEqual(new Set(problems()), new Set([picture.error]))
  picture = { status: 200 }
})

test('image menu: more like this, prompt, hide, and what an image cannot do is left out', async () => {
  show({ groups: [{ id: 'g1', callId: 'mine', kind: 'generate', sources: [], images: [image(1, { again: true }), image(2), image(3, { hidden: true })] }] })
  const copied: string[] = []
  Object.defineProperty(globalThis.navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => { copied.push(text) } } })
  await render('conversation.chat.turnTail', turn('mine'))
  const items = () => [...container.querySelectorAll('[role=menuitem]')].map((one) => one.textContent)
  await press('More for image 1')
  assert.deepEqual(items(), ['More like this', 'Edit', 'Compare', 'Copy image', 'Copy prompt', 'Download', 'Hide'])
  await press('More like this')
  assert.deepEqual(sent.at(-1), { path: 'act', body: { session: `s${session}`, action: 'again', image: 'i1' } })
  await press('More for image 2')
  assert.equal(items().includes('More like this'), false)
  await press('Copy prompt')
  assert.deepEqual(copied, ['a fox'])
  await press('Copied')
  await press('Hide')
  assert.deepEqual(sent.at(-1), { path: 'hide', body: { session: `s${session}`, image: 'i2' } })
  assert.equal(container.querySelectorAll('.dcc-tile').length, 2)
  await press('Show 1 hidden')
  assert.equal(container.querySelectorAll('.dcc-tile').length, 3)
})

test('gallery: arrow keys go from image to image', async () => {
  show({ groups: [{ id: 'g1', callId: 'mine', kind: 'generate', sources: [], images: [image(1), image(2)] }, { id: 'g2', callId: 'mine', kind: 'upscale', sources: [1], images: [image(3)] }] })
  await render('conversation.chat.turnTail', turn('mine'))
  const tiles = [...container.querySelectorAll<HTMLButtonElement>('.dcc-pick')]
  const arrow = (key: string): void => { document.activeElement!.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })) }
  tiles[0]!.focus()
  arrow('ArrowRight')
  assert.equal(document.activeElement, tiles[1])
  arrow('ArrowRight')
  assert.equal(document.activeElement, tiles[2], 'also into the next set')
  arrow('ArrowRight')
  arrow('Home')
  assert.equal(document.activeElement, tiles[0])
})

test('bar: everything picked is one download, and two images can be compared', async () => {
  show({ groups: [{ id: 'g1', callId: 'c', kind: 'generate', sources: [], images: [image(1), image(2), image(3)] }], picks: ['i1'] })
  await render('conversation.input.dock')
  const link = () => container.querySelector<HTMLAnchorElement>('a[download]')!.getAttribute('href')
  assert.equal(link(), `${ROUTE}/image?id=i1&download`)
  assert.equal(container.querySelector('[aria-label="Compare"]'), null)
  await act(async () => { root?.unmount() })
  show({ ...view, picks: ['i1', 'i3'] })
  await render('conversation.input.dock')
  assert.equal(link(), `${ROUTE}/images?ids=i1,i3`)
  await press('Compare')
  const chat = `s${session}`
  assert.equal(opened.at(-1), `dsh-resource://${ID}/${chat}`)
  await act(async () => { root?.unmount() })
  await render('sidebar.right.pane.tab', { useTabInfo: () => ({ tab: { contentId: `dsh-resource://${ID}/${chat}` } }) })
  const slider = container.querySelector<HTMLInputElement>('.dcc-compare input[type=range]')!
  assert.deepEqual([...container.querySelectorAll('.dcc-compare img')].map((one) => one.getAttribute('src')), [`${ROUTE}/image?id=i1`, `${ROUTE}/image?id=i3`])
  assert.equal(slider.getAttribute('aria-label'), 'How much of image 3 to show')
  await press('Stop comparing')
  assert.equal(container.querySelector('.dcc-compare'), null)
})

test('panel: the prompt can be changed and run again with the same seed', async () => {
  show({ groups: [{ id: 'g1', callId: 'c', kind: 'generate', sources: [], images: [image(1, { again: true, seed: 5 })] }] })
  await render('sidebar.right.pane.tab', { useTabInfo: () => ({ tab: { contentId: `dsh-resource://${ID}/prompts` } }) })
  const text = [...container.querySelectorAll('textarea')].find((one) => one.value !== '')!
  assert.equal(text.value, 'a fox')
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')!.set!.call(text, 'a red fox')
    text.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  await act(async () => { container.querySelector<HTMLInputElement>('.dcc-again input[type=checkbox]')!.click() })
  await press('Make new images')
  assert.deepEqual(sent.at(-1), { path: 'act', body: { session: 'prompts', action: 'again', image: 'i1', prompt: 'a red fox', sameSeed: true } })
})

test('ready notice: only when turned on and allowed, and only while DSH is not in front', async (t) => {
  const shown: any[] = []
  class Notice { static permission = 'default'; static requestPermission = async () => Notice.permission; onclick?: () => void; constructor(title: string, options: any) { shown.push({ title, ...options, press: () => this.onclick!() }) } close(): void {} }
  ;(globalThis as any).Notification = Notice
  t.after(() => { delete (globalThis as any).Notification; snapshot.value = DEFAULTS; for (const listener of listeners) listener() })
  await render('plugins.bundle.config')
  const box = (): HTMLInputElement => [...container.querySelectorAll('input')].find((one) => one.labels?.[0]?.textContent === 'Tell me when images are ready')!
  Notice.permission = 'denied'
  await act(async () => { box().click() })
  assert.match(container.textContent!, /Your browser blocks notices/)
  assert.doesNotMatch(JSON.stringify(saved), /notify/)
  Notice.permission = 'granted'
  await act(async () => { box().click() })
  assert.match(JSON.stringify(saved), /"notify",true/)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  snapshot.value = { ...DEFAULTS, notify: true }
  for (const listener of listeners) listener()
  const rest = (): Promise<void> => new Promise((done) => { setImmediate(() => { setImmediate(done) }) })
  await rest()
  document.hasFocus = () => true
  t.mock.timers.tick(3000); await rest()
  assert.equal(shown.length, 0)
  document.hasFocus = () => false
  t.mock.timers.tick(3000); await rest()
  assert.deepEqual([shown[0]?.title, shown[0]?.body], ['Images are ready', 'a fox'])
  window.focus = () => {}
  shown[0].press()
  assert.equal(visited.at(-1), 'known')
})

test('bar: several picked images can become one', async () => {
  show({ picks: ['i1', 'i2'], groups: [{ id: 'g1', callId: 'c', kind: 'combine', change: 'both cats', sources: [1, 2], images: [image(1), image(2)] }] })
  await render('conversation.input.dock')
  await press('Combine')
  const box = container.querySelector('.dcc-tray input')! as HTMLInputElement
  assert.match(box.placeholder, /image 1.*image 2/)
  await act(async () => { Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(box, 'both on a sofa'); box.dispatchEvent(new window.Event('input', { bubbles: true })) })
  await press('Make one image')
  assert.deepEqual(sent.at(-1)!.body, { session: `s${session}`, action: 'combine', change: 'both on a sofa' })
  await act(async () => { root?.unmount() })
  await render('conversation.chat.turnTail', turn('c'))
  assert.match(container.textContent!, /Combined from images 1, 2: both cats/)
})

/** Types into a field the way React notices. */
async function type(field: Element, value: string): Promise<void> {
  const kind = field.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement : field.tagName === 'SELECT' ? window.HTMLSelectElement : window.HTMLInputElement
  await act(async () => {
    Object.getOwnPropertyDescriptor(kind.prototype, 'value')!.set!.call(field, value)
    field.dispatchEvent(new window.Event(field.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
    field.dispatchEvent(new window.FocusEvent('focusout', { bubbles: true }))
  })
  await settle()
}
const field = (label: string): HTMLElement => {
  const found = [...container.querySelectorAll<HTMLInputElement>('input, select, textarea')].find((one) => one.getAttribute('aria-label') === label || one.labels?.[0]?.textContent?.startsWith(label))
  assert.ok(found, label)
  return found
}

test('settings: styles and characters are added, changed and removed', async () => {
  presets = [{ id: 'p1', name: 'Mia', kind: 'character', words: 'red hair', picture: 'x.png' }]
  await render('plugins.bundle.config')
  await press('Add a style or character')
  await type(field('Name'), 'Oil')
  await type(field('LoRA'), 'sd/oil.safetensors')
  assert.equal((field('Words') as HTMLTextAreaElement).value, 'oil painting', 'taken from the file')
  await type(field('Strength'), '0.7')
  await press('Save')
  assert.deepEqual(sent.at(-1), { path: 'preset', body: { preset: { name: 'Oil', kind: 'style', words: 'oil painting', lora: 'sd/oil.safetensors', strength: 0.7 } } })
  await press('Change Mia')
  await type(field('Words'), 'red hair, freckles')
  await press('Save')
  assert.deepEqual(sent.at(-1)!.body.preset, { id: 'p1', name: 'Mia', kind: 'character', words: 'red hair, freckles', picture: 'x.png' })
  await press('Remove Mia')
  assert.notEqual(sent.at(-1)!.path, 'forget')
  await press('Remove for good')
  assert.deepEqual(sent.at(-1), { path: 'forget', body: { id: 'p1' } })
})

test('panel: an image can be kept as a character', async () => {
  show({ groups: [{ id: 'g1', callId: 'c', kind: 'generate', sources: [], images: [image(1, { presets: ['Oil'] })] }] })
  await render('sidebar.right.pane.tab', { useTabInfo: () => ({ tab: { contentId: `dsh-resource://x/s${session + 1}` } }) })
  assert.match(container.textContent!, /Styles and charactersOil/)
  await type(field('Name'), 'Ada')
  await type(field('Words'), 'a tall woman')
  await press('Save the character')
  assert.deepEqual(sent.at(-1), { path: 'preset', body: { image: 'i1', preset: { name: 'Ada', kind: 'character', words: 'a tall woman' } } })
  assert.match(container.textContent!, /Ada is saved/)
})

test('unloading the plugin removes its styles', () => {
  for (const dispose of disposers) dispose()
  assert.equal(document.querySelectorAll('style[data-plugin]').length, 0)
})

test('mascots: they hear when all images are through, and our things leave with us', async () => {
  const reacted: unknown[] = []
  const brought: { avoid: () => Element[]; places: { elements: () => Element[] }[] }[] = []
  let removed = 0
  const before = disposers.length
  meetMascots({ add: (one: (typeof brought)[0]) => { brought.push(one); return { react: (what: string, { text }: { text: string }) => { reacted.push([what, text]); return true }, remove: () => { removed++ } } } })
  const group = (...images: ImageView[]) => ({ groups: [{ id: 'g', callId: 'c', kind: 'generate' as const, sources: [], images }] })
  show({ ...group(image(1), image(2)), picks: ['i1'] })
  await render('conversation.input.dock')
  assert.equal(reacted.length, 0, 'images that were there already are not news')
  assert.equal(brought[0]!.avoid().length, 1)
  assert.deepEqual(brought[0]!.places[0]!.elements(), brought[0]!.avoid())
  const wait = (ms: number): Promise<void> => act(async () => { await new Promise((done) => { setTimeout(done, ms) }) })
  show({ ...group(image(1), image(2, { status: 'running' }), image(3, { status: 'queued' })), picks: ['i1'] })
  await wait(2600)
  show({ ...group(image(1), image(2), image(3, { status: 'running' })), picks: ['i1'] })
  await wait(500)
  assert.equal(reacted.length, 0, 'not all are through')
  show({ ...group(image(1), image(2), image(3)), picks: ['i1'] })
  await wait(500)
  assert.deepEqual(reacted, [['paint', '2 pictures are ready!']])
  switched()
  assert.equal(brought.length, 1, 'the same language')
  language = 'de'
  switched()
  assert.deepEqual([brought.length, removed], [2, 1])
  disposers.splice(before).forEach((stop) => { stop() })
  assert.equal(removed, 2)
})

test('settings: a workflow keeps how its model likes to be asked, and the words every image gets', async () => {
  detail = { id: 'comfyui:qwen.json', name: 'qwen', source: 'comfyui', kind: 'generate', style: 'tags', found: { prompt: '2.text', negative: '3.text', options: [] }, setup: {}, spots: [], outputs: [], models: undefined }
  await render('plugins.bundle.config')
  const labelled = (label: string): any => document.getElementById([...container.querySelectorAll('label')].find((one) => one.textContent === label)?.htmlFor ?? '')
  const choose = async (element: any, value: string): Promise<void> => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), 'value')!.set!.call(element, value)
      element.dispatchEvent(new window.Event(element.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
      if (element.tagName !== 'SELECT') element.dispatchEvent(new window.FocusEvent('focusout', { bubbles: true }))
    })
    await settle()
  }
  await choose(labelled('Choose a workflow'), 'comfyui:qwen.json')
  assert.equal(labelled('Prompt style').options[0].textContent, 'Automatic: Tags')
  await choose(labelled('Prompt style'), 'sentences')
  assert.deepEqual(sent.at(-1), { path: 'configure', body: { id: 'comfyui:qwen.json', setup: { style: 'sentences' } } })
  await choose(labelled('Start of every prompt'), 'masterpiece')
  assert.equal(sent.at(-1)!.body.setup.start, 'masterpiece')
  await choose(labelled('Always avoid'), 'worst quality')
  assert.equal(sent.at(-1)!.body.setup.avoid, 'worst quality')
})

test('message box: shape, number, model, drafts and prompt check for this chat', async () => {
  show({ wishes: { shape: 'tall', count: 3 } })
  await render('conversation.input.left')
  assert.match(container.textContent!, /9:16 · 3/)
  await press('Settings for new images: 9:16 · 3')
  const pop = document.querySelector('.dcc-wishes')!
  const within = (label: string): HTMLElement => {
    const found = [...pop.querySelectorAll<HTMLElement>('button, input, select')].find((one) => one.getAttribute('aria-label') === label || one.textContent === label || (one as HTMLInputElement).labels?.[0]?.textContent?.startsWith(label))
    assert.ok(found, label)
    return found
  }
  const wished = async (label: string): Promise<unknown> => { await act(async () => { within(label).click() }); await settle(); assert.equal(sent.at(-1)!.path, 'wish'); return sent.at(-1)!.body.wishes }
  assert.equal(within('9:16').getAttribute('aria-pressed'), 'true')
  assert.deepEqual(await wished('16:9'), { shape: 'wide', count: 3 })
  assert.deepEqual(await wished('4'), { shape: 'tall', count: 4 })
  assert.deepEqual(await wished('Drafts first'), { shape: 'tall', count: 3, drafts: true })
  assert.equal((within('Show me the prompt first') as HTMLInputElement).checked, true, 'the plugin setting is what counts until changed here')
  assert.deepEqual(await wished('Show me the prompt first'), { shape: 'tall', count: 3, check: false })
  assert.deepEqual(await wished('Mia'), { shape: 'tall', count: 3, presets: ['p2'] })
  assert.deepEqual(await wished('Reset'), {})
  const model = within('Model') as HTMLSelectElement
  assert.deepEqual([...model.options].map((one) => one.textContent), ['Usual: photo', 'anime', 'photo (people)'])
  await act(async () => { model.value = 'sdxl/anime.safetensors'; model.dispatchEvent(new window.Event('change', { bubbles: true })) })
  assert.deepEqual(sent.at(-1)!.body.wishes, { shape: 'tall', count: 3, model: 'sdxl/anime.safetensors' })
  await act(async () => { document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
  assert.equal(document.querySelector('.dcc-wishes'), null)
})

test('gallery: a prompt that waits for the person can be changed, sent or declined', async () => {
  show({ groups: [{ id: 'g1', callId: 'c', kind: 'generate', sources: [], asking: ['a fox', 'a cat'], images: [image(1, { status: 'asking' }), image(2, { status: 'asking' })] }] })
  await render('conversation.chat.turnTail', turn('c'))
  assert.equal(container.querySelectorAll('.dcc-tile').length, 0)
  const boxes = [...container.querySelectorAll('textarea')]
  assert.deepEqual(boxes.map((box) => box.value), ['a fox', 'a cat'])
  await act(async () => { Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')!.set!.call(boxes[0], 'a red fox'); boxes[0]!.dispatchEvent(new window.Event('input', { bubbles: true })) })
  await press('Make the images')
  assert.deepEqual(sent.at(-1), { path: 'approve', body: { session: `s${session}`, group: 'g1', prompts: ['a red fox', 'a cat'] } })
  await press('Do not make them')
  assert.deepEqual(sent.at(-1)!.body, { session: `s${session}`, group: 'g1' })
})

test('drafts are named as such and can be finished, from the bar and from the menu', async () => {
  show({ picks: ['i1'], groups: [{ id: 'g1', callId: 'c', kind: 'generate', sources: [], images: [image(1, { draft: true }), image(2)] }] })
  await render('conversation.chat.turnTail', turn('c'))
  assert.match(container.textContent!, /1 · draft/)
  await press('More for image 1')
  await press('Finish')
  assert.deepEqual(sent.at(-1)!.body, { session: `s${session}`, action: 'finish', images: ['i1'] })
  await act(async () => { root?.unmount() })
  await render('conversation.input.dock')
  await press('Finish')
  assert.deepEqual(sent.at(-1)!.body, { session: `s${session}`, action: 'finish' })
})

test('gallery: says about how long it takes, or that other programs come first', async () => {
  const group = { callId: 'c', kind: 'generate' as const, sources: [], images: [image(1, { status: 'queued' })] }
  show({ groups: [{ ...group, id: 'g1', left: 42 }, { ...group, id: 'g2', left: 130 }, { ...group, id: 'g3', others: 2 }] })
  await render('conversation.chat.turnTail', turn('c'))
  assert.match(container.textContent!, /About 45 s left.*About 2 min left.*Jobs ahead: 2/)
})
