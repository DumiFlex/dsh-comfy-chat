// The page behind "Images" in the left sidebar: the finished images of every chat.

import { ImageLightbox } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { MAX_FILES, type ShelfImage } from '../wire.ts'
import { Icon } from './icons.tsx'
import { explain, type Translate } from './locales.ts'
import { ImageMenu, save } from './menu.tsx'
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

interface TileProps { image: ShelfImage; selected: boolean; selecting: boolean; t: Translate; visit?: () => void; show(image: ShelfImage): void; toggle(id: string): void }

function Tile({ image, selected, selecting, t, visit, show, toggle }: TileProps): ReactNode {
  const [broken, setBroken] = useState(false)
  const about = image.change ?? image.prompt
  const what = about === '' ? t('image', { n: image.n }) : about
  return (
    <div className="dcc-tile" data-picked={selected || undefined} style={{ '--dcc-ratio': 1 } as CSSProperties}>
      <button type="button" className="dcc-pick" title={what} aria-label={selecting ? t(selected ? 'shelf.unselect' : 'shelf.select', { what }) : t('shelf.open', { what })} aria-pressed={selecting ? selected : undefined}
        disabled={broken && !selecting} onClick={() => { if (selecting) toggle(image.id); else show(image) }}>
        {!broken && <img src={imageUrl(image, true)} alt="" loading="lazy" onError={() => { setBroken(true) }} />}
      </button>
      {broken && <p className="dcc-problem">{t('gone')}</p>}
      <div className="dcc-views">
        {visit !== undefined && <button type="button" aria-label={t('shelf.visit')} title={t('shelf.visit')} onClick={visit}><Icon name="chat" /></button>}
        {!broken && <ImageMenu image={image} choices={['copyImage', ...(image.prompt === '' ? [] : ['copyPrompt' as const]), 'download']} t={t} run={() => {}} failed={(message) => { shelf.fail(message) }} />}
      </div>
      <button type="button" className="dcc-mark" role="checkbox" aria-checked={selected} aria-label={t('shelf.select', { what })} onClick={() => { toggle(image.id) }}>{selected && <Icon name="check" />}</button>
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
  const [busy, setBusy] = useState(false)
  const [kept, setKept] = useState(0)
  // DSH's viewer moves the focus whenever this function changes.
  const shrink = useCallback(() => { setLarge(undefined) }, [])
  const found = useMemo(() => matching(images ?? [], search), [images, search])
  const days = useMemo(() => byDay(found.slice(0, limit), language, t('shelf.earlier')), [found, limit, language, t])
  // What a search hides or another page deleted is never deleted along with the rest.
  const chosen = found.filter((image) => selection.has(image.id)).map((image) => image.id)

  const more = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (more.current === null || typeof IntersectionObserver === 'undefined') return undefined
    const watcher = new IntersectionObserver((seen) => { if (seen.some((one) => one.isIntersecting)) setLimit((now) => now + STEP) }, { rootMargin: '600px' })
    watcher.observe(more.current)
    return () => { watcher.disconnect() }
  }, [limit, found.length])

  const toggle = (id: string): void => {
    setAsking(false)
    setSelection((now) => { const next = new Set(now); if (!next.delete(id)) next.add(id); return next })
  }
  const clear = (): void => { setAsking(false); setSelection(new Set()) }
  const discard = async (): Promise<void> => {
    setBusy(true)
    const stayed = await shelf.discard(chosen)
    setBusy(false)
    setKept(stayed ?? 0)
    if (stayed !== undefined) clear()
  }

  return (
    <div className="dcc dcc-shelf">
      <div className="dcc-shelf-page">
        <header>
          <h1>{t('shelf.title')}</h1>
          <input type="text" role="searchbox" value={search} aria-label={t('shelf.search')} placeholder={t('shelf.search')} onChange={(event) => { setSearch(event.target.value); setLimit(STEP) }} />
        </header>
        {chosen.length > 0 && (
          <div className="dcc-shelf-bar" role="group" aria-label={t('shelf.selected', { n: chosen.length })}>
            <span>{asking ? t('shelf.sure', { n: chosen.length }) : t('shelf.selected', { n: chosen.length })}</span>
            <div className="dcc-actions">
              {asking
                ? <><button type="button" className="dcc-btn" data-danger disabled={busy} onClick={() => { void discard() }}>{t('shelf.forGood')}</button><button type="button" className="dcc-btn" disabled={busy} onClick={() => { setAsking(false) }}>{t('shelf.keep')}</button></>
                : <><button type="button" className="dcc-btn" disabled={chosen.length > MAX_FILES} onClick={() => { save(downloadAllUrl(chosen)) }}><Icon name="download" />{t('download')}</button><button type="button" className="dcc-btn" onClick={() => { setAsking(true) }}><Icon name="trash" />{t('shelf.delete')}</button><button type="button" className="dcc-btn" data-quiet aria-label={t('clear')} title={t('clear')} onClick={clear}><Icon name="close" /></button></>}
            </div>
          </div>
        )}
        {(error !== undefined || kept > 0) && <p className="dcc-error" role="alert"><span>{error !== undefined ? explain(error, t) : t('shelf.kept', { n: kept })}</span></p>}
        {images === undefined ? <p className="dcc-hint">{t('loading')}</p> : found.length === 0 && <p className="dcc-hint">{t(images.length === 0 ? 'shelf.empty' : 'shelf.nothing')}</p>}
        {days.map(({ day, images: some }) => (
          <section key={day} aria-label={day}>
            <h2>{day}</h2>
            <div className="dcc-grid" style={{ '--dcc-column': '150px' } as CSSProperties}>
              {some.map((image) => <Tile key={image.id} image={image} selected={selection.has(image.id)} selecting={chosen.length > 0} t={t} visit={visitor(image.session)} show={setLarge} toggle={toggle} />)}
            </div>
          </section>
        ))}
        {found.length > limit && <button ref={more} type="button" className="dcc-btn" onClick={() => { setLimit(limit + STEP) }}>{t('shelf.more')}</button>}
      </div>
      {large !== undefined && <ImageLightbox src={imageUrl(large, false)} alt={large.prompt} labels={{ dialog: t('image', { n: large.n }), close: t('close') }} onClose={shrink} />}
    </div>
  )
}
