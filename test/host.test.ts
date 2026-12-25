// The host half against a stand-in ComfyUI: images, picks, tools, addresses.
import assert from 'node:assert/strict'
import { access, mkdtemp, mkdir, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { createServer, request } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { crc32 } from 'node:zlib'
import { afterEach, beforeEach, test } from 'node:test'
import { Comfy, readHistory } from '../src/host/comfy.ts'
import { readSettings } from '../src/host/config.ts'
import { editors } from '../src/host/editors.ts'
import { readPicture, workflowIn, zip } from '../src/host/files.ts'
import { markedPrompt, pointed } from '../src/host/editors.ts'
import { Library, safeName } from '../src/host/library.ts'
import { Presets } from '../src/host/presets.ts'
import { registerNotice } from '../src/host/notice.ts'
import { formatFor, Previews } from '../src/host/previews.ts'
import { dictionaries, explain, translator } from '../src/client/locales.ts'
import { handle, hostAllowed } from '../src/host/routes.ts'
import { fileName, Studio, without } from '../src/host/studio.ts'
import { makeTools, readSource } from '../src/host/tools.ts'
import { ROUTE, type SessionView } from '../src/wire.ts'
import { looksTagged, starter, styleOf } from '../src/host/workflow.ts'
import { fakeComfy, objectInfo, png, withFiles, withTools, type FakeComfy } from './fake-comfy.ts'

let fake: FakeComfy
let dir: string
let config: Record<string, unknown>
let comfy: Comfy
let library: Library
let studio: Studio
let presets: Presets
let key: string | undefined
const HOME = process.env.DSH_HOME

const settings = () => readSettings(config)
function start(): void {
  comfy = new Comfy({ baseUrl: () => settings().baseUrl, apiKey: async () => key, onEvent: (event) => { studio.onEvent(event) } })
  library = new Library(comfy, dir)
  presets = new Presets(comfy, dir)
  studio = new Studio(comfy, library, settings, dir, presets)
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
const tool = (name: string) => makeTools({ studio, library, presets, settings, attachments: () => ({ saveImage: async ({ data, mediaType }) => ({ attachmentId: 'a', mediaType, bytes: data.length, width: 1, height: 1 }) }) }).find((one) => one.name === name)!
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
  await tool('comfy_edit').execute({ action: 'edit', images: [2], change: 'at night', description: 'a fox at night', model: 'base' }, exec())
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
  const sum = 'ab'.repeat(32)
  await mkdir(join(attached, 'v1', 'objects', 'ab'), { recursive: true })
  await writeFile(join(attached, 'v1', 'objects', 'ab', sum), png(10, 20))
  const name = (known: string) => (known === 'bicycle.png' ? `sha256:${sum}` : undefined)
  assert.equal((await readSource('bicycle.png', work, name)).bytes.length, 40, 'an attached picture can be named')
  await assert.rejects(readSource('car.png', work, name), /give the full path/)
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
  const ask = () => hook({ agent: { id: 's', session: { id: 's' } } }, async () => ({ kind: 'enter', messages: [{ role: 'user', content: [{ type: 'image', attachment: { name: 'a.png', attachmentId: 'sha256:1' } }] }] }))
  assert.equal((await ask()).messages.length, 1)
  assert.equal(studio.attached('s', 'a.png'), 'sha256:1')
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

test('small pictures are made once, in the fast format, and only as many are kept as fit', async () => {
  const file = (name: string) => ({ filename: `${name}.png`, subfolder: '', type: 'output' })
  const made = (): number => fake.requests.filter(({ search }) => search.includes('preview=')).length
  const size = png(512, 512).length
  const previews = new Previews(comfy, size * 2)
  await Promise.all([previews.get('a', file('a')), previews.get('a', file('a'))])
  assert.equal(made(), 1)
  assert.match(fake.requests.at(-1)!.search, /preview=jpeg/)
  await previews.get('b', file('b'))
  await previews.get('a', file('a'))
  await previews.get('c', file('c'))
  assert.equal(made(), 3)
  await previews.get('a', file('a'))
  assert.equal(made(), 3)
  await previews.get('b', file('b'))
  assert.equal(made(), 4)
  const seeThrough = png(8, 8)
  seeThrough[25] = 6
  assert.equal(formatFor(seeThrough), 'webp;82')
})

test('addresses: other sites cannot press buttons, the browser gets images but no ComfyUI address', async () => {
  const server = createServer((req, res) => { void handle({ get: () => undefined } as never, { comfy, studio, library, presets, previews: new Previews(comfy) }, req, res) })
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
    const image = await ask(`image?id=${groups[0]!.images[0]!.id}&download`)
    assert.deepEqual([image.status, image.headers['content-type'], image.headers['content-disposition']], [200, 'image/png', `attachment; filename="fox-1.png"; filename*=UTF-8''fox-1.png`])
    const both = await ask(`images?ids=${groups[0]!.images[0]!.id},nope`)
    assert.deepEqual([both.status, both.headers['content-type'], both.text.slice(0, 2)], [200, 'application/zip', 'PK'])
    assert.equal((await ask('images?ids=nope')).status, 404)
    assert.equal((await ask('image?id=nope')).status, 404)
    const picture = `image?id=${groups[0]!.images[0]!.id}`
    fake.gone = true
    assert.equal((await ask(picture)).status, 404, 'the file was deleted')
    fake.gone = false
    config.baseUrl = 'http://127.0.0.1:9'
    const away = await ask(picture)
    assert.deepEqual([away.status, /not reachable/.test(away.text)], [503, true], 'ComfyUI is only closed')
    config.baseUrl = fake.url
    const picked = await ask('pick', { method: 'POST', headers: json, body: JSON.stringify({ session: 's', toggle: groups[0]!.images[0]!.id }) })
    assert.equal(JSON.parse(picked.text).picks.length, 1)
    const acted = await ask('act', { method: 'POST', headers: json, body: JSON.stringify({ session: 's', action: 'upscale' }) })
    assert.equal(JSON.parse(acted.text).groups[1].kind, 'upscale')
    const more = await ask('act', { method: 'POST', headers: json, body: JSON.stringify({ session: 's', action: 'again', image: groups[0]!.images[0]!.id, prompt: 'a red fox', sameSeed: true }) })
    assert.equal(JSON.parse(more.text).groups[2].images.length, 1)
    assert.match(studio.briefing('s')!.text, /made 3 from 1 again, with the prompt "a red fox"/)
    const hidden = await ask('hide', { method: 'POST', headers: json, body: JSON.stringify({ session: 's', image: groups[0]!.images[0]!.id }) })
    assert.equal(JSON.parse(hidden.text).groups[0].images[0].hidden, true)
    assert.equal((await ask('act', { method: 'POST', headers: json, body: JSON.stringify({ session: 's', action: 'upscale' }) })).status, 422)
  } finally { server.close() }
})

test('host names and picture types are recognised', () => {
  for (const good of ['localhost:3000', '127.0.0.1:3000', '[::1]:3000', '192.168.1.5']) assert.equal(hostAllowed(good), true, good)
  for (const bad of ['evil.example', '127.0.0.1.evil.example', '', undefined]) assert.equal(hostAllowed(bad), false, String(bad))
  assert.deepEqual(readPicture(png(3, 4)), { mediaType: 'image/png', width: 3, height: 4 })
  assert.equal(readPicture(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), undefined)
})

test('a wildcard or custom workflow: the chat hears which ones cannot run, and when the user chose another one', async () => {
  const flow = (model: string) => ({ 1: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: model } }, 2: { class_type: 'CLIPTextEncode', inputs: { text: 'x', clip: ['1', 1] } }, 3: { class_type: 'EmptyLatentImage', inputs: { width: 640, height: 320, batch_size: 1 } }, 4: { class_type: 'KSampler', inputs: { model: ['1', 0], seed: 0, steps: 5, cfg: 7, sampler_name: 'euler', scheduler: 'normal', positive: ['2', 0], negative: ['2', 0], latent_image: ['3', 0], denoise: 1 } }, 5: { class_type: 'VAEDecode', inputs: { samples: ['4', 0], vae: ['1', 2] } }, 6: { class_type: 'SaveImage', inputs: { images: ['5', 0], filename_prefix: 'mine/x' } } })
  fake.saved['good.json'] = flow('photo.safetensors')
  fake.saved['bad.json'] = flow('gone.safetensors')
  const { text } = await tool('comfy_workflows').execute({}, exec()) as { text: string }
  assert.match(text, /- good \(makes new images\)\n[^]*Cannot run now, do not use:\n- bad: needs gone\.safetensors/)
  await assert.rejects(tool('comfy_generate').execute({ prompt: 'x', workflow: 'bad' }, exec()), /does not have gone\.safetensors/)
  fake.saved['wild.json'] = { ...flow('photo.safetensors'), 2: { class_type: 'CLIPTextEncode', inputs: { text: 'a $animal', clip: ['1', 1] } } }
  assert.match((await tool('comfy_workflows').execute({ workflow: 'wild' }, exec()) as { text: string }).text, /Its own prompt: "a \$animal"\. .*same \$names/)
  await tool('comfy_generate').execute({ workflow: 'wild', count: 1, own_prompt: true }, exec())
  assert.equal(fake.jobs.at(-1)!.workflow['2']!.inputs.text, 'a $animal')
  await assert.rejects(tool('comfy_generate').execute({ own_prompt: true }, exec()), /no saved prompt/)
  await assert.rejects(tool('comfy_generate').execute({}, exec()), /Give a prompt/)
  await assert.rejects(tool('comfy_generate').execute({ prompt: "Use the workflow's own saved prompt.", workflow: 'wild' }, exec()), /not a picture/)
  assert.equal(studio.briefing('s'), undefined)
  config.generateWorkflow = 'comfyui:good.json'
  const news = studio.briefing('s')!
  assert.match(news.text, /changed the workflow for new images to "good"/)
  news.seen()
  assert.equal(studio.briefing('s'), undefined)
  await studio.generate('s', 'c1', { prompt: 'a fox', count: 1 })
  assert.deepEqual([images().at(-1)!.width, images().at(-1)!.height], [640, 320], 'a tile has its shape before the image is done')
})

