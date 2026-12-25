// One image in large, with its versions and the edit form.

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react'
import { SIDES, type Action, type ImageView, type Preset } from '../wire.ts'
import { Icon } from './icons.tsx'
import { explain, workflowName, type Translate } from './locales.ts'
import { areaOf, foundIn, maskOf, paint, type Mark, type Stroke } from './mask.ts'
import { allImages, call, counterpart, downloadUrl, family, imageUrl, reveal, showImage, useChat, useShownImage } from './store.ts'

/** Marks have the accent colour of the theme that is on right now. */
const accent = (canvas: HTMLElement): string => getComputedStyle(canvas).getPropertyValue('--dcc-accent').trim() || 'rgb(65, 118, 230)'

function Canvas({ image, strokes, marking, brush, onStroke, onPoint, t }: { image: ImageView; strokes: Mark[]; marking: boolean; brush: number; onStroke(stroke: Stroke): void; /** With this, a press points at something instead of painting. */ onPoint?(point: [number, number]): void; t: Translate }): ReactNode {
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
    if (onPoint !== undefined) { onPoint(at(event)); return }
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
      <canvas ref={canvas} width={width} height={height} data-marking={marking ? (onPoint === undefined ? 'paint' : 'point') : undefined} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
    </div>
  )
}

/** Two images on top of each other; the slider moves the edge between them. */
function Compare({ image, other, images, session, t }: { image: ImageView; other: ImageView; images: ImageView[]; session: string; t: Translate }): ReactNode {
  const [part, setPart] = useState(0.5)
  const ratio = (image.width ?? 1) / (image.height ?? 1)
  return (
    <div className="dcc-form">
      <div className="dcc-stage dcc-compare" style={{ aspectRatio: String(ratio), maxWidth: `calc(60vh * ${ratio})`, '--dcc-part': `${part * 100}%` } as CSSProperties}>
        <img src={imageUrl(image, false)} alt={t('image', { n: image.n })} draggable={false} />
        <img src={imageUrl(other, false)} alt={t('image', { n: other.n })} draggable={false} />
        <span className="dcc-edge" />
        <span className="dcc-badge">{image.n}</span>
        <span className="dcc-badge" data-right>{other.n}</span>
        <input type="range" min="0" max="1" step="0.01" value={part} aria-label={t('compare.slider', { n: other.n })} onChange={(event) => { setPart(Number(event.target.value)) }} />
      </div>
      <div className="dcc-actions">
        <label className="dcc-with">{t('compare.with')}
          <select value={other.id} onChange={(event) => { showImage(session, image.id, event.target.value) }}>
            {images.filter((one) => one.status === 'done' && one !== image).map((one) => <option key={one.id} value={one.id}>{one.n} · {t(`kind.${one.kind}`)}</option>)}
          </select>
        </label>
        <button type="button" className="dcc-btn" onClick={() => { showImage(session, image.id) }}>{t('compare.stop')}</button>
      </div>
    </div>
  )
}

/** What the image was made from, to change and run again. */
function Again({ image, session, t }: { image: ImageView; session: string; t: Translate }): ReactNode {
  const { busy, chat } = useChat(session)
  const [prompt, setPrompt] = useState(image.prompt)
  const [sameSeed, setSameSeed] = useState(false)
  const text = prompt.trim()
  const run = async (): Promise<void> => {
    const group = await chat.act({ action: 'again', image: image.id, ...(text === image.prompt ? {} : { prompt: text }), ...(sameSeed ? { sameSeed } : {}) })
    const made = chat.state.view?.groups.find((one) => one.id === group)?.images[0]
    if (made !== undefined) showImage(session, made.id)
    reveal(group)
  }
  // The same words with the same seed would only give the same image.
  const same = sameSeed && text === image.prompt
  return (
    <form className="dcc-form dcc-again" onSubmit={(event) => { event.preventDefault(); if (!busy && !same) void run() }}>
      <label className="dcc-field"><span>{t('prompt')}</span><textarea rows={4} value={prompt} onChange={(event) => { setPrompt(event.target.value) }} /></label>
      <label className="dcc-tick"><input type="checkbox" checked={sameSeed} onChange={(event) => { setSameSeed(event.target.checked) }} /><span>{t('again.seed')}</span></label>
      <button type="submit" className="dcc-btn" disabled={busy || same || (text === '' && image.prompt !== '')}>{t('again.make')}</button>
    </form>
  )
}

