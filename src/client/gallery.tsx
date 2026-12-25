// The images of one reply, right under it.

import { ImageLightbox } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { useCallback, useEffect, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import { TURN_KEY, type GroupView, type ImageView } from '../wire.ts'
import { Icon } from './icons.tsx'
import { explain, type Translate } from './locales.ts'
import { ImageMenu, type Choice } from './menu.tsx'
import { usePicture } from './picture.ts'
import { allImages, counterpart, imageUrl, reveal, short, useChat } from './store.ts'

export interface GalleryProps {
  sessionId: string
  turn: { data: { get(key: string): unknown } }
  t: Translate
  /** With another image, the two are compared. */
  open(session: string, image: string, other?: string): void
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
    case 'again': return t(group.change === undefined ? 'group.again' : 'group.prompt', { from })
    case 'finish': return t('group.finish', { from })
    case 'extend': return t('group.extend', { from })
    case 'cutout': return t('group.cutout', { from })
    case 'repair': return t('group.repair', { from })
    case 'combine': return t('group.combine', { from, change: group.change ?? '' })
    case 'edit': return t('group.edit', { from, change: group.change ?? '' })
  }
}

const KIND = { generate: undefined, source: undefined, upscale: 'upscaled', variation: 'variation', edit: 'edited', finish: 'finished', extend: 'extended', cutout: 'cutout', repair: 'repaired' } as const

function badge(image: ImageView, t: Translate, compare: boolean): string {
  const kind = image.draft === true ? 'draft' : KIND[image.kind]
  switch (image.status) {
    case 'queued': return `${image.n} · ${t('waiting')}`
    case 'running': return `${image.n} · ${Math.round((image.progress ?? 0) * 100)}%`
    case 'gone': return String(image.n)
    case 'done': if (compare && image.model !== undefined) return [image.n, short(image.model), ...(image.draft === true ? [t('draft')] : [])].join(' · ')
      return kind === undefined ? String(image.n) : `${image.n} · ${t(kind)}`
    // Not shown as an image: see Asking.
    case 'asking': return String(image.n)
    default: return `${image.n} · ${t(image.status)}`
  }
}

/** Images are shown whole. Very wide and very tall ones stop at a shape that still leaves room for the buttons. */
const ratioOf = (image: ImageView): number => Math.min(2.6, Math.max(0.6, (image.width ?? 1) / (image.height ?? 1)))

function Tile({ image, picked, session, t, open, compare }: { compare: boolean; image: ImageView; picked: boolean; session: string; t: Translate; open: GalleryProps['open'] }): ReactNode {
  const { chat, view } = useChat(session)
  const [large, setLarge] = useState(false)
  // DSH's viewer moves the focus whenever this function changes.
  const shrink = useCallback(() => { setLarge(false) }, [])
  const { n } = image
  const making = image.status === 'queued' || image.status === 'running'
  const done = image.status === 'done'
  const source = done || image.preview !== undefined ? imageUrl(image, true) : undefined
  const picture = usePicture(done ? source : undefined)
  const wrong = picture.problem ?? image.error
  const problem = image.status === 'gone' ? t('gone') : wrong && explain(wrong, t)
  const label = making ? t('cancel', { n }) : done ? t(picked ? 'unpick' : 'pick', { n }) : `${t('image', { n })}, ${t(image.status as 'failed' | 'cancelled' | 'gone')}`
  const press = (): void => { void (making ? chat.cancel(image.id) : chat.pick(image.id)) }
  const other = done ? counterpart(allImages(view), image) : undefined
  const choices: Choice[] = [...(image.draft === true ? ['finish' as const] : []), ...(image.again === true ? ['again' as const] : []), 'edit', ...(other === undefined ? [] : ['compare' as const]), 'copyImage', ...(image.prompt === '' ? [] : ['copyPrompt' as const]), 'download', 'hide']
  const run = (choice: Choice): void => {
    if (choice === 'again') void chat.act({ action: 'again', image: image.id }).then(reveal)
    else if (choice === 'finish') void chat.act({ action: 'finish', images: [image.id] }).then(reveal)
    else if (choice === 'hide') void chat.hide(image.id)
    else open(session, image.id, choice === 'compare' ? other?.id : undefined)
  }
  return (
    <div className="dcc-tile" data-hidden={image.hidden} data-status={image.status} data-picked={picked || undefined} style={{ '--dcc-ratio': ratioOf(image) } as CSSProperties}>
      <button type="button" className="dcc-pick" aria-label={label} title={label} aria-pressed={done ? picked : undefined} disabled={!making && !done} onClick={press}>
        {source !== undefined && !picture.broken && problem === undefined && <img src={source} alt="" loading="lazy" onError={picture.failed} />}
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
          <ImageMenu image={image} choices={choices} t={t} run={run} failed={(message) => { chat.fail(message) }} />
        </div>
      )}
      {large && <ImageLightbox src={imageUrl(image, false)} alt={image.prompt} labels={{ dialog: t('image', { n }), close: t('close') }} onClose={shrink} />}
      {(image.status === 'failed' || image.status === 'cancelled') && (
        <button type="button" className="dcc-btn dcc-retry" onClick={() => { void chat.act({ action: 'retry', image: image.id }) }}><Icon name="retry" />{t('retry')}</button>
      )}
    </div>
  )
}