test('edit: a deleted file is named, and the description of the whole picture takes the place of the old one', async () => {
  const base = starter(objectInfo)
  fake.saved['change.json'] = { ...base, 8: { class_type: 'LoadImage', inputs: { image: 'a.png' } }, 9: { class_type: 'VAEEncode', inputs: { pixels: ['8', 0], vae: ['1', 2] } }, 5: { class_type: 'KSampler', inputs: { ...base['5']!.inputs, latent_image: ['9', 0] } } }
  await studio.generate('s', 'c1', { prompt: 'a cabin with a yellow wall', count: 1 })
  await finish(1)
  await assert.rejects(tool('comfy_edit').execute({ action: 'edit', images: [1], change: 'make the wall blue' }, exec()), /Otherwise give "description"/)
  const made = await tool('comfy_edit').execute({ action: 'edit', images: [1], change: 'make the wall blue', description: 'a cabin with a blue wall' }, exec()) as { text: string }
  assert.equal(fake.jobs.at(-1)!.workflow['2']!.inputs.text, 'a cabin with a blue wall')
  assert.match(made.text, /No edit workflow is chosen.*no complete set of files.*These could do it: "change"\. .*Only the user can change/)
  fake.gone = true
  await assert.rejects(tool('comfy_edit').execute({ action: 'upscale', images: [1] }, exec()), /file of image 1 was deleted/)
})

test('the saved image is kept, not a preview made on the way, and old unwanted words do not fight a change', () => {
  const file = (filename: string, type: string) => ({ images: [{ filename, subfolder: '', type }] })
  const job = readHistory({ status: { status_str: 'success' }, outputs: { 25: file('grid.png', 'temp'), 26: file('image.png', 'output') } })
  assert.equal(job.files[0]!.filename, 'image.png')
  assert.equal(without('blurry, full moon, text', 'a moon over the sea'), 'blurry, text')
  assert.equal(without(undefined, 'a moon'), undefined)
})

const FLUX = { unet: ['flux3\\flux3-image-klein-base-int8.safetensors', 'flux3\\flux3-image-klein-fp8.safetensors'], clip: ['clip_l.safetensors', 'qwen3vl_4b_fp8.safetensors'], vae: ['flux2-vae.safetensors'] }
const QWEN = { unet: ['qwen_image_edit_2511_fp8mixed.safetensors'], clip: ['qwen_2.5_vl_7b_fp8_scaled.safetensors'], vae: ['qwen_image_vae.safetensors'] }

test('edit models: only complete ones that this ComfyUI can run are offered, the best first', () => {
  const names = (info: Parameters<typeof editors>[0]) => editors(info).map(({ name }) => name)
  assert.deepEqual(names(objectInfo), [])
  assert.deepEqual(names({}), [])
  assert.deepEqual(names(withFiles({ ...FLUX, vae: [] })), [])
  assert.deepEqual(names(withFiles({ ...FLUX, unet: [FLUX.unet[0]!] })), [], 'the base model needs other settings')
  const both = withFiles({ unet: [...QWEN.unet, ...FLUX.unet], clip: [...QWEN.clip, ...FLUX.clip], vae: [...QWEN.vae, ...FLUX.vae] })
  assert.deepEqual(names(both), ['FLUX 3 Klein', 'Qwen Image Edit 2511'])
  assert.equal(editors(both)[0]!.workflow['3']!.inputs.unet_name, FLUX.unet[1])
  const old = withFiles(FLUX)
  old.CLIPLoader!.input!.required!.type = [['flux2']]
  assert.deepEqual(names(old), [])
  const qwen = (lora: string[]) => editors(withFiles({ ...QWEN, lora }))[0]!.workflow['14']!.inputs
  assert.deepEqual([qwen([]).steps, qwen([]).cfg, qwen(['Qwen-Image-Edit-2511-Lightning-4steps-V1.0-bf16.safetensors']).steps], [20, 4, 4])
})

