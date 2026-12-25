// Marks painted over a picture, and the mask ComfyUI gets from them.

import type { Area } from '../wire.ts'

/** Points are in parts of the picture's width and height, so they fit any size it is shown at. */
export type Point = [number, number]
export interface Stroke { size: number; points: Point[]; erase?: boolean }
/** Filled up to its outline: a box, or a line drawn around something. */
export interface Shape { outline: Point[]; erase?: boolean }
/** A thing ComfyUI found: painted where it is, see-through elsewhere. */
export interface Found { shape: HTMLCanvasElement; area: Area }
/** What was marked is free again, and the rest is marked. */
export interface Invert { invert: true }
export type Mark = Stroke | Shape | Found | Invert

/** How wide the thinnest part of a mark probably is, in parts of the picture's width. */
function thickness(mark: Mark, ratio: number): number {
  if ('shape' in mark) return 0.06
  // What is left between two marks can be very narrow.
  if ('invert' in mark || mark.erase === true) return 0.02
  if ('size' in mark) return mark.size
  let [area, around] = [0, 0]
  for (const [index, [x, y]] of mark.outline.entries()) {
    const [toX, toY] = mark.outline[(index + 1) % mark.outline.length]!
    area += (x * toY - toX * y) * ratio / 2
    around += Math.hypot(toX - x, (toY - y) * ratio)
  }
  return Math.min(0.06, Math.max(0.005, 2 * Math.abs(area) / around))
}

/** The box around everything that is at least half there, in parts of the picture's sides. */
function bounds({ data, width, height }: ImageData, channel: number): Area | undefined {
  let [left, top, right, bottom] = [width, height, -1, -1]
  for (let y = 0, at = channel; y < height; y++) {
    for (let x = 0; x < width; x++, at += 4) {
      if (data[at]! < 128) continue
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = y
    }
  }
  return right < 0 ? undefined : { x: left / width, y: top / height, width: (right + 1 - left) / width, height: (bottom + 1 - top) / height }
}

/** Reads ComfyUI's answer, a black picture that is white where the thing is. Nothing white means nothing was found. */
export async function foundIn(mask: string): Promise<Found | undefined> {
  const shape = document.createElement('canvas')
  const context = shape.getContext('2d')
  if (context === null) return undefined
  const picture = new Image()
  picture.src = mask
  await picture.decode()
  const [width, height] = [picture.naturalWidth, picture.naturalHeight]
  shape.width = width
  shape.height = height
  context.drawImage(picture, 0, 0)
  const pixels = context.getImageData(0, 0, width, height)
  for (let at = 0; at < pixels.data.length; at += 4) pixels.data[at + 3] = pixels.data[at]!
  const area = bounds(pixels, 3)
  if (area === undefined) return undefined
  context.putImageData(pixels, 0, 0)
  return { shape, area }
}

function draw(context: CanvasRenderingContext2D, marks: Mark[], width: number, height: number): void {
  context.lineCap = 'round'
  context.lineJoin = 'round'
  for (const mark of marks) {
    context.globalCompositeOperation = 'invert' in mark ? 'xor' : 'erase' in mark && mark.erase === true ? 'destination-out' : 'source-over'
    if ('invert' in mark) { context.fillRect(0, 0, width, height); continue }
    if ('shape' in mark) { context.drawImage(mark.shape, 0, 0, width, height); continue }
    const points = 'outline' in mark ? mark.outline : mark.points
    context.beginPath()
    for (const [index, [x, y]] of points.entries()) {
      if (index === 0) context.moveTo(x * width, y * height)
      else context.lineTo(x * width, y * height)
    }
    if ('outline' in mark) { context.fill(); continue }
    context.lineWidth = Math.max(1, mark.size * width)
    // A line needs a length to show as a dot.
    if (points.length === 1) context.lineTo(points[0]![0] * width + 0.01, points[0]![1] * height)
    context.stroke()
  }
  context.globalCompositeOperation = 'source-over'
}

export function paint(canvas: HTMLCanvasElement, marks: Mark[], color: string): void {
  const context = canvas.getContext('2d')
  if (context === null) return
  context.clearRect(0, 0, canvas.width, canvas.height)
  draw(context, marks, canvas.width, canvas.height)
  // Marks are drawn in black, and found shapes have no colour of their own.
  context.globalCompositeOperation = 'source-in'
  context.fillStyle = color
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.globalCompositeOperation = 'source-over'
}

/** The box around what is marked in the end, or nothing when all of it was taken away again. */
export function areaOf(marks: Mark[], width: number, height: number): Area | undefined {
  const canvas = document.createElement('canvas')
  const small = Math.min(1, 1024 / Math.max(width, height))
  canvas.width = Math.round(width * small)
  canvas.height = Math.round(height * small)
  const context = canvas.getContext('2d')
  if (context === null || marks.length === 0) return undefined
  draw(context, marks, canvas.width, canvas.height)
  return bounds(context.getImageData(0, 0, canvas.width, canvas.height), 3)
}

/**
 * A PNG as large as the picture, see-through where it is marked. The edge is
 * soft, but only inwards: nothing outside the mark may change.
 */
export function maskOf(marks: Mark[], width: number, height: number): string {
  const layer = (across = width, down = height): [HTMLCanvasElement, CanvasRenderingContext2D] => {
    const canvas = document.createElement('canvas')
    canvas.width = across
    canvas.height = down
    return [canvas, canvas.getContext('2d')!]
  }
  const [exact, outline] = layer()
  draw(outline, marks, width, height)

  // A mark that reaches the edge of the picture goes on behind it, so it does not turn soft there.
  const soft = Math.min(...marks.map((mark) => thickness(mark, height / width))) * width * 0.09
  const pad = Math.ceil(soft * 3) + 1
  const [wide, spread] = layer(width + 2 * pad, height + 2 * pad)
  spread.drawImage(exact, pad, pad)
  spread.drawImage(exact, 0, 0, 1, height, 0, pad, pad, height)
  spread.drawImage(exact, width - 1, 0, 1, height, width + pad, pad, pad, height)
  spread.drawImage(wide, 0, pad, wide.width, 1, 0, 0, wide.width, pad)
  spread.drawImage(wide, 0, height + pad - 1, wide.width, 1, 0, height + pad, wide.width, pad)

  // Blurring leaves half on the outline itself. That half becomes nothing, so only the inside is left.
  const [soften, inner] = layer()
  inner.filter = `blur(${soft}px)`
  inner.drawImage(wide, -pad, -pad)
  inner.filter = 'none'
  const pixels = inner.getImageData(0, 0, width, height)
  for (let at = 3; at < pixels.data.length; at += 4) pixels.data[at] = 2 * pixels.data[at]! - 255
  inner.putImageData(pixels, 0, 0)
  inner.globalCompositeOperation = 'destination-in'
  inner.drawImage(exact, 0, 0)

  const [mask, context] = layer()
  context.fillStyle = '#fff'
  context.fillRect(0, 0, width, height)
  context.globalCompositeOperation = 'destination-out'
  context.drawImage(soften, 0, 0)
  return mask.toDataURL('image/png')
}
