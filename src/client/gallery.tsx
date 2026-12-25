// The images of one reply, right under it.

import { ImageLightbox } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { TURN_KEY, type GroupView, type ImageView } from '../wire.ts'
import { Icon } from './icons.tsx'
import { explain, type Translate } from './locales.ts'
import { imageUrl, useChat } from './store.ts'

export interface GalleryProps {
  sessionId: string
  turn: { data: { get(key: string): unknown } }
  t: Translate
  open(session: string, image: string): void
}

export const names = (numbers: number[], t: Translate): string => t(numbers.length === 1 ? 'one' : 'several', { n: numbers.join(', ') })

function heading(group: GroupView, sources: ImageView[], t: Translate): string | undefined {
  // A picture the user brought is not in the gallery, so its number would say nothing.
  const own = group.sources.every((n) => sources.some((image) => image.n === n))
  const from = own ? t(group.sources.length === 1 ? 'yours' : 'yoursAll') : names(group.sources, t)
  switch (group.kind) {
    case 'generate': return undefined
    case 'upscale': return t('group.upscale', { from })
    case 'variation': return t(group.strength === 'big' ? 'group.big' : 'group.small', { from })
    case 'edit': return t('group.edit', { from, change: group.change ?? '' })
  }
}

const KIND = { generate: undefined, source: undefined, upscale: 'upscaled', variation: 'variation', edit: 'edited' } as const

/** Only the file name tells models apart; folders and endings take up room. */
const short = (model: string): string => model.replace(/^.*[\\/]/, '').replace(/\.\w+$/, '')

function badge(image: ImageView, t: Translate, compare: boolean): string {
  const kind = KIND[image.kind]
  switch (image.status) {
    case 'queued': return `${image.n} · ${t('waiting')}`
    case 'running': return `${image.n} · ${Math.round((image.progress ?? 0) * 100)}%`
    case 'gone': return String(image.n)
    case 'done': if (compare && image.model !== undefined) return `${image.n} · ${short(image.model)}`
      return kind === undefined ? String(image.n) : `${image.n} · ${t(kind)}`
    default: return `${image.n} · ${t(image.status)}`
  }
}

/** Images are shown whole. Very wide and very tall ones stop at a shape that still leaves room for the buttons. */
const ratioOf = (image: ImageView): number => Math.min(2.6, Math.max(0.6, (image.width ?? 1) / (image.height ?? 1)))

function Tile({ image, picked, session, t, open, compare }: { compare: boolean; image: ImageView; picked: boolean; session: string; t: Translate; open: GalleryProps['open'] }): ReactNode {
  const { chat } = useChat(session)
  const [broken, setBroken] = useState<string>()
  const [large, setLarge] = useState(false)
  // DSH's viewer moves the focus whenever this function changes.
  const shrink = useCallback(() => { setLarge(false) }, [])
  const { n } = image
  const making = image.status === 'queued' || image.status === 'running'
  const done = image.status === 'done'
  const source = done || image.preview !== undefined ? imageUrl(image, true) : undefined
  const problem = image.status === 'gone' ? t('gone') : broken !== undefined && broken === source && done ? t('gone') : image.error && explain(image.error, t)
  const label = making ? t('cancel', { n }) : done ? t(picked ? 'unpick' : 'pick', { n }) : `${t('image', { n })}, ${t(image.status as 'failed' | 'cancelled' | 'gone')}`
  const press = (): void => { void (making ? chat.cancel(image.id) : chat.pick(image.id)) }
  return (
    <div className="dcc-tile" data-status={image.status} data-picked={picked || undefined} style={{ '--dcc-ratio': ratioOf(image) } as CSSProperties}>
      <button type="button" className="dcc-pick" aria-label={label} title={label} aria-pressed={done ? picked : undefined} disabled={!making && !done} onClick={press}>
        {source !== undefined && problem === undefined && <img src={source} alt="" loading="lazy" onError={() => { setBroken(source) }} />}
        {image.status === 'running' && <span className="dcc-progress" style={{ width: `${(image.progress ?? 0) * 100}%` }} />}
      </button>
      {problem !== undefined && <p className="dcc-problem" title={problem}>{problem}</p>}
      <span className="dcc-badge">{badge(image, t, compare)}</span>
      {picked && <span className="dcc-check"><Icon name="check" /></span>}
      {making && <span className="dcc-stop"><Icon name="close" /></span>}
      {done && problem === undefined && (
        <div className="dcc-views">
          <button type="button" aria-label={t('open', { n })} title={t('open', { n })} onClick={() => { setLarge(true) }}><Icon name="open" /></button>
          <button type="button" aria-label={t('aside', { n })} title={t('aside', { n })} onClick={() => { open(session, image.id) }}><Icon name="aside" /></button>
        </div>
      )}
      {large && <ImageLightbox src={imageUrl(image, false)} alt={image.prompt} labels={{ dialog: t('image', { n }), close: t('close') }} onClose={shrink} />}
      {(image.status === 'failed' || image.status === 'cancelled') && (
        <button type="button" className="dcc-btn dcc-retry" onClick={() => { void chat.act({ action: 'retry', image: image.id }) }}><Icon name="retry" />{t('retry')}</button>
      )}
    </div>
  )
}

export function Gallery({ sessionId, turn, t, open }: GalleryProps): ReactNode {
  const calls = (turn.data.get(TURN_KEY) as { calls?: string[] } | undefined)?.calls ?? []
  return calls.length === 0 ? null : <Groups calls={calls} session={sessionId} t={t} open={open} />
}

function Groups({ calls, session, t, open }: { calls: string[]; session: string; t: Translate; open: GalleryProps['open'] }): ReactNode {
  const { view, chat } = useChat(session)
  const key = calls.join()
  // A new tool call may just have started images; do not wait for the next slow look.
  useEffect(() => { chat.wake() }, [chat, key])
  const groups = view?.groups.filter((group) => calls.includes(group.callId)) ?? []
  if (view === undefined || groups.length === 0) return null
  return (
    <div className="dcc dcc-gallery">
      {groups.map((group) => {
        const title = heading(group, view.sources, t)
        const compare = new Set(group.images.map((image) => image.model)).size > 1
        return (
          <section key={group.id} data-dcc-group={group.id} aria-label={title ?? names(group.images.map((image) => image.n), t)}>
            {title !== undefined && <div className="dcc-sub">{title}</div>}
            <div className="dcc-grid" style={{ '--dcc-column': `${Math.round(150 * Math.sqrt(Math.max(...group.images.map(ratioOf))))}px` } as CSSProperties}>
              {group.images.map((image) => <Tile key={image.id} compare={compare} image={image} picked={view.picks.includes(image.id)} session={session} t={t} open={open} />)}
            </div>
          </section>
        )
      })}
    </div>
  )
}