test('edit: an installed edit model does the edits by itself, and is told where the mark is', async () => {
  fake.info = withFiles(FLUX)
  await studio.generate('s', 'c1', { prompt: 'a cabin with a yellow wall', count: 1 })
  await finish(1)
  studio.view('s')
  await new Promise((done) => { setTimeout(done, 20) })
  assert.equal(studio.view('s').editing, 'instruction')
  const made = await tool('comfy_edit').execute({ action: 'edit', images: [1], change: 'Make the wall blue.' }, exec()) as { text: string }
  const job = fake.jobs.at(-1)!.workflow
  assert.deepEqual([job['6']!.inputs.text, job['3']!.class_type, /anew/.test(made.text)], ['Make the wall blue.', 'UNETLoader', false])
  assert.equal(job['1']!.inputs.image, 'job-1.png [output]')
  const last = job[(job['21']!.inputs.images as [string, number])[0]]!
  assert.deepEqual([last.class_type, last.inputs.width, last.inputs.height], ['ImageScale', 1024, 1024])
  assert.equal(images().at(-1)!.workflow, 'FLUX 3 Klein')
  const source = images()[0]!.id
  const area = { x: 0.4, y: 0.4, width: 0.1, height: 0.1 }
  await studio.edit('s', [{ source, change: 'Make the door red.', mask: png(512, 512), area }])
  const close = fake.jobs.at(-1)!.workflow
  const [scaled] = close['2']!.inputs.image as [string, number]
  assert.equal(close[(close[scaled]!.inputs.image as [string, number])[0]]!.class_type, 'ImageCrop')
  assert.equal(close[(close['21']!.inputs.images as [string, number])[0]]!.class_type, 'ImageCompositeMasked')
  assert.match((await tool('comfy_workflows').execute({}, exec()) as { text: string }).text, /- FLUX 3 Klein \(changes an existing image, used now for edits\)/)
  const said = String(close['6']!.inputs.text)
  assert.match(said, /only inside the box <obj_1>: Make the door red\. /)
  // The part around the mark is 256 pixels wide and the mark sits in its middle: [top, left, bottom, right].
  assert.deepEqual(JSON.parse(said.slice(said.indexOf('[{')))[0].bbox.map((edge: number) => Math.round(edge / 100)), [4, 4, 6, 6])
})

test('the box for a mark is the mark itself, and a little smaller for new things, except at the edge of the picture', () => {
  const box = (x: number, y: number, width: number, height: number, add = true): number[] => {
    const text = markedPrompt('edit:flux3-klein', 'a cat', add, { x, y, width, height })
    return JSON.parse(text.slice(text.indexOf('[{')))[0].bbox
  }
  assert.deepEqual(box(0.4, 0.2, 0.5, 0.5), [260, 460, 640, 840])
  assert.deepEqual(box(0, 0.2, 1, 0.8), [296, 0, 1000, 1000])
  assert.deepEqual(box(0.4, 0.2, 0.5, 0.5, false), [200, 400, 700, 900])
  const whole = { x: 0, y: 0, width: 1, height: 1 }
  assert.deepEqual([true, false].map((add) => markedPrompt('comfyui:mine.json', 'a cat', add, whole)), ['Add this to the picture: a cat.', 'a cat'])
})

const shelf = (which = studio) => which.shelf('').images!
const there = (path: string): Promise<boolean> => access(path).then(() => true, () => false)

test('library: images of every chat, newest first, without pictures the user brought', async () => {
  await studio.generate('s', 'c1', { prompt: 'a fox', count: 1 })
  await finish(1)
  await studio.bring('s', 'me.png', 'me.png', png(64, 64))
  await studio.generate('other', 'c1', { prompt: 'an owl', count: 2 })
  assert.deepEqual(shelf().map(({ session, prompt }) => [session, prompt]), [['s', 'a fox']])
  assert.ok(Date.now() - shelf()[0]!.made! < 10_000)
  const { revision } = studio.shelf('')
  assert.deepEqual(studio.shelf(String(revision)), { revision })
  for (const { id } of fake.jobs.slice(1)) { fake.finish(id); studio.onEvent({ type: 'finished', prompt: id }) }
  await studio.settled('other', [1, 2], AbortSignal.timeout(5000))
  assert.deepEqual(shelf().map(({ session }) => session), ['other', 'other', 's'])
})

test('library: deleting removes only the very file, and never one that is being used', async () => {
  fake.output = join(dir, 'output')
  await mkdir(fake.output)
  await studio.generate('s', 'c1', { prompt: 'a fox', count: 3 })
  await finish(1, 2, 3)
  const [first, second, third] = images()
  const names = [1, 2, 3].map((n) => join(fake.output!, `job-${n}.png`))
  await writeFile(names[0]!, png(512, 512))
  await writeFile(names[1]!, 'another picture with the same name')
  await writeFile(names[2]!, png(512, 512))
  studio.pick('s', first!.id)
  await studio.vary('s', [third!.id], 'small', 'c1', 1)
  assert.equal(await studio.discard([first!.id, second!.id, third!.id, 'nobody']), 2)
  assert.deepEqual(await Promise.all(names.map(there)), [false, true, true])
  assert.deepEqual(images().slice(0, 3).map(({ status }) => status), ['gone', 'done', 'done'])
  assert.deepEqual(studio.view('s').picks, [])
  assert.equal(studio.image(first!.id), undefined)
  assert.throws(() => studio.resolve('s', [1]), /Image 1 is gone/)
  await assert.rejects(studio.upscale('s', [first!.id]), /image 1 was deleted/)
})

test('library: without the folder nothing is deleted, but images whose file is already gone leave the page', async () => {
  await studio.generate('s', 'c1', { prompt: 'a fox', count: 1 })
  await finish(1)
  const { id } = images()[0]!
  assert.equal(await studio.discard([id]), 1)
  assert.equal(shelf().length, 1)
  fake.gone = true
  assert.equal(await studio.discard([id]), 0)
  assert.equal(shelf().length, 0)
})

test('every chat has a file of its own, and the single file of the first version is taken over', async () => {
  await studio.generate('s', 'c1', { prompt: 'a fox', count: 1 })
  await finish(1)
  const old = { id: 'before', next: 2, groups: [], picks: [], used: 1, news: [], items: [{ id: 'x', n: 1, kind: 'generate', status: 'done', prompt: 'a bear', workflow: 'Built-in', file: { filename: 'x.png', subfolder: '', type: 'output' } }] }
  await studio.close()
  await writeFile(join(dir, 'images.json'), JSON.stringify([old]))
  start()
  await studio.ready
  assert.deepEqual(shelf().map(({ prompt, made }) => [prompt, made === undefined]), [['a fox', false], ['a bear', true]])
  assert.deepEqual((await readdir(join(dir, 'images'))).sort(), ['before.json', 's.json'])
  assert.deepEqual([await there(join(dir, 'images.json')), await there(join(dir, 'images.json.old'))], [false, true])
})

test('prompt style: tags for models trained on tags, sentences for the ones that read text, nothing when unsure', () => {
  for (const file of ['Illustrious\\wai_v14.safetensors', 'noobaiXL.safetensors', 'ponyDiffusionV6XL.safetensors', 'animagine-xl-4.0.safetensors']) assert.equal(styleOf(file), 'tags', file)
  for (const file of ['flux3-image-klein.safetensors', 'qwen_image_2512.safetensors', 'z_image_turbo.safetensors']) assert.equal(styleOf(file), 'sentences', file)
  for (const file of ['photo.safetensors', 'company_product.safetensors', undefined]) assert.equal(styleOf(file), undefined, String(file))
  assert.equal(looksTagged('1girl, red hair, smile, city street, night'), true)
  assert.equal(looksTagged('A fox stands in fresh snow at dawn, looking at the camera, with soft light behind it.'), false)
})

test('usual start and usual negative go into every image, once, and next to what was asked for', async () => {
  await library.configure('built-in', { start: ' masterpiece, best quality, ', avoid: 'worst quality' })
  await studio.generate('s', 'c1', { prompt: 'a fox', count: 1 })
  const text = (node: string) => fake.jobs.at(-1)!.workflow[node]!.inputs.text
  assert.deepEqual([text('2'), text('3')], ['masterpiece, best quality, a fox', 'worst quality'])
  assert.equal(images()[0]!.prompt, 'a fox')
  await studio.generate('s', 'c1', { prompt: 'Masterpiece, best quality, a cat', negative: 'dogs', count: 1 })
  assert.deepEqual([text('2'), text('3')], ['Masterpiece, best quality, a cat', 'worst quality, dogs'])
})

