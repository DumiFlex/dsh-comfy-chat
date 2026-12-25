// The button in the tool row of the message box: what new images of this chat are
// like. The chat model hears about it with the next message; nothing is written
// into the message itself.

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { SHAPES, type Choices, type Shape, type Wishes } from '../wire.ts'
import { Icon } from './icons.tsx'
import { explain, type Translate } from './locales.ts'
import { call, short, useChat } from './store.ts'

const COUNTS = [1, 2, 3, 4, 8]

const contentOf = (file: File): Promise<string> => new Promise((done, fail) => {
  const reader = new FileReader()
  reader.onload = () => { done(String(reader.result)) }
  reader.onerror = () => { fail(new Error('The picture could not be read.')) }
  reader.readAsDataURL(file)
})

export function WishButton({ sessionId, t, show }: { sessionId: string; t: Translate; /** Opens an image next to the chat. */ show(session: string, image: string): void }): ReactNode {
  const { view, chat } = useChat(sessionId)
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const wishes = view?.wishes ?? {}
  const what = [
    ...(wishes.shape === undefined ? [] : [SHAPES[wishes.shape].join(':')]), ...(wishes.count === undefined ? [] : [wishes.count]), ...(wishes.model === undefined ? [] : [short(wishes.model)]), ...(view?.presets ?? []),
  ].join(' · ')
  const label = what === '' ? t('wish.open') : t('wish.now', { what })
  const close = (): void => { setOpen(false); button.current?.focus() }
  return (
    <>
      <button ref={button} type="button" className="dcc dcc-wish" data-set={Object.keys(wishes).length > 0 || undefined} aria-haspopup="dialog" aria-expanded={open} aria-label={label} title={label} onClick={() => { setOpen(!open) }}>
        <Icon name="tune" />{what !== '' && <span>{what}</span>}
      </button>
      {open && <WishPanel wishes={wishes} anchor={button.current!} change={(next) => { void chat.wish(next) }} close={close} leave={() => { setOpen(false) }} bring={async (file) => {
        const { image, reason } = await chat.open(file.name, await contentOf(file))
        if (reason !== undefined) return reason
        setOpen(false)
        show(sessionId, image)
        return undefined
      }} t={t} />}
    </>
  )
}

interface PanelProps { wishes: Wishes; anchor: HTMLElement; change(next: Wishes): void; close(): void; leave(): void; /** Returns why there can be no more like the picture. */ bring(file: File): Promise<string | undefined>; t: Translate }

