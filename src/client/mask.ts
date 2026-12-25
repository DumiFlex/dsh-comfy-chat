// Marks painted over a picture, and the mask ComfyUI gets from them.

import type { Area } from '../wire.ts'

/** Points are in parts of the picture's width and height, so they fit any size it is shown at. */
export interface Stroke { size: number; points: [number, number][] }

function draw(context: CanvasRenderingContext2D, strokes: Stroke[], width: number, height: number, shrink = 0): void {
  context.lineCap = 'round'
  context.lineJoin = 'round'
  for (const { size, points } of strokes) {
    context.lineWidth = Math.max(1, size * width - shrink)
    context.beginPath()
    for (const [index, [x, y]] of points.entries()) {
      if (index === 0) context.moveTo(x * width, y * height)
      else context.lineTo(x * width, y * height)
    }
    // A line needs a length to show as a dot.
    if (points.length === 1) context.lineTo(points[0]![0] * width + 0.01, points[0]![1] * height)
    context.stroke()
  }
}

export function paint(canvas: HTMLCanvasElement, strokes: Stroke[], color: string): void {
  const context = canvas.getContext('2d')
  if (context === null) return
  context.clearRect(0, 0, canvas.width, canvas.height)
  context.strokeStyle = color
  draw(context, strokes, canvas.width, canvas.height)
}

/** The box around all marks, in parts of the picture's sides. */
export function areaOf(strokes: Stroke[], width: number, height: number): Area {
  const edges = strokes.flatMap(({ size, points }) => points.map(([x, y]) => {
    const [across, down] = [size / 2, size * width / height / 2]
    return [x - across, y - down, x + across, y + down].map((edge) => Math.min(1, Math.max(0, edge)))
  }))
  const side = (at: number, pick: (...all: number[]) => number): number => pick(...edges.map((edge) => edge[at]!))
  const [x, y] = [side(0, Math.min), side(1, Math.min)]
  return { x, y, width: side(2, Math.max) - x, height: side(3, Math.max) - y }
}

/**
 * A PNG as large as the picture, see-through where it is marked. The edge is
 * soft, but only inwards: nothing outside the mark may change.
 */
export function maskOf(strokes: Stroke[], width: number, height: number): string {
  const layer = (): [HTMLCanvasElement, CanvasRenderingContext2D] => {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    return [canvas, canvas.getContext('2d')!]
  }
  const [marks, inner] = layer()
  const soft = Math.min(...strokes.map((stroke) => stroke.size)) * width * 0.06
  inner.filter = `blur(${soft}px)`
  draw(inner, strokes, width, height, soft * 3)
  inner.filter = 'none'
  const [exact, outline] = layer()
  draw(outline, strokes, width, height)
  inner.globalCompositeOperation = 'destination-in'
  inner.drawImage(exact, 0, 0)

  const [mask, context] = layer()
  context.fillStyle = '#fff'
  context.fillRect(0, 0, width, height)
  context.globalCompositeOperation = 'destination-out'
  context.drawImage(marks, 0, 0)
  return mask.toDataURL('image/png')
}