test('tools: notes and prompt style reach the model before the first image, once, and again after a change', async () => {
  const make = async (prompt: string, more = {}) => (await tool('comfy_generate').execute({ prompt, count: 1, ...more }, exec()) as { text: string }).text
  await library.configure('built-in', { notes: 'Good for faces.', style: 'tags', start: 'masterpiece' })
  const first = await make('A fox stands in the snow at dawn.')
  assert.match(first, /Nothing has started yet[^]*comma-separated tags[^]*"masterpiece"[^]*Good for faces\.[^]*Call comfy_generate again/)
  assert.equal(fake.jobs.length, 0)
  assert.match(await make('fox, snow, dawn'), /Started image 1/)
  await library.configure('built-in', { notes: 'Only landscapes.' })
  assert.match(await make('fox, snow, dawn'), /Only landscapes/)
  await library.configure('built-in', { style: 'tags' })
  assert.match(await make('fox, snow, dawn, wide shot'), /Started/, 'a prompt that already fits is not held up')
  await library.configure('built-in', { notes: 'Read in the list.' })
  assert.match((await tool('comfy_workflows').execute({ workflow: 'built-in' }, exec()) as { text: string }).text, /Read in the list/)
  assert.match(await make('A fox stands in the snow.'), /Started/)
})

test('several different pictures come from one request, each with its own prompt', async () => {
  const made = await tool('comfy_generate').execute({ prompts: ['a fox', 'a cat', 'an owl'] }, exec()) as { text: string }
  assert.match(made.text, /Started images 1 to 3/)
  assert.deepEqual(fake.jobs.map(({ workflow }) => workflow['2']!.inputs.text), ['a fox', 'a cat', 'an owl'])
  assert.deepEqual(images().map(({ prompt }) => prompt), ['a fox', 'a cat', 'an owl'])
  assert.equal(studio.view('s').groups.length, 1)
  await assert.rejects(tool('comfy_generate').execute({ prompts: ['a', 'b', 'c'], count: 6 }, exec()), /At most 16 images/)
})

test('more like this: new images from the same settings, or the same seed with another prompt', async () => {
  await studio.generate('s', 'c1', { prompt: 'a fox', count: 1, seed: 7, width: 768, height: 512 })
  await finish(1)
  const { id } = images()[0]!
  assert.equal(images()[0]!.again, true)
  const { numbers } = await studio.again('s', id, {})
  assert.deepEqual(numbers, [2, 3])
  const job = (at: number) => fake.jobs[at]!.workflow
  assert.deepEqual([job(1)['2']!.inputs.text, job(1)['4']!.inputs.width], ['a fox', 768])
  assert.ok(new Set(fake.jobs.map(({ workflow }) => workflow['5']!.inputs.seed)).size === 3)
  await studio.again('s', id, { prompt: 'a red fox', sameSeed: true })
  assert.deepEqual([fake.jobs.length, job(3)['2']!.inputs.text, job(3)['5']!.inputs.seed], [4, 'a red fox', 7])
  const groups = studio.view('s').groups
  assert.deepEqual(groups.map(({ kind, callId, sources, change }) => [kind, callId, sources, change]), [['generate', 'c1', [], undefined], ['again', 'c1', [1], undefined], ['again', 'c1', [1], 'a red fox']])
  assert.deepEqual([images()[3]!.kind, images()[3]!.from], ['generate', undefined], 'a new image, not another version of the old one')
  studio.wish('s', { count: 1 })
  assert.equal((await studio.again('s', id, {})).numbers.length, 1, 'as many as set at the message box')
  const own = await studio.bring('s', 'me.png', 'me.png', png(64, 64))
  await assert.rejects(studio.again('s', own, {}), /not known how it was made/)
})

test('hidden images leave the picks, stay usable by number, and can come back', async () => {
  await studio.generate('s', 'c1', { prompt: 'a fox' })
  await finish(1, 2)
  const { id } = images()[0]!
  studio.pick('s', id)
  studio.hide('s', id)
  assert.deepEqual([images()[0]!.hidden, studio.view('s').picks], [true, []])
  assert.equal(studio.resolve('s', [1])[0]!.n, 1)
  studio.hide('s', id)
  assert.equal(images()[0]!.hidden, undefined)
})

test('files are named after what the image shows', () => {
  const name = (prompt: string, kind = 'generate') => fileName({ prompt, kind: kind as 'generate', n: 3 }, 'image/png')
  assert.equal(name('A red bicycle, leaning on the wall of a house'), 'red-bicycle-leaning-wall-3.png')
  assert.equal(name('a red bicycle', 'edit'), 'red-bicycle-3-edited.png')
  assert.equal(name('ein grüner Vogel', 'upscale'), 'ein-grüner-vogel-3-upscaled.png')
  assert.equal(name('雪の中の狐', 'variation'), '雪の中の狐-3-variation.png')
  assert.equal(name('../..\\con:*?"'), 'con-3.png')
  assert.equal(name(''), 'image-3.png')
  assert.ok(name('x'.repeat(300)).length < 60)
  assert.equal(fileName({ prompt: 'a fox', kind: 'generate', n: 1 }, 'image/jpeg'), 'fox-1.jpg')
})

test('several files travel as one zip that ordinary tools can open', () => {
  const bytes = zip([{ name: 'füchse-1.png', bytes: Buffer.from('one') }, { name: 'b.png', bytes: Buffer.from('second file') }])
  // Read the way an unpacker does: from the end record to the directory to each file.
  const end = bytes.length - 22
  assert.equal(bytes.readUInt32LE(end), 0x06054b50)
  let at = bytes.readUInt32LE(end + 16)
  const files: [string, string][] = []
  for (let left = bytes.readUInt16LE(end + 10); left > 0; left--) {
    assert.equal(bytes.readUInt32LE(at), 0x02014b50)
    const [crc, size, length, local] = [bytes.readUInt32LE(at + 16), bytes.readUInt32LE(at + 24), bytes.readUInt16LE(at + 28), bytes.readUInt32LE(at + 42)]
    const start = local + 30 + bytes.readUInt16LE(local + 26)
    const body = bytes.subarray(start, start + size)
    assert.equal(crc32(body), crc)
    files.push([bytes.toString('utf8', at + 46, at + 46 + length), body.toString()])
    at += 46 + length
  }
  assert.deepEqual(files, [['füchse-1.png', 'one'], ['b.png', 'second file']])
})

test('set at the message box: used for new images unless the request says otherwise, and told to the model once', async () => {
  await library.configure('built-in', { models: [{ name: 'photo.safetensors' }] })
  studio.wish('s', { shape: 'tall', count: 3, model: 'photo.safetensors' })
  assert.deepEqual(studio.view('s').wishes, { shape: 'tall', count: 3, model: 'photo.safetensors' })
  const news = studio.briefing('s')!
  assert.match(news.text, /set at the message box for new images: 9:16, 3 images, the model photo\..*leave out/i)
  news.seen()
  assert.equal(studio.briefing('s'), undefined)
  await studio.generate('s', 'c1', { prompt: 'a fox' })
  const { width, height } = fake.jobs[0]!.workflow['4']!.inputs as { width: number; height: number }
  assert.equal(fake.jobs.length, 3)
  assert.equal(fake.jobs[0]!.workflow['1']!.inputs.ckpt_name, 'photo.safetensors')
  assert.ok(Math.abs(width / height - 9 / 16) < 0.03 && Math.abs(width * height - 512 * 512) < 20_000, `${width} x ${height}`)
  await studio.generate('s', 'c1', { prompt: 'a fox', count: 1, width: 512, height: 512, models: ['base'] })
  assert.deepEqual([fake.jobs.length, fake.jobs[3]!.workflow['4']!.inputs.width, fake.jobs[3]!.workflow['1']!.inputs.ckpt_name], [4, 512, 'base.safetensors'])
  studio.wish('s', { shape: 'nonsense', count: 900 } as never)
  assert.deepEqual(studio.view('s').wishes, {})
  assert.match(studio.briefing('s')!.text, /nothing special is set/i)
})

