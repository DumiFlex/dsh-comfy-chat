// The page behind "Images" in the left sidebar: the finished images of every chat.

import { ImageLightbox } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { MAX_FILES, type ShelfImage } from '../wire.ts'
import { Icon } from './icons.tsx'
import { explain, type Translate } from './locales.ts'
import { ImageMenu, save } from './menu.tsx'
import { usePicture } from './picture.ts'
import { downloadAllUrl, imageUrl, shelf, useShelf } from './store.ts'

const STEP = 120

/** Every word has to be somewhere in what was asked for or in what made the image. */
export function matching(images: ShelfImage[], search: string): ShelfImage[] {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean)
  return words.length === 0 ? images : images.filter((image) => {
    const text = [image.prompt, image.change, image.model, image.workflow].join(' ').toLowerCase()
    return words.every((word) => text.includes(word))
  })
}

/** Images come newest first, so those of one day are next to each other. */
export function byDay(images: ShelfImage[], language: string, earlier: string): { day: string; images: ShelfImage[] }[] {
  const format = new Intl.DateTimeFormat(language, { dateStyle: 'full' })
  const days: { day: string; images: ShelfImage[] }[] = []
  for (const image of images) {
    const day = image.made === undefined ? earlier : format.format(image.made)
    const last = days.at(-1)
    if (last?.day === day) last.images.push(image)
    else days.push({ day, images: [image] })
  }
  return days
}

/** With Shift held, a press would select the text on the page. */
const still = (event: MouseEvent): void => { if (event.shiftKey) event.preventDefault() }

interface TileProps { image: ShelfImage; selected: boolean; selecting: boolean; t: Translate; visit?: () => void; show(image: ShelfImage): void; toggle(id: string, through: boolean): void }

function Tile({ image, selected, selecting, t, visit, show, toggle }: TileProps): ReactNode {
  const { broken, problem, failed } = usePicture(imageUrl(image, true))
  const about = image.change ?? image.prompt
  const what = about === '' ? t('image', { n: image.n }) : about
  return (
    <div className="dcc-tile" data-picked={selected || undefined} style={{ '--dcc-ratio': 1 } as CSSProperties}>
      <button type="button" className="dcc-pick" title={what} aria-label={selecting ? t(selected ? 'shelf.unselect' : 'shelf.select', { what }) : t('shelf.open', { what })} aria-pressed={selecting ? selected : undefined}
        disabled={broken && !selecting} onMouseDown={still} onClick={(event) => { if (selecting || event.shiftKey) toggle(image.id, event.shiftKey); else show(image) }}>
        {!broken && <img src={imageUrl(image, true)} alt="" loading="lazy" onError={failed} />}
      </button>
      {problem !== undefined && <p className="dcc-problem" title={explain(problem, t)}>{explain(problem, t)}</p>}
      <div className="dcc-views">
        {visit !== undefined && <button type="button" aria-label={t('shelf.visit')} title={t('shelf.visit')} onClick={visit}><Icon name="chat" /></button>}
        {!broken && <ImageMenu image={image} choices={['copyImage', ...(image.prompt === '' ? [] : ['copyPrompt' as const]), 'download']} t={t} run={() => {}} failed={(message) => { shelf.fail(message) }} />}
      </div>
      <button type="button" className="dcc-mark" role="checkbox" aria-checked={selected} aria-label={t('shelf.select', { what })} onMouseDown={still} onClick={(event) => { toggle(image.id, event.shiftKey) }}>{selected && <Icon name="check" />}</button>
    </div>
  )
}

