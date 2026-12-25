// The picture in the panel, with the tools that mark a part of it.

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { ImageView } from '../wire.ts'
import { Icon, type IconName } from './icons.tsx'
import type { Key, Translate } from './locales.ts'
import { paint, type Mark, type Point, type Shape, type Stroke } from './mask.ts'
import { imageUrl } from './store.ts'

export type Tool = 'brush' | 'erase' | 'box' | 'lasso' | 'point'
const TOOLS: [Tool, IconName, Key][] = [['brush', 'brush', 'mark.paint'], ['erase', 'erase', 'mark.erase'], ['box', 'box', 'mark.box'], ['lasso', 'lasso', 'mark.lasso'], ['point', 'point', 'mark.point']]
const HINTS: Record<Tool, Key> = { brush: 'markHint', erase: 'mark.eraseHint', box: 'mark.shapeHint', lasso: 'mark.shapeHint', point: 'mark.pointHint' }

const WIDTH = 1024
const MAX_ZOOM = 8
const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value))

/** Marks have the accent colour of the theme that is on right now. */
const accent = (canvas: HTMLElement): string => getComputedStyle(canvas).getPropertyValue('--dcc-accent').trim() || 'rgb(65, 118, 230)'

interface MarkerProps {
  image: ImageView; marks: Mark[]; marking: boolean; tool: Tool; /** ComfyUI can find the thing at a point. */ points: boolean; t: Translate
  choose(tool: Tool): void; change(next: (marks: Mark[]) => Mark[]): void; onPoint(point: Point): void; undo?: () => void; redo?: () => void
}