test('drafts are small and quick, and a picked one is finished from its own picture', async () => {
  await studio.generate('s', 'c1', { prompt: 'a fox', count: 2, drafts: true, width: 1024, height: 1024 })
  const inputs = (at: number, node: string) => fake.jobs.at(at)!.workflow[node]!.inputs
  assert.deepEqual([inputs(0, '4').width, inputs(0, '5').steps], [640, 15])
  await finish(1, 2)
  assert.equal(images()[0]!.draft, true)
  await studio.finish('s', [images()[0]!.id])
  const job = fake.jobs.at(-1)!.workflow
  assert.deepEqual([job['5']!.inputs.steps, job['5']!.inputs.denoise], [25, 0.45])
  const source = Object.values(job).find((node) => node.class_type === 'LoadImage')!
  assert.equal(source.inputs.image, 'job-1.png [output]')
  assert.ok(Object.values(job).some((node) => node.class_type === 'ImageScaleToTotalPixels' && node.inputs.megapixels === 1))
  await finish(3)
  const last = images().at(-1)!
  assert.deepEqual([last.kind, last.draft, last.from], ['finish', undefined, images()[0]!.id])
  await assert.rejects(studio.finish('s', [last.id]), /not a draft/)
  config.draftsFirst = true
  await studio.generate('s', 'c1', { prompt: 'a fox', count: 1, width: 1024, height: 1024 })
  assert.equal(inputs(-1, '4').width, 640)
  studio.wish('s', { drafts: false })
  await studio.generate('s', 'c1', { prompt: 'a fox', count: 1, width: 1024, height: 1024 })
  assert.equal(inputs(-1, '4').width, 1024)
})

test('prompt check: nothing runs before the user agrees, and what they wrote is used', async () => {
  studio.wish('s', { check: true })
  const made = await tool('comfy_generate').execute({ prompts: ['a fox', 'a cat'], count: 2 }, exec()) as { text: string }
  assert.match(made.text, /Nothing runs yet.*reads the prompt first/)
  assert.equal(fake.jobs.length, 0)
  const [group] = studio.view('s').groups
  assert.deepEqual([group!.asking, group!.images.map(({ status }) => status)], [['a fox', 'a cat'], ['asking', 'asking', 'asking', 'asking']])
  assert.throws(() => studio.resolve('s', [1]), /waiting for the user/)
  await studio.approve('s', group!.id, ['a red fox', 'a cat'])
  assert.deepEqual(fake.jobs.map(({ workflow }) => workflow['2']!.inputs.text), ['a red fox', 'a red fox', 'a cat', 'a cat'])
  assert.deepEqual([studio.view('s').groups[0]!.asking, images()[0]!.prompt, images()[0]!.status], [undefined, 'a red fox', 'queued'])
  await tool('comfy_generate').execute({ prompt: 'a dog', count: 1 }, exec())
  await studio.approve('s', studio.view('s').groups[1]!.id, undefined)
  assert.equal(studio.view('s').groups.length, 1, 'declined: the empty places go away')
  assert.equal(fake.jobs.length, 4)
})

test('time left comes from how long images like these took, and other programs come first', async (t) => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const group = () => studio.view('s').groups.at(-1)!
  await studio.generate('s', 'c1', { prompt: 'a fox', count: 1 })
  assert.deepEqual([group().left, group().others], [undefined, undefined], 'nothing to go by yet')
  studio.onEvent({ type: 'progress', prompt: 'job-1', value: 0.1 })
  now += 20_000
  await finish(1)
  assert.equal(group().left, undefined)
  await studio.generate('s', 'c2', { prompt: 'a cat', count: 3 })
  assert.equal(group().left, 60)
  studio.onEvent({ type: 'progress', prompt: 'job-2', value: 0.1 })
  now += 5000
  assert.equal(group().left, 55)
  now += 60_000
  assert.ok(group().left! >= 41, 'slower than usual: never less than what is still waiting')
  await studio.generate('s', 'c3', { prompt: 'a dog', count: 1, drafts: true })
  assert.equal(group().left, undefined, 'drafts are quicker, and none was timed yet')
  fake.others = ['x1', 'x2']
  await studio.look()
  assert.deepEqual([studio.view('s').groups[1]!.others, studio.view('s').groups[1]!.left], [2, undefined])
  await finish(2, 3, 4, 5)
  comfy.close()
  await studio.close()
  start()
  await studio.ready
  await studio.generate('s', 'c4', { prompt: 'a cow', count: 1 })
  assert.equal(group().left, 20, 'remembered after a restart')
})

test('ready notice: once per chat when everything in it is finished', async () => {
  const first = studio.finished('').at
  await studio.generate('s', 'c1', { prompt: 'a fox', count: 2 })
  await finish(1)
  assert.deepEqual(studio.finished(String(first)).chats, [])
  await finish(2)
  const news = studio.finished(String(first))
  assert.deepEqual(news.chats, [{ session: 's', count: 2, failed: 0, prompt: 'a fox' }])
  assert.deepEqual(studio.finished(String(news.at)).chats, [])
  await studio.generate('s', 'c1', { prompt: 'a fox', count: 1 })
  await studio.cancel('s', images()[2]!.id)
  assert.deepEqual(studio.finished(String(news.at)).chats, [], 'cancelled by the user, who knows')
  assert.deepEqual(studio.finished('').chats, [], 'a browser that just opened hears nothing old')
})

test('combine: every picture has its own place, and numbers in the request point at the right one', async () => {
  await studio.generate('s', 'c1', { prompt: 'a cat', count: 3 })
  await finish(1, 2, 3)
  const ids = images().map(({ id }) => id)
  await assert.rejects(studio.combine('s', ids.slice(1), 'x'), /needs an edit model/)
  await assert.rejects(studio.combine('s', ids.slice(0, 1), 'x'), /at least two/)
  fake.info = withFiles(FLUX)
  await comfy.info(true)
  studio.pick('s', ids[1]!)
  studio.pick('s', ids[2]!)
  await tool('comfy_edit').execute({ action: 'combine', images: [3, 2], change: 'Put the cat from image 2 next to the cat in image 3.' }, exec())
  const klein = fake.jobs.at(-1)!.workflow
  assert.deepEqual(studio.view('s').picks, [], 'the bar is free for the next choice')
  const reference = Object.values(klein).find((node) => node.class_type === 'ReferenceMultiLatent')!.inputs
  const shown = (link: unknown): unknown => { const node = klein[(link as [string, number])[0]]!; return node.class_type === 'LoadImage' ? node.inputs.image : shown(node.inputs.image) }
  assert.deepEqual([shown(reference['images.image0']), shown(reference['images.image1'])], ['job-3.png [output]', 'job-2.png [output]'])
  assert.equal(klein['6']!.inputs.text, 'Put the cat from <ref_image_1> next to the cat in <ref_image_0>.')
  const group = studio.view('s').groups.at(-1)!
  assert.deepEqual([group.kind, group.sources, group.images[0]!.kind, group.images[0]!.from], ['combine', [3, 2], 'edit', ids[2]])
  fake.info = withFiles({ ...QWEN, lora: [] })
  await comfy.info(true)
  await studio.combine('s', ids, 'Bild 1, 画像 2 und 図3')
  const qwen = fake.jobs.at(-1)!.workflow
  const text = Object.values(qwen).filter((node) => node.class_type === 'TextEncodeQwenImageEditPlus')
  assert.equal(text.length, 2)
  for (const { inputs } of text) assert.ok(['image1', 'image2', 'image3'].every((name) => Array.isArray(inputs[name])))
  assert.equal(text[0]!.inputs.prompt, 'image 1, image 2 und image 3')
  assert.equal(pointed('edit:flux3-klein', 'The hat from the second picture', [7, 9]), 'The hat from <ref_image_1>')
  assert.equal(pointed('x', '3 cats from image 30', [3, 9]), '3 cats from image 30')
})