/** Saves the picture under a name, to be asked for again. */
function Keep({ image, t }: { image: ImageView; t: Translate }): ReactNode {
  const [name, setName] = useState('')
  const [words, setWords] = useState('')
  const [result, setResult] = useState<{ saved: string } | { error: string }>()
  const save = (): void => {
    void call<Preset>('preset', { image: image.id, preset: { name: name.trim(), kind: 'character', words: words.trim() || undefined } })
      .then(() => { setResult({ saved: name.trim() }); setName(''); setWords('') }, (problem: Error) => { setResult({ error: problem.message }) })
  }
  return (
    <form className="dcc-form dcc-again" onSubmit={(event) => { event.preventDefault(); save() }}>
      <p className="dcc-hint">{t('preset.keepHint')}</p>
      <label className="dcc-field"><span>{t('preset.name')}</span><input type="text" value={name} onChange={(event) => { setName(event.target.value) }} /></label>
      <label className="dcc-field"><span>{t('preset.words')}</span><textarea rows={2} value={words} onChange={(event) => { setWords(event.target.value) }} /></label>
      {result !== undefined && ('saved' in result ? <p className="dcc-good" role="status">{t('preset.stored', { name: result.saved })}</p> : <p className="dcc-bad" role="alert">{explain(result.error, t)}</p>)}
      <button type="submit" className="dcc-btn" disabled={name.trim() === ''}>{t('preset.store')}</button>
    </form>
  )
}

