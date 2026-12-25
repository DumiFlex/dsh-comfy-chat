// The bar on top of the message box while images are picked. The gallery
// scrolls away as the chat goes on; the picks and their buttons do not.

import { useState, type ReactNode } from 'react'
import type { Action } from '../wire.ts'
import { Icon } from './icons.tsx'
import { explain, type Translate } from './locales.ts'
import { allImages, downloadAllUrl, imageUrl, reveal, useChat } from './store.ts'

export function Tray({ sessionId, t, open }: { sessionId: string; t: Translate; open(session: string, image: string, other?: string): void }): ReactNode {
  const { view, error, busy, chat } = useChat(sessionId)
  const [choosing, setChoosing] = useState<'vary' | 'combine' | false>(false)
  const [scene, setScene] = useState('')
  const images = allImages(view)
  const picked = (view?.picks ?? []).flatMap((id) => images.find((image) => image.id === id) ?? [])
  // The bar stays mounted while it is hidden, so the next picks would find the last choice still open.
  if (choosing !== false && picked.length < (choosing === 'combine' ? 2 : 1)) setChoosing(false)
  const drafts = picked.every((image) => image.draft === true)
  if (picked.length === 0 && error === undefined) return null
  const run = (action: Action): void => {
    setChoosing(false)
    void chat.act(action).then((group) => { if (group !== undefined && action.action === 'combine') setScene(''); reveal(group) })
  }
  return (
    <div className="dcc dcc-tray" role="group" aria-label={t('pickedImages')}>
      {error !== undefined && (
        <div className="dcc-error" role="alert">
          <span>{explain(error, t)}</span>
          <button type="button" className="dcc-btn" data-quiet aria-label={t('dismiss')} title={t('dismiss')} onClick={() => { chat.dismiss() }}><Icon name="close" /></button>
        </div>
      )}
      {picked.length > 0 && (
        <div className="dcc-row">
          <div className="dcc-thumbs">
            {picked.map((image) => (
              <button key={image.id} type="button" className="dcc-thumb" aria-label={t('unpick', { n: image.n })} title={t('unpick', { n: image.n })} onClick={() => { void chat.pick(image.id) }}>
                <img src={imageUrl(image, true)} alt="" /><span>{image.n}</span>
              </button>
            ))}
          </div>
          <span className="dcc-count" hidden={choosing === 'combine'}>{t('picked', { n: picked.length })}</span>
          {choosing === 'combine' ? (
            <form className="dcc-scene" onSubmit={(event) => { event.preventDefault(); if (scene.trim() !== '') run({ action: 'combine', change: scene.trim() }) }}>
              <input type="text" autoFocus value={scene} aria-label={t('combine.ask')} placeholder={t('combine.example', { a: picked[0]!.n, b: picked[1]!.n })} onChange={(event) => { setScene(event.target.value) }} />
              <button type="submit" className="dcc-btn" disabled={busy || scene.trim() === ''} aria-label={t('combine.go')} title={t('combine.go')}><Icon name="check" /></button>
              <button type="button" className="dcc-btn" data-quiet aria-label={t('back')} title={t('back')} onClick={() => { setChoosing(false) }}><Icon name="back" /></button>
            </form>
          ) : choosing === 'vary' ? (
            <div className="dcc-actions">
              <button type="button" className="dcc-btn" disabled={busy} onClick={() => { run({ action: 'vary', strength: 'small' }) }}>{t('small')}</button>
              <button type="button" className="dcc-btn" disabled={busy} onClick={() => { run({ action: 'vary', strength: 'big' }) }}>{t('big')}</button>
              <button type="button" className="dcc-btn" data-quiet aria-label={t('back')} title={t('back')} onClick={() => { setChoosing(false) }}><Icon name="back" /></button>
            </div>
          ) : (
            <div className="dcc-actions" data-shrinks data-many={picked.length > 1 || undefined}>
              {drafts
                ? <button type="button" className="dcc-btn" disabled={busy} title={t('finish')} aria-label={t('finish')} onClick={() => { run({ action: 'finish' }) }}><Icon name="finish" /><span>{t('finish')}</span></button>
                : <button type="button" className="dcc-btn" disabled={busy} title={t('upscale')} aria-label={t('upscale')} onClick={() => { run({ action: 'upscale' }) }}><Icon name="upscale" /><span>{t('upscale')}</span></button>}
              <button type="button" className="dcc-btn" disabled={busy} title={t('variations')} aria-label={t('variations')} onClick={() => { setChoosing('vary') }}><Icon name="vary" /><span>{t('variations')}</span></button>
              <button type="button" className="dcc-btn" disabled={busy} title={t('edit')} aria-label={t('edit')} onClick={() => { open(sessionId, picked.at(-1)!.id) }}><Icon name="edit" /><span>{t('edit')}</span></button>
              {picked.length > 1 && <button type="button" className="dcc-btn" disabled={busy} title={t('combine.open')} aria-label={t('combine.open')} onClick={() => { setChoosing('combine') }}><Icon name="combine" /><span>{t('combine.open')}</span></button>}
              {picked.length === 2 && <button type="button" className="dcc-btn" data-quiet title={t('menu.compare')} aria-label={t('menu.compare')} onClick={() => { open(sessionId, picked[0]!.id, picked[1]!.id) }}><Icon name="compare" /></button>}
              <a className="dcc-btn" data-quiet href={downloadAllUrl(picked.map((image) => image.id))} download="" title={t('download')} aria-label={t('download')}><Icon name="download" /></a>
              <button type="button" className="dcc-btn" data-quiet aria-label={t('clear')} title={t('clear')} onClick={() => { void chat.pick(null) }}><Icon name="close" /></button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
