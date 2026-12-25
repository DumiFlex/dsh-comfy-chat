// Reading ComfyUI workflows and building the job for one image from them.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { graphToWorkflow } from '../src/host/graph.ts'
import { analyze, canRepaint, editWithMark, chooseModel, fill, optionNames, spotsOf, repaint, spotOf, starter, upscaler } from '../src/host/workflow.ts'
import type { ApiWorkflow } from '../src/host/types.ts'
import { objectInfo as info } from './fake-comfy.ts'

const link = (id: number, from: number, slot: number, to: number, toSlot: number, type: string) => [id, from, slot, to, toSlot, type]
const input = (name: string, type: string, at: number | null, widget = false) => ({ name, type, link: at, ...(widget ? { widget: { name } } : {}) })

/** A saved canvas: text to image, as ComfyUI's own editor writes it. */
const canvas = () => ({
  nodes: [
    { id: 1, type: 'CheckpointLoaderSimple', mode: 0, inputs: [], outputs: [], widgets_values: ['base.safetensors'] },
    { id: 2, type: 'CLIPTextEncode', mode: 0, title: 'Positive', inputs: [input('clip', 'CLIP', 1)], widgets_values: ['a fox'] },
    { id: 3, type: 'CLIPTextEncode', mode: 0, inputs: [input('clip', 'CLIP', 2)], widgets_values: ['blurry'] },
    { id: 4, type: 'EmptyLatentImage', mode: 0, inputs: [], widgets_values: [832, 1216, 4] },
    { id: 5, type: 'KSampler', mode: 0, inputs: [input('model', 'MODEL', 3), input('positive', 'CONDITIONING', 4), input('negative', 'CONDITIONING', 5), input('latent_image', 'LATENT', 6)], widgets_values: [42, 'randomize', 20, 7, 'euler', 'normal', 1] },
    { id: 6, type: 'VAEDecode', mode: 0, inputs: [input('samples', 'LATENT', 7), input('vae', 'VAE', 8)] },
    { id: 7, type: 'SaveImage', mode: 0, inputs: [input('images', 'IMAGE', 9)], widgets_values: ['ComfyUI'] },
    { id: 8, type: 'Note', mode: 0, widgets_values: ['hello'] },
  ] as Record<string, unknown>[],
  links: [
    link(1, 1, 1, 2, 0, 'CLIP'), link(2, 1, 1, 3, 0, 'CLIP'), link(3, 1, 0, 5, 0, 'MODEL'), link(4, 2, 0, 5, 1, 'CONDITIONING'), link(5, 3, 0, 5, 2, 'CONDITIONING'),
    link(6, 4, 0, 5, 3, 'LATENT'), link(7, 5, 0, 6, 0, 'LATENT'), link(8, 1, 2, 6, 1, 'VAE'), link(9, 6, 0, 7, 0, 'IMAGE'),
  ],
})
const converted = (graph: unknown): ApiWorkflow => graphToWorkflow(graph, info).workflow
const textToImage = () => analyze(converted(canvas()), info)

test('canvas: widget values land on their inputs, the seed control in between is stepped over', () => {
  const workflow = converted(canvas())
  assert.deepEqual(Object.keys(workflow), ['1', '2', '3', '4', '5', '6', '7'])
  assert.deepEqual(workflow['5']!.inputs, { seed: 42, steps: 20, cfg: 7, sampler_name: 'euler', scheduler: 'normal', denoise: 1, model: ['1', 0], positive: ['2', 0], negative: ['3', 0], latent_image: ['4', 0] })
})

test('canvas: Reroute and bypassed nodes pass their input on', () => {
  const graph = canvas()
  graph.nodes.push(
    { id: 20, type: 'Reroute', mode: 0, inputs: [input('', '*', 20)], outputs: [{ type: 'IMAGE' }] },
    { id: 21, type: 'ImageScale', mode: 4, inputs: [input('image', 'IMAGE', 21)], outputs: [{ type: 'IMAGE' }], widgets_values: ['lanczos', 1, 1, 'disabled'] },
  )
  graph.links = graph.links.filter(([id]) => id !== 9)
  graph.links.push(link(20, 6, 0, 20, 0, 'IMAGE'), link(21, 20, 0, 21, 0, 'IMAGE'), link(9, 21, 0, 7, 0, 'IMAGE'))
  assert.deepEqual(converted(graph)['7']!.inputs.images, ['6', 0])
})

