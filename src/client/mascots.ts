// What this plugin brings to Pixel Mascots (dsh-pixel-mascots), if that is installed:
// they stand on the bar instead of in front of it, cheer when images are ready, and
// have a hat, a camera and a snack from here.
// The service: https://github.com/DumiFlex/pixel-mascots/blob/main/docs/other-plugins.md

import { ID } from '../wire.ts'
import type { Host } from './index.tsx'
import { translator, type Translate } from './locales.ts'
import { onFinished } from './store.ts'

interface Guest {
  react(what: string, options?: { text?: string }): boolean
  remove(): void
}
interface PixelMascots { add(description: object): Guest }

const ink = '#17131f'
const pictures = {
  beret: {
    rows: ['......k......', '...kkkkkkk...', '.kkrrrrrrrkk.', 'krpprrrrrrrrk', 'krrrrrrrrrrRk', '.kkRRRRRRRkk.', '...kkkkkkk...'],
    colours: { k: ink, r: '#e2495b', R: '#a82c47', p: '#ff8f9c' },
  },
  camera: {
    rows: ['..kkkk.....', 'kkkssskkkkk', 'kddddddddrk', 'kddkkkkdddk', 'kddkbwkdddk', 'kddkbbkdddk', 'kddkkkkdddk', 'kkkkkkkkkkk'],
    colours: { k: ink, d: '#5a6274', s: '#c3ced8', r: '#e2495b', b: '#4fa8e8', w: '#ffffff' },
  },
  palette: {
    rows: ['..kkkkkkk..', '.koooooook.', 'korroyyoook', 'korroyyobbk', 'kooooooobbk', 'kokkoggoook', '.kkkoggook.', '..kkkkkkk..'],
    colours: { k: ink, o: '#d9a05f', r: '#e2495b', y: '#ffd45e', b: '#4fa8e8', g: '#4fb963' },
  },
  easel: {
    rows: [
      'kkkkkkkkkkkkk', 'kwwwwwwwwwwwk', 'kwbbbbbbybbwk', 'kwbbbbbyyybwk', 'kwbbbbbbybbwk', 'kwbbgbbbbbbwk', 'kwbgggbbggbwk', 'kwgggggggggwk', 'kwwwwwwwwwwwk',
      'kkkkkkkkkkkkk', '...ko...ok...', '..ko.....ok..', '..ko.....ok..', '.ko.......ok.',
    ],
    colours: { k: ink, w: '#ffffff', b: '#8ecdf2', y: '#ffd45e', g: '#5dbb63', o: '#a9713f' },
  },
  paper: {
    rows: ['..kkkk..', '.kwwgwk.', 'kwgwwwwk', 'kwwwgwgk', 'kgwwwwwk', '.kwgwwk.', '..kkkk..'],
    colours: { k: ink, w: '#ffffff', g: '#c3ced8' },
  },
}
const PAINT = ['#e2495b', '#ffd45e', '#4fa8e8', '#4fb963']

const bars = (): Element[] => [...document.querySelectorAll('.dcc-tray')]

const describe = (t: Translate): object => ({
  id: 'comfy-chat',
  name: 'Comfy Chat',
  pictures,
  // The bar is right above the message box, where they stand most of the time.
  places: [{ id: 'bar', name: t('mascot.tray'), elements: bars }],
  avoid: bars,
  outfits: [
    { id: 'beret', name: t('mascot.beret'), on: 'head', picture: 'beret', pin: [6, 5] },
    { id: 'camera', name: t('mascot.camera'), on: 'neck', picture: 'camera', rarity: 'uncommon' },
  ],
  snacks: [{ id: 'palette', name: t('mascot.snack'), picture: 'palette' }],
  tricks: [
    {
      id: 'paint',
      name: t('mascot.paint'),
      steps: [
        { do: 'show', picture: 'easel', at: 'front', ms: 5200 },
        { do: 'repeat', times: 3, steps: [{ do: 'keep', what: 'tap' }, { do: 'burst', from: 'front', colours: PAINT, count: 6, far: 28 }, { do: 'wait', ms: 650 }] },
        { do: 'play', what: 'done', or: 'tap', move: 'hop' },
      ],
    },
    {
      id: 'crumple',
      name: t('mascot.crumple'),
      steps: [
        { do: 'throw', picture: 'paper', at: 'up' },
        { do: 'play', what: 'failed', or: 'tap' },
      ],
    },
  ],
})

export function mascots(ctx: Host, space: string): void {
  ctx.inject(['pixelMascots'], (side) => {
    side.effect(() => {
      const t = translator(ctx.locale.bind(space))
      const service = (side as unknown as { pixelMascots: PixelMascots }).pixelMascots
      const language = (): string | undefined => ctx.locale.getLocale?.().active
      let spoken = language()
      let guest = service.add(describe(t))
      const stops = [
        onFinished(({ done, failed }) => {
          if (done > 0) guest.react('paint', { text: done === 1 ? t('mascot.ready') : t('mascot.readyMany', { n: done }) })
          else if (failed > 0) guest.react('crumple', { text: t('mascot.failed') })
        }),
        ctx.locale.subscribe?.(() => {
          if (language() === spoken) return
          spoken = language()
          guest.remove()
          guest = service.add(describe(t))
        }),
      ]
      return () => { for (const stop of stops) stop?.(); guest.remove() }
    }, `${ID}: pixel mascots`)
  })
}