function WishPanel({ wishes, anchor, change, close, leave, bring, t }: PanelProps): ReactNode {
  const [choices, setChoices] = useState<Choices>()
  const box = useRef<HTMLDivElement>(null)
  const files = useRef<HTMLInputElement>(null)
  const [bringing, setBringing] = useState<'running' | { problem: string }>()
  const take = (file: File | undefined): void => {
    if (file === undefined || bringing === 'running') return
    setBringing('running')
    void bring(file).catch((problem: Error) => problem.message).then((problem) => { setBringing(problem === undefined ? undefined : { problem }) })
  }
  // Without an answer the shape and the number can still be chosen.
  useEffect(() => { void call<Choices>('choices').then(setChoices, () => {}) }, [])
  useLayoutEffect(() => {
    const place = (): void => {
      const { left, top } = anchor.getBoundingClientRect()
      const panel = box.current!
      panel.style.left = `${Math.max(8, Math.min(left, window.innerWidth - panel.offsetWidth - 8))}px`
      // Above the message box, or as far up as fits when that is in the middle of a new chat.
      panel.style.top = `${Math.max(8, top - panel.offsetHeight - 8)}px`
    }
    place()
    const watch = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(place)
    watch?.observe(box.current!)
    window.addEventListener('resize', place)
    box.current!.focus()
    return () => { watch?.disconnect(); window.removeEventListener('resize', place) }
  }, [anchor])
  useEffect(() => {
    const key = (event: KeyboardEvent): void => { if (event.key === 'Escape') { event.stopPropagation(); close() } }
    const outside = (event: Event): void => { if (!box.current!.contains(event.target as Node) && !anchor.contains(event.target as Node)) leave() }
    document.addEventListener('keydown', key, true)
    document.addEventListener('pointerdown', outside, true)
    return () => { document.removeEventListener('keydown', key, true); document.removeEventListener('pointerdown', outside, true) }
  })
  const set = (more: Partial<Wishes>): void => { change({ ...wishes, ...more }) }
  const option = (key: string, on: boolean, press: () => void, content: ReactNode): ReactNode => <button key={key} type="button" className="dcc-btn" aria-pressed={on} onClick={press}>{content}</button>
  const tick = (key: 'drafts' | 'check', title: 'wish.drafts' | 'wish.check', hint: 'wish.draftsHint' | 'wish.checkHint'): ReactNode => (
    <label className="dcc-tick">
      <input type="checkbox" checked={wishes[key] ?? choices?.[key] ?? false} onChange={(event) => { set({ [key]: event.target.checked }) }} />
      <span>{t(title)}<small className="dcc-hint">{t(hint)}</small></span>
    </label>
  )
  const models = choices?.models ?? []
  const missing = wishes.model !== undefined && !models.some(({ name }) => name === wishes.model)
  return createPortal(
    // Presses in here must not reach the message box, which React takes for its parent.
    <div ref={box} className="dcc dcc-wishes" role="dialog" aria-label={t('wish.title')} tabIndex={-1} onMouseDown={(event) => { event.stopPropagation() }} onKeyDown={(event) => { event.stopPropagation() }}>
      <header>{t('wish.title')}{Object.keys(wishes).length > 0 && <button type="button" className="dcc-btn" data-quiet onClick={() => { change({}) }}>{t('wish.reset')}</button>}</header>
      <fieldset className="dcc-choice">
        <legend>{t('wish.shape')}</legend>
        {option('auto', wishes.shape === undefined, () => { set({ shape: undefined }) }, t('wish.auto'))}
        {(Object.keys(SHAPES) as Shape[]).map((shape) => option(shape, wishes.shape === shape, () => { set({ shape }) }, <><i className="dcc-ratio" aria-hidden="true" style={{ aspectRatio: SHAPES[shape].join('/') }} />{SHAPES[shape].join(':')}</>))}
      </fieldset>
      <fieldset className="dcc-choice">
        <legend>{t('wish.count')}</legend>
        {option('auto', wishes.count === undefined, () => { set({ count: undefined }) }, t('wish.auto'))}
        {COUNTS.map((count) => option(String(count), wishes.count === count, () => { set({ count }) }, count))}
      </fieldset>
      {(models.length > 1 || missing) && (
        <label className="dcc-field">{t('model')}
          <select value={wishes.model ?? ''} onChange={(event) => { set({ model: event.target.value || undefined }) }}>
            <option value="">{choices?.usual === undefined ? t('wish.auto') : t('wish.usual', { name: short(choices.usual) })}</option>
            {missing && <option value={wishes.model}>{choices === undefined ? short(wishes.model!) : t('set.missing', { name: short(wishes.model!) })}</option>}
            {models.map(({ name, note }) => <option key={name} value={name}>{note === undefined || note === '' ? short(name) : `${short(name)} (${note})`}</option>)}
          </select>
        </label>
      )}
      {choices !== undefined && choices.presets.length > 0 && (
        <fieldset className="dcc-choice">
          <legend>{t('wish.presets')}</legend>
          {choices.presets.map(({ id, name }) => {
            const chosen = wishes.presets ?? []
            const next = chosen.includes(id) ? chosen.filter((one) => one !== id) : [...chosen, id]
            return option(id, chosen.includes(id), () => { set({ presets: next.length === 0 ? undefined : next }) }, name)
          })}
        </fieldset>
      )}
      {tick('drafts', 'wish.drafts', 'wish.draftsHint')}
      {tick('check', 'wish.check', 'wish.checkHint')}
      <div className="dcc-bring">
        <button type="button" className="dcc-btn" disabled={bringing === 'running'} onClick={() => { files.current!.click() }}>{t(bringing === 'running' ? 'bring.running' : 'bring.start')}</button>
        <small className="dcc-hint">{t('bring.hint')}</small>
        <input ref={files} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(event) => { take(event.target.files?.[0]); event.target.value = '' }} />
      </div>
      {typeof bringing === 'object' && <p className="dcc-hint" role="status">{explain(bringing.problem, t)}</p>}
    </div>, document.body)
}