/** One line on how long it still takes, while there is something to say about that. */
function Wait({ group: { left, others }, t }: { group: GroupView; t: Translate }): ReactNode {
  if (others !== undefined) return <p className="dcc-sub">{t('time.others', { n: others })}</p>
  if (left === undefined) return null
  // Steps of five seconds: a guess that changes every moment only looks exact.
  const time = left < 60 ? t('time.seconds', { n: Math.ceil(left / 5) * 5 }) : t('time.minutes', { n: Math.round(left / 60) })
  return <p className="dcc-sub">{t('time.left', { time })}</p>
}

/** The prompts of images that have not started, to read, change, and send or decline. */
function Asking({ group, prompts, t, answer }: { group: string; prompts: string[]; t: Translate; answer(prompts?: string[]): Promise<boolean> }): ReactNode {
  const [texts, setTexts] = useState(prompts)
  const [sending, setSending] = useState(false)
  const send = (chosen?: string[]): void => { setSending(true); void answer(chosen).finally(() => { setSending(false) }) }
  return (
    <section className="dcc-asking dcc-form" data-dcc-group={group} aria-label={t('check.title')}>
      <strong>{t('check.title')}</strong>
      {texts.map((text, at) => (
        <textarea key={at} aria-label={prompts.length === 1 ? t('prompt') : t('check.prompt', { n: at + 1 })} value={text} rows={3} disabled={sending} onChange={(event) => { setTexts(texts.with(at, event.target.value)) }} />
      ))}
      <div className="dcc-actions">
        <button type="button" className="dcc-btn" data-primary disabled={sending || texts.some((text) => text.trim() === '')} onClick={() => { send(texts) }}>{t('check.go')}</button>
        <button type="button" className="dcc-btn" disabled={sending} onClick={() => { send() }}>{t('check.no')}</button>
      </div>
    </section>
  )
}

export function Gallery({ sessionId, turn, t, open }: GalleryProps): ReactNode {
  const calls = (turn.data.get(TURN_KEY) as { calls?: string[] } | undefined)?.calls ?? []
  return calls.length === 0 ? null : <Groups calls={calls} session={sessionId} t={t} open={open} />
}

const STEPS: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, Home: -Infinity, End: Infinity }
/** Arrow keys go from image to image; the space bar picks, as on every button. */
function walk(event: KeyboardEvent<HTMLElement>): void {
  const tiles = [...event.currentTarget.querySelectorAll<HTMLElement>('.dcc-pick:not(:disabled)')]
  const at = tiles.indexOf(event.target as HTMLElement)
  if (at < 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  let next: HTMLElement | undefined
  const step = STEPS[event.key]
  if (step !== undefined) next = tiles[Math.min(tiles.length - 1, Math.max(0, at + step))]
  else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
    const down = event.key === 'ArrowDown'
    const { left, top } = tiles[at]!.getBoundingClientRect()
    const far = (tile: HTMLElement): number => { const box = tile.getBoundingClientRect(); return Math.abs(box.top - top) * 4 + Math.abs(box.left - left) }
    next = tiles.filter((tile) => { const y = tile.getBoundingClientRect().top; return down ? y > top + 8 : y < top - 8 }).sort((a, b) => far(a) - far(b))[0]
  } else return
  event.preventDefault()
  next?.focus()
}

function Groups({ calls, session, t, open }: { calls: string[]; session: string; t: Translate; open: GalleryProps['open'] }): ReactNode {
  const { view, chat } = useChat(session)
  const [all, setAll] = useState(false)
  const key = calls.join()
  // A new tool call may just have started images; do not wait for the next slow look.
  useEffect(() => { chat.wake() }, [chat, key])
  const groups = view?.groups.filter((group) => calls.includes(group.callId)) ?? []
  if (view === undefined || groups.length === 0) return null
  const hidden = groups.flatMap((group) => group.images).filter((image) => image.hidden === true).length
  return (
    <div className="dcc dcc-gallery" onKeyDown={walk}>
      {groups.map((group) => {
        if (group.asking !== undefined) return <Asking key={group.id} group={group.id} prompts={group.asking} t={t} answer={(prompts) => chat.approve(group.id, prompts)} />
        const images = all ? group.images : group.images.filter((image) => image.hidden !== true)
        if (images.length === 0) return null
        const title = heading(group, view.sources, t)
        const compare = new Set(group.images.map((image) => image.model)).size > 1
        return (
          <section key={group.id} data-dcc-group={group.id} aria-label={title ?? names(group.images.map((image) => image.n), t)}>
            {title !== undefined && <div className="dcc-sub">{title}</div>}
            <Wait group={group} t={t} />
            <div className="dcc-grid" style={{ '--dcc-column': `${Math.round(150 * Math.sqrt(Math.max(...images.map(ratioOf))))}px` } as CSSProperties}>
              {images.map((image) => <Tile key={image.id} compare={compare} image={image} picked={view.picks.includes(image.id)} session={session} t={t} open={open} />)}
            </div>
          </section>
        )
      })}
      {hidden > 0 && <button type="button" className="dcc-btn dcc-hidden" data-quiet onClick={() => { setAll(!all) }}>{all ? t('hideAgain') : t('showHidden', { n: hidden })}</button>}
    </div>
  )
}