export function ImagePanel({ session, t }: { session: string; t: Translate }): ReactNode {
  const { view, error, busy, chat } = useChat(session)
  const images = allImages(view)
  // After a reload nothing was opened yet: show the newest.
  const opened = useShownImage(session)
  const id = opened?.image ?? images.findLast((one) => one.status === 'done')?.id
  const image = images.find((one) => one.id === id)
  const [strokes, setStrokes] = useState<Mark[]>([])
  const [pointing, setPointing] = useState(false)
  const [wanted, setWanted] = useState('')
  const [search, setSearch] = useState<'running' | 'nothing' | { error: string }>()
  const shown = useRef(id)
  shown.current = id
  const [marking, setMarking] = useState(false)
  const [brush, setBrush] = useState(0.12)
  const [change, setChange] = useState('')
  const [adding, setAdding] = useState(false)
  const [fromOriginal, setFromOriginal] = useState(false)
  // Marks belong to one picture.
  useEffect(() => { setStrokes([]); setMarking(false); setAdding(false); setFromOriginal(false); setPointing(false); setWanted(''); setSearch(undefined) }, [id])

  if (view === undefined) return <p className="dcc dcc-panel">{t('loading')}</p>
  if (image === undefined) return <p className="dcc dcc-panel">{t('noImage')}</p>

  const versions = family(images, image.id)
  const original = versions[0]!
  const sameShape = original.width !== undefined && image.width !== undefined && Math.abs(original.width / original.height! - image.width / image.height!) < 0.01
  const base = fromOriginal ? original : image
  const ready = base.status === 'done' && change.trim() !== '' && !busy
  const ask = view.editing === 'instruction' ? (strokes.length === 0 ? 'instruction' : adding ? 'added' : 'marked') : strokes.length > 0 ? 'description' : 'whole'

  const { width, height } = base
  const marks = strokes.length > 0 && width !== undefined && height !== undefined ? () => ({ mask: maskOf(strokes, width, height), area: areaOf(strokes, width, height) }) : undefined
  const run = async (action: Action): Promise<boolean> => {
    const group = await chat.act(action)
    if (group === undefined) return false
    const made = chat.state.view?.groups.find((one) => one.id === group)?.images[0]
    if (made !== undefined) showImage(session, made.id)
    reveal(group)
    return true
  }
  const find = (what: { words: string } | { point: [number, number] }): void => {
    if (search === 'running') return
    setSearch('running')
    void call<{ mask: string }>('find', { session, image: image.id, ...what }).then(({ mask }) => foundIn(mask)).then((found) => {
      if (shown.current !== image.id) return
      if (found !== undefined) { setStrokes((all) => [...all, found]); setWanted('') }
      setSearch(found === undefined ? 'nothing' : undefined)
    }).catch((problem: Error) => { if (shown.current === image.id) setSearch({ error: problem.message }) })
  }

  const apply = async (): Promise<void> => {
    if (!ready) return
    if (await run({ action: 'edit', image: base.id, change: change.trim(), ...(marks === undefined ? {} : { ...marks(), add: ask === 'added' }) })) setChange('')
  }

  const other = opened?.other === undefined ? undefined : images.find((one) => one.id === opened.other && one.status === 'done' && one !== image)
  const partner = image.status === 'done' ? counterpart(images, image) : undefined
  const busyImage = image.status === 'queued' || image.status === 'running'
  return (
    <div className="dcc dcc-panel">
      {other !== undefined && image.status === 'done' ? <Compare image={image} other={other} images={images} session={session} t={t} /> : image.status === 'done'
        ? <Canvas image={image} strokes={strokes} marking={marking} brush={brush} onStroke={(stroke) => { setStrokes((all) => [...all, stroke]) }} onPoint={pointing ? (point) => { find({ point }) } : undefined} t={t} />
        : (
          <div className="dcc-stage" data-empty style={{ aspectRatio: '1' }}>
            {image.preview !== undefined && <img src={imageUrl(image, false)} alt="" />}
            <span className="dcc-badge">{busyImage ? `${image.n} · ${image.status === 'queued' ? t('waiting') : `${Math.round((image.progress ?? 0) * 100)}%`}` : image.error !== undefined ? explain(image.error, t) : t(image.status as 'failed' | 'cancelled' | 'gone')}</span>
          </div>
        )}
      {image.status === 'done' && other === undefined && (
        <form className="dcc-form" onSubmit={(event) => { event.preventDefault(); void apply() }}>
          <div className="dcc-actions">
            <button type="button" className="dcc-btn" aria-pressed={marking} onClick={() => { setMarking(!marking) }}><Icon name="edit" />{t(marking ? 'marking' : 'mark')}</button>
            {strokes.length > 0 && <button type="button" className="dcc-btn" onClick={() => { setStrokes((all) => all.slice(0, -1)) }}>{t('undo')}</button>}
            {strokes.length > 0 && <button type="button" className="dcc-btn" onClick={() => { setStrokes([]) }}>{t('wipe')}</button>}
            <a className="dcc-btn" href={downloadUrl(image)} download=""><Icon name="download" />{t('download')}</a>
            {partner !== undefined && <button type="button" className="dcc-btn" onClick={() => { showImage(session, image.id, partner.id) }}><Icon name="compare" />{t('menu.compare')}</button>}
          </div>
          {marking && (
            <>
              {view.can.find && (
                <>
                  <div className="dcc-find">
                    <input type="text" value={wanted} aria-label={t('find.label')} placeholder={t('find.example')} onChange={(event) => { setWanted(event.target.value) }} onKeyDown={(event) => {
                      if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
                      event.preventDefault()
                      if (wanted.trim() !== '') find({ words: wanted.trim() })
                    }} />
                    <button type="button" className="dcc-btn" disabled={wanted.trim() === '' || search === 'running'} onClick={() => { find({ words: wanted.trim() }) }}>{t(search === 'running' ? 'find.running' : 'find.start')}</button>
                  </div>
                  {search === 'nothing' && <p className="dcc-hint" role="status">{t('find.nothing')}</p>}
                  {typeof search === 'object' && <p className="dcc-error" role="alert">{explain(search.error, t)}</p>}
                  <div className="dcc-choice" role="group" aria-label={t('mark')}>
                    <button type="button" className="dcc-btn" aria-pressed={!pointing} onClick={() => { setPointing(false) }}>{t('mark.paint')}</button>
                    <button type="button" className="dcc-btn" aria-pressed={pointing} onClick={() => { setPointing(true) }}>{t('mark.point')}</button>
                  </div>
                </>
              )}
              {!pointing && <label className="dcc-brush">{t('brush')}<input type="range" min="0.02" max="0.4" step="0.01" value={brush} onChange={(event) => { setBrush(Number(event.target.value)) }} /></label>}
              <p className="dcc-hint">{t(pointing ? 'mark.pointHint' : 'markHint')}</p>
            </>
          )}
          {marks !== undefined && (
            <div className="dcc-repair">
              <button type="button" className="dcc-btn" disabled={busy || base !== image} onClick={() => { void run({ action: 'repair', image: image.id, ...marks() }) }}>{t('fix.repair')}</button>
              <p className="dcc-hint">{t('fix.repairHint')}</p>
            </div>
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
      {image.status === 'done' && other === undefined && (view.can.cutout || view.can.extend) && (
        <section className="dcc-form">
          {view.can.extend && (
            <fieldset className="dcc-choice" disabled={busy}>
              <legend>{t('fix.extend')}</legend>
              {SIDES.map((side) => <button key={side} type="button" className="dcc-btn" onClick={() => { void run({ action: 'extend', image: image.id, side }) }}>{t(`fix.${side}`)}</button>)}
            </fieldset>
          )}
          {view.can.cutout && <div className="dcc-actions"><button type="button" className="dcc-btn" disabled={busy} onClick={() => { void run({ action: 'cutout', image: image.id }) }}>{t('fix.cutout')}</button></div>}
        </section>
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
      {image.again === true && other === undefined && (
        <details>
          <summary>{t('again.title')}</summary>
          <Again key={image.id} image={image} session={session} t={t} />
        </details>
      )}
      {image.status === 'done' && other === undefined && (
        <details>
          <summary>{t('preset.keep')}</summary>
          <Keep key={image.id} image={image} t={t} />
        </details>
      )}
      <details>
        <summary>{t('details')}</summary>
        <dl className="dcc-details">
          {image.prompt !== '' && <><dt>{t('prompt')}</dt><dd>{image.prompt}</dd></>}
          {image.width !== undefined && <><dt>{t('size')}</dt><dd>{image.width} × {image.height}</dd></>}
          {image.workflow !== '' && <><dt>{t('workflow')}</dt><dd>{workflowName(image.workflow, t)}</dd></>}
          {image.model !== undefined && <><dt>{t('model')}</dt><dd>{image.model}</dd></>}
          {image.presets !== undefined && <><dt>{t('preset.title')}</dt><dd>{image.presets.join(', ')}</dd></>}
          {image.seed !== undefined && <><dt>{t('seed')}</dt><dd>{image.seed}</dd></>}
        </dl>
      </details>
    </div>
  )
}