test('styles: words and a LoRA for every image, chosen by name or at the message box, and kept when made again', async () => {
  fake.info = withFiles({ lora: ['sd/oil.safetensors', 'mia.safetensors'] })
  const oil = await presets.save({ name: 'Oil painting', kind: 'style', words: 'oil painting, thick strokes', lora: 'sd/oil.safetensors', strength: 0.8 })
  const mia = await presets.save({ name: 'Mia', kind: 'character', words: 'mia, red hair', lora: 'mia.safetensors' })
  await assert.rejects(presets.save({ name: 'oil PAINTING', kind: 'style', words: 'x' }), /already .*"oil PAINTING"/)
  await assert.rejects(presets.save({ name: ' ', kind: 'style', words: 'x' }), /needs a name/)
  await assert.rejects(presets.save({ name: 'Empty', kind: 'style' }), /needs words or a LoRA/)
  await tool('comfy_generate').execute({ prompt: 'on a beach', count: 1, presets: ['mia', 'oil painting'] }, exec())
  const job = () => fake.jobs.at(-1)!.workflow
  const loras = () => Object.entries(job()).filter(([, node]) => node.class_type === 'LoraLoader')
  assert.equal(job()['2']!.inputs.text, 'mia, red hair, oil painting, thick strokes, on a beach')
  const [[first, one], [second, two]] = loras() as unknown as [[string, { inputs: Record<string, unknown> }], [string, { inputs: Record<string, unknown> }]]
  assert.deepEqual([one.inputs.model, one.inputs.clip, one.inputs.strength_model, two.inputs.model, two.inputs.strength_model], [['1', 0], ['1', 1], 1, [first, 0], 0.8])
  assert.deepEqual([job()['5']!.inputs.model, job()['2']!.inputs.clip, job()['3']!.inputs.clip, job()['6']!.inputs.vae], [[second, 0], [second, 1], [second, 1], ['1', 2]])
  await finish(1)
  assert.deepEqual([images()[0]!.prompt, images()[0]!.presets], ['on a beach', ['Mia', 'Oil painting']])
  await studio.again('s', images()[0]!.id, { prompt: 'in a city' })
  assert.deepEqual([loras().length, job()['2']!.inputs.text], [2, 'mia, red hair, oil painting, thick strokes, in a city'])
  studio.wish('s', { presets: [oil.id, 'unknown'] })
  assert.deepEqual([studio.view('s').wishes.presets, studio.view('s').presets], [[oil.id], ['Oil painting']])
  assert.match(studio.briefing('s')!.text, /Oil painting.*applied by itself.*Saved by the user.*"Mia" \(character: mia, red hair\)/s)
  await studio.generate('s', 'c1', { prompt: 'a dog', count: 1 })
  assert.deepEqual([loras().length, job()['2']!.inputs.text], [1, 'oil painting, thick strokes, a dog'])
  await studio.generate('s', 'c1', { prompt: 'a dog', count: 1, presets: [] })
  assert.equal(loras().length, 0)
  await assert.rejects(studio.generate('s', 'c1', { prompt: 'a dog', presets: ['Bob'] }), /no style or character called "Bob".*Oil painting, Mia/)
  await presets.remove(mia.id)
  assert.deepEqual((await studio.choices()).presets, [{ id: oil.id, name: 'Oil painting', kind: 'style' }])
})

test('characters: with only a picture, the edit model puts them into new pictures of any shape', async () => {
  await studio.generate('s', 'c1', { prompt: 'a woman with red hair', count: 1 })
  await finish(1)
  await presets.save({ name: 'Ada', kind: 'character', words: 'a tall woman' }, await studio.bytes(images()[0]! as never))
  const said = await tool('comfy_generate').execute({ prompt: 'Ada rides a bicycle', count: 1, presets: ['Ada'], width: 1344, height: 768 }, exec()) as { text: string }
  assert.match(said.text, /only from the saved words/)
  fake.info = withFiles(FLUX)
  fake.info.EmptyFlux2LatentImage = objectInfo.EmptyLatentImage!
  await comfy.info(true)
  await tool('comfy_generate').execute({ prompt: 'Ada rides a bicycle', count: 1, presets: ['Ada'], width: 1344, height: 768 }, exec())
  const job = fake.jobs.at(-1)!.workflow
  assert.equal(job['1']!.inputs.image, 'dsh-comfy-chat/stored.png')
  assert.match(String(job['6']!.inputs.text), /Ada is the character in <ref_image_0>.*a tall woman, Ada rides a bicycle/s)
  const blank = job[(job['9']!.inputs.latent_image as [string, number])[0]]!
  assert.deepEqual([blank.class_type, blank.inputs.width, blank.inputs.height], ['EmptyFlux2LatentImage', 1344, 768])
  const last = images().at(-1)!
  assert.deepEqual([last.kind, last.workflow, last.prompt, last.again], ['generate', 'FLUX 3 Klein', 'Ada rides a bicycle', true])
  await finish(fake.jobs.length)
  await studio.vary('s', [images().at(-1)!.id], 'small', 'c1', 1)
  assert.match(String(fake.jobs.at(-1)!.workflow['6']!.inputs.text), /Ada is the character/)
})

test('LoRA words are read from the file', async () => {
  fake.metadata = { ss_tag_frequency: JSON.stringify({ a: { mia: 40, 'red hair': 39, beach: 4 }, b: { mia: 10, 'red hair': 9 } }) }
  assert.equal(await presets.suggest('mia.safetensors'), 'mia, red hair')
  fake.metadata = { 'modelspec.trigger_phrase': 'miastyle' }
  assert.equal(await presets.suggest('mia.safetensors'), 'miastyle')
  fake.metadata = undefined
  assert.equal(await presets.suggest('mia.safetensors'), undefined)
})