test('canvas: a subgraph is unfolded, and text typed on its outside wins', () => {
  const graph = canvas()
  const sub = {
    id: 'sub-1', name: 'Text', inputs: [{ name: 'clip' }, { name: 'text' }], outputs: [{ name: 'CONDITIONING' }], inputNode: { id: -10 }, outputNode: { id: -20 },
    nodes: [{ id: 1, type: 'CLIPTextEncode', mode: 0, inputs: [input('clip', 'CLIP', 1), input('text', 'STRING', 2, true)], widgets_values: ['inside'] }],
    links: [
      { id: 1, origin_id: -10, origin_slot: 0, target_id: 1, target_slot: 0, type: 'CLIP' },
      { id: 2, origin_id: -10, origin_slot: 1, target_id: 1, target_slot: 1, type: 'STRING' },
      { id: 3, origin_id: 1, origin_slot: 0, target_id: -20, target_slot: 0, type: 'CONDITIONING' },
    ],
  }
  graph.nodes[1] = { id: 2, type: 'sub-1', mode: 0, inputs: [input('clip', 'CLIP', 1), input('text', 'STRING', null, true)], widgets_values: ['outside'] }
  const workflow = converted({ ...graph, definitions: { subgraphs: [sub] } })
  assert.deepEqual(workflow['5']!.inputs.positive, ['2:1', 0])
  assert.deepEqual(workflow['2:1']!.inputs, { text: 'outside', clip: ['1', 1] })
  assert.deepEqual(analyze(workflow, info).prompt, ['2:1', 'text'])
})

test('canvas: a node this ComfyUI lacks is named, but only when the result needs it', () => {
  const graph = canvas()
  graph.nodes.push({ id: 30, type: 'FancyThing', mode: 0, inputs: [] })
  assert.ok(converted(graph)['7'])
  graph.nodes[5]!.type = 'FancyDecode'
  assert.throws(() => converted(graph), /does not have the node .*FancyDecode/)
})

test('analysis finds prompt, negative prompt, size, seed and options', () => {
  const found = textToImage()
  assert.equal(found.kind, 'generate')
  assert.deepEqual([found.prompt, found.negative, found.size], [['2', 'text'], ['3', 'text'], [832, 1216]])
  assert.deepEqual(found.seeds, [['5', 'seed']])
  assert.deepEqual([...optionNames(found).keys()], ['steps', 'cfg'])
})

test('analysis: what the user chose in the settings wins, and a spot that is gone is ignored', () => {
  const workflow = converted(canvas())
  assert.equal(spotOf(analyze(workflow, info, { prompt: '3.text' }).prompt!), '3.text')
  assert.equal(spotOf(analyze(workflow, info, { prompt: '99.text' }).prompt!), '2.text')
  assert.deepEqual([...optionNames(analyze(workflow, info, { options: ['5.sampler_name'] })).keys()], ['sampler_name'])
})

test('settings: values the plugin sets by itself are marked, so they are not offered to the chat model', () => {
  const left = spotsOf(textToImage(), info, {}).filter((spot) => spot.handled !== true).map((spot) => spot.spot)
  assert.deepEqual(left, ['5.steps', '5.cfg', '5.sampler_name', '5.scheduler', '5.denoise'])
})

test('fill: one image for each job, sizes in steps of 16, the saved workflow untouched', () => {
  const found = textToImage()
  const before = structuredClone(found.workflow)
  const job = fill(found, { prompt: 'a cat', negative: 'dogs', width: 1000, height: 700, seed: 7, options: { steps: '12' } }, info)
  assert.deepEqual([job['2']!.inputs.text, job['3']!.inputs.text], ['a cat', 'dogs'])
  assert.deepEqual(job['4']!.inputs, { width: 1008, height: 704, batch_size: 1 })
  assert.deepEqual([job['5']!.inputs.seed, job['5']!.inputs.steps], [7, 12])
  assert.deepEqual(found.workflow, before)
})

test('fill: a workflow that only previews its result saves it, so it survives a ComfyUI restart', () => {
  const graph = canvas()
  graph.nodes[6] = { ...graph.nodes[6], type: 'PreviewImage', widgets_values: [] }
  assert.deepEqual(fill(analyze(converted(graph), info), { seed: 1 }, info)['7'], { class_type: 'SaveImage', inputs: { images: ['6', 0], filename_prefix: 'dsh-comfy-chat/image' } })
})