export function Shelf({ t, language, visitor }: { t: Translate; language: string; /** What opens a chat, or nothing when the chat no longer exists. */ visitor(session: string): (() => void) | undefined }): ReactNode {
  const { images, error } = useShelf()
  const [search, setSearch] = useState('')
  const [limit, setLimit] = useState(STEP)
  const [large, setLarge] = useState<ShelfImage>()
  const [selection, setSelection] = useState<ReadonlySet<string>>(new Set())
  const [asking, setAsking] = useState(false)
  const [choosing, setChoosing] = useState(false)
  /** How many are still to be deleted, while that runs. */
  const [left, setLeft] = useState<number>()
  const [kept, setKept] = useState(0)
  // DSH's viewer moves the focus whenever this function changes.
  const shrink = useCallback(() => { setLarge(undefined) }, [])
  const found = useMemo(() => matching(images ?? [], search), [images, search])
  const days = useMemo(() => byDay(found.slice(0, limit), language, t('shelf.earlier')), [found, limit, language, t])
  // What a search hides or another page deleted is never deleted along with the rest.
  const chosen = found.filter((image) => selection.has(image.id)).map((image) => image.id)
  const selecting = choosing || chosen.length > 0
  // The page shows a part of a long day at first; its mark is for all of it.
  const whole = useMemo(() => new Map(byDay(found, language, t('shelf.earlier')).map(({ day, images: some }) => [day, some.map((image) => image.id)])), [found, language, t])
  const every = (ids: string[]): boolean => ids.length > 0 && ids.every((id) => selection.has(id))

  const more = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (more.current === null || typeof IntersectionObserver === 'undefined') return undefined
    const watcher = new IntersectionObserver((seen) => { if (seen.some((one) => one.isIntersecting)) setLimit((now) => now + STEP) }, { rootMargin: '600px' })
    watcher.observe(more.current)
    return () => { watcher.disconnect() }
  }, [limit, found.length])

  const set = (ids: string[], on: boolean): void => {
    setAsking(false)
    setChoosing(true)
    setSelection((now) => { const next = new Set(now); for (const id of ids) if (on) next.add(id); else next.delete(id); return next })
  }
  const last = useRef<string>(undefined)
  const toggle = (id: string, through: boolean): void => {
    const [from, to] = [found.findIndex((image) => image.id === last.current), found.findIndex((image) => image.id === id)]
    last.current = id
    set(through && from >= 0 ? found.slice(Math.min(from, to), Math.max(from, to) + 1).map((image) => image.id) : [id], through || !selection.has(id))
  }
  // The keys work as soon as the page is open, and after its bar with the pressed button is gone.
  const page = useRef<HTMLDivElement>(null)
  useEffect(() => { page.current?.focus({ preventScroll: true }) }, [])
  const clear = (): void => { page.current?.focus({ preventScroll: true }); setAsking(false); setChoosing(false); setSelection(new Set()); last.current = undefined }
  const keys = (event: KeyboardEvent): void => {
    if (left !== undefined || large !== undefined || (event.target as HTMLElement).tagName === 'INPUT') return
    if (event.key === 'Escape' && selecting) clear()
    else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a' && found.length > 0) set(found.map((image) => image.id), true)
    else return
    event.preventDefault()
  }
  const discard = async (): Promise<void> => {
    setLeft(chosen.length)
    const stayed = await shelf.discard(chosen, setLeft)
    setLeft(undefined)
    setKept(stayed ?? 0)
    if (stayed !== undefined) clear()
  }
  const busy = left !== undefined
  const all = every(found.map((image) => image.id))
  const tooMany = chosen.length > MAX_FILES

  return (
    <div ref={page} className="dcc dcc-shelf" data-selecting={selecting || undefined} tabIndex={-1} onKeyDown={keys}>
      <div className="dcc-shelf-page">
        <header>
          <h1>{t('shelf.title')}</h1>
          <div>
            <input type="text" role="searchbox" value={search} aria-label={t('shelf.search')} placeholder={t('shelf.search')} onChange={(event) => { setSearch(event.target.value); setLimit(STEP) }} />
            {!selecting && found.length > 0 && <button type="button" className="dcc-btn" onClick={() => { setChoosing(true) }}>{t('shelf.choose')}</button>}
          </div>
        </header>
        {selecting && (
          <div className="dcc-shelf-bar" role="group" aria-label={t('shelf.selected', { n: chosen.length })}>
            <span role="status">{busy ? t('shelf.deleting', { n: left }) : asking ? t('shelf.sure', { n: chosen.length }) : t('shelf.selected', { n: chosen.length })}
              {!busy && !asking && <small className="dcc-hint">{t(tooMany ? 'shelf.many' : 'shelf.through', { n: MAX_FILES })}</small>}</span>
            <div className="dcc-actions">
              {asking || busy
                ? <><button type="button" className="dcc-btn" data-danger disabled={busy} onClick={() => { void discard() }}>{t('shelf.forGood')}</button><button type="button" className="dcc-btn" disabled={busy} onClick={() => { setAsking(false) }}>{t('shelf.keep')}</button></>
                : (
                  <>
                    <button type="button" className="dcc-btn" disabled={found.length === 0} onClick={() => { set(found.map((image) => image.id), !all) }}><Icon name="check" />{t(all ? 'shelf.none' : 'shelf.all')}</button>
                    <button type="button" className="dcc-btn" disabled={chosen.length === 0 || tooMany} onClick={() => { save(downloadAllUrl(chosen)) }}><Icon name="download" />{t('download')}</button>
                    <button type="button" className="dcc-btn" disabled={chosen.length === 0} onClick={() => { setAsking(true) }}><Icon name="trash" />{t('shelf.delete')}</button>
                    <button type="button" className="dcc-btn" data-quiet aria-label={t('shelf.stop')} title={t('shelf.stop')} onClick={clear}><Icon name="close" /></button>
                  </>
                )}
            </div>
          </div>
        )}
        {(error !== undefined || kept > 0) && <p className="dcc-error" role="alert"><span>{error !== undefined ? explain(error, t) : t('shelf.kept', { n: kept })}</span>
          <button type="button" className="dcc-btn" data-quiet aria-label={t('dismiss')} title={t('dismiss')} onClick={() => { shelf.dismiss(); setKept(0) }}><Icon name="close" /></button></p>}
        {images === undefined ? <p className="dcc-hint">{t('loading')}</p> : found.length === 0 && <p className="dcc-hint">{t(images.length === 0 ? 'shelf.empty' : 'shelf.nothing')}</p>}
        {days.map(({ day, images: some }) => (
          <section key={day} aria-label={day}>
            <div className="dcc-shelf-day">
              <h2>{day}</h2>
              <button type="button" className="dcc-mark" role="checkbox" aria-checked={every(whole.get(day) ?? [])} aria-label={t('shelf.select', { what: day })} title={t('shelf.select', { what: day })} disabled={busy}
                onClick={() => { const ids = whole.get(day) ?? []; set(ids, !every(ids)) }}>{every(whole.get(day) ?? []) && <Icon name="check" />}</button>
            </div>
            <div className="dcc-grid" style={{ '--dcc-column': '150px' } as CSSProperties}>
              {some.map((image) => <Tile key={image.id} image={image} selected={selection.has(image.id)} selecting={selecting} t={t} visit={visitor(image.session)} show={setLarge} toggle={toggle} />)}
            </div>
          </section>
        ))}
        {found.length > limit && <button ref={more} type="button" className="dcc-btn" onClick={() => { setLimit(limit + STEP) }}>{t('shelf.more')}</button>}
      </div>
      {large !== undefined && <ImageLightbox src={imageUrl(large, false)} alt={large.prompt} labels={{ dialog: t('image', { n: large.n }), close: t('close') }} onClose={shrink} />}
    </div>
  )
}