/** What a button in the browser sends, and the answer. */
async function post(name: string, body: object): Promise<unknown> {
  const server = createServer((req, res) => { void handle({ get: () => undefined } as never, { comfy, studio, library, presets, previews: new Previews(comfy) }, req, res) })
  await new Promise<void>((done) => { server.listen(0, '127.0.0.1', done) })
  try {
    return await (await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${ROUTE}/${name}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json()
  } finally { server.close() }
}
const settle = async (): Promise<void> => { studio.view('s'); await new Promise((done) => { setTimeout(done, 20) }) }

test('fixes: only those this ComfyUI has the files for are offered', async () => {
  await settle()
  assert.deepEqual(studio.view('s').can, { find: false, cutout: false, extend: false })
  await comfy.info(true)
  fake.info = withTools(withFiles(FLUX), { sam3: 'sam3.1_multiplex_fp16.safetensors', background: 'birefnet.safetensors' })
  await comfy.info(true)
  await settle()
  assert.deepEqual(studio.view('s').can, { find: true, cutout: true, extend: true })
  // It finds things, but draws nothing.
  assert.ok((await studio.choices()).models.every(({ name }) => !name.includes('sam3')))
})

test('extend: the new part is drawn by the edit model, the picture itself stays as it was', async () => {
  fake.info = withTools(withFiles(FLUX), {})
  await studio.generate('s', 'c1', { prompt: 'a cabin', count: 1 })
  await finish(1)
  const source = images()[0]!.id
  await studio.extend('s', source, 'wide')
  const job = fake.jobs.at(-1)!.workflow
  const [pad, padding] = Object.entries(job).find(([, node]) => node.class_type === 'ImagePadForOutpaint')!
  assert.deepEqual([padding.inputs.left, padding.inputs.right, padding.inputs.top, padding.inputs.bottom], [128, 128, 0, 0])
  assert.deepEqual(job['2']!.inputs.image, [pad, 0])
  assert.match(String(job['6']!.inputs.text), /gray/)
  const merged = job[(job['21']!.inputs.images as [string, number])[0]]!
  assert.deepEqual([merged.class_type, merged.inputs.destination, merged.inputs.mask], ['ImageCompositeMasked', [pad, 0], [pad, 1]])
  const scaled = job[(merged.inputs.source as [string, number])[0]]!
  assert.deepEqual([scaled.inputs.width, scaled.inputs.height], [768, 512])
  const made = images().at(-1)!
  assert.deepEqual([made.kind, made.width, made.height, made.from, made.prompt], ['extend', 768, 512, source, 'a cabin'])
})

test('extend on all sides: Qwen does it at once, FLUX 3 Klein first the sides, then up and down', async () => {
  const pads = (job: Record<string, { class_type: string; inputs: Record<string, unknown> }>) => Object.entries(job).filter(([, node]) => node.class_type === 'ImagePadForOutpaint')
  fake.info = withTools(withFiles(FLUX), {})
  await studio.generate('s', 'c1', { prompt: 'a cabin', count: 1 })
  await finish(1)
  const source = images()[0]!.id
  await studio.extend('s', source, 'around')
  const job = fake.jobs.at(-1)!.workflow
  const last = pads(job).find(([, { inputs }]) => inputs.top !== 0)!
  const first = pads(job).find(([, { inputs }]) => inputs.left !== 0)!
  assert.deepEqual([pads(job).length, first[1].inputs.left, first[1].inputs.top, last[1].inputs.left, last[1].inputs.top], [2, 128, 0, 0, 128])
  // The second step starts from the finished first one, and only the second is saved.
  const before = job[(last[1].inputs.image as [string, number])[0]]!
  assert.deepEqual([before.class_type, before.inputs.destination], ['ImageCompositeMasked', [first[0], 0]])
  assert.equal(Object.values(job).filter((node) => node.class_type === 'SaveImage').length, 1)
  const texts = Object.values(job).filter((node) => node.class_type === 'CLIPTextEncode').map((node) => String(node.inputs.text))
  assert.ok(texts.some((text) => /left and right/.test(text)) && texts.some((text) => /top and bottom/.test(text)))
  // Every link leads somewhere.
  for (const node of Object.values(job)) for (const value of Object.values(node.inputs)) if (Array.isArray(value)) assert.ok(job[String(value[0])], String(value[0]))
  assert.deepEqual([images().at(-1)!.width, images().at(-1)!.height], [768, 768])

  const both = Object.fromEntries((['unet', 'clip', 'vae'] as const).map((key) => [key, [...FLUX[key], ...QWEN[key]]])) as unknown as typeof FLUX
  fake.info = withTools(withFiles(both), {})
  await comfy.info(true)
  await studio.extend('s', source, 'around')
  assert.deepEqual([pads(fake.jobs.at(-1)!.workflow).map(([, { inputs }]) => [inputs.left, inputs.top]), images().at(-1)!.workflow], [[[80, 80]], 'Qwen Image Edit 2511'])
  await studio.extend('s', source, 'wide')
  assert.equal(images().at(-1)!.workflow, 'FLUX 3 Klein')
  fake.info = objectInfo
  await comfy.info(true)
  await assert.rejects(studio.extend('s', source, 'tall'), /edit model/)
})

test('remove the background: the picture gets a see-through one, with an installed model only', async () => {
  fake.info = withTools(objectInfo, { background: 'birefnet.safetensors' })
  await studio.generate('s', 'c1', { prompt: 'a cabin', count: 1 })
  await finish(1)
  await studio.cutout('s', [images()[0]!.id])
  const job = fake.jobs.at(-1)!.workflow
  const kinds = Object.values(job).map((node) => node.class_type)
  assert.ok(['LoadImage', 'LoadBackgroundRemovalModel', 'RemoveBackground', 'InvertMask', 'JoinImageWithAlpha', 'SaveImage'].every((kind) => kinds.includes(kind)))
  assert.equal(images().at(-1)!.kind, 'cutout')
  fake.info = withTools(objectInfo, {})
  await comfy.info(true)
  await assert.rejects(studio.cutout('s', [images()[0]!.id]), /background/)
})

test('repair: only the marked part is drawn again, close up, with the image\'s own prompt', async () => {
  await studio.generate('s', 'c1', { prompt: 'a knight', count: 1, width: 1024, height: 1024 })
  await finish(1)
  const source = images()[0]!.id
  await studio.repair('s', source, png(512, 512), { x: 0.4, y: 0.1, width: 0.1, height: 0.1 })
  const job = fake.jobs.at(-1)!.workflow
  assert.equal(job['5']!.inputs.denoise, 0.5)
  assert.equal(job['2']!.inputs.text, 'a knight')
  assert.ok(Object.values(job).some((node) => node.class_type === 'ImageCrop'))
  assert.equal(job[(job['7']!.inputs.images as [string, number])[0]]!.class_type, 'ImageCompositeMasked')
  assert.deepEqual([images().at(-1)!.kind, images().at(-1)!.prompt], ['repair', 'a knight'])
})

test('find: by name or by a click, and the answer is a picture of what was found', async () => {
  await studio.generate('s', 'c1', { prompt: 'a cabin', count: 1 })
  await finish(1)
  const source = images()[0]!.id
  await assert.rejects(studio.find('s', source, { words: 'the door' }), /SAM 3/)
  fake.info = withTools(objectInfo, { sam3: 'sam3.1_multiplex_fp16.safetensors' })
  await comfy.info(true)
  const asked = studio.find('s', source, { words: 'the door' })
  while (fake.jobs.length < 2) await new Promise((done) => { setTimeout(done, 5) })
  const job = fake.jobs[1]!.workflow
  const by = (kind: string, from = job) => Object.values(from).find((node) => node.class_type === kind)!
  assert.deepEqual([by('CLIPTextEncode').inputs.text, by('CheckpointLoaderSimple').inputs.ckpt_name], ['the door', 'sam3.1_multiplex_fp16.safetensors'])
  assert.equal(by('SAM3_Detect').inputs.positive_coords, undefined)
  fake.finish('job-2')
  assert.equal(readPicture(await asked)!.mediaType, 'image/png')
  assert.equal(images().length, 1, 'a search is not an image')
  const clicked = studio.find('s', source, { point: [0.5, 0.25] })
  while (fake.jobs.length < 3) await new Promise((done) => { setTimeout(done, 5) })
  assert.equal(by('SAM3_Detect', fake.jobs[2]!.workflow).inputs.positive_coords, '[{"x":256,"y":128}]')
  fake.finish('job-3')
  await clicked
})

test('fixes from the page and from the chat model', async () => {
  fake.info = withTools(withFiles(FLUX), { background: 'birefnet.safetensors', sam3: 'sam3.safetensors' })
  await studio.generate('s', 'c1', { prompt: 'a cabin', count: 1 })
  await finish(1)
  const image = images()[0]!.id
  const kinds = () => images().map(({ kind }) => kind)
  const press = (action: object) => post('act', { session: 's', ...action })
  const mask = `data:image/png;base64,${png(512, 512).toString('base64')}`
  await press({ action: 'extend', image, side: 'tall' })
  await press({ action: 'cutout', image })
  await press({ action: 'repair', image, mask, area: { x: 0.4, y: 0.4, width: 0.1, height: 0.1 } })
  assert.deepEqual(kinds(), ['generate', 'extend', 'cutout', 'repair'])
  assert.match((await press({ action: 'repair', image }) as { error: string }).error, /marked area/)
  assert.match((await press({ action: 'extend', image, side: 'up' }) as { error: string }).error, /side/i)
  assert.match(studio.briefing('s')!.text, /extended 1 into 2.*background of 1.*3.*repaired a marked part of 1.*4/s)
  const made = await tool('comfy_edit').execute({ action: 'extend', images: [1], side: 'around' }, exec()) as { text: string }
  assert.match(made.text, /image 5/)
  await tool('comfy_edit').execute({ action: 'remove_background', images: [1] }, exec())
  assert.deepEqual(kinds().slice(-2), ['extend', 'cutout'])
  const jobs = fake.jobs.length
  const asked = post('find', { session: 's', image, words: 'door' })
  while (fake.jobs.length === jobs) await new Promise((done) => { setTimeout(done, 5) })
  fake.finish(fake.jobs.at(-1)!.id)
  assert.match((await asked as { mask: string }).mask, /^data:image\/png;base64,/)
  assert.match((await post('find', { session: 's', image }) as { error: string }).error, /what to find/)
})

/** A PNG as ComfyUI saves it, with the workflow that made it. */
function saved(texts: Record<string, unknown>): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
    const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)]
    size.writeUInt32BE(data.length)
    sum.writeUInt32BE(crc32(body))
    return Buffer.concat([size, body, sum])
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(640)
  head.writeUInt32BE(960, 4)
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head),
    ...Object.entries(texts).map(([key, value]) => chunk('tEXt', Buffer.from(`${key}\0${JSON.stringify(value)}`, 'latin1'))), chunk('IDAT', Buffer.alloc(8)), chunk('IEND', Buffer.alloc(0)),
  ])
}
const drawn = (change: (workflow: ReturnType<typeof starter>) => void = () => {}): ReturnType<typeof starter> => {
  const workflow = starter(objectInfo)
  workflow['2']!.inputs.text = 'an owl in the rain'
  workflow['5']!.inputs.seed = 41
  workflow['5']!.inputs.steps = 33
  change(workflow)
  return workflow
}