test('fill: wrong options say what is right', () => {
  const found = analyze(converted(canvas()), info, { options: ['5.steps', '5.sampler_name'] })
  assert.throws(() => fill(found, { seed: 1, options: { stepz: 3 } }, info), /no option "stepz". Its options are: steps, sampler_name/)
  assert.throws(() => fill(found, { seed: 1, options: { steps: 0 } }, info), /steps must be a number from 1/)
  assert.throws(() => fill(found, { seed: 1, options: { sampler_name: 'nope' } }, info), /must be one of: euler/)
})

test('models: only the ones the user ticked, found by the name people say, the usual one otherwise', () => {
  const workflow = converted(canvas())
  const own = analyze(workflow, info)
  assert.deepEqual([own.model, own.models], [['1', 'ckpt_name'], { own: 'base.safetensors', usual: 'base.safetensors', allowed: [{ name: 'base.safetensors' }] }])
  assert.throws(() => chooseModel(own, 'photo', 'My flow'), /not one of the models for "My flow". Available: base\./)
  const anime = 'SDXL\\anime_v3.safetensors'
  const found = analyze(workflow, info, { models: [{ name: anime, note: 'anime' }, { name: 'deleted.safetensors' }], usualModel: anime })
  assert.deepEqual(found.models!.allowed.map(({ name }) => name), ['base.safetensors', anime])
  assert.deepEqual([chooseModel(found, undefined, ''), chooseModel(found, 'Anime', ''), chooseModel(found, 'base', '')], [anime, anime, 'base.safetensors'])
  assert.equal(fill(found, { seed: 1 }, info)['1']!.inputs.ckpt_name, anime)
  assert.equal(fill(found, { seed: 1, model: 'base.safetensors' }, info)['1']!.inputs.ckpt_name, 'base.safetensors')
})

test('repaint: starts from the picture, and a mark is put back over the original', () => {
  const found = textToImage()
  assert.equal(canRepaint(found), true)
  const job = repaint(found, fill(found, { prompt: 'a scarf', seed: 1 }, info), { image: 'in.png', denoise: 0.8, masked: true })
  const at = (value: unknown) => job[(value as [string, number])[0]]!
  assert.equal(job['5']!.inputs.denoise, 0.8)
  const start = at(job['5']!.inputs.latent_image)
  assert.equal(start.class_type, 'SetLatentNoiseMask')
  assert.equal(at(start.inputs.samples).class_type, 'VAEEncode')
  const end = at(job['7']!.inputs.images)
  assert.equal(end.class_type, 'ImageCompositeMasked')
  assert.deepEqual(at(end.inputs.destination), { class_type: 'LoadImage', inputs: { image: 'in.png' } })
  assert.deepEqual(end.inputs.source, ['6', 0])
})

test('edit workflow: the picture and the instruction go in, the rest of the picture is put back', () => {
  const workflow = converted(canvas())
  workflow['9'] = { class_type: 'LoadImage', inputs: { image: 'old.png' } }
  workflow['10'] = { class_type: 'VAEEncode', inputs: { pixels: ['9', 0], vae: ['1', 2] } }
  workflow['5']!.inputs.latent_image = ['10', 0]
  const found = analyze(workflow, info)
  assert.equal(found.kind, 'edit')
  const job = editWithMark(found, fill(found, { prompt: 'make it night', image: 'new.png', seed: 1 }, info), 'new.png')
  assert.equal(job['9']!.inputs.image, 'new.png')
  assert.equal(job[(job['7']!.inputs.images as [string, number])[0]]!.class_type, 'ImageCompositeMasked')
})

test('built-in workflows use what ComfyUI has, and say so when it has nothing', () => {
  assert.equal(starter(info)['1']!.inputs.ckpt_name, 'base.safetensors')
  assert.throws(() => starter({}), /no checkpoint model/)
  const plain = upscaler(info, 'a.png', 512, 768)
  assert.deepEqual([plain['4']!.inputs.width, plain['4']!.inputs.height, plain['3']], [1024, 1536, undefined])
  const loader = { input: { required: { model_name: [['4x.pth']] } } }
  assert.deepEqual(upscaler({ ...info, UpscaleModelLoader: loader }, 'a.png', 512, 768)['4']!.inputs.image, ['3', 0])
})
