// The host half against a stand-in ComfyUI: images, picks, tools, addresses.
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises'
import { createServer, request } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { Comfy } from '../src/host/comfy.ts'
import { readSettings } from '../src/host/config.ts'
import { readPicture } from '../src/host/files.ts'
import { Library, safeName } from '../src/host/library.ts'
import { registerNotice } from '../src/host/notice.ts'
import { handle, hostAllowed } from '../src/host/routes.ts'
import { Studio } from '../src/host/studio.ts'
import { makeTools, readSource } from '../src/host/tools.ts'
import { ROUTE, type SessionView } from '../src/wire.ts'
import { fakeComfy, png, type FakeComfy } from './fake-comfy.ts'

let fake: FakeComfy
let dir: string
let config: Record<string, unknown>
let comfy: Comfy
let library: Library
let studio: Studio
let key: string | undefined
const HOME = process.env.DSH_HOME

const settings = () => readSettings(config)
function start(): void {
  comfy = new Comfy({ baseUrl: () => settings().baseUrl, apiKey: async () => key, onEvent: (event) => { studio.onEvent(event) } })
  library = new Library(comfy, dir)
  studio = new Studio(comfy, library, settings, dir)
}
beforeEach(async () => {
  fake = await fakeComfy()
  dir = await mkdtemp(join(tmpdir(), 'dcc-'))
  process.env.DSH_HOME = join(dir, 'home')
  config = { baseUrl: fake.url, imagesPerRequest: 2 }
  key = undefined
  start()
})
afterEach(async () => {
  comfy.close()
  await studio.close()
  await fake.close()
  await rm(dir, { recursive: true, force: true })
  if (HOME === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = HOME
})

const images = () => studio.view('s').groups.flatMap((group) => group.images)
async function finish(...numbers: number[]): Promise<void> {
  for (const n of numbers) {
    const id = fake.jobs[n - 1]!.id
    fake.finish(id)
    studio.onEvent({ type: 'finished', prompt: id })
  }
  await studio.settled('s', numbers, AbortSignal.timeout(5000))
}
const tool = (name: string) => makeTools({ studio, library, settings, attachments: () => ({ saveImage: async ({ data, mediaType }) => ({ attachmentId: 'a', mediaType, bytes: data.length, width: 1, height: 1 }) }) }).find((one) => one.name === name)!
const exec = (cwd?: string) => ({ callId: 'c2', agent: { id: 's', session: { id: 's', header: { cwd } } }, signal: AbortSignal.timeout(5000) })

test('generate: one job for each image, seeds count up, done images have a file and a size', async () => {
  await studio.generate('s', 'c1', { prompt: 'a fox', seed: 10 })
  assert.deepEqual(fake.jobs.map(({ workflow }) => workflow['5']!.inputs.seed), [10, 11])
  await finish(1, 2)
  assert.deepEqual(images().map(({ n, status, width }) => [n, status, width]), [[1, 'done', 512], [2, 'done', 512]])
  assert.equal(studio.view('s').groups[0]!.callId, 'c1')
})

test('pick, upscale, vary and edit: results stay in the same turn and know their source', async () => {
  await studio.generate('s', 'c1', { prompt: 'a fox' })
  await finish(1, 2)
  const [first, second] = images()
  studio.pick('s', first!.id)
  studio.pick('s', second!.id)
  studio.pick('s', first!.id)
  assert.deepEqual(studio.view('s').picks, [second!.id])
  await studio.upscale('s', studio.view('s').picks)
  assert.deepEqual(studio.view('s').picks, [], 'used picks are cleared')
  await studio.vary('s', [first!.id], 'big')
  assert.equal(fake.jobs.at(-1)!.workflow['5']!.inputs.denoise, 0.7)
  await studio.edit('s', [{ source: first!.id, change: 'a scarf', mask: png(512, 512) }])
  assert.ok(fake.requests.some(({ path, body }) => path === '/upload/mask' && body.includes('job-1.png')))
  assert.equal(fake.jobs.at(-1)!.workflow['2']!.inputs.text, 'a scarf')
  const groups = studio.view('s').groups
  assert.deepEqual(groups.map(({ kind, callId, sources }) => [kind, callId, sources]), [['generate', 'c1', []], ['upscale', 'c1', [2]], ['variation', 'c1', [1]], ['edit', 'c1', [1]]])
  assert.equal(groups[1]!.images[0]!.from, second!.id)
})

test('a failure says why and can be tried again; a cancelled image stays cancelled', async () => {
  await studio.generate('s', 'c1', { prompt: 'a fox' })
  studio.onEvent({ type: 'failed', prompt: 'job-1', error: 'KSampler: no' })
  const [failed, waiting] = images()
  assert.deepEqual([failed!.status, failed!.error], ['failed', 'KSampler: no'])
  await studio.cancel('s', waiting!.id)
  assert.ok(fake.requests.some(({ path }) => path === '/jobs/job-2/cancel'))
  studio.onEvent({ type: 'finished', prompt: 'job-2' })
  assert.equal(images()[1]!.status, 'cancelled')
  await studio.retry('s', failed!.id)
  assert.deepEqual(fake.jobs[2]!.workflow, fake.jobs[0]!.workflow)
  assert.equal(images()[0]!.status, 'queued')
})

test('a workflow ComfyUI refuses leaves no empty tiles, and the reason is passed on', async () => {
  fake.refuse = { error: { message: 'bad' }, node_errors: { 1: { class_type: 'CheckpointLoaderSimple', errors: [{ message: 'Value not in list', details: 'ckpt_name' }] } } }
  await assert.rejects(studio.generate('s', 'c1', { prompt: 'a fox' }), /CheckpointLoaderSimple: Value not in list ckpt_name/)
  assert.deepEqual(studio.view('s').groups, [])
  fake.refuse = undefined
  assert.deepEqual((await studio.generate('s', 'c1', { prompt: 'a fox' })).numbers, [1, 2])
})

test('after a DSH restart images are still there and running jobs are picked up again', async () => {
  await studio.generate('s', 'c1', { prompt: 'a fox' })
  await finish(1)
  await studio.close()
  comfy.close()
  fake.finish('job-2')
  start()
  await studio.ready
  assert.deepEqual(images().map(({ status }) => status), ['done', 'queued'])
  await studio.settled('s', [2], AbortSignal.timeout(6000))
  assert.equal(images()[1]!.status, 'done')
})

test('ComfyUI: reached without /api too, sends the key, and says when it is away', async () => {
  fake.old = true
  key = 'secret'
  assert.deepEqual(await comfy.stats(), { version: '0.50.0', device: 'Test GPU' })
  assert.equal(fake.requests.at(-1)!.headers.authorization, 'Bearer secret')
  config = { baseUrl: 'http://127.0.0.1:9' }
  await assert.rejects(comfy.stats(), /not reachable at http:\/\/127\.0\.0\.1:9/)
  assert.equal(readSettings({ baseUrl: '127.0.0.1:8188/' }).baseUrl, 'http://127.0.0.1:8188')
})

test('library: saved and imported workflows, names, settings and leftovers', async () => {
  assert.deepEqual((await library.list()).map(({ name }) => name), ['Built-in'])
  const flow = { 1: { class_type: 'LoadImage', inputs: { image: 'a.png' } }, 2: { class_type: 'SaveImage', inputs: { images: ['1', 0], filename_prefix: 'x' } } }
  fake.saved['My flow.json'] = flow
  assert.equal((await library.find('my FLOW')).id, 'comfyui:My flow.json')
  await assert.rejects(library.find('other'), /Available: Built-in, My flow/)
  const id = await library.import('../../evil.json', flow)
  assert.equal(id, 'imported:evil.json')
  assert.equal(await library.import('evil', flow), 'imported:evil 2.json')
  await assert.rejects(library.import('x', { hello: 1 }), /not a ComfyUI workflow/)
  await library.configure(id, { notes: ' good for faces ', prompt: '' })
  assert.deepEqual((await new Library(comfy, dir).detail(id)).setup, { notes: 'good for faces' })
  await library.remove(id)
  assert.equal((await library.setups())[id], undefined)
  assert.equal(safeName('C:\\a\\b:c?.json'), 'b_c_.json')
})

test('tools: the model is told not to describe what it has not seen, and sees images on request', async () => {
  const made = await tool('comfy_generate').execute({ prompt: 'a fox', count: 1 }, exec()) as { text: string }
  assert.match(made.text, /Started image 1\..*You have not seen them/)
  await assert.rejects(tool('comfy_look').execute({ images: [1] }, exec()), /not finished yet/)
  await finish(1)
  const look = await tool('comfy_look').execute({ images: [1] }, exec()) as { images: unknown[] }
  assert.equal(look.images.length, 1)
  config.showImagesToModel = 'never'
  await assert.rejects(tool('comfy_look').execute({ images: [1] }, exec()), /turned off/)
  await assert.rejects(tool('comfy_edit').execute({ action: 'upscale' }, exec()), /No image is picked/)
  await assert.rejects(tool('comfy_edit').execute({ action: 'upscale', images: [9] }, exec()), /There is no image 9/)
})

test('tools: models are listed with their notes, compared with the same seed, and kept by variations', async () => {
  const model = (at: number) => fake.jobs.at(at)!.workflow['1']!.inputs.ckpt_name
  await library.configure('built-in', { models: [{ name: 'photo.safetensors', note: 'photos, slow' }] })
  assert.match((await tool('comfy_workflows').execute({}, exec()) as { text: string }).text, /Built-in .*\n {2}Models: photo \(photos, slow\)/)
  await tool('comfy_generate').execute({ prompt: 'a fox', models: ['base', 'photo'] }, exec())
  assert.deepEqual([fake.jobs.length, model(0), model(1)], [2, 'base.safetensors', 'photo.safetensors'])
  assert.equal(fake.jobs[0]!.workflow['5']!.inputs.seed, fake.jobs[1]!.workflow['5']!.inputs.seed)
  await finish(1, 2)
  assert.deepEqual(images().map((image) => image.model), ['base.safetensors', 'photo.safetensors'])
  await tool('comfy_edit').execute({ action: 'vary', images: [2], count: 1 }, exec())
  assert.equal(model(-1), 'photo.safetensors')
  await tool('comfy_edit').execute({ action: 'edit', images: [2], change: 'at night', model: 'base' }, exec())
  assert.equal(model(-1), 'base.safetensors')
  await assert.rejects(tool('comfy_generate').execute({ prompt: 'x', models: ['anime'] }, exec()), /Available: base, photo/)
})

test('tools: "always" waits for the images and hands them over', async () => {
  config.showImagesToModel = 'always'
  const answer = tool('comfy_generate').execute({ prompt: 'a fox', count: 1 }, exec()) as Promise<{ text: string; images: unknown[] }>
  while (fake.jobs.length === 0) await new Promise((done) => { setTimeout(done, 5) })
  await finish(1)
  assert.equal((await answer).images.length, 1)
})

test('source pictures come from the chat folder or the attachments, and nowhere else', async () => {
  const work = join(dir, 'work')
  const attached = join(dir, 'home', 'attachments')
  await mkdir(work)
  await mkdir(attached, { recursive: true })
  await writeFile(join(work, 'a.png'), png(10, 20))
  await writeFile(join(attached, 'b'), png(10, 20))
  await writeFile(join(dir, 'secret.png'), png(10, 20))
  await writeFile(join(work, 'notes.png'), 'just some text that is long enough to look at')
  assert.equal((await readSource('@a.png', work)).bytes.length, 40)
  assert.equal((await readSource(join(attached, 'b'), undefined)).bytes.length, 40)
  await assert.rejects(readSource('../secret.png', work), /cannot be used/)
  await assert.rejects(readSource(join(dir, 'secret.png'), work), /cannot be used/)
  await assert.rejects(readSource('notes.png', work), /is not a PNG/)
  // Windows only lets administrators make links.
  if (process.platform !== 'win32') {
    await symlink(join(dir, 'secret.png'), join(work, 'link.png'))
    await assert.rejects(readSource('link.png', work), /cannot be used/)
  }
  await tool('comfy_edit').execute({ action: 'upscale', files: ['a.png'] }, exec(work))
  assert.deepEqual([fake.jobs[0]!.workflow['4']!.inputs.width, studio.view('s').sources.length], [20, 1])
})

test('the model hears about clicks once, and an error there never breaks the chat', async () => {
  let hook: (payload: unknown, next: () => Promise<unknown>) => Promise<{ messages: any[] }> = undefined!
  registerNotice({ on: (_: string, handler: typeof hook) => { hook = handler } } as never, studio)
  const ask = () => hook({ agent: { id: 's', session: { id: 's' } } }, async () => ({ kind: 'enter', messages: ['hi'] }))
  assert.equal((await ask()).messages.length, 1)
  await studio.generate('s', 'c1', { prompt: 'a fox' })
  await finish(1, 2)
  studio.pick('s', images()[1]!.id)
  const told = (await ask()).messages[1]
  assert.match(told.content[0].text, /Picked by the user now: 2\./)
  assert.ok(told.id !== undefined && told.role === 'user')
  assert.equal((await ask()).messages.length, 1)
  studio.briefing = () => { throw new Error('broken') }
  assert.equal((await ask()).messages.length, 1)
})

test('addresses: other sites cannot press buttons, the browser gets images but no ComfyUI address', async () => {
  const server = createServer((req, res) => { void handle({ get: () => undefined } as never, { comfy, studio, library }, req, res) })
  await new Promise<void>((done) => { server.listen(0, '127.0.0.1', done) })
  const port = (server.address() as AddressInfo).port
  const ask = (path: string, options: { method?: string; headers?: Record<string, string>; body?: string } = {}) => new Promise<{ status: number; headers: Record<string, unknown>; text: string }>((done, fail) => {
    const req = request({ port, host: '127.0.0.1', path: `${ROUTE}/${path}`, method: options.method, headers: options.headers }, (res) => {
      let text = ''
      res.on('data', (part) => { text += part }).on('end', () => { done({ status: res.statusCode!, headers: res.headers, text }) })
    })
    req.on('error', fail).end(options.body)
  })
  const json = { 'content-type': 'application/json' }
  try {
    assert.equal((await ask('workflows', { headers: { host: 'evil.example' } })).status, 403)
    assert.equal((await ask('free', { method: 'POST', headers: { ...json, 'sec-fetch-site': 'cross-site' }, body: '{}' })).status, 403)
    assert.equal((await ask('free', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' })).status, 415)
    assert.equal((await ask('nothing')).status, 404)
    await studio.generate('s', 'c1', { prompt: 'a fox', count: 1 })
    await finish(1)
    const view = await ask('session?id=s')
    assert.ok(!view.text.includes(fake.url))
    const { groups, revision } = JSON.parse(view.text) as SessionView
    assert.deepEqual(JSON.parse((await ask(`session?id=s&revision=${revision}`)).text), { revision })
    const image = await ask(`image?id=${groups[0]!.images[0]!.id}&download=a"b.png`)
    assert.deepEqual([image.status, image.headers['content-type'], image.headers['content-disposition']], [200, 'image/png', 'attachment; filename="a_b.png"'])
    assert.equal((await ask('image?id=nope')).status, 404)
    const picked = await ask('pick', { method: 'POST', headers: json, body: JSON.stringify({ session: 's', toggle: groups[0]!.images[0]!.id }) })
    assert.equal(JSON.parse(picked.text).picks.length, 1)
    const acted = await ask('act', { method: 'POST', headers: json, body: JSON.stringify({ session: 's', action: 'upscale' }) })
    assert.equal(JSON.parse(acted.text).groups[1].kind, 'upscale')
    assert.equal((await ask('act', { method: 'POST', headers: json, body: JSON.stringify({ session: 's', action: 'upscale' }) })).status, 422)
  } finally { server.close() }
})

test('host names and picture types are recognised', () => {
  for (const good of ['localhost:3000', '127.0.0.1:3000', '[::1]:3000', '192.168.1.5']) assert.equal(hostAllowed(good), true, good)
  for (const bad of ['evil.example', '127.0.0.1.evil.example', '', undefined]) assert.equal(hostAllowed(bad), false, String(bad))
  assert.deepEqual(readPicture(png(3, 4)), { mediaType: 'image/png', width: 3, height: 4 })
  assert.equal(readPicture(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), undefined)
})