test('a picture says how ComfyUI made it', () => {
  assert.deepEqual(workflowIn(saved({ prompt: drawn() })), drawn())
  assert.deepEqual(workflowIn(saved({ workflow: { nodes: [], links: [] } })), { nodes: [], links: [] })
  assert.equal(workflowIn(saved({})), undefined)
  assert.equal(workflowIn(png(10, 10)), undefined)
  const broken = saved({ prompt: drawn() })
  assert.equal(workflowIn(broken.subarray(0, 60)), undefined)
})

test('opening a picture made by ComfyUI: more like it, with its own workflow, also after a restart', async () => {
  const opened = await studio.open('s', 'owl.png', saved({ prompt: drawn() }))
  assert.equal(opened.reason, undefined)
  const source = studio.view('s').sources[0]!
  assert.deepEqual([source.prompt, source.again, source.width, studio.view('s').picks], ['an owl in the rain', true, 640, [opened.id]])
  await studio.again('s', source.id, {})
  const inputs = (at: number, node: string) => fake.jobs.at(at)!.workflow[node]!.inputs
  assert.deepEqual([inputs(0, '2').text, inputs(0, '5').steps, inputs(0, '5').seed === 41], ['an owl in the rain', 33, false])
  await studio.again('s', source.id, { prompt: 'an owl at night', sameSeed: true })
  assert.deepEqual([inputs(-1, '2').text, inputs(-1, '5').seed], ['an owl at night', 41])
  await studio.vary('s', [source.id], 'small', undefined, 1)
  assert.deepEqual([inputs(-1, '5').steps, inputs(-1, '5').denoise], [33, 0.35])
  assert.match(studio.briefing('s')!.text, /opened a picture that ComfyUI made as image 1.*"an owl in the rain".*"picture:\w+"/s)
  assert.ok((await library.list()).every(({ id }) => !id.startsWith('picture:')))
  await studio.close()
  comfy.close()
  start()
  await studio.ready
  await studio.again('s', source.id, {})
  assert.equal(inputs(-1, '5').steps, 33)
})

test('opening other pictures: they can still be edited, and it says why there is no more like them', async () => {
  const plain = await studio.open('s', 'photo.png', saved({}))
  assert.match(plain.reason!, /how it was made/)
  assert.equal(studio.view('s').sources[0]!.again, undefined)
  const other = await studio.open('s', 'other.png', saved({ prompt: drawn((workflow) => { workflow['1']!.inputs.ckpt_name = 'elsewhere.safetensors' }) }))
  assert.match(other.reason!, /elsewhere/)
  const strange = await studio.open('s', 'strange.png', saved({ prompt: drawn((workflow) => { workflow['9'] = { class_type: 'NoSuchNode', inputs: {} } }) }))
  assert.match(strange.reason!, /NoSuchNode/)
  const german = translator((key) => dictionaries.de![key])
  for (const { reason } of [plain, other, strange]) assert.match(explain(reason!, german), /^Dieses Bild/)
  assert.equal(studio.view('s').sources.length, 3)
  await assert.rejects(studio.open('s', 'text.png', Buffer.from('hello')), /not a PNG/)
  const sent = await post('open', { session: 's', name: 'owl.png', picture: `data:image/png;base64,${saved({ prompt: drawn() }).toString('base64')}` }) as { image: string }
  assert.equal(studio.view('s').sources.at(-1)!.id, sent.image)
})

test('looking: the model gets smaller copies, the whole image when asked or when ComfyUI is busy', async () => {
  fake.size = 1024
  await studio.generate('s', 'c1', { prompt: 'a fox', count: 2 })
  await finish(1, 2)
  const look = (more: object = {}) => tool('comfy_look').execute({ images: [1, 2], ...more }, exec()) as Promise<{ images: unknown[] }>
  const asked = look()
  while (fake.jobs.length < 4) await new Promise((done) => { setTimeout(done, 5) })
  const kinds = Object.values(fake.jobs[2]!.workflow).map((node) => node.class_type)
  assert.deepEqual(kinds, ['LoadImage', 'ImageScaleToTotalPixels', 'PreviewImage'])
  fake.size = 512
  fake.finish('job-3')
  fake.finish('job-4')
  assert.deepEqual((await asked).images.length, 2)
  assert.equal((await look({ closely: true })).images.length, 2)
  fake.others = ['x1']
  assert.equal((await look()).images.length, 2)
  assert.equal(fake.jobs.length, 4, 'no small copies')
})
