// Reading ComfyUI workflows and building the job for one image from them.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { graphToWorkflow } from '../src/host/graph.ts'
import { analyze, canRepaint, closeUp, editWithMark, chooseModel, fill, optionNames, spotsOf, repaint, spotOf, starter, upscaler } from '../src/host/workflow.ts'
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
  assert.deepEqual([job['2']!.inputs.text, job['3']!.inputs.text], ['a cat', 'blurry, dogs'])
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

/** What a wildcard node pack saves: fields of its own type, drawn by its own widget, in between plain ones. */
const wildcards = () => {
  const graph = canvas()
  graph.nodes[1] = { id: 2, type: 'CLIPTextEncode', mode: 0, inputs: [input('clip', 'CLIP', 1), input('text', 'STRING', 32, true)], widgets_values: [''] }
  graph.nodes[2] = { id: 3, type: 'CLIPTextEncode', mode: 0, inputs: [input('clip', 'CLIP', 2), input('text', 'STRING', 33, true)], widgets_values: [''] }
  graph.nodes[3]!.inputs = [input('width', 'INT', 34, true)]
  graph.nodes.push(
    { id: 30, type: 'WP_Context', mode: 0, inputs: [input('upstream', 'PIPELINE_CONTEXT', null), input('seed', 'INT', null, true)], widgets_values: [7, 'randomize', '{"modules":[]}'] },
    { id: 31, type: 'WP_PromptAssembler', mode: 0, inputs: [input('context', 'PIPELINE_CONTEXT', 31)], widgets_values: ['$subject, $light', '$negatives', ''] },
    { id: 32, type: 'WP_VarToInt', mode: 0, inputs: [input('context', 'PIPELINE_CONTEXT', 35)], widgets_values: ['$size', 1, 832] },
  )
  graph.links.push(link(31, 30, 0, 31, 0, 'PIPELINE_CONTEXT'), link(32, 31, 0, 2, 1, 'STRING'), link(33, 31, 1, 3, 1, 'STRING'), link(34, 32, 0, 4, 0, 'INT'), link(35, 30, 0, 32, 0, 'PIPELINE_CONTEXT'))
  return graph
}

test('canvas: a field that only exists as a widget keeps its value and its place in the row', () => {
  const workflow = converted(wildcards())
  assert.deepEqual(workflow['30']!.inputs, { seed: 7, wp_modules: '{"modules":[]}' })
  assert.deepEqual(workflow['32']!.inputs, { context: ['30', 0], wp_var_name: '$size', index: 1, default: 832 })
})

test('canvas: links that only switch nodes on and off in the editor are left out', () => {
  const graph = wildcards()
  const upstream = (at: number) => input('upstream', 'PIPELINE_CONTEXT', at)
  graph.nodes[8]!.inputs = [upstream(40), input('seed', 'INT', null, true)]
  graph.nodes.push(
    { id: 40, type: 'WP_Toggles', mode: 0, inputs: [upstream(41), input('ctl_1', '*', 42)], widgets_values: ['{"rows":[]}'] },
    { id: 41, type: 'WP_Context', mode: 0, inputs: [], widgets_values: [1, 'fixed', '{}'] },
  )
  graph.links.push(link(40, 40, 0, 30, 0, 'PIPELINE_CONTEXT'), link(41, 41, 0, 40, 0, 'PIPELINE_CONTEXT'), link(42, 1, 0, 40, 1, 'MODEL'))
  assert.deepEqual(converted(graph)['40']!.inputs, { wp_toggles: '{"rows":[]}', upstream: ['41', 0] })
})

test('analysis: a prompt template is the prompt box, and every seed counts', () => {
  const found = analyze(converted(wildcards()), info)
  assert.deepEqual([found.prompt, found.negative], [['31', 'template'], ['31', 'negative_template']])
  assert.deepEqual(found.seeds, [['5', 'seed'], ['30', 'seed']])
  const list: ApiWorkflow = { ...starter(info), 8: { class_type: 'WP_SeedList', inputs: { base_seed: 3, count: 1, wp_seed_list_config: '{}' } } }
  list['5']!.inputs.seed = ['8', 0]
  assert.deepEqual(analyze(list, info).seeds, [['8', 'base_seed']])
})

/** An edit workflow whose negative side is just emptied, with a second picture saved in it. */
const reference = (): ApiWorkflow => ({
  ...starter(info),
  3: { class_type: 'ConditioningZeroOut', inputs: { conditioning: ['2', 0] } },
  5: { class_type: 'KSampler', inputs: { ...starter(info)['5']!.inputs, positive: ['10', 0], negative: ['10', 1] } },
  10: { class_type: 'ReferenceMultiLatent', inputs: { positive: ['2', 0], negative: ['3', 0], vae: ['1', 2], image_1: ['11', 0], image_2: ['12', 0] } },
  11: { class_type: 'LoadImage', inputs: { image: 'a.png' } },
  12: { class_type: 'LoadImage', inputs: { image: 'someone-else.png' } },
})

test('analysis: an emptied negative side does not hide the prompt', () => {
  const found = analyze(reference(), info)
  assert.deepEqual([found.kind, found.prompt, found.negative], ['edit', ['2', 'text'], undefined])
})

test('fill: other pictures saved in an edit workflow do not slip into the result, unless the user chose which one to replace', () => {
  const pictures = (setup = {}) => { const job = fill(analyze(reference(), info, setup), { image: 'mine.png', seed: 1 }, info); return [job['11']!.inputs.image, job['12']!.inputs.image] }
  assert.deepEqual(pictures(), ['mine.png', 'mine.png'])
  assert.deepEqual(pictures({ image: '11.image' }), ['mine.png', 'someone-else.png'])
})

test('fill: results go to the folder of the plugin, and missing model files are named before anything is sent', () => {
  const found = textToImage()
  assert.equal(fill(found, { prompt: 'x', seed: 1 }, info)['7']!.inputs.filename_prefix, 'dsh-comfy-chat/image')
  const other = converted(canvas())
  other['1']!.inputs.ckpt_name = 'gone.safetensors'
  assert.throws(() => fill(analyze(other, info), { prompt: 'x', seed: 1 }, info), /does not have .*gone\.safetensors/)
  assert.ok(fill(analyze(other, info), { prompt: 'x', seed: 1, model: 'base.safetensors' }, info))
})

test('a small mark is repainted from close up; a mark over most of the picture is not', () => {
  assert.equal(closeUp({ x: 0.05, y: 0.05, width: 0.8, height: 0.8 }, 1024, 1024, 1024 * 1024), undefined)
  const near = closeUp({ x: 0.9, y: 0, width: 0.1, height: 0.1 }, 1536, 640, 1024 * 1024)!
  assert.ok(near.x + near.width <= 1536 && near.y === 0 && near.x <= 0.9 * 1536 && near.width <= 640)
  assert.ok(near.scaledWidth > near.width)
  const found = textToImage()
  const job = repaint(found, fill(found, { prompt: 'moon', seed: 1 }, info), { image: 'marked.png', denoise: 0.9, masked: true, near })
  const of = (type: string) => Object.entries(job).find(([, node]) => node.class_type === type)!
  assert.deepEqual([of('ImageCrop')[1].inputs.x, of('CropMask')[1].inputs.x], [near.x, near.x])
  const paste = of('ImageCompositeMasked')[1].inputs
  assert.deepEqual([paste.x, paste.y, paste.mask], [near.x, near.y, [of('CropMask')[0], 0]])
})
