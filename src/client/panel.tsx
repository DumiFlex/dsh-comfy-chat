// One image in large, with its versions and the edit form.

import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import type { ImageView } from '../wire.ts'
import { Icon } from './icons.tsx'
import { explain, workflowName, type Translate } from './locales.ts'
import { areaOf, maskOf, paint, type Stroke } from './mask.ts'
import { allImages, downloadUrl, family, imageUrl, reveal, showImage, useChat, useShownImage } from './store.ts'

/** Marks have the accent colour of the theme that is on right now. */
const accent = (canvas: HTMLElement): string => getComputedStyle(canvas).getPropertyValue('--dcc-accent').trim() || 'rgb(65, 118, 230)'

function Canvas({ image, strokes, marking, brush, onStroke, t }: { image: ImageView; strokes: Stroke[]; marking: boolean; brush: number; onStroke(stroke: Stroke): void; t: Translate }): ReactNode {
  const canvas = useRef<HTMLCanvasElement>(null)
  const current = useRef<Stroke | undefined>(undefined)
  const width = 1024
  const height = Math.round((width * (image.height ?? 1)) / (image.width ?? 1))
  useEffect(() => { if (canvas.current !== null) paint(canvas.current, strokes, accent(canvas.current)) }, [strokes, width, height])
  const at = (event: PointerEvent): [number, number] => {
    const box = event.currentTarget.getBoundingClientRect()
    return [(event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height]
  }
  const down = (event: PointerEvent<HTMLCanvasElement>): void => {
    if (!marking || event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    current.current = { size: brush, points: [at(event)] }
    paint(event.currentTarget, [...strokes, current.current], accent(event.currentTarget))
  }
  const move = (event: PointerEvent<HTMLCanvasElement>): void => {
    if (current.current === undefined) return
    current.current.points.push(at(event))
    paint(event.currentTarget, [...strokes, current.current], accent(event.currentTarget))
  }
  const up = (): void => {
    if (current.current !== undefined) onStroke(current.current)
    current.current = undefined
  }
  return (
    <div className="dcc-stage" style={{ aspectRatio: `${width} / ${height}`, maxWidth: `calc(60vh * ${width / height})` }}>
      <img src={imageUrl(image, false)} alt={image.prompt === '' ? t('image', { n: image.n }) : image.prompt} draggable={false} />
      <canvas ref={canvas} width={width} height={height} data-marking={marking || undefined} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
    </div>
  )
}

export function ImagePanel({ session, t }: { session: string; t: Translate }): ReactNode {
  const { view, error, busy, chat } = useChat(session)
  const images = allImages(view)
  // After a reload nothing was opened yet: show the newest.
  const id = useShownImage(session) ?? images.findLast((one) => one.status === 'done')?.id
  const image = images.find((one) => one.id === id)
  const [strokes, setStrokes] = useState<Stroke[]>([])
  const [marking, setMarking] = useState(false)
  const [brush, setBrush] = useState(0.12)
  const [change, setChange] = useState('')
  const [adding, setAdding] = useState(false)
  const [fromOriginal, setFromOriginal] = useState(false)
  // Marks belong to one picture.
  useEffect(() => { setStrokes([]); setMarking(false); setAdding(false); setFromOriginal(false) }, [id])

  if (view === undefined) return <p className="dcc dcc-panel">{t('loading')}</p>
  if (image === undefined) return <p className="dcc dcc-panel">{t('noImage')}</p>

  const versions = family(images, image.id)
  const original = versions[0]!
  const sameShape = original.width !== undefined && image.width !== undefined && Math.abs(original.width / original.height! - image.width / image.height!) < 0.01
  const base = fromOriginal ? original : image
  const ready = base.status === 'done' && change.trim() !== '' && !busy
  const ask = view.editing === 'instruction' ? (strokes.length === 0 ? 'instruction' : adding ? 'added' : 'marked') : strokes.length > 0 ? 'description' : 'whole'

  const apply = async (): Promise<void> => {
    if (!ready) return
    const marked = strokes.length > 0 && base.width !== undefined && base.height !== undefined ? { mask: maskOf(strokes, base.width, base.height), area: areaOf(strokes, base.width, base.height), add: ask === 'added' } : {}
    const group = await chat.act({ action: 'edit', image: base.id, change: change.trim(), ...marked })
    if (group === undefined) return
    setChange('')
    const made = chat.state.view?.groups.find((one) => one.id === group)?.images[0]
    if (made !== undefined) showImage(session, made.id)
    reveal(group)
  }

  const busyImage = image.status === 'queued' || image.status === 'running'
  return (
    <div className="dcc dcc-panel">
      {image.status === 'done'
        ? <Canvas image={image} strokes={strokes} marking={marking} brush={brush} onStroke={(stroke) => { setStrokes((all) => [...all, stroke]) }} t={t} />
        : (
          <div className="dcc-stage" data-empty style={{ aspectRatio: '1' }}>
            {image.preview !== undefined && <img src={imageUrl(image, false)} alt="" />}
            <span className="dcc-badge">{busyImage ? `${image.n} · ${image.status === 'queued' ? t('waiting') : `${Math.round((image.progress ?? 0) * 100)}%`}` : image.error !== undefined ? explain(image.error, t) : t(image.status as 'failed' | 'cancelled' | 'gone')}</span>
          </div>
        )}
      {image.status === 'done' && (
        <form className="dcc-form" onSubmit={(event) => { event.preventDefault(); void apply() }}>
          <div className="dcc-actions">
            <button type="button" className="dcc-btn" aria-pressed={marking} onClick={() => { setMarking(!marking) }}><Icon name="edit" />{t(marking ? 'marking' : 'mark')}</button>
            {strokes.length > 0 && <button type="button" className="dcc-btn" onClick={() => { setStrokes((all) => all.slice(0, -1)) }}>{t('undo')}</button>}
            {strokes.length > 0 && <button type="button" className="dcc-btn" onClick={() => { setStrokes([]) }}>{t('wipe')}</button>}
            <a className="dcc-btn" href={downloadUrl(image)} download={`image-${image.n}.png`}><Icon name="download" />{t('download')}</a>
          </div>
          {marking && (
            <>
              <label className="dcc-brush">{t('brush')}<input type="range" min="0.02" max="0.4" step="0.01" value={brush} onChange={(event) => { setBrush(Number(event.target.value)) }} /></label>
              <p className="dcc-hint">{t('markHint')}</p>
            </>
          )}
          {(ask === 'marked' || ask === 'added') && (
            <div className="dcc-choice" role="group" aria-label={t('ask.marked')}>
              <button type="button" className="dcc-btn" aria-pressed={!adding} onClick={() => { setAdding(false) }}>{t('markChange')}</button>
              <button type="button" className="dcc-btn" aria-pressed={adding} onClick={() => { setAdding(true) }}>{t('markAdd')}</button>
            </div>
          )}
          <label className="dcc-field">
            <span>{t(`ask.${ask}`)}</span>
            <textarea rows={2} value={change} placeholder={t(`example.${ask}`)} onChange={(event) => { setChange(event.target.value) }} onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void apply() }
            }} />
          </label>
          {original !== image && original.status === 'done' && sameShape && (
            <fieldset className="dcc-choice">
              <legend>{t('startFrom')}</legend>
              <button type="button" className="dcc-btn" aria-pressed={!fromOriginal} onClick={() => { setFromOriginal(false) }}>{t('thisVersion')}</button>
              <button type="button" className="dcc-btn" aria-pressed={fromOriginal} onClick={() => { setFromOriginal(true) }}>{t('original')}</button>
            </fieldset>
          )}
          {error !== undefined && <p className="dcc-error" role="alert">{explain(error, t)}</p>}
          <button type="submit" className="dcc-btn" data-primary disabled={!ready}>{t(busy ? 'applying' : 'apply')}</button>
        </form>
      )}
      {versions.length > 1 && (
        <section>
          <div className="dcc-sub">{t('versions')}</div>
          <div className="dcc-versions">
            {versions.map((one) => (
              <button key={one.id} type="button" className="dcc-version" aria-current={one === image} disabled={one.status !== 'done' && one.status !== 'running' && one.status !== 'queued'} onClick={() => { showImage(session, one.id) }}>
                {one.status === 'done' ? <img src={imageUrl(one, true)} alt="" /> : <span className="dcc-blank" />}
                <span>{one.n} · {t(`kind.${one.kind}`)}</span>
              </button>
            ))}
          </div>
        </section>
      )}
      <details>
        <summary>{t('details')}</summary>
        <dl className="dcc-details">
          {image.prompt !== '' && <><dt>{t('prompt')}</dt><dd>{image.prompt}</dd></>}
          {image.width !== undefined && <><dt>{t('size')}</dt><dd>{image.width} × {image.height}</dd></>}
          {image.workflow !== '' && <><dt>{t('workflow')}</dt><dd>{workflowName(image.workflow, t)}</dd></>}
          {image.model !== undefined && <><dt>{t('model')}</dt><dd>{image.model}</dd></>}
          {image.seed !== undefined && <><dt>{t('seed')}</dt><dd>{image.seed}</dd></>}
        </dl>
      </details>
    </div>
  )
}