export function Marker({ image, marks, marking, tool, points, choose, change, onPoint, undo, redo, t }: MarkerProps): ReactNode {
  const canvas = useRef<HTMLCanvasElement>(null)
  const view = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  const ring = useRef<HTMLSpanElement>(null)
  const current = useRef<Stroke | Shape | undefined>(undefined)
  const [brush, setBrush] = useState(0.12)
  const [opened, setOpened] = useState(false)
  const [scale, setScale] = useState(1)
  const open = (next: boolean): void => { setOpened(next); setScale(1) }
  const [large, zoom] = marking ? [opened, scale] : [false, 1]
  const ratio = (image.width ?? 1) / (image.height ?? 1)
  const height = Math.round(WIDTH / ratio)
  const sized = tool === 'brush' || tool === 'erase'

  useEffect(() => { if (!marking) open(false) }, [marking])
  useEffect(() => { if (canvas.current !== null) paint(canvas.current, marks, accent(canvas.current)) }, [marks, height, large])
  const wasLarge = useRef(large)
  useEffect(() => { if (wasLarge.current !== large) frame.current?.focus({ preventScroll: true }); wasLarge.current = large }, [large])

  // The point under the pointer, or in the middle, stays where it is while the picture grows around it.
  const anchor = useRef<{ part: Point; spot: Point } | undefined>(undefined)
  const zoomTo = (next: number, at?: Point): void => {
    const [outer, inner] = [view.current?.getBoundingClientRect(), canvas.current?.getBoundingClientRect()]
    if (outer === undefined || inner === undefined) return
    const [x, y] = at ?? [outer.left + outer.width / 2, outer.top + outer.height / 2]
    anchor.current = { part: [(x - inner.left) / inner.width, (y - inner.top) / inner.height], spot: [x - outer.left, y - outer.top] }
    setScale(clamp(next, 1, MAX_ZOOM))
  }
  useLayoutEffect(() => {
    const { part, spot } = anchor.current ?? {}
    anchor.current = undefined
    if (part === undefined || spot === undefined || view.current === null || canvas.current === null) return
    view.current.scrollLeft = part[0] * canvas.current.clientWidth - spot[0]
    view.current.scrollTop = part[1] * canvas.current.clientHeight - spot[1]
  }, [zoom])
  const turn = useRef((_: WheelEvent): void => {})
  turn.current = (event) => {
    // Browsers report pinching on a touchpad the same way.
    if (!marking || !event.ctrlKey) return
    event.preventDefault()
    zoomTo(zoom * Math.exp(-event.deltaY / 300), [event.clientX, event.clientY])
  }
  useEffect(() => {
    // React listens in a way that cannot keep the page itself from zooming.
    const [element, onWheel] = [view.current, (event: WheelEvent): void => { turn.current(event) }]
    element?.addEventListener('wheel', onWheel, { passive: false })
    return () => { element?.removeEventListener('wheel', onWheel) }
  }, [large])

  /** Shows how large the brush is, at a place in parts of the picture. */
  const showRing = (at: Point | undefined): void => {
    if (ring.current === null) return
    ring.current.hidden = at === undefined
    if (at !== undefined) Object.assign(ring.current.style, { left: `${at[0] * 100}%`, top: `${at[1] * 100}%` })
  }
  const showRingInView = (): void => {
    const [outer, inner] = [view.current?.getBoundingClientRect(), canvas.current?.getBoundingClientRect()]
    if (outer !== undefined && inner !== undefined) showRing([(outer.left + outer.width / 2 - inner.left) / inner.width, (outer.top + outer.height / 2 - inner.top) / inner.height])
  }

  const at = (event: PointerEvent): Point => {
    const box = event.currentTarget.getBoundingClientRect()
    return [(event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height]
  }
  const inside = ([x, y]: Point): Point => [clamp(x, 0, 1), clamp(y, 0, 1)]
  const down = (event: PointerEvent<HTMLCanvasElement>): void => {
    if (!marking || event.button !== 0) return
    event.preventDefault()
    // Pressing the picture does not move the focus by itself, and the keys need it.
    frame.current?.focus({ preventScroll: true })
    const point = at(event)
    if (tool === 'point') { onPoint(point); return }
    event.currentTarget.setPointerCapture(event.pointerId)
    const erase = tool === 'erase' || event.shiftKey ? { erase: true } : {}
    current.current = sized ? { size: brush, points: [point], ...erase } : { outline: [point], ...erase }
    paint(event.currentTarget, [...marks, current.current], accent(event.currentTarget))
  }
  const move = (event: PointerEvent<HTMLCanvasElement>): void => {
    const [point, mark] = [at(event), current.current]
    if (sized) showRing(point)
    if (mark === undefined) return
    if ('points' in mark) mark.points.push(point)
    else if (tool === 'lasso') mark.outline.push(inside(point))
    else {
      const [[left, top], [right, bottom]] = [mark.outline[0]!, inside(point)]
      mark.outline = [[left, top], [right, top], [right, bottom], [left, bottom]]
    }
    paint(event.currentTarget, [...marks, mark], accent(event.currentTarget))
  }
  const up = (event: PointerEvent<HTMLCanvasElement>): void => {
    const mark = current.current
    current.current = undefined
    if (mark === undefined) return
    // A press without a movement draws no shape.
    const spread = (side: 0 | 1): number => ('outline' in mark ? Math.max(...mark.outline.map((point) => point[side])) - Math.min(...mark.outline.map((point) => point[side])) : 1)
    if (spread(0) > 0.004 && spread(1) > 0.004) change((all) => [...all, mark])
    else paint(event.currentTarget, marks, accent(event.currentTarget))
  }

  const keys = (event: KeyboardEvent): void => {
    if (!marking) return
    const command = event.ctrlKey || event.metaKey
    const key = event.key.toLowerCase()
    const run = command && key === 'z' ? (event.shiftKey ? redo : undo) ?? (() => {})
      : command && key === 'y' ? redo ?? (() => {})
        : sized && (key === '[' || key === ']') ? () => { setBrush(clamp(brush * (key === ']' ? 1.2 : 1 / 1.2), 0.005, 0.4)) }
          : large && key === 'escape' ? () => { open(false) } : undefined
    // Presses in the large view must not reach the page behind it, which React takes for its parent.
    if (large || run !== undefined) event.stopPropagation()
    if (run === undefined) return
    event.preventDefault()
    run()
  }

  const button = (icon: IconName, label: string, press: (() => void) | undefined, pressed?: boolean): ReactNode => (
    <button key={icon} type="button" className="dcc-btn" data-icon aria-label={label} title={label} aria-pressed={pressed} disabled={press === undefined} onClick={press}><Icon name={icon} /></button>
  )
  const body = (
    <div ref={frame} className={large ? 'dcc dcc-large' : 'dcc-marker'} tabIndex={-1} onKeyDown={keys} {...(large ? { role: 'dialog', 'aria-modal': true, 'aria-label': t('mark') } : {})}
      style={{ '--dcc-ratio': ratio } as CSSProperties}>
      {marking && (
        <div className="dcc-tools">
          <div role="group" aria-label={t('mark.tools')}>
            {TOOLS.filter(([name]) => name !== 'point' || points).map(([name, icon, label]) => button(icon, t(label), () => { choose(name) }, tool === name))}
          </div>
          <div>
            {button('undo', t('undo'), undo)}
            {button('redo', t('redo'), redo)}
            {button('invert', t('mark.invert'), marks.length === 0 ? undefined : () => { change((all) => [...all, { invert: true }]) })}
            {button('trash', t('wipe'), marks.length === 0 ? undefined : () => { change(() => []) })}
          </div>
          <div>
            {button('less', t('zoom.out'), zoom <= 1 ? undefined : () => { zoomTo(zoom / 1.5) })}
            <output>{Math.round(zoom * 100)}%</output>
            {button('plus', t('zoom.in'), zoom >= MAX_ZOOM ? undefined : () => { zoomTo(zoom * 1.5) })}
            {!large && button('open', t('mark.large'), () => { open(true) })}
          </div>
          {sized && (
            <label className="dcc-brush">{t('brush')}
              <input type="range" min="0.005" max="0.4" step="0.005" value={brush} onChange={(event) => { setBrush(Number(event.target.value)); showRingInView() }} onPointerDown={showRingInView} onPointerUp={() => { showRing(undefined) }} onBlur={() => { showRing(undefined) }} />
            </label>
          )}
          {large && <button type="button" className="dcc-btn" data-primary onClick={() => { open(false) }}>{t('mark.done')}</button>}
        </div>
      )}
      <div ref={view} className="dcc-view" data-zoomed={zoom > 1 || undefined}>
        <div className="dcc-stage" style={{ '--dcc-zoom': zoom } as CSSProperties}>
          <img src={imageUrl(image, false)} alt={image.prompt === '' ? t('image', { n: image.n }) : image.prompt} draggable={false} />
          <canvas ref={canvas} width={WIDTH} height={height} data-marking={marking ? (tool === 'point' ? 'point' : 'paint') : undefined}
            onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={() => { showRing(undefined) }} />
          {marking && sized && <span ref={ring} className="dcc-ring" data-erase={tool === 'erase' || undefined} hidden style={{ width: `${brush * 100}%` }} />}
        </div>
      </div>
      {marking && <p className="dcc-hint">{t(HINTS[tool])}</p>}
    </div>
  )
  return large ? createPortal(body, document.body) : body
}
